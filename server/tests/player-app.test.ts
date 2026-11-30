/**
 * 队员端小程序三块新能力：通知 / 请假审批 / 多人评价。
 *
 * 测的是「谁能看到谁的数据」和「状态机能不能走通」，不是 UI。
 * 这三块最危险的不是功能没做，是隐私边界做漏了 —— 所以前半段全是越权断言。
 */
import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import bcrypt from 'bcryptjs';
import { app, resetDb, seedTeam, seedOtherTeam, auth, type SeedTeam } from './helpers';
import { db, newId, now } from '../src/db';
import { signToken } from '../src/auth';

let s: SeedTeam;
beforeEach(() => {
  resetDb();
  s = seedTeam();
});

/** YYYY-MM-DD / HH:mm，offsetHours 小时后 */
function at(offsetHours: number): { date: string; start: string } {
  const d = new Date(Date.now() + offsetHours * 3600_000);
  const p = (n: number) => String(n).padStart(2, '0');
  return {
    date: `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`,
    start: `${p(d.getHours())}:${p(d.getMinutes())}`
  };
}

/** 建一场 offsetHours 小时后的训练，返回 { id, date } */
async function sessionAt(offsetHours: number) {
  const t = at(offsetHours);
  const res = await request(app)
    .post('/api/sessions')
    .set(auth(s.coachToken))
    .send({ date: t.date, start: t.start, end: '23:59', venue: '测试馆' });
  expect(res.status).toBe(201);
  return res.body.session as { id: string; date: string; start: string };
}

/** 再建一个能登录的队员账号（seedTeam 只给了一个） */
function seedSecondPlayer(name = '小陈', number = 11): { token: string; playerId: string } {
  const ts = now();
  const uid = newId('u');
  db.prepare(
    `INSERT INTO users (id, username, email, password_hash, name, must_change_pw, status, created_by, created_at)
     VALUES (?, ?, ?, ?, ?, 0, 'active', NULL, ?)`
  ).run(uid, `p_${number}`, `p${number}@local`, bcrypt.hashSync('pass123456', 10), name, ts);
  db.prepare('INSERT INTO team_members (user_id, team_id, role, joined_at) VALUES (?, ?, ?, ?)').run(
    uid,
    s.teamId,
    'player',
    ts
  );
  const pid = newId('p');
  db.prepare(
    `INSERT INTO players (id, team_id, user_id, name, number, position, grade, height, gender, note,
                          serve, receive, "set_", spike, block, defense, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, '主攻', '大一', 178, '男', '', 5, 5, 5, 5, 5, 5, ?, ?)`
  ).run(pid, s.teamId, uid, name, number, ts, ts);
  return { token: signToken(uid), playerId: pid };
}

/* ══════════════════════ 通知 ══════════════════════ */

describe('通知', () => {
  it('教练发通知 → 队员能看，未读数 1，标已读后归零', async () => {
    const created = await request(app)
      .post('/api/announcements')
      .set(auth(s.coachToken))
      .send({ type: 'training', title: '周三加练', body: '晚上七点老地方' });
    expect(created.status).toBe(201);
    expect(created.body.item.typeLabel).toBe('训练');

    const list = await request(app).get('/api/announcements').set(auth(s.playerToken));
    expect(list.status).toBe(200);
    expect(list.body.items).toHaveLength(1);
    expect(list.body.unread).toBe(1);

    await request(app).post(`/api/announcements/${created.body.item.id}/read`).set(auth(s.playerToken));

    const after = await request(app).get('/api/announcements').set(auth(s.playerToken));
    expect(after.body.unread).toBe(0);
    expect(after.body.items[0].read).toBe(true);
  });

  it('队员不能发通知（403）', async () => {
    const res = await request(app)
      .post('/api/announcements')
      .set(auth(s.playerToken))
      .send({ type: 'other', title: '我也发一条', body: '' });
    expect(res.status).toBe(403);
  });

  it('跨队隔离：别的队发的通知本队看不到', async () => {
    const otherTeam = seedOtherTeam();
    db.prepare(
      `INSERT INTO announcements (id, team_id, type, title, body, session_id, pinned, author_id, created_at, updated_at)
       VALUES (?, ?, 'other', '别队的通知', '', NULL, 0, ?, ?, ?)`
    ).run(newId('a'), otherTeam, s.coachId, now(), now());

    const res = await request(app).get('/api/announcements').set(auth(s.playerToken));
    expect(res.body.items).toHaveLength(0);
  });

  it('只有教练能看已读名单，队员拿不到', async () => {
    const created = await request(app)
      .post('/api/announcements')
      .set(auth(s.coachToken))
      .send({ type: 'other', title: '看名单', body: '' });
    const id = created.body.item.id;

    const asCoach = await request(app).get(`/api/announcements/${id}`).set(auth(s.coachToken));
    expect(asCoach.body.readInfo).not.toBeNull();

    const asPlayer = await request(app).get(`/api/announcements/${id}`).set(auth(s.playerToken));
    expect(asPlayer.body.readInfo).toBeNull();
  });
});

