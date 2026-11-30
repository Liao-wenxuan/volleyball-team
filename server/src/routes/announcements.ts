/**
 * 通知（队员端 Tab2 的数据源）。
 *
 * 跟 sessions 的区别：sessions 是「训练排期」，一条记录就是一场训练；
 * 通知是「对全队说的话」，可以挂在一场训练上（session_id），
 * 也可以什么都不挂（比赛结果、缴费、器材清点、临时变更）。
 *
 * 权限
 * - 读：全队（player 也只读自己的队，靠 requireAuth 的 teamId 作用域）
 * - 写：admin / coach。队长不发通知（产品决策：通知只有教练一个来源，
 *   否则「谁说了算」会变成扯皮，临时改时间的时候最明显）
 * - 已读：每个人只能写自己那条，接口不接受「替别人标已读」
 */
import { Router } from 'express';
import { z } from 'zod';
import { db, newId, now, ANNOUNCEMENT_TYPES } from '../db';
import { HttpError, asyncHandler, parse } from '../http';
import { requireAuth, requireRole, type AuthedRequest } from '../auth';

const router = Router();
router.use(requireAuth);

interface AnnRow {
  id: string;
  type: string;
  title: string;
  body: string;
  session_id: string | null;
  pinned: number;
  author_id: string;
  author_name: string | null;
  created_at: number;
  updated_at: number;
}

const SUMMARY_SQL = `
  SELECT a.*, u.name AS author_name, s.date AS session_date, s.start AS session_start,
         s.end_time AS session_end, s.venue AS session_venue, s.status AS session_status
  FROM announcements a
  LEFT JOIN users u ON u.id = a.author_id
  LEFT JOIN sessions s ON s.id = a.session_id
  WHERE a.team_id = ?`;

interface AnnJoined extends AnnRow {
  session_date: string | null;
  session_start: string | null;
  session_end: string | null;
  session_venue: string | null;
  session_status: string | null;
}

function shape(a: AnnJoined, read: boolean) {
  return {
    id: a.id,
    type: a.type,
    typeLabel: ANNOUNCEMENT_TYPES[a.type as keyof typeof ANNOUNCEMENT_TYPES] || '其他',
    title: a.title,
    body: a.body,
    pinned: !!a.pinned,
    authorName: a.author_name || '教练',
    createdAt: a.created_at,
    updatedAt: a.updated_at,
    read,
    session: a.session_id
      ? {
          id: a.session_id,
          date: a.session_date,
          start: a.session_start,
          end: a.session_end,
          venue: a.session_venue,
          cancelled: a.session_status === 'cancelled'
        }
      : null
  };
}

/** 列表：置顶优先，然后按时间倒序。M 页只拉 20 条，翻页用 before 游标（时间戳）。 */
router.get('/', (req, res) => {
  const r = req as unknown as AuthedRequest;
  const limit = Math.min(Math.max(Number(req.query.limit) || 20, 1), 50);
  const type = String(req.query.type || '');
  const before = Number(req.query.before) || 0;

  let sql = SUMMARY_SQL;
  const args: (string | number)[] = [r.teamId];
  if (type && type in ANNOUNCEMENT_TYPES) {
    sql += ' AND a.type = ?';
    args.push(type);
  }
  if (before > 0) {
    // 游标翻页而不是 offset：offset 在有新通知插入时会漏条/重条
    sql += ' AND a.created_at < ?';
    args.push(before);
  }
  sql += ' ORDER BY a.pinned DESC, a.created_at DESC LIMIT ?';
  args.push(limit);

  const rows = db.prepare(sql).all(...args) as AnnJoined[];
  const readSet = new Set(
    (
      db.prepare('SELECT announcement_id FROM announcement_reads WHERE user_id = ?').all(r.user.id) as {
        announcement_id: string;
      }[]
    ).map((x) => x.announcement_id)
  );

  // 未读数不受 type / before 过滤影响，始终是「全队全局未读」，
  // 否则切到「训练」分类时红点会自己消失，用户以为看完了
  const unread = (
    db
      .prepare(
        `SELECT COUNT(*) AS n FROM announcements a
         WHERE a.team_id = ?
           AND NOT EXISTS (
             SELECT 1 FROM announcement_reads rd WHERE rd.announcement_id = a.id AND rd.user_id = ?
           )`
      )
      .get(r.teamId, r.user.id) as { n: number }
  ).n;

  res.json({
    items: rows.map((a) => shape(a, readSet.has(a.id))),
    unread,
    hasMore: rows.length === limit
  });
});

