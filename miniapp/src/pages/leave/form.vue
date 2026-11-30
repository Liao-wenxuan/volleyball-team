<template>
  <view :class="rootClass">
    <view class="content">
      <!-- 模式说明：带 sessionId 进来是单场，否则是长期 -->
      <view class="mode card">
        <view class="mode-left">
          <text class="mode-k">{{ sessionId ? '单场请假' : '长期请假' }}</text>
          <text v-if="sessionId" class="mode-v">{{ sessionText }}</text>
          <text v-else class="mode-v">选择要请假的时间段，覆盖期间所有训练</text>
        </view>
        <text v-if="sessionId" class="mode-switch" @tap="toLongTerm">改长期</text>
      </view>

      <!-- 长期模式才要选日期 -->
      <view v-if="!sessionId" class="block">
        <text class="label">请假时间段</text>
        <view class="date-row">
          <picker mode="date" :value="startDate" :start="today" @change="onStart">
            <view class="date-box tap">
              <text class="date-k">开始</text>
              <text class="date-v">{{ startDate }}</text>
            </view>
          </picker>
          <text class="date-sep">至</text>
          <picker mode="date" :value="endDate" :start="startDate" @change="onEnd">
            <view class="date-box tap">
              <text class="date-k">结束</text>
              <text class="date-v">{{ endDate }}</text>
            </view>
          </picker>
        </view>
      </view>

      <view class="block">
        <text class="label">请假类型</text>
        <view class="kinds">
          <view
            v-for="k in KINDS"
            :key="k.key"
            class="kind"
            :class="{ on: kind === k.key }"
            @tap="kind = k.key"
          >
            <text class="kind-t">{{ k.label }}</text>
          </view>
        </view>
      </view>

      <view class="block">
        <text class="label">请假理由</text>
        <textarea
          v-model="reason"
          class="reason"
          placeholder="写清楚原因，教练审批时要看"
          placeholder-class="ph"
          :maxlength="200"
          :auto-height="false"
        />
        <text class="counter">{{ reason.length }}/200</text>
      </view>

      <view class="notice">
        <text class="notice-t">需要教练审批后才算请假成功</text>
        <text class="notice-t">请假截止时间是训练开始前 2 小时</text>
        <text class="notice-t">理由只有教练能看到，不会在队里公开</text>
      </view>

      <view v-if="err" class="err">{{ err }}</view>

      <button class="submit tap" :disabled="submitting" @tap="submit">
        {{ submitting ? '提交中…' : '提交申请' }}
      </button>
    </view>
  </view>
</template>

<script setup lang="ts">
/**
 * 请假申请。
 *
 * 两种请假共用这一个页面：
 * - 从通知详情/首页「请假」按钮进来 → 带 sessionId，日期锁死为那一天
 * - 从「我的请假」进来 → 不带 sessionId，自己选时间段
 *
 * 校验放在提交前而不是实时：实时校验会在用户还没填完时就报红，
 * 表单的报错应该出现在「他以为填完了」的那一刻。
 */
import { ref, computed } from 'vue';
import { onLoad } from '@dcloudio/uni-app';
import { theme } from '../../stores/theme';
import { submitLeave, type LeaveKind } from '../../api';
import { fmtDate, todayKey, plusDays } from '../../utils/format';

const rootClass = computed(() => `page theme-${theme.value}`);

const KINDS: { key: LeaveKind; label: string }[] = [
  { key: 'sick', label: '病假' },
  { key: 'personal', label: '事假' },
  { key: 'official', label: '公假' },
  { key: 'other', label: '其他' }
];

const sessionId = ref('');
const sessionText = ref('');
const sessionDate = ref('');
const sessionStart = ref('');

const kind = ref<LeaveKind>('personal');
const reason = ref('');
const startDate = ref(todayKey());
const endDate = ref(plusDays(1));
const today = ref(todayKey());

const submitting = ref(false);
const err = ref('');

onLoad((options) => {
  const sid = String(options?.sessionId || '');
  if (sid) {
    sessionId.value = sid;
    sessionDate.value = String(options?.date || '');
    sessionStart.value = String(options?.start || '');
    sessionText.value = sessionDate.value
      ? `${fmtDate(sessionDate.value)} ${sessionStart.value}`
      : '已选定一场训练';
  }
});

function onStart(e: { detail: { value: string } }) {
  startDate.value = e.detail.value;
  if (endDate.value < startDate.value) endDate.value = startDate.value;
}

