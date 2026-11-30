/**
 * 接口定义：一个文件一张「后端路由表」。
 * 每行注释写清楚返回什么，页面里就不用回头翻 server/src/routes。
 */
import { request, API_BASE, getToken, getTeamId } from './request';

/* ══════════ 认证 ══════════ */

export interface LoginResp {
  token: string;
  user: { id: string; username: string; email: string; name: string };
  team: { id: string; name: string; status: string };
  role: 'admin' | 'coach' | 'player';
  mustChangePassword: boolean;
  settings: { template: string; theme: string; ai: string };
}

export function login(username: string, password: string) {
  return request<LoginResp>('/api/auth/login', {
    method: 'POST',
    data: { username, password },
    autoLogin: false,
    silent: true
  });
}

export function changePassword(oldPassword: string, newPassword: string) {
  return request<{ ok: boolean }>('/api/auth/password', {
    method: 'POST',
    data: { oldPassword, newPassword },
    autoLogin: false,
    silent: true
  });
}

/* ══════════ 我的 / 首页汇总 ══════════ */

export interface SkillMap {
  serve: number;
  receive: number;
  set: number;
  spike: number;
  block: number;
  defense: number;
}

export interface SessionBrief {
  date: string;
  start: string;
  end: string;
  venue: string;
  status: 'scheduled' | 'cancelled';
  cancelReason: string;
  state: 'present' | 'late' | 'leave' | 'absent' | null;
}

export interface MeSummary {
  team: string;
  player: {
    id: string;
    name: string;
    number: number;
    position: string;
    grade: string;
    height: number;
    gender: string;
    skills: SkillMap;
    note: string;
  } | null;
  stats: { total: number; present: number; late: number; leave: number; absent: number; marked: number; rate: number | null };
  next: { id: string; date: string; start: string; end: string; venue: string; state: string | null } | null;
  recent: SessionBrief[];
  logs: { id: string; skill: string; skillLabel: string; before: number; after: number; delta: number; date: string }[];
  isCaptain: boolean;
  unreadAnnouncements: number;
  pendingLeaveCount: number;
  evaluations: { id: string; authorRole: string; authorRoleLabel: string; content: string; createdAt: number }[];
  leaveCoverage: {
    leaveId: string;
    sessionId: string | null;
    status: 'pending' | 'approved';
    startDate: string;
    endDate: string;
    kind: string;
  }[];
}

export function meSummary() {
  return request<MeSummary>('/api/me/summary', { silent: true });
}

/* ══════════ 通知 ══════════ */

export interface Announcement {
  id: string;
  type: string;
  typeLabel: string;
  title: string;
  body: string;
  pinned: boolean;
  authorName: string;
  createdAt: number;
  updatedAt: number;
  read: boolean;
  session: { id: string; date: string; start: string; end: string; venue: string; cancelled: boolean } | null;
}

export function listAnnouncements(params: { type?: string; limit?: number; before?: number } = {}) {
  const q: string[] = [];
  if (params.type) q.push(`type=${encodeURIComponent(params.type)}`);
  if (params.limit) q.push(`limit=${params.limit}`);
  if (params.before) q.push(`before=${params.before}`);
  return request<{ items: Announcement[]; unread: number; hasMore: boolean }>(
    `/api/announcements${q.length ? '?' + q.join('&') : ''}`,
    { silent: true }
  );
}

export function announcementDetail(id: string) {
  return request<{
    item: Announcement;
    readInfo: { readCount: number; unreadNames: string[] } | null;
  }>(`/api/announcements/${id}`, { silent: true });
}

export function markAnnouncementRead(id: string) {
  return request<{ ok: boolean }>(`/api/announcements/${id}/read`, { method: 'POST', silent: true });
}

export function markAllAnnouncementsRead() {
  return request<{ ok: boolean; marked: number }>('/api/announcements/read-all', { method: 'POST', silent: true });
}

/* ══════════ 请假 ══════════ */

export type LeaveKind = 'sick' | 'personal' | 'official' | 'other';
export type LeaveStatus = 'pending' | 'approved' | 'rejected' | 'cancelled';

