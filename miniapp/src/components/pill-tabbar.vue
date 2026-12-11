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
 * - 药丸是实心深蓝块（design-explore/wave2/14 药丸滑块.html 的定稿）：
 *   96rpx 宽、76rpx 高，圆角 30rpx，带投影，选中项图标+文字反白。
 *   曾经把它做成 6% 透明淡底，深色主题上等于隐形 —— 那版被用户当场抓包。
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

// 药丸宽 168rpx，每格 187.5rpx，居中左边距 = (187.5-168)/2 = 9.75rpx = 整条的 1.3%
const indLeft = computed(() => `calc(${props.current * 25}% + 1.3%)`);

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
/* 选中项在实心药丸上，必须反白才看得清 */
.tab.on { color: #fff; font-weight: 700; }
.theme-dark .tab.on { color: #fff; }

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
.tab.on .ico svg { stroke: #fff; }
.theme-dark .tab.on .ico svg { stroke: #fff; }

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

/*
 * 实心药丸：96rpx 宽、76rpx 高，托住图标+文字整块（选中项反白）。
 * 设计稿 width=tab宽-8px、height=56px 在 390px 屏上≈(tab格-4px)/112px。
 * 换算到 rpx：格宽=750/4=187.5rpx，药丸 168rpx（两侧各留 9.75rpx）。
 */
.ind {
  position: absolute;
  top: 12rpx;
  left: 0;
  width: 168rpx;
  height: 124rpx;
  border-radius: 38rpx;
  background: #14213d;
  box-shadow: 0 16rpx 36rpx rgba(21, 39, 71, 0.28);
  z-index: 0;
  transition: left 0.28s cubic-bezier(0.34, 1.56, 0.64, 1),
              background-color 0.25s ease;
}
.theme-dark .ind {
  background: #2b3d5f;
  box-shadow: 0 16rpx 36rpx rgba(0, 0, 0, 0.45);
}
</style>
