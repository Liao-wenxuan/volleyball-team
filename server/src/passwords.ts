/**
 * 一次性初始密码生成。
 *
 * 去掉 0/O/1/l/I 这些抄错率高的字符（学生拿手机拍屏幕抄码的场景太多）。
 * 此前 routes/accounts.ts 和 cli/account.ts 各有一份，现在抽成共享工具。
 */
import crypto from 'node:crypto';

const CHARS = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function genPassword(len = 10): string {
  const buf = crypto.randomBytes(len);
  let out = '';
  for (let i = 0; i < len; i++) out += CHARS[buf[i] % CHARS.length];
  return out;
}

/**
 * 球员账号的初始密码：队服号码。
 *
 * 账号是姓名、密码是号码 —— 教练在场上直接喊「廖文轩，5 号，密码 5」，
 * 不用对着屏幕抄随机码，队员也不会转头就忘。
 *
 * 号码没填（库里默认 0）时返回 null，调用方退回随机密码。
 * 只用在球员账号上；教练、管理员仍然是随机密码。
 */
export function playerPassword(number?: number | null): string | null {
  const num = Number(number);
  if (!Number.isFinite(num) || num <= 0) return null;
  return String(num);
}
