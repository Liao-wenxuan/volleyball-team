/**
 * 登录态 + 首屏数据。
 *
 * 为什么用一个模块级 ref 而不是 Pinia：
 * 状态只有「我是谁、哪个队、首屏汇总」三样，加起来不到 10 个字段。
 * 引一个状态库要配插件、要在 main.ts 注册、要写 store 样板，
 * 换来的能力（devtools 时间旅行、模块拆分）这个规模用不上。
 */
import { ref } from 'vue';
import {
  getToken,
  setToken,
  setTeamId,
  getCachedUser,
  setCachedUser,
  clearAuth
} from '../api/request';
import { meSummary, type MeSummary, type LoginResp } from '../api';

export const logged = ref(false);
export const userName = ref('');
export const teamName = ref('');
export const role = ref('');
export const summary = ref<MeSummary | null>(null);
export const summaryLoading = ref(false);

export function restoreSession(): void {
  if (getToken()) {
    logged.value = true;
    const u = getCachedUser();
    if (u) userName.value = u.name;
  }
}

export function applyLogin(resp: LoginResp): void {
  setToken(resp.token);
  setTeamId(resp.team.id);
  setCachedUser(resp.user);
  logged.value = true;
  userName.value = resp.user.name;
  teamName.value = resp.team.name;
  role.value = resp.role;
}

export function logout(): void {
  clearAuth();
  logged.value = false;
  summary.value = null;
  userName.value = '';
  teamName.value = '';
  uni.reLaunch({ url: '/pages/login/index' });
}

/**
 * 拉首屏汇总。
 * 每次进页面都拉（不走缓存）：通知未读数、请假状态会变，
 * 用缓存会出现「红点点了还在」「请假批了但页面没变」。
 * 上一次还没回来时直接返回，避免 onShow + 下拉刷新撞在一起发两个请求。
 */
export async function loadSummary(): Promise<MeSummary | null> {
  if (summaryLoading.value) return summary.value;
  summaryLoading.value = true;
  try {
    const s = await meSummary();
    summary.value = s;
    teamName.value = s.team;
    return s;
  } catch {
    // 401 由 request.ts 统一跳登录；其它错误保留上一次的数据，
    // 总比把整页清空变成白屏好
    return summary.value;
  } finally {
    summaryLoading.value = false;
  }
}

/** 未登录直接踢到登录页。tab 页 onShow 里调用。 */
export function requireLogin(): boolean {
  if (logged.value && getToken()) return true;
  // 不能在 onShow 里同步 reLaunch：那一刻页面正在初始化，uni 会立刻拆实例，
  // 生命周期接着往下走就读到 undefined 的 $page，控制台每次冷启动刷三条红字。
  // 挪到下一个宏任务，等这次 onShow 走完再跳。
  setTimeout(() => uni.reLaunch({ url: '/pages/login/index' }), 0);
  return false;
}
