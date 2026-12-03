<template>
  <view :class="rootClass">
    <!-- 自定义导航占位：navigationStyle:custom -->
    <view :style="{ height: statusBarHeight + 'px' }" />

    <!--
      动态岛：顶部胶囊，点一下弹开成玻璃面板。
      为什么不用 modal：岛展开只是「多看一眼」，不该打断当前页面、不该有遮罩，
      iOS 灵动岛的形态就是长在状态栏里的浮层，点回去就收。
    -->
    <view
      class="island"
      :class="{ open: islandOpen }"
      @tap="toggleIsland"
    >
      <view class="island-shell" />
      <view class="compact" v-if="!islandOpen">
        <view class="ic-dot" />
        <text class="ic-t">{{ nextSession ? '下一场 · ' + countdownText : '暂无训练' }}</text>
        <view class="ic-sep" />
        <text class="ic-v">{{ rate }}%</text>
      </view>
      <view class="detail" v-else>
        <text class="id-h">NEXT SESSION</text>
        <text class="id-t">{{ nextSession ? nextSession.start : '—' }}</text>
        <text class="id-m">{{ nextSession ? fmtDate(nextSession.date) + ' · ' + countdownText : '本周没有排训练' }}</text>
        <view class="id-grid">
          <view class="id-cell"><text class="idc-n">{{ rate }}%</text><text class="idc-l">出勤率</text></view>
          <view class="id-cell"><text class="idc-n">{{ playerLine }}</text><text class="idc-l">我的位置</text></view>
        </view>
        <text v-if="nextSession?.venue" class="id-venue">📍 {{ nextSession.venue }} · 记得带护膝</text>
      </view>
    </view>

    <scroll-view scroll-y class="scroll" :show-scrollbar="false" @scroll="onScroll">
      <!-- 顶部信息条：填岛下方的空白，日期和队内状态都是真实数据拼的 -->
      <view class="topbar">
        <text class="tb-date">{{ todayText }} · 本周训练 {{ weekSessions.length }} 次</text>
        <!-- 不编造状态：有待批请假就显示真实条数，没有就显示已登记场次 -->
        <view class="tb-status" v-if="pendingLeaveCount > 0">
          <view class="tbs-dot" /><text>{{ pendingLeaveCount }} 条请假待批</text>
        </view>
        <view class="tb-status muted" v-else>
          <view class="tbs-dot" /><text>已登记 {{ stats.marked }} 场</text>
        </view>
      </view>

      <!-- 问候 + 身份 -->
      <view class="hello">
        <view class="hello-l">
          <text class="hi">{{ greet }}</text>
          <text class="nm">{{ displayName }}</text>
          <text class="mt">{{ playerLine }} · {{ summary?.team || '排球队' }}</text>
          <text v-if="summary?.isCaptain" class="cap">队长</text>
        </view>
        <view class="avatar">{{ initial }}</view>
      </view>

      <!--
        摇动反馈区：三张卡片绑同一个 touchmove 速度检测。
        快速横向甩动 → 卡片果冻式摇摆；慢速拖动 → 不响应（阈值过滤，
        否则用户只是想滚页面也会晃）。松手 spring 回位。
      -->
      <view class="sway-area" @touchstart="onSwayStart" @touchmove="onSwayMove" @touchend="onSwayEnd" @touchcancel="onSwayEnd">
        <!-- 出勤卡：canvas 圆环 + 四项统计 -->
        <view class="sway-card card">
          <view class="sc-h">
            <text class="sc-t">我的出勤</text>
            <text class="sc-x" @tap="goLeaveMine">请假记录 ›</text>
          </view>
          <view class="att-row">
            <view class="ring-wrap">
              <!-- size 必须和 .ring-wrap 的 164rpx 一致，否则 canvas 和数字层中心错开 -->
              <ring-progress
                :value="rate"
                :size="164"
                :color="theme === 'dark' ? '#e0714f' : '#a6402c'"
                :track="theme === 'dark' ? 'rgba(255,255,255,0.10)' : 'rgba(20,33,61,0.08)'"
                :stroke="12"
              />
              <view class="ring-center"><text class="rc-n">{{ rate }}</text><text class="rc-p">%</text></view>
            </view>
            <view class="stats">
              <view class="st"><text class="st-n">{{ stats.present }}</text><text class="st-l">出勤</text></view>
              <view class="st"><text class="st-n warn">{{ stats.late }}</text><text class="st-l">迟到</text></view>
              <view class="st"><text class="st-n">{{ stats.leave }}</text><text class="st-l">请假</text></view>
              <view class="st"><text class="st-n bad">{{ stats.absent }}</text><text class="st-l">缺勤</text></view>
            </view>
          </view>
          <text class="sc-foot">共 {{ stats.marked }} 次已登记 / {{ stats.total }} 场训练</text>
        </view>

        <!-- 下一场卡：数据来自 /api/weeks/:key，不是编的 -->
        <view class="sway-card card next-card" v-if="nextSession">
          <view class="sc-h">
            <text class="sc-t nct">下一场训练</text>
            <text class="nx-chip">{{ countdownText }}</text>
          </view>
          <text class="nx-time">{{ nextSession.start }}–{{ nextSession.end }}</text>
          <!-- fmtDate 自带周几，不再拼一次 weekdayOf（会变成「周五 · 周五」） -->
          <text class="nx-date">{{ fmtDate(nextSession.date) }}</text>
          <text class="nx-venue">📍 {{ nextSession.venue || '待定' }}</text>
          <view class="nx-actions">
            <button
              class="nx-btn ghost"
              :disabled="isLeaveCovered(nextSession)"
              @tap="goLeave(nextSession.id)"
            >{{ isLeaveCovered(nextSession) ? leaveChipText(nextSession) : '请假' }}</button>
            <button class="nx-btn solid" @tap="goNotice">看通知</button>
          </view>
        </view>
        <view class="sway-card card empty-next" v-else>
          <text class="en-t">本周没有排训练</text>
          <text class="en-s">加练或比赛会由教练发通知</text>
        </view>

        <!-- 公告卡：取置顶那条，其余去通知页看 -->
        <view class="sway-card card" v-if="topAnns.length" @tap="goDetail(topAnns[0].id)">
          <view class="ann-top">
            <text class="ann-type">{{ topAnns[0].typeLabel }}</text>
            <text v-if="topAnns[0].pinned" class="ann-pin">置顶</text>
            <text class="ann-time">{{ fromNow(topAnns[0].createdAt) }}</text>
          </view>
          <text class="ann-title">{{ topAnns[0].title }}</text>
          <text class="ann-body">{{ topAnns[0].body || '点开看详情' }}</text>
        </view>
        <view class="sway-card card empty-next" v-else>
          <text class="en-t">还没有通知</text>
          <text class="en-s">教练发通知后会出现在这里</text>
        </view>

        <text class="sway-hint">← 快速左右晃动卡片试试 →</text>
      </view>

      <!-- 成长动态：保留原有数据，视觉扁平化 -->
      <view class="section" v-if="summary?.logs?.length">
        <view class="section-head"><text class="section-title">成长动态</text></view>
        <view class="logs card">
          <view v-for="l in summary.logs.slice(0, 3)" :key="l.id" class="log-row">
            <text class="log-skill">{{ l.skillLabel }}</text>
            <text class="log-date">{{ fmtDate(l.date) }}</text>
            <text class="log-delta" :class="l.delta > 0 ? 'up' : 'down'">
              {{ l.before }} → {{ l.after }}（{{ l.delta > 0 ? '+' : '' }}{{ l.delta }}）
            </text>
          </view>
        </view>
      </view>

      <view class="bottom-space" />
    </scroll-view>

    <pill-tabbar :current="0" :unread="unread" />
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
import { ref, computed, onMounted, onUnmounted } from 'vue';
import { onShow, onPullDownRefresh } from '@dcloudio/uni-app';
import { theme } from '../../stores/theme';
import { summary, loadSummary, requireLogin } from '../../stores/session';
import { request } from '../../api/request';
import { listAnnouncements, type Announcement } from '../../api';
import { fmtDate, fromNow } from '../../utils/format';
import ringProgress from '../../components/ring-progress.vue';
import PillTabbar from '../../components/pill-tabbar.vue';

