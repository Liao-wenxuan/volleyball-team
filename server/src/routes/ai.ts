/**
 * AI 助手的服务端代理。
 *
 * 以前 Key 随 /api/auth/me 下发到浏览器、由浏览器直连 LLM 服务商——个人用没问题，
 * 但「服务器存着明文 Key 还到处发」这个故事在面试里讲不圆。现在：
 * - Key 只存 team_settings.ai，永不回传（getSettings 里打码）
 * - 浏览器只把 messages 发给本接口，服务器带着存的 Key 去请求服务商，
 *   并把 SSE 流原样透传回去（前端解析逻辑一行不用改）
 */
import { Router } from 'express';
import { z } from 'zod';
import { db, now, dateKey } from '../db';
import { asyncHandler, parse, HttpError } from '../http';
import { requireAuth, requireRole, type AuthedRequest } from '../auth';

const router = Router();

/** 读库里的原始 AI 配置（不 mask，只有服务端能用） */
function rawAi(teamId: string): { base: string; model: string; key: string } | null {
  const row = db.prepare('SELECT ai FROM team_settings WHERE team_id = ?').get(teamId) as
    | { ai: string }
    | undefined;
  if (!row) return null;
  try {
    const parsed = JSON.parse(row.ai || 'null') as { base?: string; model?: string; key?: string } | null;
    if (!parsed || !parsed.key) return null;
    return {
      base: String(parsed.base || 'https://api.deepseek.com'),
      model: String(parsed.model || 'deepseek-chat'),
      key: String(parsed.key)
    };
  } catch {
    return null;
  }
}

const chatSchema = z.object({
  messages: z
    .array(
      z.object({
        role: z.enum(['system', 'user', 'assistant']),
        content: z.string().min(1).max(12000)
      })
    )
    .min(1)
    .max(30),
  temperature: z.number().min(0).max(2).default(0.7)
});

function upstreamUrl(base: string): string {
  const b = String(base || '').trim().replace(/\/+$/, '');
  return /chat\/completions$/.test(b) ? b : `${b}/chat/completions`;
}

/* ══════════ 每人每天的次数上限 ══════════
 * 原来队员被整条 403 拦在外面，理由是「烧钱的接口不放给只读端」。
 * 队员端上线后这个理由变成了「队员根本用不了 AI」——功能等于没有。
 * 折中：放开角色，改用配额。20 次/人/天对正常提问（一天问两三次）绰绰有余，
 * 对「拿它当 ChatGPT 写作业」是硬墙。
 *
 * 内存计数，重启清零。为什么不上 redis：一台小服务器、一个队 20 人，
 * 重启带来的最坏结果是当天额度重置一次，损失可忽略。
 */
const AI_DAILY_LIMIT = 20;
const quota = new Map<string, { day: string; n: number }>();

function today(): string {
  return dateKey(new Date());
}

function guardQuota(teamId: string, userId: string): void {
  const day = today();
  const k = `${teamId}|${userId}|${day}`;

  // 顺手清理隔天的记账，否则 Map 会随用户数一直长
  if (quota.size > 500) {
    for (const key of quota.keys()) {
      if (!key.endsWith(`|${day}`)) quota.delete(key);
    }
  }

  const cur = quota.get(k) || { day, n: 0 };
  if (cur.n >= AI_DAILY_LIMIT) {
    throw new HttpError(429, `今天已经问了 ${AI_DAILY_LIMIT} 次，明天再来`, 'quota_exceeded');
  }
  cur.n += 1;
  quota.set(k, cur);
}

router.post(
  '/chat',
  requireAuth,
  // r40：队员端也放行。AI 对话本身不写任何业务数据，Key 由球队统一配置
  // （存在 team_settings.ai，队员拿不到明文），所以放开给 player 不会造成越权写。
  // 烧钱的问题由 guardQuota 的每日限额兜底，不再靠角色拦。
  asyncHandler(async (req, res) => {
    const r = req as unknown as AuthedRequest;
    guardQuota(r.teamId, r.user.id);
    const b = parse(chatSchema, req.body);
    const ai = rawAi(r.teamId);
    if (!ai) throw new HttpError(400, '球队还没配置 AI（先在 AI 页保存 API Key）', 'no_ai_config');

    // 客户端中断（点停止 / 关页面）时同步掐断上游请求，不白白烧钱。
    // 注意挂在 res 上而不是 req：Node 18+ 里 req 的 'close' 在请求体读完后就会触发，
    // 挂 req 等于请求一进来就把上游 abort 掉（实测直接 500）。
    const upstream = new AbortController();
    res.on('close', () => {
      if (!res.writableEnded) upstream.abort();
    });

    const ures = await fetch(upstreamUrl(ai.base), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ai.key}` },
      body: JSON.stringify({ model: ai.model, messages: b.messages, stream: true, temperature: b.temperature }),
      signal: upstream.signal
    });

    if (!ures.ok || !ures.body) {
      // 把服务商的错误原样转成 JSON 给前端（前端按 {error:{message}} 解析）
      let detail = '';
      try {
        const j = (await ures.json()) as { error?: { message?: string; code?: string }; message?: string };
        detail = (j.error && (j.error.message || j.error.code)) || j.message || '';
      } catch {
        /* ignore */
      }
      throw new HttpError(ures.status === 401 ? 400 : 502, `AI 服务商返回 ${ures.status}${detail ? `：${detail}` : ''}`, 'upstream_error');
    }

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders();

    const reader = ures.body.getReader();
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        res.write(Buffer.from(value));
      }
    } finally {
      reader.releaseLock();
      res.end();
      db.prepare('UPDATE team_settings SET updated_at = ? WHERE team_id = ?').run(now(), r.teamId);
    }
  })
);

export default router;
