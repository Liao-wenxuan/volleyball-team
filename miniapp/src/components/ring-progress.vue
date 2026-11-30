<template>
  <canvas
    :canvas-id="cid"
    :id="cid"
    class="ring-canvas"
    :style="{ width: px + 'px', height: px + 'px' }"
  />
</template>

<script setup lang="ts">
/**
 * 环形进度。
 *
 * 为什么不用 CSS conic-gradient：iOS 13 以下和部分安卓 WebView 不支持，
 * 小程序里没法做特性检测后降级（样式表是编译期打包的）。
 * canvas 是唯一在所有机型上行为一致的做法。
 *
 * 动画：从 0 跑到目标值，600ms。不是装饰 —— 数字和圆环同时长出来，
 * 用户才能把「45%」和「圆环的缺口」看成同一个事实。
 */
import { onMounted, watch, nextTick } from 'vue';

const props = withDefaults(
  defineProps<{
    value: number;
    size?: number;
    color?: string;
    track?: string;
    stroke?: number;
  }>(),
  { size: 150, color: '#a6402c', track: 'rgba(20,33,61,0.08)', stroke: 12 }
);

const cid = 'ring_' + Math.floor(Math.random() * 1e8).toString(36);
const px = uni.upx2px(props.size);

function draw(ratio: number) {
  const ctx = uni.createCanvasContext(cid);
  const size = px;
  const c = size / 2;
  const r = c - uni.upx2px(props.stroke) / 2 - 1;
  const line = uni.upx2px(props.stroke);

  ctx.clearRect(0, 0, size, size);

  // 底环
  ctx.beginPath();
  ctx.arc(c, c, r, 0, Math.PI * 2);
  ctx.setStrokeStyle(props.track);
  ctx.setLineWidth(line);
  ctx.stroke();

  // 进度：从 -90° 起画，顺时针
  if (ratio > 0) {
    ctx.beginPath();
    ctx.arc(c, c, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * ratio, false);
    ctx.setStrokeStyle(props.color);
    ctx.setLineWidth(line);
    ctx.setLineCap('round');
    ctx.stroke();
  }

  ctx.draw();
}

function animateTo(target: number) {
  const from = 0;
  const to = Math.max(0, Math.min(1, target / 100));
  const start = Date.now();
  const dur = 600;

  const step = () => {
    const p = Math.min(1, (Date.now() - start) / dur);
    // easeOutCubic：起步快、收尾慢，看起来像「落定」而不是「弹一下」
    const eased = 1 - Math.pow(1 - p, 3);
    draw(from + (to - from) * eased);
    if (p < 1) setTimeout(step, 16);
  };
  step();
}

onMounted(() => {
  // 小程序 canvas 在 onMounted 时尺寸可能还没算好，等一帧
  nextTick(() => setTimeout(() => animateTo(props.value), 80));
});

watch(
  () => props.value,
  (v) => animateTo(v)
);
</script>

<style scoped>
.ring-canvas {
  display: block;
}
</style>