/** 详情：正文全量 + 关联训练。队员详情页要用训练的时间和地点做「去请假」跳转。 */
router.get('/:id', (req, res) => {
  const r = req as unknown as AuthedRequest;
  const row = db.prepare(SUMMARY_SQL + ' AND a.id = ?').get(r.teamId, req.params.id) as
    | AnnJoined
    | undefined;
  if (!row) throw new HttpError(404, '通知不存在', 'not_found');

  const read = !!db
    .prepare('SELECT 1 FROM announcement_reads WHERE announcement_id = ? AND user_id = ?')
    .get(row.id, r.user.id);

  // 已读人数只给教练看：队员看到「18/20 已读」没有任何行动价值，
  // 反而会去猜「谁没看」，属于没必要暴露的信息
  let readInfo: { readCount: number; unreadNames: string[] } | null = null;
  if (r.role === 'admin' || r.role === 'coach') {
    const readCount = (
      db.prepare('SELECT COUNT(*) AS n FROM announcement_reads WHERE announcement_id = ?').get(row.id) as {
        n: number;
      }
    ).n;
    const unreadNames = (
      db
        .prepare(
          `SELECT u.name FROM team_members tm
           JOIN users u ON u.id = tm.user_id
           WHERE tm.team_id = ?
             AND NOT EXISTS (
               SELECT 1 FROM announcement_reads rd
               WHERE rd.announcement_id = ? AND rd.user_id = tm.user_id
             )
           ORDER BY u.name`
        )
        .all(r.teamId, row.id) as { name: string }[]
    ).map((x) => x.name);
    readInfo = { readCount, unreadNames };
  }

  res.json({ item: shape(row, read), readInfo });
});

/** 标已读。幂等：重复调用不报错、不刷新时间戳（保留第一次读的时间更有意义）。 */
router.post('/:id/read', (req, res) => {
  const r = req as unknown as AuthedRequest;
  const exists = db.prepare('SELECT 1 FROM announcements WHERE team_id = ? AND id = ?').get(r.teamId, req.params.id);
  if (!exists) throw new HttpError(404, '通知不存在', 'not_found');

  db.prepare(
    'INSERT OR IGNORE INTO announcement_reads (announcement_id, user_id, read_at) VALUES (?, ?, ?)'
  ).run(req.params.id, r.user.id, now());

  res.json({ ok: true });
});

/** 全部标已读：首页一键清红点用 */
router.post('/read-all', (req, res) => {
  const r = req as unknown as AuthedRequest;
  const info = db
    .prepare(
      `INSERT OR IGNORE INTO announcement_reads (announcement_id, user_id, read_at)
       SELECT id, ?, ? FROM announcements WHERE team_id = ?`
    )
    .run(r.user.id, now(), r.teamId);
  res.json({ ok: true, marked: info.changes });
});

const createSchema = z.object({
  type: z.enum(Object.keys(ANNOUNCEMENT_TYPES) as [string, ...string[]]),
  title: z.string().trim().min(1, '请填标题').max(60, '标题最多 60 字'),
  body: z.string().trim().max(1000, '正文最多 1000 字').default(''),
  sessionId: z.string().trim().max(40).optional(),
  pinned: z.boolean().default(false)
});

