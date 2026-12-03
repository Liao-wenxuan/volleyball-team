<template>
  <view :class="rootClass">
    <view :style="{ height: statusBarHeight + 'px' }" />

    <scroll-view scroll-y class="scroll" :show-scrollbar="false">
      <!-- 个人卡：大字号码做水印，卡片本身不做动效（这页信息密度高，动效会抢注意力） -->
      <view class="id-card">
        <view class="id-bg" />
        <text class="num-ghost">{{ player?.number ?? '—' }}</text>
        <view class="id-content">
          <view class="avatar">
            <text class="avatar-t">{{ initial }}</text>
          </view>
          <view class="id-info">
            <view class="name-row">
              <text class="p-name">{{ player?.name || userName || '队友' }}</text>
              <text v-if="summary?.isCaptain" class="cap">队长</text>
            </view>
            <text class="p-sub">
              {{ player ? `${player.number} 号 · ${player.position}` : '还没绑定球员档案' }}
              <text v-if="player?.grade"> · {{ player.grade }}</text>
              <text v-if="player?.height"> · {{ player.height }}cm</text>
            </text>
            <text class="p-team">{{ summary?.team || '排球队' }}</text>
          </view>
        </view>
      </view>

      <!-- 赛季出勤：横向四格，比环形更省空间（环形已经在首页了，重复没必要） -->
      <view class="stat-grid">
        <view class="stat-cell card">
          <text class="sc-n">{{ stats.rate ?? '—' }}<text v-if="stats.rate !== null" class="sc-u">%</text></text>
          <text class="sc-k">出勤率</text>
        </view>
        <view class="stat-cell card">
          <text class="sc-n">{{ stats.present }}</text>
          <text class="sc-k">出勤</text>
        </view>
        <view class="stat-cell card">
          <text class="sc-n warn">{{ stats.late }}</text>
          <text class="sc-k">迟到</text>
        </view>
        <view class="stat-cell card">
          <text class="sc-n bad">{{ stats.absent }}</text>
          <text class="sc-k">缺勤</text>
        </view>
      </view>

      <!-- 六维 -->
      <view class="section">
        <view class="section-head">
          <text class="section-title">能力六维</text>
          <text class="more">满分 10</text>
        </view>
        <view v-if="player" class="radar card">
          <radar-chart
            :skills="player.skills"
            :size="560"
            :color="theme === 'dark' ? '#e0714f' : '#a6402c'"
            :fill="theme === 'dark' ? 'rgba(224,113,79,0.16)' : 'rgba(166,64,44,0.14)'"
          />
          <view class="radar-foot">
            <text class="rf-t">由教练评分，0.5 分一档</text>
            <text class="rf-t">最近更新 {{ lastSkillUpdate }}</text>
          </view>
        </view>
        <view v-else class="empty-card card">
          <text class="empty-t">还没绑定球员档案</text>
          <text class="empty-s">找教练在管理端把你的账号和球员记录关联起来</text>
        </view>
      </view>

      <!-- 教练总评 -->
      <view v-if="player?.note" class="section">
        <view class="section-head">
          <text class="section-title">教练总评</text>
        </view>
        <view class="note card">
          <text class="note-t">{{ player.note }}</text>
        </view>
      </view>

      <!-- 多人评价 -->
      <view class="section">
        <view class="section-head">
          <text class="section-title">队友和教练的评价</text>
          <text class="more">{{ evaluations.length }} 条</text>
        </view>
        <view v-if="evaluations.length" class="evals">
          <view v-for="e in evaluations" :key="e.id" class="eval card">
            <view class="eval-head">
              <text class="eval-role" :class="'r-' + e.authorRole">{{ e.authorRoleLabel }}</text>
              <text class="eval-time">{{ fromNow(e.createdAt) }}</text>
            </view>
            <text class="eval-text">{{ e.content }}</text>
          </view>
          <text class="eval-tip">评价对当事人匿名，教练那边能看到是谁写的</text>
        </view>
        <view v-else class="empty-card card">
          <text class="empty-t">还没有人评价你</text>
          <text class="empty-s">教练和队友都可以写，写完这里会出现</text>
        </view>
      </view>

      <!-- 设置 -->
      <view class="section">
        <view class="section-head">
          <text class="section-title">设置</text>
        </view>
        <view class="menu card">
          <view class="menu-row tap" @tap="toggleTheme">
            <text class="menu-k">深色模式</text>
            <view class="switch" :class="{ on: theme === 'dark' }">
              <view class="knob" />
            </view>
          </view>
          <view class="menu-row tap" @tap="goLeaveMine">
            <text class="menu-k">我的请假</text>
            <text class="menu-v">{{ pendingLeaves ? pendingLeaves + ' 条待审批' : '' }} ›</text>
          </view>
          <view class="menu-row tap" @tap="showAbout">
            <text class="menu-k">关于</text>
            <text class="menu-v">v1.0 ›</text>
          </view>
          <view class="menu-row tap last" @tap="doLogout">
            <text class="menu-k danger">退出登录</text>
            <text class="menu-v">›</text>
          </view>
        </view>
      </view>

      <view class="bottom-space" />
    </scroll-view>

    <pill-tabbar :current="2" />
  </view>