function onEnd(e: { detail: { value: string } }) {
  endDate.value = e.detail.value;
}

function toLongTerm() {
  uni.showModal({
    title: '改成长期请假？',
    content: '单场请假的选定日期会被清掉，改成自己选时间段。',
    success: (r) => {
      if (r.confirm) {
        sessionId.value = '';
        sessionText.value = '';
      }
    }
  });
}

async function submit() {
  if (submitting.value) return;
  err.value = '';

  const text = reason.value.trim();
  if (text.length < 2) {
    err.value = '理由至少写 2 个字，教练要看';
    return;
  }
  if (!sessionId.value && endDate.value < startDate.value) {
    err.value = '结束日期不能早于开始日期';
    return;
  }

  submitting.value = true;
  try {
    await submitLeave({
      sessionId: sessionId.value || undefined,
      kind: kind.value,
      reason: text,
      startDate: sessionId.value ? undefined : startDate.value,
      endDate: sessionId.value ? undefined : endDate.value
    });
    uni.showToast({ title: '提交成功，等教练审批', icon: 'none', duration: 1800 });
    setTimeout(() => uni.navigateBack(), 900);
  } catch (e) {
    err.value = (e as Error).message || '提交失败';
  } finally {
    submitting.value = false;
  }
}
</script>

<style scoped>
.content {
  padding: 32rpx 32rpx 80rpx;
}

.mode {
  padding: 28rpx;
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 32rpx;
}

.mode-left {
  display: flex;
  flex-direction: column;
  gap: 8rpx;
}

.mode-k {
  font-size: 28rpx;
  font-weight: 700;
  color: var(--ink);
}

.mode-v {
  font-size: 22rpx;
  color: var(--ink-3);
}

.mode-switch {
  font-size: 22rpx;
  color: var(--brick);
}

.block {
  margin-bottom: 36rpx;
}

.label {
  display: block;
  font-size: 24rpx;
  color: var(--ink-3);
  margin-bottom: 16rpx;
  letter-spacing: 1rpx;
}

.date-row {
  display: flex;
  align-items: center;
  gap: 16rpx;
}

.date-box {
  flex: 1;
  padding: 24rpx;
  border-radius: 16rpx;
  background: var(--card);
  border: 1rpx solid var(--line);
}

.date-k {
  display: block;
  font-size: 20rpx;
  color: var(--ink-3);
  margin-bottom: 6rpx;
}

.date-v {
  font-size: 28rpx;
  color: var(--ink);
  font-weight: 600;
}

.date-sep {
  font-size: 22rpx;
  color: var(--ink-3);
}

.kinds {
  display: flex;
  gap: 16rpx;
  flex-wrap: wrap;
}

.kind {
  padding: 16rpx 36rpx;
  border-radius: 14rpx;
  background: var(--card);
  border: 1rpx solid var(--line);
}

.kind.on {
  background: var(--navy);
  border-color: transparent;
}

.kind-t {
  font-size: 26rpx;
  color: var(--ink-2);
}

.kind.on .kind-t {
  color: #fff;
  font-weight: 600;
}

.reason {
  width: 100%;
  height: 240rpx;
  box-sizing: border-box;
  padding: 24rpx;
  border-radius: 16rpx;
  background: var(--card);
  border: 1rpx solid var(--line);
  font-size: 28rpx;
  color: var(--ink);
  line-height: 1.6;
}

.ph {
  color: var(--ink-3);
  font-size: 26rpx;
}

.counter {
  display: block;
  text-align: right;
  font-size: 20rpx;
  color: var(--ink-3);
  margin-top: 10rpx;
}

.notice {
  padding: 24rpx;
  border-radius: 16rpx;
  background: var(--navy-soft);
  display: flex;
  flex-direction: column;
  gap: 10rpx;
  margin-bottom: 32rpx;
}

.notice-t {
  font-size: 22rpx;
  color: var(--ink-2);
  line-height: 1.5;
}

.err {
  color: var(--brick);
  font-size: 24rpx;
  margin-bottom: 20rpx;
  text-align: center;
}

.submit {
  height: 92rpx;
  line-height: 92rpx;
  border-radius: 16rpx;
  background: var(--navy);
  color: #fff;
  font-size: 30rpx;
  font-weight: 600;
  letter-spacing: 2rpx;
}

.submit[disabled] {
  opacity: 0.6;
}
</style>
