<template>
  <view :class="rootClass">
    <scroll-view
      scroll-y
      class="body"
      :show-scrollbar="false"
      refresher-enabled
      :refresher-triggered="refreshing"
      @refresherrefresh="onRefresh"
    >
      <view v-if="loading && !items.length" class="loading">
        <view v-for="i in 3" :key="i" class="sk sk-block" />
      </view>

      <view v-else-if="!items.length" class="empty">
        <text class="empty-t">还没请过假</text>
        <text class="empty-s">需要请假的时候，从这里或训练通知里发起</text>
      </view>

      <view v-else class="list">
        <view v-for="l in items" :key="l.id" class="item card">
          <view class="item-head">
            <view class="left">
              <text class="kind">{{ l.kindLabel }}</text>
              <text class="range">{{ rangeText(l) }}</text>
            </view>
            <text class="status" :class="'s-' + l.status">{{ statusText(l.status) }}</text>
          </view>

          <text class="reason">{{ l.reason || '（无理由）' }}</text>

          <view v-if="l.reviewNote" class="review">
            <text class="review-k">教练</text>
            <text class="review-v">{{ l.reviewNote }}</text>
          </view>

          <view class="item-foot">
            <text class="time">{{ fromNow(l.createdAt) }}提交</text>
            <text v-if="l.status === 'pending'" class="cancel" @tap="doCancel(l.id)">撤销</text>
          </view>
        </view>
      </view>
    </scroll-view>

    <view class="footer">
      <button class="btn tap" @tap="newLeave">发起请假</button>
    </view>
  </view>
</template>

<script setup lang="ts">
/**
 * 我的请假记录。
 *
 * 撤销只对 pending 开放：已批准的请假等于一条已经生效的考勤事实，
 * 让队员自己能撤，就能悄悄把「缺勤」洗掉。要销假找教练。
 */
import { ref, computed } from 'vue';
import { onShow } from '@dcloudio/uni-app';
import { theme } from '../../stores/theme';
import { requireLogin } from '../../stores/session';
import { myLeaves, cancelLeave, type LeaveItem, type LeaveStatus } from '../../api';
import { fromNow } from '../../utils/format';

const rootClass = computed(() => `page theme-${theme.value}`);

const items = ref<LeaveItem[]>([]);
const loading = ref(false);
const refreshing = ref(false);

async function load() {
  loading.value = true;
  try {
    const resp = await myLeaves();
    items.value = resp.items;
  } catch {
    /* handled */
  } finally {
    loading.value = false;
    refreshing.value = false;
  }
}

function statusText(s: LeaveStatus): string {
  return { pending: '待审批', approved: '已通过', rejected: '已驳回', cancelled: '已撤销' }[s] || s;
}

function rangeText(l: LeaveItem): string {
  if (l.session) return `${l.session.date} ${l.session.start}`;
  return l.startDate === l.endDate ? l.startDate : `${l.startDate} 至 ${l.endDate}`;
}

function doCancel(id: string) {
  uni.showModal({
    title: '撤销这次请假？',
    content: '撤销后要重新提交，教练那边会看到申请已撤销。',
    success: async (r) => {
      if (!r.confirm) return;
      try {
        await cancelLeave(id);
        await load();
        uni.showToast({ title: '已撤销', icon: 'none' });
      } catch (e) {
        uni.showToast({ title: (e as Error).message || '撤销失败', icon: 'none' });
      }
    }
  });
}

function newLeave() {
  uni.navigateTo({ url: '/pages/leave/form' });
}

function onRefresh() {
  refreshing.value = true;
  load();
}

onShow(() => {
  if (!requireLogin()) return;
  load();
});
</script>

<style scoped>
.body {
  height: calc(100vh - 160rpx);
  box-sizing: border-box;
}

.list {
  padding: 24rpx 32rpx 40rpx;
  display: flex;
  flex-direction: column;
  gap: 20rpx;
}

.item {
  padding: 28rpx;
}

.item-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 16rpx;
}

.left {
  display: flex;
  align-items: baseline;
  gap: 14rpx;
}

.kind {
  font-size: 26rpx;
  font-weight: 700;
  color: var(--ink);
}

.range {
  font-size: 22rpx;
  color: var(--ink-3);
}

.status {
  font-size: 22rpx;
  padding: 4rpx 14rpx;
  border-radius: 20rpx;
  font-weight: 600;
}

.s-pending {
  color: #c98a2c;
  background: rgba(201, 138, 44, 0.12);
}

.s-approved {
  color: #4a8f6a;
  background: rgba(74, 143, 106, 0.12);
}

.s-rejected {
  color: var(--brick);
  background: var(--brick-soft);
}

.s-cancelled {
  color: var(--ink-3);
  background: var(--card-2);
}

.reason {
  display: block;
  font-size: 26rpx;
  color: var(--ink-2);
  line-height: 1.6;
}

.review {
  margin-top: 18rpx;
  padding: 18rpx;
  border-radius: 12rpx;
  background: var(--card-2);
  display: flex;
  gap: 12rpx;
}

.review-k {
  font-size: 20rpx;
  color: var(--ink-3);
  flex: 0 0 auto;
}

.review-v {
  font-size: 22rpx;
  color: var(--ink-2);
  line-height: 1.5;
}

.item-foot {
  margin-top: 20rpx;
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.time {
  font-size: 20rpx;
  color: var(--ink-3);
}

.cancel {
  font-size: 22rpx;
  color: var(--brick);
}

.loading {
  padding: 24rpx 32rpx;
  display: flex;
  flex-direction: column;
  gap: 20rpx;
}

.sk-block {
  height: 180rpx;
}

.empty {
  padding: 180rpx 60rpx;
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
  text-align: center;
  line-height: 1.6;
}

.footer {
  padding: 18rpx 32rpx calc(18rpx + env(safe-area-inset-bottom));
  background: var(--bg);
}

.btn {
  height: 90rpx;
  line-height: 90rpx;
  border-radius: 16rpx;
  background: var(--navy);
  color: #fff;
  font-size: 30rpx;
  font-weight: 600;
  letter-spacing: 2rpx;
}
</style>