const rootClass = computed(() => `page theme-${theme.value}`);

const statusBarHeight = (() => {
  try {
    return (uni.getSystemInfoSync().statusBarHeight as number) || 20;
  } catch {
    return 20;
  }
})();

/* ── 数据 ───────────────────────────────────────────── */
const anns = ref<Announcement[]>([]);
const weekSessions = ref<
  { id: string; date: string; start: string; end: string; venue: string; status: string; cancelReason: string }[]
>([]);

const unread = computed(() => summary.value?.unreadAnnouncements || 0);
const pendingLeaveCount = computed(() => summary.value?.pendingLeaveCount || 0);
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

/* ── 动态岛 ─────────────────────────────────────────── */
const islandOpen = ref(false);
function toggleIsland() { islandOpen.value = !islandOpen.value; }

/* ── 摇动反馈 ──────────────────────────────────────────
 * 为什么设速度阈值 0.45px/ms：用户正常滚页面时手指也在动，
 * 不设阈值会把「滚动」误判成「摇动」，整页跟着晃 —— 那是晕的，不是酷的。
 * 只有快速横甩才给冲量；慢速拖动完全不响应。
 */
let swayLastX = 0, swayLastT = 0, swayImpulse = 0, swayRaf: number | null = null;

function onSwayStart(e: { touches: { clientX: number }[] }) {
  const t = e.touches[0];
  if (!t) return;
  swayLastX = t.clientX;
  swayLastT = Date.now();
  swayImpulse = 0;
}