export interface LeaveItem {
  id: string;
  playerId: string;
  playerName: string;
  playerNumber: number;
  sessionId: string | null;
  session: { date: string; start: string; venue: string } | null;
  kind: LeaveKind;
  kindLabel: string;
  reason?: string;
  startDate: string;
  endDate: string;
  status: LeaveStatus;
  reviewNote: string;
  reviewerName: string;
  createdAt: number;
  reviewedAt: number | null;
}

export function myLeaves() {
  return request<{ items: LeaveItem[] }>('/api/leave/mine', { silent: true });
}

export function submitLeave(data: {
  sessionId?: string;
  kind: LeaveKind;
  reason: string;
  startDate?: string;
  endDate?: string;
}) {
  return request<{ item: LeaveItem }>('/api/leave', { method: 'POST', data, silent: true });
}

export function cancelLeave(id: string) {
  return request<{ ok: boolean }>(`/api/leave/${id}/cancel`, { method: 'POST', silent: true });
}

export function leaveCoverage(from: string, to: string) {
  return request<{ items: { id: string; sessionId: string | null; startDate: string; endDate: string; status: string; kind: string }[] }>(
    `/api/leave/coverage?from=${from}&to=${to}`,
    { silent: true }
  );
}

/* ══════════ 评价 ══════════ */

export interface Evaluation {
  id: string;
  playerId: string;
  authorRole: 'coach' | 'captain' | 'player';
  authorRoleLabel: string;
  authorName?: string;
  content: string;
  period: string;
  createdAt: number;
}

export function myEvaluations() {
  return request<{ items: Evaluation[]; player: { id: string; isCaptain: boolean } | null }>(
    '/api/evaluations/mine',
    { silent: true }
  );
}

/* ══════════ AI ══════════ */

export interface AiChatResp {
  reply: string;
  model?: string;
}

/**
 * AI 对话。
 *
 * 后端 /api/ai/chat 是 SSE 流式透传，但 uni.request 在小程序里拿不到流
 * （enableChunked 要 2.20+ 且 H5 不支持），所以这里等整段返回再解析。
 * 代价是「打字机效果」没有，换来的是三端行为一致。
 *
 * 超时给到 90 秒：一次长回答 20–40 秒很正常，用默认 15 秒会被自己掐断。
 */
export function aiChat(messages: { role: 'user' | 'assistant'; content: string }[]): Promise<string> {
  const token = getToken();
  const tid = getTeamId();
  return new Promise<string>((resolve, reject) => {
    uni.request({
      url: API_BASE + '/api/ai/chat',
      method: 'POST',
      data: { messages },
      header: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(tid ? { 'X-Team-Id': tid } : {})
      },
      timeout: 90000,
      success: (res) => {
        if (res.statusCode >= 200 && res.statusCode < 300) {
          resolve(parseSse(res.data));
          return;
        }
        const body = (res.data || {}) as { message?: string; error?: string };
        const err = new Error(body.message || `HTTP ${res.statusCode}`) as Error & {
          code?: string;
          status?: number;
        };
        err.code = body.error;
        err.status = res.statusCode;
        reject(err);
      },
      fail: () => reject(new Error('网络中断了，换个信号好的地方再试'))
    });
  });
}

/** 把 SSE 全文拼成一段回复：逐行取 data: 里的 delta.content */
function parseSse(raw: unknown): string {
  if (typeof raw !== 'string') {
    // 个别平台会把 content-type 当 JSON 处理，兜一条路
    const o = raw as { choices?: { message?: { content?: string } }[] };
    return o?.choices?.[0]?.message?.content || '';
  }
  let out = '';
  for (const line of raw.split('\n')) {
    const t = line.trim();
    if (!t.startsWith('data:')) continue;
    const payload = t.slice(5).trim();
    if (!payload || payload === '[DONE]') continue;
    try {
      const j = JSON.parse(payload) as { choices?: { delta?: { content?: string } }[] };
      const delta = j.choices?.[0]?.delta?.content;
      if (delta) out += delta;
    } catch {
      /* 被切断的半包，跳过 */
    }
  }
  return out;
}