</template>

<script setup lang="ts">
/**
 * 我的。
 *
 * 三块内容的隐私边界不一样，所以视觉上要分开：
 * - 能力六维 / 出勤：只有自己和教练能看（后端 /api/me/summary 就只返回自己的）
 * - 教练总评（players.note）：单人单条
 * - 多人评价：多条、对当事人匿名，只露身份层级
 *
 * 放在同一页但不混在同一个卡片里，避免用户以为「评价」和「总评」是同一套东西。
 */
import { ref, computed } from 'vue';
import { onShow } from '@dcloudio/uni-app';
import { theme, toggleTheme } from '../../stores/theme';
import { summary, loadSummary, logout, requireLogin, userName } from '../../stores/session';
import { myEvaluations, type Evaluation } from '../../api';
import { fromNow, fmtDate } from '../../utils/format';
import radarChart from '../../components/radar-chart.vue';
import PillTabbar from '../../components/pill-tabbar.vue';

const rootClass = computed(() => `page theme-${theme.value}`);

const statusBarHeight = (() => {
  try {
    return (uni.getSystemInfoSync().statusBarHeight as number) || 20;
  } catch {
    return 20;
  }
})();

const player = computed(() => summary.value?.player || null);
const stats = computed(
  () => summary.value?.stats || { total: 0, present: 0, late: 0, leave: 0, absent: 0, marked: 0, rate: null }
);
const pendingLeaves = computed(() => summary.value?.pendingLeaveCount || 0);
const initial = computed(() => (player.value?.name || userName.value || '队').slice(0, 1));

const evaluations = ref<Evaluation[]>([]);

const lastSkillUpdate = computed(() => {
  const logs = summary.value?.logs || [];
  return logs.length ? fmtDate(logs[0].date) : '暂无记录';
});

async function refresh() {
  await loadSummary();
  try {
    const resp = await myEvaluations();
    evaluations.value = resp.items;
  } catch {
    /* ignore */
  }
}

onShow(() => {
  if (!requireLogin()) return;
  refresh();
});

function goLeaveMine() {
  uni.navigateTo({ url: '/pages/leave/mine' });
}

function showAbout() {
  uni.showModal({
    title: '排球队管理系统 · 队员端',
    content: '训练通知、请假审批、出勤与能力成长。数据来自教练端同一套后端。',
    showCancel: false
  });
}

function doLogout() {
  uni.showModal({
    title: '退出登录？',
    content: '下次进来要重新输账号密码。',
    success: (r) => {
      if (r.confirm) logout();
    }
  });
}
</script>

<style scoped>
.scroll {
  height: 100vh;
  box-sizing: border-box;
}

/* ── 个人卡 ── */
.id-card {
  position: relative;
  margin: 20rpx 32rpx 0;
  border-radius: 28rpx;
  overflow: hidden;
  padding: 40rpx 32rpx;
  background: linear-gradient(140deg, var(--hero-a), var(--hero-b));
}

.id-bg {
  position: absolute;
  inset: 0;
  background-image: radial-gradient(rgba(255, 255, 255, 0.07) 1rpx, transparent 1rpx);
  background-size: 6rpx 6rpx;
}

.num-ghost {
  position: absolute;
  right: -10rpx;
  bottom: -60rpx;
  font-size: 260rpx;
  font-weight: 900;
  color: rgba(255, 255, 255, 0.07);
  line-height: 1;
  letter-spacing: -8rpx;
}

.id-content {
  position: relative;
  display: flex;
  align-items: center;
  gap: 26rpx;
}

.avatar {
  width: 108rpx;
  height: 108rpx;
  border-radius: 26rpx;
  background: var(--brick);
  display: flex;
  align-items: center;
  justify-content: center;
  flex: 0 0 108rpx;
}

.avatar-t {
  font-size: 48rpx;
  font-weight: 800;
  color: #fff;
}

.id-info {
  flex: 1;
}

.name-row {
  display: flex;
  align-items: center;
  gap: 14rpx;
}