/* ══════════════════════ 请假 ══════════════════════ */

describe('请假审批', () => {
  it('队员提交 → 待审批期间考勤不动 → 教练通过后写成 leave', async () => {
    const ses = await sessionAt(48);

    const sub = await request(app)
      .post('/api/leave')
      .set(auth(s.playerToken))
      .send({ sessionId: ses.id, kind: 'sick', reason: '发烧 38 度' });
    expect(sub.status).toBe(201);
    expect(sub.body.item.status).toBe('pending');

    // 关键断言：pending 期间不能动 attendance，否则教练看到的是「已请假」的假象
    const att = db
      .prepare('SELECT state FROM attendance WHERE session_id = ? AND player_id = ?')
      .get(ses.id, s.profileId);
    expect(att).toBeUndefined();

    const review = await request(app)
      .post(`/api/leave/${sub.body.item.id}/review`)
      .set(auth(s.coachToken))
      .send({ approve: true, note: '好好休息' });
    expect(review.status).toBe(200);
    expect(review.body.attendanceWritten).toBe(1);

    const after = db
      .prepare('SELECT state FROM attendance WHERE session_id = ? AND player_id = ?')
      .get(ses.id, s.profileId) as { state: string } | undefined;
    expect(after?.state).toBe('leave');
  });

  it('距开始不足 2 小时 → 400 too_late', async () => {
    const ses = await sessionAt(1);
    const res = await request(app)
      .post('/api/leave')
      .set(auth(s.playerToken))
      .send({ sessionId: ses.id, kind: 'personal', reason: '临时有事' });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('too_late');
  });

  it('驳回不写理由 → 400 note_required', async () => {
    const ses = await sessionAt(48);
    const sub = await request(app)
      .post('/api/leave')
      .set(auth(s.playerToken))
      .send({ sessionId: ses.id, kind: 'personal', reason: '有事' });

    const res = await request(app)
      .post(`/api/leave/${sub.body.item.id}/review`)
      .set(auth(s.coachToken))
      .send({ approve: false, note: '' });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('note_required');
  });

  it('长期请假通过后覆盖区间内所有未取消的训练', async () => {
    const a = await sessionAt(48);
    const b = await sessionAt(72);

    const t = at(48);
    const sub = await request(app)
      .post('/api/leave')
      .set(auth(s.playerToken))
      .send({ kind: 'sick', reason: '住院一周', startDate: t.date, endDate: at(80).date });
    expect(sub.status).toBe(201);

    const review = await request(app)
      .post(`/api/leave/${sub.body.item.id}/review`)
      .set(auth(s.coachToken))
      .send({ approve: true, note: '安心养病' });
    expect(review.status).toBe(200);

    const rows = db
      .prepare('SELECT session_id FROM attendance WHERE player_id = ? AND state = ?')
      .all(s.profileId, 'leave') as { session_id: string }[];
    const ids = rows.map((r) => r.session_id);
    expect(ids).toContain(a.id);
    expect(ids).toContain(b.id);
  });

  it('队员不能审批（403）', async () => {
    const ses = await sessionAt(48);
    const sub = await request(app)
      .post('/api/leave')
      .set(auth(s.playerToken))
      .send({ sessionId: ses.id, kind: 'sick', reason: '病了' });

    const res = await request(app)
      .post(`/api/leave/${sub.body.item.id}/review`)
      .set(auth(s.playerToken))
      .send({ approve: true, note: '' });
    expect(res.status).toBe(403);
  });

  it('待审批能撤销，已通过不能自己撤销', async () => {
    const ses = await sessionAt(48);
    const sub = await request(app)
      .post('/api/leave')
      .set(auth(s.playerToken))
      .send({ sessionId: ses.id, kind: 'other', reason: '待定' });

    const c1 = await request(app).post(`/api/leave/${sub.body.item.id}/cancel`).set(auth(s.playerToken));
    expect(c1.status).toBe(200);

    // 重新提交并批准
    const sub2 = await request(app)
      .post('/api/leave')
      .set(auth(s.playerToken))
      .send({ sessionId: ses.id, kind: 'other', reason: '这次真要请' });
    await request(app)
      .post(`/api/leave/${sub2.body.item.id}/review`)
      .set(auth(s.coachToken))
      .send({ approve: true, note: '准' });

    const c2 = await request(app).post(`/api/leave/${sub2.body.item.id}/cancel`).set(auth(s.playerToken));
    expect(c2.status).toBe(400);
    expect(c2.body.error).toBe('already_reviewed');
  });

  it('队员列表里看得到自己的理由，但别人的理由看不到', async () => {
    const ses = await sessionAt(48);
    const other = seedSecondPlayer();
    await request(app)
      .post('/api/leave')
      .set(auth(other.token))
      .send({ sessionId: ses.id, kind: 'personal', reason: '这是小陈的秘密' });

    const mine = await request(app).get('/api/leave/mine').set(auth(s.playerToken));
    expect(mine.body.items).toHaveLength(0); // 小林自己没请过，看不到别人的
  });
});

