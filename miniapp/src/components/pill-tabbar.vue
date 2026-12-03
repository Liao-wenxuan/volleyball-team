<template>
  <!--
    自定义药丸 tabBar。
    为什么不用 uni-app 原生 tabBar：原生的是配置式，只能换颜色，做不了药丸滑动
    和 SVG 图标。这里保留 pages.json 的 tabBar 配置负责路由（switchTab 稳定），
    用 CSS 把原生 uni-tabbar 隐藏，视觉全由这个组件接管。

    uni-app 的 custom tabBar 是小程序专有能力，H5 不可靠——所以走「隐藏原生 + 自绘」
    这条路，H5 和小程序行为一致。
  -->
  <view class="pill-nav" :class="'theme-' + theme">
    <view class="ind" :style="{ left: indLeft }" />

    <view
      v-for="(t, i) in tabs"
      :key="t.path"
      class="tab"
      :class="{ on: current === i }"
      @tap="go(t, i)"
    >
      <!-- SVG 直接写在模板里（不用 v-html）：小程序端不支持 v-html，h5 也不该依赖它 -->
      <view class="ico">
        <svg v-if="i === 0" viewBox="0 0 24 24"><path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V21h14V9.5"/><path d="M9.5 21v-6h5v6"/></svg>
        <svg v-else-if="i === 1" viewBox="0 0 24 24"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9"/><path d="M10 21h4"/></svg>
        <svg v-else-if="i === 2" viewBox="0 0 24 24"><circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.6-7 8-7s8 3 8 7"/></svg>
        <svg v-else viewBox="0 0 24 24"><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M18.4 5.6l-2.1 2.1M7.7 16.3l-2.1 2.1"/><circle cx="12" cy="12" r="3.2"/></svg>
      </view>
      <text class="lbl">{{ t.text }}</text>
      <view v-if="i === 1 && unread > 0" class="badge">{{ unread > 99 ? '99+' : unread }}</view>
    </view>
  </view>
</template>

<script setup lang="ts">
/**
 * 药丸 tabBar：spring 滑动 + 圆角托底。
 *
 * 设计决策（面试可讲）：
 * - 药丸只托图标不吞文字：108rpx 宽、65rpx 高，圆角托在图标背后。
 *   上一版做成整行深色块，把文字压住了 —— 这次从那次失败里改的。
 * - spring 用 cubic-bezier(0.34,1.56,0.64,1)：带 5-10% 过冲，物理回弹感，
 *   比 linear / ease 更像真实物件。
 * - 图标用 currentColor：切深浅主题只换 CSS 变量，不用 JS 改四份 SVG。
 * - 药丸位置用 left 百分比算：四个 tab 等宽 25%，第 i 个中心 = (i+0.5)*25%，
 *   药丸宽 14.4%（108/750），左边缘 = i*25% + 5.3%。
 *   translateX 的百分比相对自身宽度而不是父容器，这里用 left 避免踩那个坑。
 */
import { computed } from 'vue';
import { theme } from '../stores/theme';

const props = defineProps<{
  current: number;
  unread?: number;
}>();

const tabs = [
  { path: '/pages/index/index', text: '首页' },
  { path: '/pages/notice/list', text: '通知' },
  { path: '/pages/mine/index', text: '我的' },
  { path: '/pages/ai/index', text: 'AI' }
];

const indLeft = computed(() => `calc(${props.current * 25}% + 5.3%)`);

function go(t: (typeof tabs)[number], i: number) {
  if (i === props.current) return;
  uni.switchTab({ url: t.path });
}
</script>

<style scoped>
.pill-nav {
  position: fixed;
  left: 0;
  right: 0;
  bottom: 0;
  height: 164rpx;
  padding-top: 18rpx;
  box-sizing: border-box;
  background: rgba(255, 255, 255, 0.97);
  border-top: 1rpx solid rgba(20, 33, 61, 0.08);
  display: flex;
  align-items: flex-start;
  z-index: 900;
  backdrop-filter: blur(24rpx);
}
.pill-nav.theme-dark {
  background: rgba(21, 31, 51, 0.97);
  border-top-color: rgba(255, 255, 255, 0.08);
}

.tab {
  position: relative;
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8rpx;
  font-size: 20rpx;
  color: #98a1b3;
  transition: color 0.25s ease-out;
  z-index: 1;
}
.tab.on { color: #14213d; font-weight: 700; }
.theme-dark .tab.on { color: #f2f4f8; }

.ico {
  width: 46rpx;
  height: 46rpx;
  display: flex;
  align-items: center;
  justify-content: center;
  transition: transform 0.35s cubic-bezier(0.34, 1.56, 0.64, 1);
}
.ico svg {
  width: 46rpx;
  height: 46rpx;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.8;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.tab.on .ico { transform: translateY(-4rpx) scale(1.08); }
.tab.on .ico svg { stroke: #a6402c; }
.theme-dark .tab.on .ico svg { stroke: #e0714f; }

.lbl { line-height: 1; }

.badge {
  position: absolute;
  top: -4rpx;
  right: calc(50% - 44rpx);
  min-width: 30rpx;
  height: 30rpx;
  padding: 0 6rpx;
  border-radius: 15rpx;
  background: #a6402c;
  color: #fff;
  font-size: 18rpx;
  line-height: 30rpx;
  text-align: center;
  font-weight: 700;
}

/* 药丸只托图标：108rpx 宽（750rpx 的 14.4%）、65rpx 高 */
.ind {
  position: absolute;
  top: 24rpx;
  width: 108rpx;
  height: 65rpx;
  border-radius: 33rpx;
  background: rgba(20, 33, 61, 0.06);
  z-index: 0;
  transition: left 0.4s cubic-bezier(0.34, 1.56, 0.64, 1);
}
.theme-dark .ind { background: rgba(143, 169, 214, 0.12); }
</style>