.p-name {
  font-size: 42rpx;
  font-weight: 800;
  color: #fff;
  letter-spacing: 1rpx;
}

.cap {
  font-size: 20rpx;
  color: #fff;
  background: var(--brick);
  padding: 3rpx 12rpx;
  border-radius: 6rpx;
}

.p-sub {
  display: block;
  margin-top: 10rpx;
  font-size: 24rpx;
  color: rgba(255, 255, 255, 0.75);
}

.p-team {
  display: block;
  margin-top: 6rpx;
  font-size: 22rpx;
  color: rgba(255, 255, 255, 0.5);
}

/* ── 出勤四格 ── */
.stat-grid {
  display: flex;
  gap: 16rpx;
  padding: 24rpx 32rpx 0;
}

.stat-cell {
  flex: 1;
  padding: 24rpx 8rpx;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8rpx;
}

.sc-n {
  font-size: 38rpx;
  font-weight: 800;
  color: var(--ink);
  line-height: 1.1;
}

.sc-u {
  font-size: 20rpx;
  color: var(--ink-3);
}

.sc-n.warn {
  color: #c98a2c;
}

.sc-n.bad {
  color: var(--brick);
}

.sc-k {
  font-size: 20rpx;
  color: var(--ink-3);
}

/* ── 区块 ── */
.section {
  margin-top: 40rpx;
}

.section-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 40rpx 18rpx;
}

.section-title {
  font-size: 30rpx;
  font-weight: 700;
  color: var(--ink);
}

.more {
  font-size: 22rpx;
  color: var(--ink-3);
}

.radar {
  margin: 0 32rpx;
  padding: 20rpx 0 28rpx;
  display: flex;
  flex-direction: column;
  align-items: center;
}

.radar-foot {
  margin-top: 12rpx;
  display: flex;
  gap: 20rpx;
}

.rf-t {
  font-size: 20rpx;
  color: var(--ink-3);
}

.note {
  margin: 0 32rpx;
  padding: 30rpx;
}

.note-t {
  font-size: 28rpx;
  color: var(--ink);
  line-height: 1.8;
  white-space: pre-wrap;
}

.evals {
  padding: 0 32rpx;
  display: flex;
  flex-direction: column;
  gap: 16rpx;
}

.eval {
  padding: 26rpx;
}

.eval-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 12rpx;
}

.eval-role {
  font-size: 20rpx;
  padding: 4rpx 12rpx;
  border-radius: 6rpx;
  background: var(--navy-soft);
  color: var(--navy);
}

.r-coach {
  background: var(--brick-soft);
  color: var(--brick);
}

.r-captain {
  background: rgba(201, 138, 44, 0.12);
  color: #c98a2c;
}

.eval-time {
  font-size: 20rpx;
  color: var(--ink-3);
}

.eval-text {
  font-size: 26rpx;
  color: var(--ink-2);
  line-height: 1.7;
}

.eval-tip {
  text-align: center;
  font-size: 20rpx;
  color: var(--ink-3);
  padding: 12rpx 0;
}

/* ── 设置 ── */
.menu {
  margin: 0 32rpx;
  padding: 0 28rpx;
}

.menu-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  height: 104rpx;
  border-bottom: 1rpx solid var(--line);
}

.menu-row.last {
  border-bottom: none;
}

.menu-k {
  font-size: 28rpx;
  color: var(--ink);
}

.menu-k.danger {
  color: var(--brick);
}

.menu-v {
  font-size: 24rpx;
  color: var(--ink-3);
}

.switch {
  width: 88rpx;
  height: 52rpx;
  border-radius: 26rpx;
  background: var(--card-2);
  padding: 4rpx;
  box-sizing: border-box;
  transition: background-color 0.2s ease;
}

.switch.on {
  background: var(--brick);
}

.knob {
  width: 44rpx;
  height: 44rpx;
  border-radius: 50%;
  background: #fff;
  transition: transform 0.2s ease;
  box-shadow: 0 2rpx 8rpx rgba(0, 0, 0, 0.15);
}

.switch.on .knob {
  transform: translateX(36rpx);
}

.empty-card {
  margin: 0 32rpx;
  padding: 44rpx 32rpx;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10rpx;
}

.empty-t {
  font-size: 26rpx;
  color: var(--ink-2);
  font-weight: 600;
}

.empty-s {
  font-size: 22rpx;
  color: var(--ink-3);
  text-align: center;
  line-height: 1.6;
}

.bottom-space {
  /* 给自定义药丸 tabBar 让位（组件 fixed，不占文档流） */
  height: 200rpx;
}
</style>
