/**
 * 数据库层：连接 + 建表 + 通用工具
 *
 * 设计原则
 * 1. 每张业务表都带 team_id，所有查询强制按 team 作用域过滤（多租户隔离靠 SQL 保证，不靠应用层记得写）。
 * 2. 技能存 6 个 REAL 列而不是 JSON —— 要能直接写 AVG(spike) 这种统计，也能加索引。
 *    JSON 只留给「结构灵活、不需要聚合」的字段（队形坐标、训练模板）。
 * 3. 出勤用 (session_id, player_id) 复合主键，天然去重，改状态就是 UPSERT。
 */
import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const DB_PATH = process.env.DB_PATH || path.join(__dirname, '..', 'data', 'app.db');
fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });

export const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id             TEXT PRIMARY KEY,
  username       TEXT,
  email          TEXT NOT NULL UNIQUE,
  password_hash  TEXT NOT NULL,
  name           TEXT NOT NULL,
  must_change_pw INTEGER NOT NULL DEFAULT 0,
  status         TEXT NOT NULL DEFAULT 'active',
  created_by     TEXT,
  created_at     INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS teams (
  id         TEXT PRIMARY KEY,
  name       TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

-- 一个用户可以属于多个队，角色决定他落到哪个端：
-- admin 管理（只有队主）/ coach 教练（平板全读写）/ player 队员（手机只读）
CREATE TABLE IF NOT EXISTS team_members (
  user_id  TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  team_id  TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  role     TEXT NOT NULL CHECK (role IN ('admin','coach','player')),
  joined_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, team_id)
);

