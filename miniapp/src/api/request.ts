/**
 * 请求层。
 *
 * 后端契约（沿用教练端，一个字节都没改）
 * - Authorization: Bearer <jwt>，JWT 里只有 uid，7 天过期
 * - X-Team-Id: 指定这次请求作用于哪个队。token 不含队 id，
 *   所以这个头是必须的 —— 少传就会落到「加入的第一个队」，
 *   在一个人只有一队时看起来正常，多队时会在错误的地方写数据。
 * - 错误统一 { error, message }，message 是可以直接弹给用户的中文
 *
 * 域名
 * 开发阶段真机预览要改成电脑局域网 IP（手机和电脑得同一个 wifi），
 * 并在微信开发者工具里勾「不校验合法域名」。
 * 上线前必须换成已备案的 HTTPS 域名，否则请求会被小程序直接拦掉。
 */

// 想改地址只改这一行；也可以用 .env 里的 VITE_API_BASE 覆盖。
// 独立子域部署：前端在 player.bscjs.top，请求同域 /api/* 由 Caddy 反代到本地后端，
// 所以这里留空字符串（相对路径），同源零 CORS。
// 本地 dev 时后端在 8787，用 .env 里 VITE_API_BASE=http://localhost:8787 覆盖。
export const API_BASE =
  ((import.meta as unknown as { env?: Record<string, string> }).env?.VITE_API_BASE as string) || '';

const TOKEN_KEY = 'vb_token';
const TEAM_KEY = 'vb_team';
const USER_KEY = 'vb_user';

export function getToken(): string {
  return (uni.getStorageSync(TOKEN_KEY) as string) || '';
}
export function setToken(t: string): void {
  uni.setStorageSync(TOKEN_KEY, t);
}
export function getTeamId(): string {
  return (uni.getStorageSync(TEAM_KEY) as string) || '';
}
export function setTeamId(id: string): void {
  uni.setStorageSync(TEAM_KEY, id);
}
export function getCachedUser(): { id: string; name: string; username: string } | null {
  const raw = uni.getStorageSync(USER_KEY);
  if (!raw) return null;
  try {
    return typeof raw === 'string' ? JSON.parse(raw) : raw;
  } catch {
    return null;
  }
}
export function setCachedUser(u: unknown): void {
  uni.setStorageSync(USER_KEY, JSON.stringify(u));
}
export function clearAuth(): void {
  uni.removeStorageSync(TOKEN_KEY);
  uni.removeStorageSync(TEAM_KEY);
  uni.removeStorageSync(USER_KEY);
}

export interface ApiError extends Error {
  code?: string;
  status?: number;
}

interface ReqOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  data?: unknown;
  /** 401 时是否自动跳登录（登录接口本身要传 false，否则登录失败会被踢去登录页） */
  autoLogin?: boolean;
  /** 是否自动弹 toast。表单校验类接口传 true 自己处理 */
  silent?: boolean;
}

let redirecting = false;

export function request<T>(path: string, opt: ReqOptions = {}): Promise<T> {
  const header: Record<string, string> = { 'Content-Type': 'application/json' };
  const token = getToken();
  if (token) header.Authorization = `Bearer ${token}`;
  const tid = getTeamId();
  if (tid) header['X-Team-Id'] = tid;

  return new Promise<T>((resolve, reject) => {
    uni.request({
      url: API_BASE + path,
      method: opt.method || 'GET',
      data: opt.data as Record<string, unknown> | undefined,
      header,
      timeout: 15000,
      success: (res) => {
        const status = res.statusCode;
        const body = (res.data || {}) as { error?: string; message?: string };

        if (status >= 200 && status < 300) {
          resolve(res.data as T);
          return;
        }

        // 401：token 过期或没登录。清干净再跳，避免带着死 token 反复 401。
        // redirecting 锁是必要的：首页并发 3 个请求同时 401 会连跳 3 次登录页。
        if (status === 401 && opt.autoLogin !== false && !redirecting) {
          redirecting = true;
          clearAuth();
          uni.reLaunch({
            url: '/pages/login/index',
            complete: () => {
              setTimeout(() => {
                redirecting = false;
              }, 800);
            }
          });
        }

        if (!opt.silent) {
          uni.showToast({ title: body.message || '请求失败', icon: 'none', duration: 2200 });
        }
        const err: ApiError = new Error(body.message || `HTTP ${status}`);
        err.code = body.error;
        err.status = status;
        reject(err);
      },
      fail: (e) => {
        if (!opt.silent) {
          uni.showToast({ title: '网络不太行，检查一下连接', icon: 'none', duration: 2200 });
        }
        reject(e);
      }
    });
  });
}
