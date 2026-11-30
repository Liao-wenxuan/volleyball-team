<template>
  <view :class="rootClass">
    <!-- 自定义导航占位：首页用 navigationStyle:custom，得自己让出状态栏高度 -->
    <view :style="{ height: statusBarHeight + 'px' }" />

    <scroll-view scroll-y class="scroll" :show-scrollbar="false" @scroll="onScroll">
      <!-- ① 视差头图：滚动时内容上移 + 淡出，背景反向缓缓下移，制造纵深 -->
      <view class="hero">
        <view class="hero-bg" :style="heroBgStyle" />
        <view class="hero-grain" />
        <view class="hero-content" :style="heroContentStyle">
          <text class="greet">{{ greet }}</text>
          <text class="name">{{ displayName }}</text>
          <view class="meta-row">
            <text class="team">{{ summary?.team || '排球队' }}</text>
            <text v-if="summary?.player" class="dot">·</text>
            <text v-if="summary?.player" class="pos">
              {{ summary.player.number }} 号 / {{ summary.player.position }}
            </text>
            <text v-if="summary?.isCaptain" class="badge-cap">队长</text>
          </view>
        </view>
        <view class="hero-fade" />
      </view>

      <!-- ② 队内公告：横滑卡片（手势滑动），置顶排最前 -->
      <view class="section">
        <view class="section-head" @tap="goNotice">
          <text class="section-title">队内公告</text>
          <view class="head-right">
            <view v-if="unread > 0" class="dot-badge">{{ unread > 99 ? '99+' : unread }}</view>
            <text class="more">全部 ›</text>
          </view>
        </view>

        <swiper
          v-if="topAnns.length"
          class="ann-swiper"
          :indicator-dots="topAnns.length > 1"
          indicator-color="rgba(20,33,61,0.15)"
          indicator-active-color="#a6402c"
          previous-margin="32rpx"
          next-margin="64rpx"
          :circular="false"
        >
          <swiper-item v-for="a in topAnns" :key="a.id" class="ann-item">
            <view class="ann-card tap" :class="{ pinned: a.pinned }" @tap="goDetail(a.id)">
              <view class="ann-top">
                <text class="ann-type" :class="'t-' + a.type">{{ a.typeLabel }}</text>
                <text v-if="a.pinned" class="pin">置顶</text>
                <text class="ann-time">{{ fromNow(a.createdAt) }}</text>
              </view>
              <text class="ann-title">{{ a.title }}</text>
              <text class="ann-body">{{ a.body || '（无正文，点开看详情）' }}</text>
              <view v-if="a.session" class="ann-meta">
                <text>{{ fmtDate(a.session.date) }} {{ a.session.start }}</text>
                <text v-if="a.session.venue"> · {{ a.session.venue }}</text>
              </view>
            </view>
          </swiper-item>
        </swiper>

        <view v-else class="empty-card card">
          <text class="empty-t">还没有通知</text>
          <text class="empty-s">教练发通知后会出现在这里</text>
        </view>
      </view>

      <!-- ③ 出勤率：3D 倾斜卡片，手指移动时跟随倾角 -->
      <view class="section">
        <view class="section-head">
          <text class="section-title">我的出勤</text>
          <text class="more" @tap="goLeaveMine">请假记录 ›</text>
        </view>

        <view
          class="stat-card card"
          :style="tiltStyle"
          @touchstart="onTouchStart"
          @touchmove="onTouchMove"
          @touchend="onTouchEnd"
          @touchcancel="onTouchEnd"
        >
          <view class="stat-left">
            <ring-progress
              :value="rate"
              :size="200"
              :color="theme === 'dark' ? '#e0714f' : '#a6402c'"
              :track="theme === 'dark' ? 'rgba(255,255,255,0.10)' : 'rgba(20,33,61,0.08)'"
              :stroke="14"
            />
            <view class="ring-center">
              <text class="ring-num">{{ rate }}</text>
              <text class="ring-pct">%</text>
            </view>
          </view>

          <view class="stat-right">
            <view class="stat-line">
              <text class="sl-k">出勤</text>
              <text class="sl-v">{{ stats.present }}</text>
            </view>
            <view class="stat-line">
              <text class="sl-k">迟到</text>
              <text class="sl-v warn">{{ stats.late }}</text>
            </view>
            <view class="stat-line">
              <text class="sl-k">请假</text>
              <text class="sl-v">{{ stats.leave }}</text>
            </view>
            <view class="stat-line">
              <text class="sl-k">缺勤</text>
              <text class="sl-v bad">{{ stats.absent }}</text>
            </view>
            <text class="stat-foot">共 {{ stats.marked }} 次已登记 / {{ stats.total }} 场训练</text>
          </view>
        </view>
      </view>

      <!-- ④ 本周安排：横滑日期条 + 下次训练倒计时（信息合并，避免两处打架） -->
      <view class="section">
        <view class="section-head">
          <text class="section-title">本周安排</text>
          <text v-if="countdown" class="more">距下一场 {{ countdownText }}</text>
        </view>

        <scroll-view scroll-x class="week-scroll" :show-scrollbar="false">
          <view class="week-row">
            <view
              v-for="d in weekDays"
              :key="d.key"
              class="day"
              :class="{ today: d.isToday, cancelled: d.session?.status === 'cancelled' }"
            >
              <text class="d-w">{{ d.weekday }}</text>
              <text class="d-n">{{ d.dayNum }}</text>
              <view v-if="d.session" class="d-bar" />
            </view>
          </view>
        </scroll-view>

        <view v-if="nextSession" class="next-card card">
          <view class="next-head">
            <text class="next-tag">下一场</text>
            <text class="next-when">{{ fmtDate(nextSession.date) }} {{ nextSession.start }}–{{ nextSession.end }}</text>
          </view>
          <view class="next-body">
            <view class="next-venue">
              <text class="nv-label">地点</text>
              <text class="nv-val">{{ nextSession.venue || '待定' }}</text>
            </view>
            <view v-if="isLeaveCovered(nextSession)" class="leave-chip">
              {{ leaveChipText(nextSession) }}
            </view>
          </view>

          <view class="next-actions">
            <button
              class="act ghost tap"
              :disabled="isLeaveCovered(nextSession)"
              @tap="goLeave(nextSession.id)"
            >
              {{ isLeaveCovered(nextSession) ? '已请假' : '请假' }}
            </button>
            <button class="act solid tap" @tap="goNotice">看通知</button>
          </view>
        </view>

        <view v-else class="empty-card card">
          <text class="empty-t">本周没有排训练</text>
          <text class="empty-s">加练或比赛会由教练发通知</text>
        </view>
      </view>

      <!-- ⑤ 成长动态：用技能调整记录，比「生日」有数据可用 -->
      <view class="section">
        <view class="section-head">
          <text class="section-title">成长动态</text>
        </view>
        <view v-if="summary?.logs?.length" class="logs card">
          <view v-for="l in summary.logs.slice(0, 4)" :key="l.id" class="log-row">
            <view class="log-left">
              <text class="log-skill">{{ l.skillLabel }}</text>
              <text class="log-date">{{ fmtDate(l.date) }}</text>
            </view>
            <view class="log-right">
              <text class="log-from">{{ l.before }}</text>
              <text class="log-arrow">→</text>
              <text class="log-to">{{ l.after }}</text>
              <text class="log-delta" :class="l.delta > 0 ? 'up' : 'down'">
                {{ l.delta > 0 ? '+' : '' }}{{ l.delta }}
              </text>
            </view>
          </view>
        </view>
        <view v-else class="empty-card card">
          <text class="empty-t">还没有技能调整记录</text>
          <text class="empty-s">教练打分后这里会显示每项的变化</text>
        </view>
      </view>

      <!-- ⑥ 最近战绩：后端还没有比赛表，先如实标注，不放假数据 -->
      <view class="section last">
        <view class="section-head">
          <text class="section-title">最近战绩</text>
        </view>
        <view class="empty-card card">
          <text class="empty-t">还没有比赛记录</text>
          <text class="empty-s">比赛模块还没接后端，等赛季开始再补</text>
        </view>
      </view>
    </scroll-view>
  </view>
