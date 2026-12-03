<script setup lang="ts">
/**
 * 应用根组件。
 *
 * 只做三件事：初始化主题、恢复登录态、在每次显示时把 tabBar 颜色对齐主题。
 * 业务逻辑一律不进这里 —— 小程序冷启动时 App 的 setup 只跑一次，
 * 任何「等接口」的代码放这儿都会拖慢首屏。
 */
import { onLaunch, onShow } from '@dcloudio/uni-app';
import { initTheme, applyTabBarTheme } from './stores/theme';
import { restoreSession } from './stores/session';

onLaunch(() => {
  initTheme();
  restoreSession();
});

onShow(() => {
  // tabBar 是原生组件，不跟 CSS 变量走，切换主题后必须用 API 重刷一次
  applyTabBarTheme();
});
</script>

<style>
/* 全局主题变量。小程序里 App.vue 的 style 会编译进 app.wxss，所有页面可见。 */
@import './styles/theme.css';

page {
  background-color: #f7f8fa;
}

/* 去掉 button 默认边框，否则每个按钮都要写一遍 ::after */
button::after {
  border: none;
}

/*
 * 隐藏 uni-app 原生 tabBar —— 路由仍由 pages.json 的 tabBar 配置驱动
 * （uni.switchTab 靠它工作），视觉交给 pill-tabbar.vue 组件。
 * 只针对 H5 的自定义元素；小程序端用 vite.config 的条件编译另行处理。
 */
/* #ifdef H5 */
uni-tabbar,
.uni-tabbar,
.uni-tabbar-bottom,
.uni-tabbar-top {
  display: none !important;
}
/* #endif */
</style>
