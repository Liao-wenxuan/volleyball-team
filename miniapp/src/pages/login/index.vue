<template>
  <view :class="rootClass">
    <view class="hero">
      <view class="ball">
        <view class="ball-line l1" />
        <view class="ball-line l2" />
        <view class="ball-line l3" />
      </view>
      <text class="brand">排球队</text>
      <text class="sub">队员端 · 训练 / 请假 / 成长</text>
    </view>

    <view class="form card">
      <view class="field">
        <text class="label">用户名</text>
        <input
          v-model="username"
          class="input"
          placeholder="教练发给你的账号"
          placeholder-class="ph"
          :adjust-position="true"
        />
      </view>
      <view class="field">
        <text class="label">密码</text>
        <input
          v-model="password"
          class="input"
          password
          placeholder="初始密码找教练要"
          placeholder-class="ph"
          :adjust-position="true"
          @confirm="submit"
        />
      </view>

      <view v-if="err" class="err">{{ err }}</view>

      <button class="btn tap" :disabled="loading" @tap="submit">
        {{ loading ? '登录中…' : '登录' }}
      </button>

      <text class="tip">账号由教练在管理端发放，没有自助注册</text>
    </view>

    <view class="theme-btn tap" @tap="toggleTheme">
      <text>{{ theme === 'dark' ? '☀ 浅色' : '☾ 深色' }}</text>
    </view>
  </view>
</template>

<script setup lang="ts">
/**
 * 登录页。
 *
 * 为什么不做微信一键登录：
 * 后端 /api/auth/wx 还没实现（要 AppID + AppSecret + 服务端 code2session），
 * 现在硬写 wx.login 只会拿到一个没人验的 code。
 * 接口留了口子，等小程序主体下来再补，届时这个页面加一个「微信一键登录」按钮即可。
 */
import { ref, computed } from 'vue';
import { login } from '../../api';
import { applyLogin } from '../../stores/session';
import { theme, toggleTheme } from '../../stores/theme';

const rootClass = computed(() => `page theme-${theme.value}`);
const username = ref('');
const password = ref('');
const loading = ref(false);
const err = ref('');

async function submit() {
  if (loading.value) return;
  err.value = '';

  if (!username.value.trim()) {
    err.value = '先填用户名';
    return;
  }
  if (!password.value) {
    err.value = '再填密码';
    return;
  }

  loading.value = true;
  try {
    const resp = await login(username.value.trim(), password.value);
    if (resp.mustChangePassword) {
      // 初始密码必须先改，否则退出登录后密码还是那个一次性密码
      uni.showModal({
        title: '请先改密码',
        content: '这是初始密码，改完再进。',
        showCancel: false
      });
    }
    applyLogin(resp);
    uni.reLaunch({ url: '/pages/index/index' });
  } catch (e) {
    err.value = (e as Error).message || '登录失败';
  } finally {
    loading.value = false;
  }
}
</script>

<style scoped>
.hero {
  padding: 180rpx 48rpx 60rpx;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
}

.ball {
  width: 88rpx;
  height: 88rpx;
  border-radius: 50%;
  background: var(--brick);
  position: relative;
  overflow: hidden;
  margin-bottom: 36rpx;
  box-shadow: 0 12rpx 36rpx var(--brick-soft);
}

.ball-line {
  position: absolute;
  border: 3rpx solid rgba(255, 255, 255, 0.55);
  border-radius: 50%;
}
.ball-line.l1 {
  width: 88rpx;
  height: 88rpx;
  left: -26rpx;
  top: 6rpx;
}
.ball-line.l2 {
  width: 88rpx;
  height: 88rpx;
  right: -26rpx;
  top: 6rpx;
}
.ball-line.l3 {
  width: 100rpx;
  height: 40rpx;
  left: -6rpx;
  bottom: -18rpx;
}

.brand {
  font-size: 64rpx;
  font-weight: 800;
  letter-spacing: 4rpx;
  color: var(--ink);
}

.sub {
  margin-top: 14rpx;
  font-size: 26rpx;
  color: var(--ink-3);
  letter-spacing: 1rpx;
}

.form {
  margin: 0 48rpx;
  padding: 48rpx 40rpx 36rpx;
}

.field {
  margin-bottom: 32rpx;
}

.label {
  display: block;
  font-size: 24rpx;
  color: var(--ink-3);
  margin-bottom: 12rpx;
  letter-spacing: 1rpx;
}

.input {
  height: 88rpx;
  background: var(--card-2);
  border-radius: 16rpx;
  padding: 0 24rpx;
  font-size: 30rpx;
  color: var(--ink);
}

.ph {
  color: var(--ink-3);
  font-size: 26rpx;
}

.err {
  color: var(--brick);
  font-size: 24rpx;
  margin-bottom: 20rpx;
}

.btn {
  margin-top: 8rpx;
  height: 92rpx;
  line-height: 92rpx;
  border-radius: 16rpx;
  background: var(--navy);
  color: #fff;
  font-size: 30rpx;
  font-weight: 600;
  letter-spacing: 2rpx;
}

.btn[disabled] {
  opacity: 0.6;
}

.tip {
  display: block;
  margin-top: 28rpx;
  text-align: center;
  font-size: 22rpx;
  color: var(--ink-3);
}

.theme-btn {
  margin: 60rpx auto 0;
  width: 180rpx;
  height: 64rpx;
  line-height: 64rpx;
  text-align: center;
  border-radius: 32rpx;
  border: 1rpx solid var(--line);
  font-size: 24rpx;
  color: var(--ink-2);
}
</style>
