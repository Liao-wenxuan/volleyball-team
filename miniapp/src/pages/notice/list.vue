<template>
  <view :class="rootClass">
    <view :style="{ height: statusBarHeight + 'px' }" />

    <view class="head">
      <view class="head-left">
        <text class="title">通知</text>
        <view v-if="unread > 0" class="badge">{{ unread > 99 ? '99+' : unread }}</view>
      </view>
      <text v-if="unread > 0" class="act" @tap="readAll">全部已读</text>
    </view>

    <!-- 分类：横向滚动，不换行。五个中文标签在 375px 屏上挤不下 -->
    <scroll-view scroll-x class="tabs" :show-scrollbar="false">
      <view class="tab-row">
        <view
          v-for="t in TABS"
          :key="t.key"
          class="tab"
          :class="{ on: active === t.key }"
          @tap="switchTab(t.key)"
        >
          <text class="tab-t">{{ t.label }}</text>
        </view>
      </view>
    </scroll-view>

    <scroll-view
      scroll-y
      class="body"
      :show-scrollbar="false"
      refresher-enabled
      :refresher-triggered="refreshing"
      @refresherrefresh="onRefresh"
      @scrolltolower="loadMore"
    >
      <view v-if="loading && !items.length" class="skeleton">
        <view v-for="i in 4" :key="i" class="sk-row card">
          <view class="sk sk-line w40" />
          <view class="sk sk-line w80" />
          <view class="sk sk-line w60" />
        </view>
      </view>

      <view v-else-if="!items.length" class="empty">
        <text class="empty-t">这里还没有通知</text>
        <text class="empty-s">{{ active ? '换个分类看看' : '教练发通知后会出现在这里' }}</text>
      </view>

      <view v-else class="list">
        <view v-for="a in items" :key="a.id" class="item card tap" @tap="goDetail(a.id)">
          <view class="item-top">
            <text class="type" :class="'t-' + a.type">{{ a.typeLabel }}</text>
            <text v-if="a.pinned" class="pin">置顶</text>
            <view v-if="!a.read" class="unread-dot" />
            <text class="time">{{ fromNow(a.createdAt) }}</text>
          </view>

          <text class="item-title" :class="{ bold: !a.read }">{{ a.title }}</text>
          <text v-if="a.body" class="item-body">{{ a.body }}</text>

          <view v-if="a.session" class="item-meta">
            <text class="meta-txt">{{ fmtDate(a.session.date) }} {{ a.session.start }}</text>
            <text v-if="a.session.venue" class="meta-txt"> · {{ a.session.venue }}</text>
            <text v-if="a.session.cancelled" class="cancel-tag">已取消</text>
          </view>
        </view>

        <view class="foot">
          <text v-if="loading" class="foot-t">加载中…</text>
          <text v-else-if="!hasMore" class="foot-t">没有更多了</text>
        </view>
      </view>
    </scroll-view>

    <pill-tabbar :current="1" :unread="unread" />
  </view>
</template>

<script setup lang="ts">
/**
 * 通知列表。
 *
 * 已读语义：点进详情才算已读，列表里滑过去不算 ——
 * 「已读」在队内是有含义的（教练会看谁没看），随手一滑就全标已读等于把这个字段作废。
 */
import { ref, computed } from 'vue';
import { onShow, onPullDownRefresh, onReachBottom } from '@dcloudio/uni-app';
import { theme } from '../../stores/theme';
import { requireLogin } from '../../stores/session';
import PillTabbar from '../../components/pill-tabbar.vue';
import { listAnnouncements, markAllAnnouncementsRead, type Announcement } from '../../api';
import { fmtDate, fromNow } from '../../utils/format';

const rootClass = computed(() => `page theme-${theme.value}`);

const statusBarHeight = (() => {
  try {
    return (uni.getSystemInfoSync().statusBarHeight as number) || 20;
  } catch {
    return 20;
  }
})();

const TABS = [
  { key: '', label: '全部' },
  { key: 'training', label: '训练' },
  { key: 'match', label: '比赛' },
  { key: 'meeting', label: '会议' },
  { key: 'fee', label: '缴费' },
  { key: 'urgent', label: '临时变更' },
  { key: 'other', label: '其他' }
];

const active = ref('');
const items = ref<Announcement[]>([]);
const unread = ref(0);
const loading = ref(false);
const refreshing = ref(false);
const hasMore = ref(false);

