<template>
  <view class="radar-wrap">
    <canvas :canvas-id="cid" :id="cid" class="radar-canvas" :style="{ width: px + 'px', height: px + 'px' }" />
    <view
      v-for="(item, i) in labels"
      :key="item.key"
      class="radar-label"
      :style="labelStyle(i)"
    >
      <text class="lab-name">{{ item.label }}</text>
      <text class="lab-val">{{ valueOf(item.key) }}</text>
    </view>
  </view>
</template>

<script setup lang="ts">
/**
 * 六维雷达。
 *
 * 维度固定成后端 SKILL_KEYS 的六项，顺序不能乱 ——
 * 雷达图的形状由顶点顺序决定，顺序换了形状就变了，但分数一个没变，
 * 用户会以为「我的一传退步了」。所以顺序在这里写死，不跟后端的列顺序联动。
 *
 * 轴刻度 0–10，跟教练端的 0.5 步进一致。
 */
import { computed, onMounted, watch, nextTick } from 'vue';

const props = withDefaults(
  defineProps<{
    skills: Record<string, number>;
    size?: number;
    color?: string;
    fill?: string;
  }>(),
  { size: 300, color: '#a6402c', fill: 'rgba(166,64,44,0.18)' }
);

const cid = 'radar_' + Math.floor(Math.random() * 1e8).toString(36);
const px = uni.upx2px(props.size);

const DIMS = [
  { key: 'serve', label: '发球' },
  { key: 'spike', label: '扣球' },
  { key: 'block', label: '拦网' },
  { key: 'defense', label: '防守' },
  { key: 'receive', label: '一传' },
  { key: 'set', label: '二传' }
];

const labels = DIMS;
const MAX = 10;

function valueOf(k: string): number {
  const v = props.skills?.[k];
  return typeof v === 'number' ? v : 0;
}

/** 顶点坐标：从正上方开始，顺时针均分 6 份 */
function point(index: number, ratio: number, radius: number, cx: number, cy: number) {
  const angle = -Math.PI / 2 + (Math.PI * 2 * index) / DIMS.length;
  return {
    x: cx + Math.cos(angle) * radius * ratio,
    y: cy + Math.sin(angle) * radius * ratio
  };
}

function draw() {
  const ctx = uni.createCanvasContext(cid);
  const size = px;
  const cx = size / 2;
  const cy = size / 2;
  const R = size * 0.35;

  ctx.clearRect(0, 0, size, size);

  // 三层网格，从外到内
  for (let layer = 3; layer >= 1; layer--) {
    const ratio = layer / 3;
    ctx.beginPath();
    DIMS.forEach((_, i) => {
      const p = point(i, ratio, R, cx, cy);
      if (i === 0) ctx.moveTo(p.x, p.y);
      else ctx.lineTo(p.x, p.y);
    });
    ctx.closePath();
    ctx.setStrokeStyle(layer === 3 ? props.color : 'rgba(20,33,61,0.12)');
    ctx.setLineWidth(layer === 3 ? 1.5 : 1);
    ctx.stroke();
  }

  // 六条轴线
  DIMS.forEach((_, i) => {
    const p = point(i, 1, R, cx, cy);
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(p.x, p.y);
    ctx.setStrokeStyle('rgba(20,33,61,0.10)');
    ctx.setLineWidth(1);
    ctx.stroke();
  });

  // 数据多边形
  ctx.beginPath();
  DIMS.forEach((d, i) => {
    const ratio = Math.max(0.02, Math.min(1, valueOf(d.key) / MAX));
    const p = point(i, ratio, R, cx, cy);
    if (i === 0) ctx.moveTo(p.x, p.y);
    else ctx.lineTo(p.x, p.y);
  });
  ctx.closePath();
  ctx.setFillStyle(props.fill);
  ctx.fill();
  ctx.setStrokeStyle(props.color);
  ctx.setLineWidth(2);
  ctx.stroke();

  // 顶点小圆点：让「分数落在哪」比看边线更直观
  DIMS.forEach((d, i) => {
    const ratio = Math.max(0.02, Math.min(1, valueOf(d.key) / MAX));
    const p = point(i, ratio, R, cx, cy);
    ctx.beginPath();
    ctx.arc(p.x, p.y, 3, 0, Math.PI * 2);
    ctx.setFillStyle(props.color);
    ctx.fill();
  });

  ctx.draw();
}

onMounted(() => nextTick(() => setTimeout(draw, 80)));
watch(() => props.skills, () => draw(), { deep: true });

/** 标签位置：跟着顶点方向往外推一点，避免压在图上 */
function labelStyle(i: number) {
  const angle = -Math.PI / 2 + (Math.PI * 2 * i) / DIMS.length;
  const R = px * 0.35;
  const out = R + 26;
  const x = px / 2 + Math.cos(angle) * out;
  const y = px / 2 + Math.sin(angle) * out;
  return {
    left: x + 'px',
    top: y + 'px',
    transform: 'translate(-50%, -50%)'
  };
}
</script>

<style scoped>
.radar-wrap {
  position: relative;
  display: flex;
  justify-content: center;
  align-items: center;
}

.radar-canvas {
  display: block;
}

.radar-label {
  position: absolute;
  display: flex;
  flex-direction: column;
  align-items: center;
  line-height: 1.2;
}

.lab-name {
  font-size: 20rpx;
  color: var(--ink-3);
}

.lab-val {
  font-size: 24rpx;
  font-weight: 700;
  color: var(--ink);
  margin-top: 2rpx;
}
</style>
