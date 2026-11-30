<template>
  <view :class="rootClass">
    <view v-if="loading" class="loading">
      <view class="sk sk-line w70" />
      <view class="sk sk-line w40" />
      <view class="sk sk-block" />
    </view>

    <view v-else-if="item" class="content">
      <view class="head">
        <view class="tags">
          <text class="type" :class="'t-' + item.type">{{ item.typeLabel }}</text>
          <text v-if="item.pinned" class="pin">置顶</text>
        </view>
        <text class="title">{{ item.title }}</text>
        <view class="byline">
          <text class="author">{{ item.authorName }}</text>
          <text class="dot">·</text>
          <text class="time">{{ fromNow(item.createdAt) }}</text>
          <text v-if="item.updatedAt > item.createdAt" class="edited">已编辑</text>
        </view>
      </view>

      <!-- 关联训练：时间地点单独抽出来，别让人在正文里找 -->
      <view v-if="item.session" class="session-card card" :class="{ cancelled: item.session.cancelled }">
        <view class="sc-row">
          <text class="sc-k">时间</text>
          <text class="sc-v">{{ fmtDate(item.session.date) }} {{ item.session.start }}–{{ item.session.end }}</text>
        </view>
        <view class="sc-row">
          <text class="sc-k">地点</text>
          <text class="sc-v">{{ item.session.venue || '待定' }}</text>
        </view>
        <view v-if="item.session.cancelled" class="sc-cancel">这场训练已取消</view>
      </view>

      <view class="body">
        <text class="body-text">{{ item.body || '（这条通知没有正文）' }}</text>
      </view>

      <!-- 教练视角才有的已读信息 -->
      <view v-if="readInfo" class="reads card">
        <text class="reads-t">已读 {{ readInfo.readCount }} 人</text>
        <text v-if="readInfo.unreadNames.length" class="reads-s">
          未读：{{ readInfo.unreadNames.join('、') }}
        </text>
        <text v-else class="reads-s ok">全队都看过了</text>
      </view>
    </view>

    <view v-else class="empty">
      <text class="empty-t">通知不见了</text>
      <text class="empty-s">可能已被教练撤回</text>
    </view>

    <!-- 底部操作条：只在能请假的时候出现 -->
    <view v-if="item?.session && canLeave" class="footer">
      <view class="footer-inner">
        <view class="leave-state">
          <text v-if="covered" class="state-t on">{{ covered === 'approved' ? '已请假' : '请假审批中' }}</text>
          <text v-else class="state-t">还没请假</text>
          <text class="state-s">截止：开始前 2 小时</text>
        </view>
        <button class="btn tap" :disabled="!!covered" @tap="goLeave">
          {{ covered ? '已提交' : '我要请假' }}
        </button>
      </view>
    </view>
  </view>
</template>

<script setup lang="ts">
/**
 * 通知详情。
 *
 * 进页面就打已读接口（列表页不打）。失败不提示 —— 已读标记失败不该打断阅读。
 *
 * 「请假」按钮的显示条件是三条同时成立：
 * 1. 通知挂了一场训练（没挂就没东西可请）
 * 2. 训练没取消、没开始
 * 3. 本人当前没有覆盖这一场的请假记录
 * 三个条件缺一个都应该是「不能点」，而不是点了再报错。
 */
import { ref, computed } from 'vue';
import { onLoad, onShow } from '@dcloudio/uni-app';
import { theme } from '../../stores/theme';
import { summary, loadSummary } from '../../stores/session';
import { announcementDetail, markAnnouncementRead, type Announcement } from '../../api';
import { fmtDate, fromNow } from '../../utils/format';

const rootClass = computed(() => `page theme-${theme.value}`);

const id = ref('');
const item = ref<Announcement | null>(null);
const readInfo = ref<{ readCount: number; unreadNames: string[] } | null>(null);
const loading = ref(true);

onLoad((options) => {
  id.value = String(options?.id || '');
  load();
});

async function load() {
  if (!id.value) {
    loading.value = false;
    return;
  }
  try {
    const resp = await announcementDetail(id.value);
    item.value = resp.item;
    readInfo.value = resp.readInfo;
    markAnnouncementRead(id.value).catch(() => undefined);
  } catch {
    item.value = null;
  } finally {
    loading.value = false;
  }
}

/** 这一场是不是已经在请假流程里 */
const covered = computed<'pending' | 'approved' | ''>(() => {
  const s = item.value?.session;
  if (!s) return '';
  const list = summary.value?.leaveCoverage || [];
  const hit = list.find((l) => (l.sessionId ? l.sessionId === s.id : s.date >= l.startDate && s.date <= l.endDate));
  if (!hit) return '';
  return hit.status;
});

const canLeave = computed(() => {
  const s = item.value?.session;
  if (!s) return false;
  if (s.cancelled) return false;
  const at = new Date(`${s.date}T${s.start}:00`).getTime();
  if (at <= Date.now()) return false;
  return true;
});

