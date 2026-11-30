/**
 * 多人评价（队员端 Tab3「我的」里的评价列表）。
 *
 * 跟 players.note 的分工
 * - note：教练一个人写的「总评」，单值，覆盖写，教练端沿用，不动。
 * - evaluations：多人多条流水，谁写的、什么时候写的、什么身份，都留痕。
 *
 * 可见性（产品决策，硬编码在接口里，不做成可配置）
 * - 被评人本人：能看到全部评价内容 + 作者身份（教练/队长/队员），看不到作者姓名。
 *   为什么匿名：院队 20 个人天天见面，实名差评会直接变成人际关系问题；
 *   保留身份层级是因为「教练说你一传差」和「队友说你一传差」权重完全不同，不能一起匿名掉。
 * - 教练/管理员：能看到全部内容 + 作者姓名（要管理就得知道谁在写什么）。
 * - 其他队员：一个字都看不到，接口直接 403。
 */
import { Router } from 'express';
import { z } from 'zod';
import { db, newId, now } from '../db';
import { HttpError, asyncHandler, parse } from '../http';
import { requireAuth, type AuthedRequest } from '../auth';

const router = Router();
router.use(requireAuth);

const ROLE_LABEL: Record<string, string> = {
  coach: '教练',
  captain: '队长',
  player: '队友'
};

interface EvalRow {
  id: string;
  team_id: string;
  player_id: string;
  author_id: string;
  author_role: string;
  content: string;
  period: string;
  created_at: number;
}

interface EvalJoined extends EvalRow {
  author_name: string | null;
  player_name: string | null;
}

const SELECT_SQL = `
  SELECT e.*, u.name AS author_name, p.name AS player_name
  FROM evaluations e
  LEFT JOIN users u ON u.id = e.author_id
  LEFT JOIN players p ON p.id = e.player_id
  WHERE e.team_id = ?`;

function shape(e: EvalJoined, showAuthor: boolean) {
  return {
    id: e.id,
    playerId: e.player_id,
    authorRole: e.author_role,
    authorRoleLabel: ROLE_LABEL[e.author_role] || '队友',
    // 匿名对当事人：只给身份层级，不给姓名
    ...(showAuthor ? { authorName: e.author_name || '' } : {}),
    content: e.content,
    period: e.period,
    createdAt: e.created_at
  };
}

/** 当前用户在这支队里绑定的球员档案 */
function myPlayer(r: AuthedRequest): { id: string; isCaptain: boolean } | null {
  const row = db
    .prepare('SELECT id, is_captain FROM players WHERE team_id = ? AND user_id = ?')
    .get(r.teamId, r.user.id) as { id: string; is_captain: number } | undefined;
  return row ? { id: row.id, isCaptain: !!row.is_captain } : null;
}

function isStaff(r: AuthedRequest): boolean {
  return r.role === 'admin' || r.role === 'coach';
}

/** 我收到的评价 */
router.get('/mine', (req, res) => {
  const r = req as unknown as AuthedRequest;
  const me = myPlayer(r);
  if (!me) {
    // 教练账号没有球员档案，返回空列表而不是报错 —— 页面统一渲染「暂无评价」
    res.json({ items: [], player: null });
    return;
  }
  const rows = db
    .prepare(SELECT_SQL + ' AND e.player_id = ? ORDER BY e.created_at DESC LIMIT 50')
    .all(r.teamId, me.id) as EvalJoined[];
  res.json({
    items: rows.map((e) => shape(e, false)),
    player: { id: me.id, isCaptain: me.isCaptain }
  });
});

/** 某个人的评价：本人或教练/管理员。其他队员一律 403。 */
router.get('/of/:playerId', (req, res) => {
  const r = req as unknown as AuthedRequest;
  const me = myPlayer(r);
  const target = db
    .prepare('SELECT * FROM players WHERE team_id = ? AND id = ?')
    .get(r.teamId, req.params.playerId) as
    | { id: string; name: string; number: number; is_captain: number }
    | undefined;
  if (!target) throw new HttpError(404, '球员不存在', 'not_found');

  const staff = isStaff(r);
  if (!staff && (!me || me.id !== target.id)) {
    throw new HttpError(403, '只能看自己的评价', 'forbidden');
  }

  const rows = db
    .prepare(SELECT_SQL + ' AND e.player_id = ? ORDER BY e.created_at DESC LIMIT 50')
    .all(r.teamId, target.id) as EvalJoined[];

  res.json({
    player: { id: target.id, name: target.name, number: target.number, isCaptain: !!target.is_captain },
    // 教练视角带姓名，本人视角匿名
    items: rows.map((e) => shape(e, staff))
  });
});

const createSchema = z.object({
  playerId: z.string().trim().min(1, '请选择被评价的队员'),
  content: z.string().trim().min(2, '评价至少写 2 个字').max(300, '评价最多 300 字'),
  period: z.string().trim().max(20).default('')
});

/**
 * 写评价。谁都能写（教练/队长/队员），但不能写给自己。
 * author_role 由服务端判定，不接受前端传 —— 否则谁都能把自己标成教练。
 */
router.post(
  '/',
  asyncHandler(async (req, res) => {
    const r = req as unknown as AuthedRequest;
    const b = parse(createSchema, req.body);

    const target = db
      .prepare('SELECT id FROM players WHERE team_id = ? AND id = ?')
      .get(r.teamId, b.playerId);
    if (!target) throw new HttpError(404, '球员不存在', 'not_found');

    const me = myPlayer(r);
    if (me && me.id === b.playerId) throw new HttpError(400, '不能评价自己', 'self');

    let authorRole: 'coach' | 'captain' | 'player';
    if (isStaff(r)) authorRole = 'coach';
    else if (me?.isCaptain) authorRole = 'captain';
    else authorRole = 'player';

    // 队员（含队长）必须绑定了球员档案才能评价，否则就是个只有账号没有身份的人在写东西
    if (!isStaff(r) && !me) throw new HttpError(400, '账号没有绑定球员档案，无法评价', 'no_player');

    const id = newId('ev');
    db.prepare(
      `INSERT INTO evaluations (id, team_id, player_id, author_id, author_role, content, period, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(id, r.teamId, b.playerId, r.user.id, authorRole, b.content, b.period, now());

    const row = db.prepare(SELECT_SQL + ' AND e.id = ?').get(r.teamId, id) as EvalJoined;
    res.status(201).json({ item: shape(row, true) });
  })
);

/** 删除：作者本人或教练。队员不能删别人给自己写的评价，否则差评一律被删光。 */
router.delete('/:id', (req, res) => {
  const r = req as unknown as AuthedRequest;
  const cur = db
    .prepare('SELECT * FROM evaluations WHERE team_id = ? AND id = ?')
    .get(r.teamId, req.params.id) as EvalRow | undefined;
  if (!cur) throw new HttpError(404, '评价不存在', 'not_found');

  if (!isStaff(r) && cur.author_id !== r.user.id) {
    throw new HttpError(403, '只能删自己写的评价', 'forbidden');
  }

  db.prepare('DELETE FROM evaluations WHERE id = ?').run(cur.id);
  res.json({ ok: true });
});

export default router;