</template>

<script setup lang="ts">
/**
 * 首页。
 *
 * 信息顺序按产品要求硬编码：公告 > 出勤率 > 本周安排 > 倒计时 > 动态 > 战绩。
 * 「下次训练倒计时」没有单独占一个区块，而是并进了「本周安排」的标题右侧 ——
 * 两个区块都讲「下一场什么时候」，分开放会让用户读两遍同一个信息。
 *
 * 四种动效各自只服务一个区块，不叠加：
 * - 视差        → 头图（滚动位移）
 * - 手势滑动    → 公告（swiper 原生）
 * - 3D 倾斜     → 出勤卡（touchmove 算 rotate）
 * - 数字动画    → 圆环 + 倒计时（逐秒刷新）
 * 全叠在同一个元素上就是「动效大杂烩」，帧率掉到 30 以下比不动还难看。
 */
import { ref, computed, onMounted, onUnmounted, getCurrentInstance } from 'vue';
import { onShow, onPullDownRefresh } from '@dcloudio/uni-app';
import { theme } from '../../stores/theme';
import { summary, loadSummary, requireLogin } from '../../stores/session';
import { request } from '../../api/request';
import { listAnnouncements, type Announcement } from '../../api';
import { fmtDate, fromNow } from '../../utils/format';
import ringProgress from '../../components/ring-progress.vue';

