/**
 * 请假审批（队员端 Tab2 的写操作）。
 *
 * 跟老接口 /api/me/leave 的关系
 * - 老接口：队员自己把 attendance 改成 leave，立即生效，教练事后才知道。
 *   它服务的是「离线单文件档案 + 回执码」那条链，留着不动，免得把 PWA 用坏。
 * - 本文件：申请 → 待审批 → 教练通过 → 才回写 attendance。
 *   小程序走这条。两边写的是同一张 attendance 表，所以教练端看到的考勤是同一份。
 *
 * 为什么申请和结果必须分开
 * 如果把「提交申请」直接写成 attendance.state='leave'，那教练打开考勤页
 * 看到的就是「已请假」，而实际还没批 —— 数据在说谎，而且教练失去了「不批」的入口。
 * 所以 pending 期间 attendance 一个字节都不动。
 */
import { Router } from 'express';
import { z } from 'zod';
import { db, newId, now, dateKey, LEAVE_KINDS } from '../db';
import { HttpError, asyncHandler, parse } from '../http';
import { requireAuth, requireRole, type AuthedRequest } from '../auth';
import { getSession } from '../repo';

const router = Router();
router.use(requireAuth);

/** 请假截止：训练开始前 2 小时。留缓冲是因为教练要在出发前知道谁不来。 */
const DEADLINE_HOURS = 2;

interface LeaveRow {
  id: string;
  team_id: string;
  player_id: string;
  session_id: string | null;
  kind: string;
  reason: string;
  start_date: string;
  end_date: string;
  status: string;
  reviewer_id: string | null;
  review_note: string;
  created_at: number;
  reviewed_at: number | null;
}

interface LeaveJoined extends LeaveRow {
  player_name: string | null;
  player_number: number | null;
  session_date: string | null;
  session_start: string | null;
  session_venue: string | null;
  reviewer_name: string | null;
}

const SELECT_SQL = `
  SELECT l.*,
         p.name AS player_name, p.number AS player_number,
         s.date AS session_date, s.start AS session_start, s.venue AS session_venue,
         ru.name AS reviewer_name
  FROM leave_requests l
  LEFT JOIN players p ON p.id = l.player_id
  LEFT JOIN sessions s ON s.id = l.session_id
  LEFT JOIN users ru ON ru.id = l.reviewer_id
  WHERE l.team_id = ?`;

function shape(l: LeaveJoined, withReason: boolean) {
  return {
    id: l.id,
    playerId: l.player_id,
    playerName: l.player_name || '',
    playerNumber: l.player_number || 0,
    sessionId: l.session_id,
    session: l.session_id
      ? { date: l.session_date, start: l.session_start, venue: l.session_venue }
      : null,
    kind: l.kind,
    kindLabel: LEAVE_KINDS[l.kind as keyof typeof LEAVE_KINDS] || '其他',
    // 理由只有教练能看到（产品决策）：队员之间互相知道「谁病了」没有任何业务价值，
    // 但会把「他是不是装病」变成队内话题。withReason=false 时连字段都不返回，
    // 而不是返回空串 —— 免得前端顺手渲染出来。
    ...(withReason ? { reason: l.reason } : {}),
    startDate: l.start_date,
    endDate: l.end_date,
    status: l.status,
    reviewNote: l.review_note,
    reviewerName: l.reviewer_name || '',
    createdAt: l.created_at,
    reviewedAt: l.reviewed_at
  };
}

function myPlayerId(r: AuthedRequest): string {
  const row = db
    .prepare('SELECT id FROM players WHERE team_id = ? AND user_id = ?')
    .get(r.teamId, r.user.id) as { id: string } | undefined;
  if (!row) throw new HttpError(400, '这个账号没有绑定球员档案，无法请假', 'no_player');
  return row.id;
}

/** (date, start) 距离现在还有几小时。负数 = 已经开始了。 */
function hoursUntil(date: string, start: string): number {
  const hhmm = /^(\d{2}):(\d{2})$/.exec(start);
  if (!hhmm) return 0;
  const target = new Date(`${date}T${hhmm[1]}:${hhmm[2]}:00`);
  return (target.getTime() - Date.now()) / 3_600_000;
}

/** 我的请假记录（队员只看自己的；理由自己当然能看） */
router.get('/mine', (req, res) => {
  const r = req as unknown as AuthedRequest;
  const pid = myPlayerId(r);
  const rows = db
    .prepare(SELECT_SQL + ' AND l.player_id = ? ORDER BY l.created_at DESC LIMIT 50')
    .all(r.teamId, pid) as LeaveJoined[];
  res.json({ items: rows.map((l) => shape(l, true)) });
});

const createSchema = z
  .object({
    // 单场请假传 sessionId；长期请假不传，用 startDate/endDate 圈日期
    sessionId: z.string().trim().max(40).optional(),
    kind: z.enum(Object.keys(LEAVE_KINDS) as [string, ...string[]]),
    reason: z.string().trim().min(2, '请假理由至少写 2 个字').max(200, '理由最多 200 字'),
    startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, '日期格式应为 YYYY-MM-DD').optional(),
    endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, '日期格式应为 YYYY-MM-DD').optional()
  })
  .refine((v) => v.sessionId || (v.startDate && v.endDate), {
    message: '要么指定某一场训练，要么给请假时间段'
  });