function onSwayMove(e: { touches: { clientX: number }[] }) {
  const t = e.touches[0];
  if (!t) return;
  const now = Date.now();
  const dt = Math.max(1, now - swayLastT);
  const v = (t.clientX - swayLastX) / dt;
  if (Math.abs(v) >= 0.45) {
    // 限幅 ±5：上一版手写的 demo 没限幅，一晃转 130°，卡片直接飞出去
    swayImpulse = Math.max(-5, Math.min(5, v * 6));
  }
  swayLastX = t.clientX;
  swayLastT = now;
  if (swayRaf !== null) { cancelAnimationFrame(swayRaf); swayRaf = null; }
  runSway();
}

function runSway() {
  let v = swayImpulse, angle = 0;
  const nodes = uni.createSelectorQuery().selectAll('.sway-card');
  // H5 下直接操作 DOM（uni-app 编译后就是真实元素）；小程序端无 document，
  // 静默降级 —— 摇动是锦上添花，不能因为它让小程序编译不过或跑不起来。
  // #ifdef H5
  const els = Array.from(document.querySelectorAll('.sway-card')) as HTMLElement[];
  const frame = () => {
    angle += v;
    v *= 0.82;
    if (angle > 14) { angle = 14; v = -Math.abs(v) * 0.4; }
    if (angle < -14) { angle = -14; v = Math.abs(v) * 0.4; }
    if (Math.abs(v) < 0.12 && Math.abs(angle) < 0.3) {
      els.forEach((el) => { el.style.transform = ''; });
      swayRaf = null;
      return;
    }
    els.forEach((el, i) => {
      el.style.transform = `rotate(${angle * (1 + i * 0.12)}deg) translateX(${angle * 0.5}px)`;
    });
    swayRaf = requestAnimationFrame(frame);
  };
  if (swayRaf === null) swayRaf = requestAnimationFrame(frame);
  // #endif
  void nodes;
}

function onSwayEnd() {
  swayImpulse = 0;
  // 先停 rAF，否则它会和 CSS transition 抢着写 transform，松手回不了位
  if (swayRaf !== null) { cancelAnimationFrame(swayRaf); swayRaf = null; }
  // #ifdef H5
  Array.from(document.querySelectorAll('.sway-card')).forEach((el) => {
    const e = el as HTMLElement;
    e.style.transition = 'transform .5s cubic-bezier(.34,1.56,.64,1)';
    e.style.transform = '';
    setTimeout(() => { e.style.transition = ''; }, 520);
  });
  // #endif
}

/* ── 展示用派生值 ────────────────────────────────────── */
const initial = computed(() => displayName.value.slice(0, 1) || '队');
const playerLine = computed(() => {
  const p = summary.value?.player;
  return p ? `${p.number} 号 / ${p.position}` : '队员';
});
const todayText = computed(() => {
  const d = new Date();
  return `${d.getMonth() + 1} 月 ${d.getDate()} 日 ${['周日','周一','周二','周三','周四','周五','周六'][d.getDay()]}`;
});


</script>
<style scoped>
.scroll {
  height: 100vh;
  box-sizing: border-box;
}