const rootClass = computed(() => `page theme-${theme.value}`);
const inst = getCurrentInstance();

const statusBarHeight = (() => {
  try {
    return (uni.getSystemInfoSync().statusBarHeight as number) || 20;
  } catch {
    return 20;
  }
})();

/* ── 视差 ───────────────────────────────────────────── */
const scrollTop = ref(0);
let scrollLock = false;

function onScroll(e: { detail: { scrollTop: number } }) {
  // 节流到 ~30fps：setData 是跨线程通信，每帧都发会让滚动变粘
  if (scrollLock) return;
  scrollLock = true;
  setTimeout(() => {
    scrollTop.value = e.detail.scrollTop;
    scrollLock = false;
  }, 32);
}

const heroBgStyle = computed(() => ({
  transform: `translateY(${scrollTop.value * 0.28}px) scale(1.06)`
}));

const heroContentStyle = computed(() => {
  const t = scrollTop.value;
  return {
    transform: `translateY(${t * -0.18}px)`,
    opacity: String(Math.max(0, 1 - t / 220))
  };
});

/* ── 3D 倾斜 ────────────────────────────────────────── */
const tilt = ref({ x: 0, y: 0 });
const touching = ref(false);
let cardRect = { left: 0, top: 0, width: 1, height: 1 };

onMounted(() => {
  const q = uni.createSelectorQuery().in(inst);
  q.select('.stat-card')
    .boundingClientRect((r) => {
      const rect = r as unknown as { left: number; top: number; width: number; height: number };
      if (rect && rect.width) cardRect = rect;
    })
    .exec();
});

function onTouchStart(e: { touches: { clientX: number; clientY: number }[] }) {
  touching.value = true;
  moveTilt(e);
}

function onTouchMove(e: { touches: { clientX: number; clientY: number }[] }) {
  moveTilt(e);
}

function moveTilt(e: { touches: { clientX: number; clientY: number }[] }) {
  const t = e.touches[0];
  if (!t) return;
  const dx = (t.clientX - (cardRect.left + cardRect.width / 2)) / cardRect.width;
  const dy = (t.clientY - (cardRect.top + cardRect.height / 2)) / cardRect.height;
  // 上限 6 度：再大就像在晃一张纸，不像在「拿起」一张卡
  tilt.value = {
    x: Math.max(-6, Math.min(6, -dy * 12)),
    y: Math.max(-6, Math.min(6, dx * 12))
  };
}

function onTouchEnd() {
  touching.value = false;
  tilt.value = { x: 0, y: 0 };
}

const tiltStyle = computed(() => ({
  transform: `perspective(900px) rotateX(${tilt.value.x}deg) rotateY(${tilt.value.y}deg)`,
  transition: touching.value ? 'none' : 'transform 0.45s cubic-bezier(0.2, 0.8, 0.2, 1)'
}));

/* ── 数据 ───────────────────────────────────────────── */
const anns = ref<Announcement[]>([]);
const weekSessions = ref<
  { id: string; date: string; start: string; end: string; venue: string; status: string; cancelReason: string }[]
>([]);

const unread = computed(() => summary.value?.unreadAnnouncements || 0);
const topAnns = computed(() => anns.value.slice(0, 5));
const stats = computed(
  () => summary.value?.stats || { total: 0, present: 0, late: 0, leave: 0, absent: 0, marked: 0, rate: null }
);
const rate = computed(() => stats.value.rate ?? 0);
const displayName = computed(() => summary.value?.player?.name || '队友');
const greet = computed(() => {
  const h = new Date().getHours();
  if (h < 6) return '这个点还没睡';
  if (h < 11) return '早上好';
  if (h < 14) return '中午好';
  if (h < 18) return '下午好';
  return '晚上好';
});