async function load(reset = true) {
  if (loading.value) return;
  loading.value = true;
  try {
    const before = reset ? 0 : items.value.length ? items.value[items.value.length - 1].createdAt : 0;
    const resp = await listAnnouncements({ type: active.value || undefined, limit: 20, before });
    items.value = reset ? resp.items : [...items.value, ...resp.items];
    unread.value = resp.unread;
    hasMore.value = resp.hasMore;
  } catch {
    /* toast 已由 request 层处理 */
  } finally {
    loading.value = false;
    refreshing.value = false;
  }
}

function switchTab(key: string) {
  if (active.value === key) return;
  active.value = key;
  items.value = [];
  load(true);
}

async function readAll() {
  try {
    await markAllAnnouncementsRead();
    items.value = items.value.map((a) => ({ ...a, read: true }));
    unread.value = 0;
    uni.showToast({ title: '都标成已读了', icon: 'none' });
  } catch {
    /* ignore */
  }
}

function onRefresh() {
  refreshing.value = true;
  load(true);
}

function loadMore() {
  if (hasMore.value) load(false);
}

function goDetail(id: string) {
  uni.navigateTo({ url: `/pages/notice/detail?id=${id}` });
}

onShow(() => {
  if (!requireLogin()) return;
  load(true);
});

onPullDownRefresh(() => {
  load(true);
});

onReachBottom(() => {
  loadMore();
});
</script>

<style scoped>
.head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 24rpx 40rpx 16rpx;
}

.head-left {
  display: flex;
  align-items: center;
  gap: 14rpx;
}

.title {
  font-size: 52rpx;
  font-weight: 800;
  color: var(--ink);
  letter-spacing: 2rpx;
}

.badge {
  min-width: 36rpx;
  height: 36rpx;
  line-height: 36rpx;
  padding: 0 10rpx;
  border-radius: 18rpx;
  background: var(--brick);
  color: #fff;
  font-size: 20rpx;
  text-align: center;
}

.act {
  font-size: 24rpx;
  color: var(--brick);
}

.tabs {
  white-space: nowrap;
  padding: 8rpx 0 16rpx;
}

.tab-row {
  display: inline-flex;
  padding: 0 40rpx;
  gap: 12rpx;
}

.tab {
  padding: 10rpx 24rpx;
  border-radius: 24rpx;
  background: var(--card);
  border: 1rpx solid var(--line);
}

.tab.on {
  background: var(--navy);
  border-color: transparent;
}

.tab-t {
  font-size: 24rpx;
  color: var(--ink-2);
}

.tab.on .tab-t {
  color: #fff;
  font-weight: 600;
}

.body {
  /* 自定义药丸 tabBar 164rpx + 状态栏留白；原生 tabBar 已被隐藏 */
  height: calc(100vh - 280rpx);
  box-sizing: border-box;
}

.list {
  padding: 0 32rpx 40rpx;
  display: flex;
  flex-direction: column;
  gap: 20rpx;
}

.item {
  padding: 28rpx;
}

.item-top {
  display: flex;
  align-items: center;
  gap: 12rpx;
  margin-bottom: 14rpx;
}

.type {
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

.unread-dot {
  width: 12rpx;
  height: 12rpx;
  border-radius: 50%;
  background: var(--brick);
}

.time {
  margin-left: auto;
  font-size: 20rpx;
  color: var(--ink-3);
}

.item-title {
  display: block;
  font-size: 30rpx;
  color: var(--ink);
  line-height: 1.4;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.item-title.bold {
  font-weight: 700;
}

.item-body {
  display: block;
  margin-top: 10rpx;
  font-size: 24rpx;
  color: var(--ink-2);
  line-height: 1.55;
  overflow: hidden;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
}

.item-meta {
  margin-top: 16rpx;
}

.meta-txt {
  font-size: 22rpx;
  color: var(--ink-3);
}

.cancel-tag {
  margin-left: 12rpx;
  font-size: 20rpx;
  color: var(--brick);
  border: 1rpx solid var(--brick);
  border-radius: 4rpx;
  padding: 0 8rpx;
}

.foot {
  padding: 30rpx 0;
  text-align: center;
}

.foot-t {
  font-size: 22rpx;
  color: var(--ink-3);
}

.empty {
  padding: 160rpx 60rpx;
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

.skeleton {
  padding: 0 32rpx;
  display: flex;
  flex-direction: column;
  gap: 20rpx;
}

.sk-row {
  padding: 28rpx;
  display: flex;
  flex-direction: column;
  gap: 16rpx;
}

.sk-line {
  height: 26rpx;
}

.w40 {
  width: 40%;
}
.w60 {
  width: 60%;
}
.w80 {
  width: 80%;
}
</style>