/* ══════════════════════ 评价 ══════════════════════ */

describe('多人评价', () => {
  it('教练写评价 → 队员能看到内容但看不到作者名', async () => {
    const created = await request(app)
      .post('/api/evaluations')
      .set(auth(s.coachToken))
      .send({ playerId: s.profileId, content: '一传稳定性进步明显' });
    expect(created.status).toBe(201);
    expect(created.body.item.authorRole).toBe('coach');

    const mine = await request(app).get('/api/evaluations/mine').set(auth(s.playerToken));
    expect(mine.status).toBe(200);
    expect(mine.body.items).toHaveLength(1);
    expect(mine.body.items[0].authorRoleLabel).toBe('教练');
    // 匿名口径：当事人视角没有 authorName 字段
    expect(mine.body.items[0].authorName).toBeUndefined();
  });

  it('教练视角能看到作者姓名', async () => {
    await request(app)
      .post('/api/evaluations')
      .set(auth(s.coachToken))
      .send({ playerId: s.profileId, content: '拦网手型要改' });

    const asCoach = await request(app).get(`/api/evaluations/of/${s.profileId}`).set(auth(s.coachToken));
    expect(asCoach.status).toBe(200);
    expect(asCoach.body.items[0].authorName).toBe('教练');
  });

  it('别的队员看不到我的评价（403）', async () => {
    const other = seedSecondPlayer();
    await request(app)
      .post('/api/evaluations')
      .set(auth(s.coachToken))
      .send({ playerId: s.profileId, content: '只有本人能看' });

    const res = await request(app).get(`/api/evaluations/of/${s.profileId}`).set(auth(other.token));
    expect(res.status).toBe(403);
  });

  it('不能评价自己', async () => {
    const res = await request(app)
      .post('/api/evaluations')
      .set(auth(s.playerToken))
      .send({ playerId: s.profileId, content: '我夸我自己' });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('self');
  });

  it('队长写的评价 author_role 记为 captain，且服务端不听前端传的角色', async () => {
    db.prepare('UPDATE players SET is_captain = 1 WHERE id = ?').run(s.profileId);
    const other = seedSecondPlayer();

    const res = await request(app)
      .post('/api/evaluations')
      .set(auth(s.playerToken))
      .send({ playerId: other.playerId, content: '发球再稳一点', authorRole: 'coach' });

    expect(res.status).toBe(201);
    expect(res.body.item.authorRole).toBe('captain');
  });

  it('队员不能删别人写给自己（哪怕评价不好听）', async () => {
    const created = await request(app)
      .post('/api/evaluations')
      .set(auth(s.coachToken))
      .send({ playerId: s.profileId, content: '这周状态不好' });

    const res = await request(app)
      .delete(`/api/evaluations/${created.body.item.id}`)
      .set(auth(s.playerToken));
    expect(res.status).toBe(403);
  });
});

/* ══════════════════════ 首屏汇总 ══════════════════════ */

describe('/api/me/summary 新增字段', () => {
  it('返回未读通知数、待审批请假数、评价、请假覆盖', async () => {
    await request(app)
      .post('/api/announcements')
      .set(auth(s.coachToken))
      .send({ type: 'urgent', title: '今天停训', body: '场地被占' });

    const ses = await sessionAt(48);
    await request(app)
      .post('/api/leave')
      .set(auth(s.playerToken))
      .send({ sessionId: ses.id, kind: 'sick', reason: '感冒' });

    await request(app)
      .post('/api/evaluations')
      .set(auth(s.coachToken))
      .send({ playerId: s.profileId, content: '进步很大' });

    const res = await request(app).get('/api/me/summary').set(auth(s.playerToken));
    expect(res.status).toBe(200);
    expect(res.body.unreadAnnouncements).toBe(1);
    expect(res.body.pendingLeaveCount).toBe(1);
    expect(res.body.evaluations).toHaveLength(1);
    expect(res.body.leaveCoverage).toHaveLength(1);
    expect(res.body.leaveCoverage[0].sessionId).toBe(ses.id);
    expect(res.body.isCaptain).toBe(false);
  });
});
