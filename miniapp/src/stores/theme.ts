/**
 * 主题状态。
 *
 * 存三态：light / dark / 跟随系统。用户手动切过就锁定用户选择，
 * 没切过就跟着系统走 —— 「不设置」和「设为浅色」是两种意图，不能合并。
 */
import { ref } from 'vue';

export type ThemeMode = 'light' | 'dark';

const KEY = 'vb_theme';

export const theme = ref<ThemeMode>('light');
/** 用户是否手动选过（选过就不再跟系统） */
export const themeLocked = ref(false);

export function initTheme(): void {
  const saved = uni.getStorageSync(KEY) as string;
  if (saved === 'light' || saved === 'dark') {
    theme.value = saved;
    themeLocked.value = true;
  } else {
    theme.value = systemTheme();
  }
  applyTabBarTheme();
}

function systemTheme(): ThemeMode {
  try {
    const info = uni.getSystemInfoSync() as { theme?: string };
    return info.theme === 'dark' ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

/**
 * 原生 tabBar 不认 CSS 变量，只能逐个颜色喂给 API。
 * 失败要吞掉：非 tabBar 页面调用会 reject，那不是错误，是调用时机不对。
 */
export function applyTabBarTheme(): void {
  const dark = theme.value === 'dark';
  try {
    uni.setTabBarStyle({
      color: dark ? '#6B7891' : '#8A93A5',
      selectedColor: dark ? '#E0714F' : '#A6402C',
      backgroundColor: dark ? '#151F33' : '#FFFFFF',
      borderStyle: dark ? 'white' : 'black'
    });
  } catch {
    /* 页面还没挂 tabBar，忽略 */
  }
}

export function toggleTheme(): void {
  theme.value = theme.value === 'light' ? 'dark' : 'light';
  themeLocked.value = true;
  uni.setStorageSync(KEY, theme.value);
  applyTabBarTheme();
}

/** 页面里用：拿到拼好的根节点 class */
export function pageClass(): string {
  return `page theme-${theme.value}`;
}