router.post(
  '/',
  requireRole('admin', 'coach'),
  asyncHandler(async (req, res) => {
    const r = req as unknown as AuthedRequest;
    const b = parse(createSchema, req.body);

    // 挂训练时必须验一下这场训练真属于本队，否则能靠伪造 sessionId 把通知挂到别的队
    if (b.sessionId) {
      const s = db
        .prepare('SELECT id FROM sessions WHERE team_id = ? AND id = ?')
        .get(r.teamId, b.sessionId);
      if (!s) throw new HttpError(400, '关联的训练不存在', 'bad_session');
    }

    const id = newId('a');
    const t = now();
    db.prepare(
      `INSERT INTO announcements (id, team_id, type, title, body, session_id, pinned, author_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(id, r.teamId, b.type, b.title, b.body, b.sessionId || null, b.pinned ? 1 : 0, r.user.id, t, t);

    // 作者本人不该在「未读」里看到自己刚发的通知
    db.prepare('INSERT OR IGNORE INTO announcement_reads (announcement_id, user_id, read_at) VALUES (?, ?, ?)').run(
      id,
      r.user.id,
      t
    );

    const row = db.prepare(SUMMARY_SQL + ' AND a.id = ?').get(r.teamId, id) as AnnJoined;
    res.status(201).json({ item: shape(row, true) });
  })
);

const patchSchema = z.object({
  type: z.enum(Object.keys(ANNOUNCEMENT_TYPES) as [string, ...string[]]).optional(),
  title: z.string().trim().min(1).max(60).optional(),
  body: z.string().trim().max(1000).optional(),
  sessionId: z.string().trim().max(40).nullable().optional(),
  pinned: z.boolean().optional()
});

/** 改通知。只允许作者本人或教练改 —— 别让「顺手改一句」变成全队信息失真。 */
router.patch(
  '/:id',
  requireRole('admin', 'coach'),
  asyncHandler(async (req, res) => {
    const r = req as unknown as AuthedRequest;
    const b = parse(patchSchema, req.body);
    const cur = db.prepare('SELECT * FROM announcements WHERE team_id = ? AND id = ?').get(r.teamId, req.params.id) as
      | AnnRow
      | undefined;
    if (!cur) throw new HttpError(404, '通知不存在', 'not_found');

    if (b.sessionId) {
      const s = db.prepare('SELECT id FROM sessions WHERE team_id = ? AND id = ?').get(r.teamId, b.sessionId);
      if (!s) throw new HttpError(400, '关联的训练不存在', 'bad_session');
    }

    db.prepare(
      `UPDATE announcements
       SET type=?, title=?, body=?, session_id=?, pinned=?, updated_at=?
       WHERE team_id=? AND id=?`
    ).run(
      b.type ?? cur.type,
      b.title ?? cur.title,
      b.body ?? cur.body,
      b.sessionId === undefined ? cur.session_id : b.sessionId,
      b.pinned === undefined ? cur.pinned : b.pinned ? 1 : 0,
      now(),
      r.teamId,
      req.params.id
    );

    const row = db.prepare(SUMMARY_SQL + ' AND a.id = ?').get(r.teamId, req.params.id) as AnnJoined;
    const read = !!db
      .prepare('SELECT 1 FROM announcement_reads WHERE announcement_id = ? AND user_id = ?')
      .get(req.params.id, r.user.id);
    res.json({ item: shape(row, read) });
  })
);

/** 撤回。真删而不是软删：通知没有审计价值，留着只会让「已读表」变成孤儿。 */
router.delete('/:id', requireRole('admin', 'coach'), (req, res) => {
  const r = req as unknown as AuthedRequest;
  const info = db.prepare('DELETE FROM announcements WHERE team_id = ? AND id = ?').run(r.teamId, req.params.id);
  if (info.changes === 0) throw new HttpError(404, '通知不存在', 'not_found');
  res.json({ ok: true });
});

export default router;
