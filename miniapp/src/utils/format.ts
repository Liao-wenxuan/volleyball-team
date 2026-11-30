/**
 * 时间与文本格式化。
 * 全部手写，不引 dayjs —— 小程序对包体积敏感，一个日期库 2KB 换来的只是语法糖。
 */

const WEEK = ['日', '一', '二', '三', '四', '五', '六'];

/** '2026-11-28' → '11/28' */
export function shortDate(key: string): string {
  if (!key || key.length < 10) return key || '';
  return `${Number(key.slice(5, 7))}/${Number(key.slice(8, 10))}`;
}

/** '2026-11-28' → '11月28日 周五' */
export function fmtDate(key: string): string {
  if (!key || key.length < 10) return key || '';
  const d = new Date(`${key}T00:00:00`);
  if (isNaN(d.getTime())) return key;
  return `${d.getMonth() + 1}月${d.getDate()}日 周${WEEK[d.getDay()]}`;
}

/** 时间戳 → '刚刚 / 12 分钟前 / 昨天 / 11/20' */
export function fromNow(ts: number): string {
  const diff = Date.now() - ts;
  if (diff < 0) return '刚刚';
  const min = Math.floor(diff / 60000);
  if (min < 1) return '刚刚';
  if (min < 60) return `${min} 分钟前`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h} 小时前`;
  const d = Math.floor(h / 24);
  if (d === 1) return '昨天';
  if (d < 7) return `${d} 天前`;
  const dt = new Date(ts);
  return `${dt.getMonth() + 1}/${dt.getDate()}`;
}

/** 0-6（周日=0）→ '周一' */
export function weekdayOf(d: Date): string {
  return '周' + WEEK[d.getDay()];
}

/** 今天 YYYY-MM-DD */
export function todayKey(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** n 天后 YYYY-MM-DD */
export function plusDays(n: number): string {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