router.post(
  '/',
  asyncHandler(async (req, res) => {
    const r = req as unknown as AuthedRequest;
    const b = parse(createSchema, req.body);
    const pid = myPlayerId(r);

    let startDate = b.startDate || '';
    let endDate = b.endDate || '';
    let sessionId: string | null = null;

    if (b.sessionId) {
      const s = getSession(r.teamId, b.sessionId);
      if (!s) throw new HttpError(404, '训练不存在', 'not_found');
      if (s.status === 'cancelled') throw new HttpError(400, '这场训练已取消，不用请假', 'cancelled');

      const left = hoursUntil(s.date, s.start);
      if (left <= 0) throw new HttpError(400, '训练已经开始，不能再请假了', 'too_late');
      if (left < DEADLINE_HOURS) {
        throw new HttpError(400, `请假需提前 ${DEADLINE_HOURS} 小时提交，现在只剩 ${left.toFixed(1)} 小时`, 'too_late');
      }

      // 同一场已经有待审批或已通过的申请，就别让人重复提交
      const dup = db
        .prepare(
          `SELECT id FROM leave_requests
           WHERE team_id = ? AND player_id = ? AND session_id = ? AND status IN ('pending','approved')`
        )
        .get(r.teamId, pid, s.id);
      if (dup) throw new HttpError(400, '这场训练你已经提交过请假了', 'duplicate');

      startDate = s.date;
      endDate = s.date;
      sessionId = s.id;
    } else {
      if (endDate < startDate) throw new HttpError(400, '结束日期不能早于开始日期', 'bad_range');
      // 长期请假也受截止约束：今天开始的，要保证「今天还没过完」
      const lastDay = new Date(`${endDate}T23:59:59`);
      if (lastDay.getTime() < Date.now()) throw new HttpError(400, '请假时间段已经过去了', 'too_late');

      const dup = db
        .prepare(
          `SELECT id FROM leave_requests
           WHERE team_id = ? AND player_id = ? AND session_id IS NULL
             AND status IN ('pending','approved')
             AND start_date <= ? AND end_date >= ?`
        )
        .get(r.teamId, pid, endDate, startDate);
      if (dup) throw new HttpError(400, '这个时间段已经有请假记录了', 'duplicate');
    }

    const id = newId('lv');
    db.prepare(
      `INSERT INTO leave_requests
       (id, team_id, player_id, session_id, kind, reason, start_date, end_date, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)`
    ).run(id, r.teamId, pid, sessionId, b.kind, b.reason, startDate, endDate, now());

    const row = db.prepare(SELECT_SQL + ' AND l.id = ?').get(r.teamId, id) as LeaveJoined;
    res.status(201).json({ item: shape(row, true) });
  })
);

/** 撤销：只有 pending 能撤。已批准的撤销等于「销假」，得教练确认，别让队员自己改考勤。 */
router.post('/:id/cancel', (req, res) => {
  const r = req as unknown as AuthedRequest;
  const pid = myPlayerId(r);
  const cur = db
    .prepare('SELECT * FROM leave_requests WHERE team_id = ? AND id = ? AND player_id = ?')
    .get(r.teamId, req.params.id, pid) as LeaveRow | undefined;
  if (!cur) throw new HttpError(404, '请假记录不存在', 'not_found');
  if (cur.status === 'cancelled') throw new HttpError(400, '已经撤销过了', 'already');
  if (cur.status !== 'pending') {
    throw new HttpError(400, '已经审批的请假不能自己撤销，请联系教练', 'already_reviewed');
  }

  db.prepare("UPDATE leave_requests SET status = 'cancelled' WHERE id = ?").run(cur.id);
  res.json({ ok: true });
});

/** 待审批列表：教练端/队长端用。默认只出 pending，counts 用来做红点。 */
router.get('/pending', requireRole('admin', 'coach'), (req, res) => {
  const r = req as unknown as AuthedRequest;
  const rows = db
    .prepare(SELECT_SQL + " AND l.status = 'pending' ORDER BY l.created_at ASC")
    .all(r.teamId) as LeaveJoined[];
  res.json({ items: rows.map((l) => shape(l, true)) });
});

/** 全部记录：教练查历史用，带状态筛选 */
router.get('/all', requireRole('admin', 'coach'), (req, res) => {
  const r = req as unknown as AuthedRequest;
  const status = String(req.query.status || '');
  let sql = SELECT_SQL;
  const args: (string | number)[] = [r.teamId];
  if (['pending', 'approved', 'rejected', 'cancelled'].includes(status)) {
    sql += ' AND l.status = ?';
    args.push(status);
  }
  sql += ' ORDER BY l.created_at DESC LIMIT 100';
  const rows = db.prepare(sql).all(...args) as LeaveJoined[];
  res.json({ items: rows.map((l) => shape(l, true)) });
});