-- 每队一份：训练模板 + 界面主题
CREATE TABLE IF NOT EXISTS team_settings (
  team_id    TEXT PRIMARY KEY REFERENCES teams(id) ON DELETE CASCADE,
  template   TEXT NOT NULL DEFAULT '[]',
  theme      TEXT NOT NULL DEFAULT 'court',
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS players (
  id         TEXT PRIMARY KEY,
  team_id    TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  user_id    TEXT REFERENCES users(id) ON DELETE SET NULL, -- 绑定的登录账号（队员端靠它知道「我是谁」）
  name       TEXT NOT NULL,
  number     INTEGER NOT NULL DEFAULT 0,
  position   TEXT NOT NULL DEFAULT '主攻',
  grade      TEXT NOT NULL DEFAULT '大一',
  height     INTEGER NOT NULL DEFAULT 0,
  gender     TEXT NOT NULL DEFAULT '',   -- ''/男/女；号码查重只在同性别内做，所以必须跟着同步
  serve      REAL NOT NULL DEFAULT 5,
  receive    REAL NOT NULL DEFAULT 5,
  set_       REAL NOT NULL DEFAULT 5,
  spike      REAL NOT NULL DEFAULT 5,
  block      REAL NOT NULL DEFAULT 5,
  defense    REAL NOT NULL DEFAULT 5,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_players_team ON players(team_id);

CREATE TABLE IF NOT EXISTS sessions (
  id            TEXT PRIMARY KEY,
  team_id       TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  date          TEXT NOT NULL,              -- YYYY-MM-DD
  start         TEXT NOT NULL,
  end_time      TEXT NOT NULL,
  venue         TEXT NOT NULL DEFAULT '',
  template_id   TEXT,
  status        TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled','cancelled')),
  cancel_reason TEXT NOT NULL DEFAULT '',
  created_at    INTEGER NOT NULL,
  UNIQUE (team_id, date, template_id)
);
CREATE INDEX IF NOT EXISTS idx_sessions_team_date ON sessions(team_id, date);

CREATE TABLE IF NOT EXISTS attendance (
  session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  player_id  TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  state      TEXT NOT NULL CHECK (state IN ('present','late','leave','absent')),
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (session_id, player_id)
);

CREATE TABLE IF NOT EXISTS skill_logs (
  id        TEXT PRIMARY KEY,
  team_id   TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  skill     TEXT NOT NULL,
  before    REAL NOT NULL,
  after     REAL NOT NULL,
  delta     REAL NOT NULL,
  source    TEXT NOT NULL DEFAULT 'manual',
  date      TEXT NOT NULL,
  at        INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_logs_team ON skill_logs(team_id, date);

CREATE TABLE IF NOT EXISTS formations (
  team_id    TEXT PRIMARY KEY REFERENCES teams(id) ON DELETE CASCADE,
  preset     TEXT NOT NULL DEFAULT 'base',
  pos        TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

-- 阵型库：用户自己存命名阵型，每队最多 30 套（和当前站位 formations 分开）
CREATE TABLE IF NOT EXISTS formation_saves (
  team_id TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  id      TEXT NOT NULL,
  name    TEXT NOT NULL,
  pos     TEXT NOT NULL,
  at      INTEGER NOT NULL,
  PRIMARY KEY (team_id, id)
);

-- 邀请码：管理员生成，新队员凭码入队。撤销用 revoked 标记，保留记录可追溯
CREATE TABLE IF NOT EXISTS invites (
  code       TEXT PRIMARY KEY,
  team_id    TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  revoked    INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_invites_team ON invites(team_id);
`);

export const SKILL_KEYS = ['serve', 'receive', 'set', 'spike', 'block', 'defense'] as const;
export type SkillKey = (typeof SKILL_KEYS)[number];

/* ══════════════════════════════════════════════════════════════════
 * 迁移：v2 账号体系（三端角色 + 用户名登录）
 *
 * 为什么不用「重建 users 表」的标准姿势：
 *   users 被 team_members / invites 外键引用，foreign_keys=ON 时 DROP TABLE
 *   会走 ON DELETE CASCADE 把成员关系一起删干净 —— 那是数据丢失，不是迁移。
 *   所以 users 只 ADD COLUMN（不能加 NOT NULL 且无默认值的列，这里都有默认值）。
 *
 * team_members 的 CHECK 约束绕不过去，必须重建；但它没有被任何表引用，
 *   先建新表 → 搬数据顺便映射角色 → drop 旧表 → 改名，全程安全。
 *
 * 幂等：靠 username 列 / team_members 的 DDL 文本判断是否已经迁过。
 * ══════════════════════════════════════════════════════════════════ */
export const ROLES = ['admin', 'coach', 'player'] as const;
export type Role = (typeof ROLES)[number];

function columnNames(table: string): string[] {
  return (db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map((c) => c.name);
}

function migrateAccountV2() {
  // 1. users 补列 + 回填 username
  if (!columnNames('users').includes('username')) {
    db.exec(`
      ALTER TABLE users ADD COLUMN username TEXT;
      ALTER TABLE users ADD COLUMN must_change_pw INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE users ADD COLUMN status TEXT NOT NULL DEFAULT 'active';
      ALTER TABLE users ADD COLUMN created_by TEXT;
    `);

    // 老账号没有用户名：取邮箱 @ 前面那段，重名加数字后缀
    const rows = db
      .prepare('SELECT id, email FROM users ORDER BY created_at')
      .all() as { id: string; email: string }[];
    const used = new Set<string>();
    const upd = db.prepare('UPDATE users SET username = ? WHERE id = ?');
    for (const r of rows) {
      const base = String(r.email).split('@')[0].toLowerCase().replace(/[^a-z0-9_]/g, '') || 'user';
      let u = base;
      let n = 2;
      while (used.has(u)) u = base + n++;
      used.add(u);
      upd.run(u, r.id);
    }
    db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_users_username ON users(username)');
    console.log(`[db] 账号体系迁移：${rows.length} 个老账号已分配用户名`);
  }

  // 2. team_members 换 CHECK + 角色值映射
  const ddl =
    (db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='team_members'").get() as
      | { sql: string }
      | undefined)?.sql || '';
  if (ddl.includes("'owner'")) {
    db.exec(`
      CREATE TABLE team_members_new (
        user_id   TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        team_id   TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
        role      TEXT NOT NULL CHECK (role IN ('admin','coach','player')),
        joined_at INTEGER NOT NULL,
        PRIMARY KEY (user_id, team_id)
      );
      INSERT INTO team_members_new (user_id, team_id, role, joined_at)
        SELECT user_id, team_id,
               CASE role WHEN 'owner' THEN 'admin' WHEN 'editor' THEN 'coach' ELSE 'player' END,
               joined_at
          FROM team_members;
      DROP TABLE team_members;
      ALTER TABLE team_members_new RENAME TO team_members;
    `);
    console.log('[db] 角色迁移完成：owner→admin / editor→coach / viewer→player');
  }

  // 3. players 补 gender（前端 10-31 加的字段，服务端一直漏了，云端模式性别会被丢掉）
  if (!columnNames('players').includes('gender')) {
    db.exec("ALTER TABLE players ADD COLUMN gender TEXT NOT NULL DEFAULT ''");
  }

  // 4. players 绑定登录账号
  if (!columnNames('players').includes('user_id')) {
    db.exec('ALTER TABLE players ADD COLUMN user_id TEXT REFERENCES users(id) ON DELETE SET NULL');
  }

  // 4. 索引统一在最后建：老库走到这里时列才刚补齐（放建表语句里会因缺列直接炸）
  db.exec(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_users_username ON users(username);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_players_user ON players(user_id) WHERE user_id IS NOT NULL;
  `);
}

migrateAccountV2();

/**
 * 迁移：管理端（多球队运营）
 *
 * teams 加 status 列（'active' | 'disabled'）。为什么只 ADD COLUMN 不重建：
 * teams 被 team_members / players / sessions / team_settings / formations /
 * formation_saves / invites / skill_logs 八处外键引用，foreign_keys=ON 时
 * DROP TABLE 会级联清空全库 —— 那是数据丢失，不是迁移（同 users 的教训）。
 * 停用语义在 auth.ts 执行：requireAuth 解析出 membership 后查这里的状态。
 */
function migrateAdminV2() {
  if (!columnNames('teams').includes('status')) {
    db.exec("ALTER TABLE teams ADD COLUMN status TEXT NOT NULL DEFAULT 'active'");
    console.log('[db] 管理端迁移：teams 已补 status 列');
  }
}

migrateAdminV2();

/**
 * r30：队员点评 + AI 配置上云。
 * - players.note：队员点评（扫码导入那条链之前只写本机，换设备就没了）
 * - team_settings.ai：AI 助手配置（base/model/key，之前也是只存本机，换设备要重填 Key）
 * 两个都只 ADD COLUMN，老库幂等。
 */
function migrateNotesV2() {
  if (!columnNames('players').includes('note')) {
    db.exec("ALTER TABLE players ADD COLUMN note TEXT NOT NULL DEFAULT ''");
    console.log('[db] r30 迁移：players 已补 note 列');
  }
  if (!columnNames('team_settings').includes('ai')) {
    db.exec("ALTER TABLE team_settings ADD COLUMN ai TEXT NOT NULL DEFAULT ''");
    console.log('[db] r30 迁移：team_settings 已补 ai 列');
  }
}

migrateNotesV2();

/**
 * r33：阵型板标题跟阵型库统一。
 * formations（当前站位表）补 name 列，记「当前套用的是阵型库里哪一套」；
 * 纯显示用途，手动拖动时前端会清空。只 ADD COLUMN，老库幂等。
 */
function migrateFormationName() {
  if (!columnNames('formations').includes('name')) {
    db.exec("ALTER TABLE formations ADD COLUMN name TEXT NOT NULL DEFAULT ''");
    console.log('[db] r33 迁移：formations 已补 name 列');
  }
}

migrateFormationName();

/**
 * r40：队员端小程序配套（通知 / 请假审批 / 多人评价 / 队长 / 微信登录）。
 *
 * 为什么单独一批而不是塞进上面的大 DDL：
 * 这几张表全部是「队员端要什么就补什么」，跟教练端的历史结构无关；
 * 集中在一个函数里，回滚时只要注释掉一行 migratePlayerAppV1() 就干净了。
 *
 * 设计取舍
 * 1. 通知独立建表，不拿 sessions 冒充。训练通知可以挂 session_id，
 *    但比赛、队内会议、缴费没有 session 可挂 —— 用 sessions 硬塞会给它长出一堆 NULL 列。
 * 2. 请假单独一张 leave_requests，不直接写 attendance.state='leave'。
 *    原因是「申请」和「结果」是两个事实：没审批之前 attendance 不能动，
 *    否则教练看到的是「已请假」，而实际还在 pending —— 属于数据说谎。
 *    审批通过才回写 attendance，驳回则什么都不写。
 * 3. 评价用一张 evaluations 存多条，不动 players.note。
 *    note 是教练一个人覆盖写的单值字段，多人评价塞不进去（会互相覆盖）。
 *    note 保留，作为「教练总评」继续用，evaluations 是逐条流水。
 */
function migratePlayerAppV1() {
  // 队长标记：Role 只有 admin/coach/player 三种，队长的本质是「队员 + 额外权限」，
  // 所以用 players 上的一个标记位，而不是往 team_members.role 的 CHECK 约束里加值
  // （SQLite 改 CHECK 要重建表，风险远大于收益）。
  if (!columnNames('players').includes('is_captain')) {
    db.exec('ALTER TABLE players ADD COLUMN is_captain INTEGER NOT NULL DEFAULT 0');
    console.log('[db] r40 迁移：players 已补 is_captain 列');
  }

  // 微信 openid：小程序 wx.login 换回来的身份。允许 NULL（老账号、教练账号都没有），
  // 所以不能加 NOT NULL；UNIQUE 索引在 SQLite 里对多个 NULL 不冲突。
  if (!columnNames('users').includes('wx_openid')) {
    db.exec('ALTER TABLE users ADD COLUMN wx_openid TEXT');
    db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_users_wx ON users(wx_openid) WHERE wx_openid IS NOT NULL');
    console.log('[db] r40 迁移：users 已补 wx_openid 列');
  }

  db.exec(`
CREATE TABLE IF NOT EXISTS announcements (
  id         TEXT PRIMARY KEY,
  team_id    TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  type       TEXT NOT NULL CHECK (type IN ('training','match','meeting','fee','gear','urgent','other')),
  title      TEXT NOT NULL,
  body       TEXT NOT NULL DEFAULT '',
  session_id TEXT REFERENCES sessions(id) ON DELETE SET NULL,
  pinned     INTEGER NOT NULL DEFAULT 0,
  author_id  TEXT NOT NULL REFERENCES users(id),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ann_team ON announcements(team_id, pinned DESC, created_at DESC);

-- 已读表跟通知分开：通知是广播（一条记录全员可见），已读是一对多的事实。
-- 把 read 塞进 announcements 会导致每条通知要复制 N 份，教练改一次标题就得改 N 行。
CREATE TABLE IF NOT EXISTS announcement_reads (
  announcement_id TEXT NOT NULL REFERENCES announcements(id) ON DELETE CASCADE,
  user_id         TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  read_at         INTEGER NOT NULL,
  PRIMARY KEY (announcement_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_reads_user ON announcement_reads(user_id);

-- 请假申请。session_id 为空 = 长期请假（伤病期、外出实习），
-- 非空 = 针对某一场训练的单场请假；两种共用一张表、同一套审批流，
-- 免得「单场请假的审批记录找不到」和「长期请假的场次对不上」两套代码。
CREATE TABLE IF NOT EXISTS leave_requests (
  id          TEXT PRIMARY KEY,
  team_id     TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  player_id   TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  session_id  TEXT REFERENCES sessions(id) ON DELETE CASCADE,
  kind        TEXT NOT NULL CHECK (kind IN ('sick','personal','official','other')),
  reason      TEXT NOT NULL,
  start_date  TEXT NOT NULL,
  end_date    TEXT NOT NULL,
  status      TEXT NOT NULL DEFAULT 'pending'
              CHECK (status IN ('pending','approved','rejected','cancelled')),
  reviewer_id TEXT REFERENCES users(id),
  review_note TEXT NOT NULL DEFAULT '',
  created_at  INTEGER NOT NULL,
  reviewed_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_leave_team ON leave_requests(team_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_leave_player ON leave_requests(team_id, player_id, start_date DESC);

-- 多人评价：一条记录 = 一个人对一个人的一次评价。
-- 可见性由接口硬编码成「被评人本人 + coach/admin」，不建 visible 字段 ——
-- 留一个可配字段，迟早会有人在 UI 上点出「全队可见」然后把队内关系点炸。
CREATE TABLE IF NOT EXISTS evaluations (
  id          TEXT PRIMARY KEY,
  team_id     TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  player_id   TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  author_id   TEXT NOT NULL REFERENCES users(id),
  author_role TEXT NOT NULL CHECK (author_role IN ('coach','captain','player')),
  content     TEXT NOT NULL,
  period      TEXT NOT NULL DEFAULT '',
  created_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_eval_player ON evaluations(team_id, player_id, created_at DESC);
`);

  // 通知类型给前端用的固定字典，跟 CHECK 约束必须同步改
  console.log('[db] r40 迁移：announcements / leave_requests / evaluations 已就绪');
}

migratePlayerAppV1();

/** 通知类型 → 中文（接口返回给小程序直接用，避免前端再维护一份字典） */
export const ANNOUNCEMENT_TYPES = {
  training: '训练',
  match: '比赛',
  meeting: '队内会议',
  fee: '缴费',
  gear: '器材',
  urgent: '临时变更',
  other: '其他'
} as const;
export type AnnouncementType = keyof typeof ANNOUNCEMENT_TYPES;

/** 请假类型 → 中文 */
export const LEAVE_KINDS = {
  sick: '病假',
  personal: '事假',
  official: '公假',
  other: '其他'
} as const;
export type LeaveKind = keyof typeof LEAVE_KINDS;

/** 跟前端一致的短 id：p_xxx / s_xxx / l_xxx */
export function newId(prefix: string): string {
  return prefix + '_' + crypto.randomUUID().replace(/-/g, '').slice(0, 12);
}

export function now(): number {
  return Date.now();
}

/** 日期 YYYY-MM-DD（用本地时间，不用 UTC，避免跨时区错一天） */
export function dateKey(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function parseKey(k: string): Date {
  const [y, m, d] = k.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function addDays(d: Date, n: number): Date {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
}

/** 传进来的任意日期 → 那一周的周一 */
export function mondayOf(d: Date): Date {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  x.setDate(x.getDate() - ((x.getDay() + 6) % 7));
  return x;
}