/* ═══ 动态岛 ═══ */
.island {
  position: fixed;
  top: 88rpx;
  left: 50%;
  transform: translateX(-50%);
  width: 470rpx;
  height: 88rpx;
  border-radius: 46rpx;
  overflow: hidden;
  box-shadow: 0 20rpx 56rpx rgba(0, 0, 0, 0.26);
  z-index: 950;
  transition: width 0.45s cubic-bezier(0.34, 1.56, 0.64, 1),
              height 0.45s cubic-bezier(0.34, 1.56, 0.64, 1),
              border-radius 0.45s cubic-bezier(0.34, 1.56, 0.64, 1);
}
.island.open {
  width: 650rpx;
  height: 504rpx;
  border-radius: 56rpx;
}
.island-shell {
  position: absolute;
  inset: 0;
  background: #0a0a0c;
  border-radius: 46rpx;
}
.island.open .island-shell {
  background: rgba(10, 10, 12, 0.95);
  border: 2rpx solid rgba(255, 255, 255, 0.1);
  backdrop-filter: blur(40rpx);
}
.compact {
  position: relative;
  z-index: 2;
  height: 88rpx;
  display: flex;
  align-items: center;
  gap: 16rpx;
  padding: 0 28rpx;
  box-sizing: border-box;
}
.ic-dot {
  width: 14rpx;
  height: 14rpx;
  border-radius: 50%;
  background: #e0714f;
  box-shadow: 0 0 20rpx rgba(224, 113, 79, 0.8);
  flex-shrink: 0;
}
.ic-t { font-size: 22rpx; color: #fff; font-weight: 600; white-space: nowrap; }
.ic-sep { width: 2rpx; height: 24rpx; background: rgba(255, 255, 255, 0.2); }
.ic-v { font-size: 24rpx; color: #e0714f; font-weight: 800; margin-left: auto; }

.detail {
  position: relative;
  z-index: 2;
  height: 100%;
  padding: 40rpx 44rpx;
  box-sizing: border-box;
  color: #fff;
  display: flex;
  flex-direction: column;
}
.id-h { font-size: 18rpx; letter-spacing: 4rpx; color: #e0714f; font-weight: 700; }
.id-t { font-size: 60rpx; font-weight: 800; letter-spacing: -2rpx; margin-top: 16rpx; line-height: 1; }
.id-m { font-size: 22rpx; color: rgba(255, 255, 255, 0.55); margin-top: 8rpx; }
.id-grid { display: flex; gap: 20rpx; margin-top: 36rpx; }
.id-cell {
  flex: 1;
  background: rgba(255, 255, 255, 0.08);
  border-radius: 24rpx;
  padding: 24rpx 26rpx;
  display: flex;
  flex-direction: column;
  gap: 6rpx;
}
.idc-n { font-size: 36rpx; font-weight: 800; }
.idc-l { font-size: 18rpx; color: rgba(255, 255, 255, 0.5); }
.id-venue { font-size: 22rpx; color: rgba(255, 255, 255, 0.7); margin-top: 30rpx; padding-top: 26rpx; border-top: 2rpx solid rgba(255, 255, 255, 0.12); }

/* ═══ 顶部信息条 ═══ */
.topbar {
  padding: 180rpx 40rpx 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.tb-date { font-size: 22rpx; color: var(--ink-2); font-weight: 600; }
.tb-status {
  display: flex;
  align-items: center;
  gap: 10rpx;
  font-size: 20rpx;
  color: var(--brick);
  background: var(--brick-soft);
  padding: 10rpx 20rpx;
  border-radius: 40rpx;
}
.tbs-dot { width: 12rpx; height: 12rpx; border-radius: 50%; background: var(--brick); flex-shrink: 0; }
.tb-status.muted { color: var(--ink-2); background: var(--card-2); }
.tb-status.muted .tbs-dot { background: var(--ink-3); }

/* ═══ 问候 ═══ */
.hello {
  padding: 24rpx 40rpx 24rpx;
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.hello-l { display: flex; flex-direction: column; }
.hi { font-size: 24rpx; color: var(--ink-3); }
.nm { font-size: 50rpx; font-weight: 800; letter-spacing: -1rpx; margin-top: 4rpx; line-height: 1.1; }
.mt { font-size: 22rpx; color: var(--ink-3); margin-top: 10rpx; }
.cap {
  align-self: flex-start;
  font-size: 20rpx;
  color: var(--brick);
  background: var(--brick-soft);
  padding: 4rpx 16rpx;
  border-radius: 10rpx;
  margin-top: 10rpx;
}
.avatar {
  width: 104rpx;
  height: 104rpx;
  border-radius: 36rpx;
  background: linear-gradient(135deg, var(--navy), var(--brick));
  display: flex;
  align-items: center;
  justify-content: center;
  color: #fff;
  font-size: 42rpx;
  font-weight: 700;
  flex-shrink: 0;
}

/* ═══ 摇动卡片 ═══ */
.sway-area { padding: 0 40rpx; }
.sway-card {
  padding: 30rpx 36rpx;
  margin-bottom: 20rpx;
  border-radius: 40rpx;
  will-change: transform;
  box-sizing: border-box;
}
.sc-h { display: flex; justify-content: space-between; align-items: center; margin-bottom: 24rpx; }
.sc-t { font-size: 28rpx; font-weight: 700; color: var(--ink); }
.sc-x { font-size: 20rpx; color: var(--ink-3); }
.sc-foot { display: block; font-size: 20rpx; color: var(--ink-3); margin-top: 20rpx; }

.att-row { display: flex; align-items: center; gap: 36rpx; }
.ring-wrap { position: relative; width: 164rpx; height: 164rpx; flex-shrink: 0; }
.ring-center {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  pointer-events: none;
}
.rc-n { font-size: 44rpx; font-weight: 800; color: var(--ink); }
.rc-p { font-size: 20rpx; color: var(--ink-3); margin-left: 2rpx; align-self: center; margin-top: 16rpx; }
.stats { flex: 1; display: grid; grid-template-columns: 1fr 1fr; gap: 14rpx; }
.st {
  background: var(--card-2);
  border-radius: 20rpx;
  padding: 14rpx 8rpx;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4rpx;
}
.st-n { font-size: 32rpx; font-weight: 700; color: var(--ink); }
.st-n.warn { color: #c9922f; }
.st-n.bad { color: var(--brick); }
.st-l { font-size: 20rpx; color: var(--ink-3); }

/* 下一场：藏青渐变 */
.next-card {
  background: linear-gradient(140deg, var(--navy), #2b3f68);
  border-color: transparent;
}
.nct { color: #fff; }
.nx-chip {
  font-size: 20rpx;
  color: #fff;
  background: rgba(255, 255, 255, 0.16);
  padding: 8rpx 20rpx;
  border-radius: 40rpx;
}
.nx-time { display: block; font-size: 64rpx; font-weight: 800; letter-spacing: -2rpx; color: #fff; line-height: 1; }
.nx-date { display: block; font-size: 22rpx; color: rgba(255, 255, 255, 0.72); margin-top: 12rpx; }
.nx-venue { display: block; font-size: 22rpx; color: rgba(255, 255, 255, 0.85); margin-top: 24rpx; padding-top: 24rpx; border-top: 2rpx solid rgba(255, 255, 255, 0.14); }
.nx-actions { display: flex; gap: 16rpx; margin-top: 28rpx; }
.nx-btn {
  flex: 1;
  height: 76rpx;
  line-height: 76rpx;
  border-radius: 20rpx;
  font-size: 24rpx;
  font-weight: 700;
  margin: 0;
}
.nx-btn.ghost { background: rgba(255, 255, 255, 0.16); color: #fff; border: none; }
.nx-btn.solid { background: #fff; color: var(--navy); border: none; }
.nx-btn[disabled] { opacity: 0.55; }

.empty-next { display: flex; flex-direction: column; align-items: center; gap: 10rpx; padding: 40rpx 30rpx; }
.en-t { font-size: 26rpx; font-weight: 600; color: var(--ink-2); }
.en-s { font-size: 21rpx; color: var(--ink-3); }

.ann-top { display: flex; align-items: center; gap: 14rpx; margin-bottom: 16rpx; }
.ann-type { font-size: 20rpx; color: var(--brick); font-weight: 700; }
.ann-pin { font-size: 18rpx; color: var(--ink-3); }
.ann-time { font-size: 18rpx; color: var(--ink-3); margin-left: auto; }
.ann-title { display: block; font-size: 28rpx; font-weight: 700; color: var(--ink); line-height: 1.4; }
.ann-body { display: block; font-size: 22rpx; color: var(--ink-2); margin-top: 12rpx; line-height: 1.5; }
.sway-hint { display: block; text-align: center; font-size: 18rpx; color: var(--ink-3); margin: 12rpx 0 0; }

/* ═══ 成长动态 ═══ */
.section { margin-top: 32rpx; padding: 0 40rpx; }
.section-head { margin-bottom: 16rpx; }
.section-title { font-size: 28rpx; font-weight: 700; color: var(--ink); }
.logs { padding: 12rpx 28rpx; border-radius: 32rpx; }
.log-row { display: flex; align-items: center; gap: 18rpx; padding: 22rpx 0; border-bottom: 2rpx solid var(--line); }
.log-row:last-child { border-bottom: none; }
.log-skill { font-size: 24rpx; font-weight: 600; color: var(--ink); }
.log-date { font-size: 20rpx; color: var(--ink-3); }
.log-delta { margin-left: auto; font-size: 22rpx; font-weight: 600; }
.log-delta.up { color: #4a9e78; }
.log-delta.down { color: var(--brick); }

.bottom-space { height: 200rpx; }
</style>