function goLeave() {
  const s = item.value?.session;
  if (!s) return;
  uni.navigateTo({ url: `/pages/leave/form?sessionId=${s.id}` });
}

onShow(async () => {
  // 从请假页返回时刷新一下覆盖状态，否则刚提交完按钮还写着「我要请假」
  await loadSummary();
});
</script>

<style scoped>
.content {
  padding: 40rpx 40rpx 200rpx;
}

.head {
  margin-bottom: 36rpx;
}

.tags {
  display: flex;
  align-items: center;
  gap: 12rpx;
  margin-bottom: 20rpx;
}

.type {
  font-size: 20rpx;
  padding: 4rpx 14rpx;
  border-radius: 6rpx;
  background: rgba(255, 255, 255, 0.14);
  color: #fff;
}

.t-urgent,
.t-match {
  background: var(--brick);
  color: #fff;
}

.pin {
  font-size: 20rpx;
  color: #fff;
  border: 1rpx solid rgba(255, 255, 255, 0.4);
  border-radius: 6rpx;
  padding: 0 8rpx;
}

.title {
  display: block;
  font-size: 44rpx;
  font-weight: 800;
  color: var(--ink);
  line-height: 1.32;
  letter-spacing: 1rpx;
}

.byline {
  display: flex;
  align-items: center;
  gap: 10rpx;
  margin-top: 20rpx;
}

.author {
  font-size: 24rpx;
  color: var(--ink-2);
}

.dot {
  font-size: 20rpx;
  color: var(--ink-3);
}

.time {
  font-size: 22rpx;
  color: var(--ink-3);
}

.edited {
  font-size: 20rpx;
  color: var(--ink-3);
  border: 1rpx solid var(--line);
  border-radius: 4rpx;
  padding: 0 8rpx;
}

.session-card {
  padding: 28rpx;
  margin-bottom: 36rpx;
}

.session-card.cancelled {
  opacity: 0.6;
}

.sc-row {
  display: flex;
  align-items: baseline;
  margin-bottom: 14rpx;
}

.sc-row:last-child {
  margin-bottom: 0;
}

.sc-k {
  width: 90rpx;
  font-size: 22rpx;
  color: var(--ink-3);
}

.sc-v {
  font-size: 28rpx;
  color: var(--ink);
  font-weight: 600;
}

.sc-cancel {
  margin-top: 16rpx;
  font-size: 22rpx;
  color: var(--brick);
}

.body {
  padding-bottom: 40rpx;
  border-bottom: 1rpx solid var(--line);
}

.body-text {
  font-size: 30rpx;
  color: var(--ink);
  line-height: 1.85;
  white-space: pre-wrap;
  word-break: break-word;
}

.reads {
  margin-top: 36rpx;
  padding: 26rpx;
}

.reads-t {
  display: block;
  font-size: 24rpx;
  color: var(--ink-2);
  font-weight: 600;
  margin-bottom: 10rpx;
}

.reads-s {
  font-size: 22rpx;
  color: var(--ink-3);
  line-height: 1.6;
}

.reads-s.ok {
  color: #4a8f6a;
}

.footer {
  position: fixed;
  left: 0;
  right: 0;
  bottom: 0;
  padding: 20rpx 32rpx calc(20rpx + env(safe-area-inset-bottom));
  background: var(--card);
  border-top: 1rpx solid var(--line);
  box-shadow: 0 -8rpx 24rpx rgba(0, 0, 0, 0.06);
}

.footer-inner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 24rpx;
}

.leave-state {
  display: flex;
  flex-direction: column;
  gap: 4rpx;
}

.state-t {
  font-size: 26rpx;
  color: var(--ink-2);
  font-weight: 600;
}

.state-t.on {
  color: var(--brick);
}

.state-s {
  font-size: 20rpx;
  color: var(--ink-3);
}

.btn {
  width: 260rpx;
  height: 84rpx;
  line-height: 84rpx;
  border-radius: 14rpx;
  background: var(--navy);
  color: #fff;
  font-size: 28rpx;
  font-weight: 600;
  margin: 0;
}

.btn[disabled] {
  background: var(--card-2);
  color: var(--ink-3);
}

.loading {
  padding: 60rpx 40rpx;
  display: flex;
  flex-direction: column;
  gap: 20rpx;
}

.sk-line {
  height: 30rpx;
}

.w40 {
  width: 40%;
}

.w70 {
  width: 70%;
}

.sk-block {
  height: 320rpx;
  margin-top: 20rpx;
}

.empty {
  padding: 200rpx 60rpx;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 14rpx;
}

.empty-t {
  font-size: 30rpx;
  color: var(--ink-2);
  font-weight: 600;
}

.empty-s {
  font-size: 24rpx;
  color: var(--ink-3);
}
</style>