const reviewSchema = z.object({
  approve: z.boolean(),
  note: z.string().trim().max(200).default('')
});

/**
 * 审批。通过 → 回写 attendance；驳回 → 必须给理由（否则队员不知道为什么被拒，
 * 下一次还是同样的错法，教练要重复解释）。
 */
router.post(
  '/:id/review',
  requireRole('admin', 'coach'),
  asyncHandler(async (req, res) => {
    const r = req as unknown as AuthedRequest;
    const b = parse(reviewSchema, req.body);
    const cur = db
      .prepare('SELECT * FROM leave_requests WHERE team_id = ? AND id = ?')
      .get(r.teamId, req.params.id) as LeaveRow | undefined;
    if (!cur) throw new HttpError(404, '请假记录不存在', 'not_found');
    if (cur.status !== 'pending') throw new HttpError(400, '这条请假已经处理过了', 'already_reviewed');

    if (!b.approve && !b.note) throw new HttpError(400, '驳回请写明原因', 'note_required');

    const t = now();
    db.prepare(
      "UPDATE leave_requests SET status = ?, reviewer_id = ?, review_note = ?, reviewed_at = ? WHERE id = ?"
    ).run(b.approve ? 'approved' : 'rejected', r.user.id, b.note, t, cur.id);

    let written = 0;
    if (b.approve) {
      // 单场：直接写那一场。长期：把区间内所有未取消的训练都标上。
      // 两条路合成一个 SQL，因为长期请假本质就是「批量版的单场请假」。
      const targetSessions = cur.session_id
        ? (db.prepare('SELECT id, status FROM sessions WHERE team_id = ? AND id = ?').all(r.teamId, cur.session_id) as {
            id: string;
            status: string;
          }[])
        : (db
            .prepare(
              `SELECT id, status FROM sessions
               WHERE team_id = ? AND date BETWEEN ? AND ?`
            )
            .all(r.teamId, cur.start_date, cur.end_date) as { id: string; status: string }[]);

      const upsert = db.prepare(
        `INSERT INTO attendance (session_id, player_id, state, updated_at) VALUES (?, ?, 'leave', ?)
         ON CONFLICT(session_id, player_id) DO UPDATE SET state = 'leave', updated_at = excluded.updated_at
         WHERE attendance.state NOT IN ('present','late')`
      );
      for (const s of targetSessions) {
        if (s.status === 'cancelled') continue; // 取消的训练不计考勤，别往里写脏数据
        const info = upsert.run(s.id, cur.player_id, t);
        written += info.changes;
      }
    }

    const row = db.prepare(SELECT_SQL + ' AND l.id = ?').get(r.teamId, cur.id) as LeaveJoined;
    res.json({ item: shape(row, true), attendanceWritten: written });
  })
);

/** 教练手工销假：已批准的请假要取消，走这里（队员自己没有这个口子） */
router.post('/:id/revoke', requireRole('admin', 'coach'), (req, res) => {
  const r = req as unknown as AuthedRequest;
  const cur = db
    .prepare('SELECT * FROM leave_requests WHERE team_id = ? AND id = ?')
    .get(r.teamId, req.params.id) as LeaveRow | undefined;
  if (!cur) throw new HttpError(404, '请假记录不存在', 'not_found');
  if (cur.status !== 'approved') throw new HttpError(400, '只有已批准的请假能销假', 'not_approved');

  db.prepare("UPDATE leave_requests SET status = 'cancelled' WHERE id = ?").run(cur.id);

  // 只删「仍然是 leave」的考勤，教练后来手动改成出勤/迟到的不能被这一下抹掉
  const q = cur.session_id
    ? db.prepare("DELETE FROM attendance WHERE session_id = ? AND player_id = ? AND state = 'leave'")
    : db.prepare(
        `DELETE FROM attendance WHERE player_id = ? AND state = 'leave'
         AND session_id IN (SELECT id FROM sessions WHERE team_id = ? AND date BETWEEN ? AND ?)`
      );
  if (cur.session_id) q.run(cur.session_id, cur.player_id);
  else q.run(cur.player_id, r.teamId, cur.start_date, cur.end_date);

  res.json({ ok: true });
});

/** 我在某段时间内的有效请假（已批准 + 待审批），首页用来标「请假中」 */
router.get('/coverage', (req, res) => {
  const r = req as unknown as AuthedRequest;
  const pid = myPlayerId(r);
  const from = String(req.query.from || dateKey(new Date()));
  const to = String(req.query.to || from);

  const rows = db
    .prepare(
      `SELECT * FROM leave_requests
       WHERE team_id = ? AND player_id = ? AND status IN ('pending','approved')
         AND start_date <= ? AND end_date >= ?
       ORDER BY start_date`
    )
    .all(r.teamId, pid, to, from) as LeaveRow[];

  res.json({
    items: rows.map((l) => ({
      id: l.id,
      sessionId: l.session_id,
      startDate: l.start_date,
      endDate: l.end_date,
      status: l.status,
      kind: l.kind
    }))
  });
});

export default router;