async function refresh() {
  if (!requireLogin()) return;
  await loadSummary();

  // 公告 + 本周场次并行：串行会让首屏多等一个 RTT
  const monday = mondayKey(new Date());
  const [annResp, weekResp] = await Promise.all([
    listAnnouncements({ limit: 5 }).catch(() => ({ items: [] as Announcement[], unread: 0, hasMore: false })),
    request<{ sessions: typeof weekSessions.value }>(`/api/weeks/${monday}`, { silent: true }).catch(() => ({
      sessions: [] as typeof weekSessions.value
    }))
  ]);
  anns.value = annResp.items;
  weekSessions.value = weekResp.sessions || [];
}

onShow(() => {
  refresh();
});

onPullDownRefresh(async () => {
  await refresh();
  uni.stopPullDownRefresh();
});

/* ── 本周 / 倒计时 ──────────────────────────────────── */
function mondayKey(d: Date): string {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  x.setDate(x.getDate() - ((x.getDay() + 6) % 7));
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
}

const weekDays = computed(() => {
  const monday = new Date(mondayKey(new Date()) + 'T00:00:00');
  const today = new Date();
  const todayKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(
    today.getDate()
  ).padStart(2, '0')}`;

  return Array.from({ length: 7 }).map((_, i) => {
    const d = new Date(monday);
    d.setDate(monday.getDate() + i);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    return {
      key,
      weekday: ['一', '二', '三', '四', '五', '六', '日'][i],
      dayNum: d.getDate(),
      isToday: key === todayKey,
      session: weekSessions.value.find((s) => s.date === key) || null
    };
  });
});

const nextSession = computed(() => {
  const now = Date.now();
  return (
    weekSessions.value
      .filter((s) => s.status === 'scheduled')
      .map((s) => ({ ...s, at: new Date(`${s.date}T${s.start}:00`).getTime() }))
      .filter((s) => s.at > now)
      .sort((a, b) => a.at - b.at)[0] || null
  );
});

const nowTick = ref(Date.now());
let timer: ReturnType<typeof setInterval> | null = null;

onMounted(() => {
  timer = setInterval(() => {
    nowTick.value = Date.now();
  }, 1000);
});

onUnmounted(() => {
  if (timer) clearInterval(timer);
});

const countdown = computed(() => {
  const n = nextSession.value;
  if (!n) return null;
  const diff = n.at - nowTick.value;
  if (diff <= 0) return { d: 0, h: 0, m: 0, s: 0 };
  const s = Math.floor(diff / 1000);
  return {
    d: Math.floor(s / 86400),
    h: Math.floor((s % 86400) / 3600),
    m: Math.floor((s % 3600) / 60),
    s: s % 60
  };
});

const countdownText = computed(() => {
  const c = countdown.value;
  if (!c) return '';
  if (c.d > 0) return `${c.d} 天 ${c.h} 小时`;
  if (c.h > 0) return `${c.h} 小时 ${c.m} 分`;
  return `${c.m} 分 ${c.s} 秒`;
});

/* ── 请假覆盖判断 ───────────────────────────────────── */
function isLeaveCovered(s: { id: string; date: string }): boolean {
  const list = summary.value?.leaveCoverage || [];
  return list.some((l) => {
    if (l.sessionId) return l.sessionId === s.id;
    return s.date >= l.startDate && s.date <= l.endDate;
  });
}

function leaveChipText(s: { id: string; date: string }): string {
  const list = summary.value?.leaveCoverage || [];
  const hit = list.find((l) => (l.sessionId ? l.sessionId === s.id : s.date >= l.startDate && s.date <= l.endDate));
  if (!hit) return '';
  return hit.status === 'approved' ? '已请假' : '请假审批中';
}

/* ── 跳转 ───────────────────────────────────────────── */
function goNotice() {
  uni.switchTab({ url: '/pages/notice/list' });
}
function goDetail(id: string) {
  uni.navigateTo({ url: `/pages/notice/detail?id=${id}` });
}
function goLeave(sessionId: string) {
  uni.navigateTo({ url: `/pages/leave/form?sessionId=${sessionId}` });
}
function goLeaveMine() {
  uni.navigateTo({ url: '/pages/leave/mine' });
}
</script>

<style scoped>
.scroll {
  height: 100vh;
  padding-bottom: 60rpx;
  box-sizing: border-box;
}

/* ── 头图 ── */
.hero {
  position: relative;
  height: 400rpx;
  overflow: hidden;
  display: flex;
  align-items: flex-end;
}

.hero-bg {
  position: absolute;
  inset: -40rpx;
  background: linear-gradient(145deg, var(--hero-a) 0%, var(--hero-b) 62%, #3a2b33 100%);
  will-change: transform;
}

/* 细颗粒质感：纯渐变在深色下会显得「塑料」，加一层噪点让它像纸 */
.hero-grain {
  position: absolute;
  inset: 0;
  opacity: 0.5;
  background-image: radial-gradient(rgba(255, 255, 255, 0.08) 1rpx, transparent 1rpx);
  background-size: 6rpx 6rpx;
}

.hero-content {
  position: relative;
  padding: 0 40rpx 56rpx;
  will-change: transform, opacity;
}

.greet {
  display: block;
  font-size: 26rpx;
  color: rgba(255, 255, 255, 0.62);
  letter-spacing: 2rpx;
  margin-bottom: 10rpx;
}

.name {
  display: block;
  font-size: 60rpx;
  font-weight: 800;
  color: #fff;
  letter-spacing: 2rpx;
  line-height: 1.15;
}

.meta-row {
  display: flex;
  align-items: center;
  margin-top: 16rpx;
  gap: 12rpx;
}

.team,
.pos {
  font-size: 24rpx;
  color: rgba(255, 255, 255, 0.72);
}

.dot {
  color: rgba(255, 255, 255, 0.35);
  font-size: 24rpx;
}

.badge-cap {
  font-size: 20rpx;
  color: #fff;
  background: var(--brick);
  padding: 2rpx 12rpx;
  border-radius: 6rpx;
  margin-left: 4rpx;
}

.hero-fade {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  height: 80rpx;
  background: linear-gradient(to bottom, transparent, var(--bg));
}

/* ── 区块 ── */
.section {
  margin-top: 44rpx;
}

.section.last {
  margin-bottom: 40rpx;
}

.section-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 40rpx 20rpx;
}

.section-title {
  font-size: 32rpx;
  font-weight: 700;
  color: var(--ink);
  letter-spacing: 1rpx;
}

.head-right {
  display: flex;
  align-items: center;
  gap: 14rpx;
}

.more {
  font-size: 24rpx;
  color: var(--ink-3);
}

.dot-badge {
  min-width: 34rpx;
  height: 34rpx;
  line-height: 34rpx;
  padding: 0 8rpx;
  border-radius: 17rpx;
  background: var(--brick);
  color: #fff;
  font-size: 20rpx;
  text-align: center;
}

/* ── 公告卡 ── */
.ann-swiper {
  height: 300rpx;
}

.ann-item {
  box-sizing: border-box;
  padding-right: 20rpx;
}

.ann-card {
  height: 268rpx;
  box-sizing: border-box;
  padding: 28rpx;
  border-radius: 24rpx;
  background: var(--card);
  border: 1rpx solid var(--line);
  box-shadow: var(--shadow);
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.ann-card.pinned {
  border-left: 6rpx solid var(--brick);
}

.ann-top {
  display: flex;
  align-items: center;
  gap: 12rpx;
  margin-bottom: 14rpx;
}

.ann-type {
  font-size: 20rpx;
  padding: 4rpx 12rpx;
  border-radius: 6rpx;
  background: var(--navy-soft);
  color: var(--navy);
}

.t-urgent {
  background: var(--brick-soft);
  color: var(--brick);
}

.t-match {
  background: rgba(166, 64, 44, 0.08);
  color: var(--brick);
}

.pin {
  font-size: 20rpx;
  color: var(--brick);
  border: 1rpx solid var(--brick);
  border-radius: 6rpx;
  padding: 0 8rpx;
}

.ann-time {
  margin-left: auto;
  font-size: 20rpx;
  color: var(--ink-3);
}

.ann-title {
  font-size: 30rpx;
  font-weight: 700;
  color: var(--ink);
  line-height: 1.35;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ann-body {
  margin-top: 10rpx;
  font-size: 24rpx;
  color: var(--ink-2);
  line-height: 1.55;
  overflow: hidden;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
}

.ann-meta {
  margin-top: auto;
  font-size: 22rpx;
  color: var(--ink-3);
}

/* ── 出勤卡 ── */
.stat-card {
  margin: 0 32rpx;
  padding: 36rpx 32rpx;
  display: flex;
  align-items: center;
  gap: 24rpx;
  transform-style: preserve-3d;
  will-change: transform;
}

.stat-left {
  position: relative;
  width: 200rpx;
  height: 200rpx;
  flex: 0 0 200rpx;
  display: flex;
  align-items: center;
  justify-content: center;
}

.ring-center {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
}

.ring-num {
  font-size: 56rpx;
  font-weight: 800;
  color: var(--ink);
  letter-spacing: -2rpx;
}

.ring-pct {
  font-size: 24rpx;
  color: var(--ink-3);
  margin-top: 10rpx;
}

.stat-right {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 12rpx;
}

.stat-line {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
}

.sl-k {
  font-size: 24rpx;
  color: var(--ink-3);
}

.sl-v {
  font-size: 30rpx;
  font-weight: 700;
  color: var(--ink);
}

.sl-v.warn {
  color: #c98a2c;
}

.sl-v.bad {
  color: var(--brick);
}

.stat-foot {
  margin-top: 6rpx;
  font-size: 20rpx;
  color: var(--ink-3);
}

/* ── 本周 ── */
.week-scroll {
  white-space: nowrap;
}

.week-row {
  display: inline-flex;
  padding: 0 32rpx;
  gap: 14rpx;
}

.day {
  width: 92rpx;
  height: 132rpx;
  border-radius: 20rpx;
  background: var(--card);
  border: 1rpx solid var(--line);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6rpx;
  position: relative;
}

.day.today {
  background: var(--navy);
  border-color: transparent;
}

.day.today .d-w,
.day.today .d-n {
  color: #fff;
}

.day.cancelled {
  opacity: 0.45;
}

.d-w {
  font-size: 20rpx;
  color: var(--ink-3);
}

.d-n {
  font-size: 34rpx;
  font-weight: 700;
  color: var(--ink);
}

.d-bar {
  position: absolute;
  bottom: 12rpx;
  width: 28rpx;
  height: 5rpx;
  border-radius: 3rpx;
  background: var(--brick);
}

/* ── 下一场 ── */
.next-card {
  margin: 24rpx 32rpx 0;
  padding: 32rpx;
}

.next-head {
  display: flex;
  align-items: center;
  gap: 14rpx;
  margin-bottom: 22rpx;
}

.next-tag {
  font-size: 20rpx;
  color: #fff;
  background: var(--brick);
  padding: 4rpx 12rpx;
  border-radius: 6rpx;
}

.next-when {
  font-size: 26rpx;
  color: var(--ink-2);
  font-weight: 600;
}

.next-body {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.nv-label {
  font-size: 22rpx;
  color: var(--ink-3);
  margin-right: 12rpx;
}

.nv-val {
  font-size: 28rpx;
  color: var(--ink);
  font-weight: 600;
}

.leave-chip {
  font-size: 22rpx;
  color: var(--brick);
  background: var(--brick-soft);
  padding: 6rpx 16rpx;
  border-radius: 20rpx;
}

.next-actions {
  display: flex;
  gap: 16rpx;
  margin-top: 28rpx;
}

.act {
  flex: 1;
  height: 76rpx;
  line-height: 76rpx;
  border-radius: 14rpx;
  font-size: 26rpx;
  font-weight: 600;
  margin: 0;
}

.act.ghost {
  background: var(--card-2);
  color: var(--ink-2);
}

.act.ghost[disabled] {
  opacity: 0.5;
}

.act.solid {
  background: var(--navy);
  color: #fff;
}

/* ── 空态 / 动态 ── */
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
}

.logs {
  margin: 0 32rpx;
  padding: 8rpx 28rpx;
}

.log-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 24rpx 0;
  border-bottom: 1rpx solid var(--line);
}

.log-row:last-child {
  border-bottom: none;
}

.log-left {
  display: flex;
  align-items: baseline;
  gap: 14rpx;
}

.log-skill {
  font-size: 28rpx;
  color: var(--ink);
  font-weight: 600;
}

.log-date {
  font-size: 20rpx;
  color: var(--ink-3);
}

.log-right {
  display: flex;
  align-items: baseline;
  gap: 10rpx;
}

.log-from {
  font-size: 24rpx;
  color: var(--ink-3);
}

.log-arrow {
  font-size: 20rpx;
  color: var(--ink-3);
}

.log-to {
  font-size: 28rpx;
  font-weight: 700;
  color: var(--ink);
}

.log-delta {
  font-size: 22rpx;
  font-weight: 700;
  margin-left: 4rpx;
}

.log-delta.up {
  color: var(--brick);
}

.log-delta.down {
  color: #4a8f6a;
}
</style>
