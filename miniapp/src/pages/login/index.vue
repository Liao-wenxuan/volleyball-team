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
      <view class="field" @tap="focusField('user')">
        <text class="label">用户名</text>
        <input
          v-model="username"
          class="input"
          :class="{ focused: activeField === 'user' }"
          placeholder="教练发给你的账号"
          placeholder-class="ph"
          :adjust-position="true"
        />
      </view>
      <view class="field" @tap="focusField('pass')">
        <text class="label">密码</text>
        <input
          v-model="password"
          class="input"
          :class="{ focused: activeField === 'pass' }"
          password
          placeholder="初始密码找教练要"
          placeholder-class="ph"
          :adjust-position="true"
          @confirm="submit"
        />
      </view>

      <view v-if="err" class="err">{{ err }}</view>

      <!--
        字母浮现按钮。
        原版是 :hover 触发 —— 手机上没有 hover，照搬等于动画永远不播。
        改成 touchstart/touchend 加 .reveal class：手指按住时白底字滑下去、
        笔画从上下交错浮上来，松手恢复。加载中锁定为 reveal 态。
      -->
      <button
        class="btn-53"
        :class="{ reveal: pressed || loading }"
        :disabled="loading"
        @touchstart="pressed = true"
        @touchend="pressed = false"
        @touchcancel="pressed = false"
        @tap="submit"
      >
        <view class="original">{{ loading ? '登录中' : '登录' }}</view>
        <view class="letters">
          <text v-for="(c, i) in (loading ? '登录中' : '登录')" :key="i" :style="{ transitionDelay: i * 100 + 'ms' }">{{ c }}</text>
        </view>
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
 *
 * 输入框交互（面试可讲）：
 * - focus 反馈用 :focus 伪类直接打在原生 input 上。踩过的坑：用 @focus 加 class
 *   在 uni-app H5 下不触发（事件绑在外层 uni-input），实测 tap 后原生 input 有焦点
 *   但 class 没加上。绕开框架事件层，用浏览器原生伪类最可靠。
 * - 边框和阴影用 transition: all cubic-bezier(0.19,1,0.22,1)，
 *   这条曲线起步极快、收尾极慢，是「顺滑」而不是「弹」。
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
const pressed = ref(false);
const activeField = ref('');
function focusField(f: string) { activeField.value = f; }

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
    pressed.value = false;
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
.ball-line.l1 { width: 88rpx; height: 88rpx; left: -26rpx; top: 6rpx; }
.ball-line.l2 { width: 88rpx; height: 88rpx; right: -26rpx; top: 6rpx; }
.ball-line.l3 { width: 100rpx; height: 40rpx; left: -6rpx; bottom: -18rpx; }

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

.form { margin: 0 48rpx; padding: 48rpx 40rpx 36rpx; }
.field { margin-bottom: 32rpx; }
.label {
  display: block;
  font-size: 24rpx;
  color: var(--ink-3);
  margin-bottom: 12rpx;
  letter-spacing: 1rpx;
}

/*
 * 输入框：原样式是 px，这里 ×2 换成 rpx（750rpx = 375px 设计稿）。
 * 边框 hover/focus 用 focused class 驱动，不用 :focus 伪类 —— 
 * uni-app 的 input 编译后是自定义元素，伪类在部分 WebView 不可靠。
 */
.input {
  width: 100%;
  height: 90rpx;
  padding: 24rpx;
  border-radius: 24rpx;
  border: 3rpx solid lightgrey;
  outline: none;
  background: transparent;
  font-size: 30rpx;
  color: var(--ink);
  transition: all 0.3s cubic-bezier(0.19, 1, 0.22, 1);
  box-shadow: 0 0 40rpx -36px rgba(0, 0, 0, 0.5);
}
/*
 * focus 反馈用 :focus 伪类打在原生 input 上，并加 :deep 穿透 scoped。
 * 两个坑都踩过：
 * 1. @focus 加 class —— uni-app 把事件绑在外层 uni-input，原生 input 拿到焦点
 *    时组件的 @focus 未必触发（实测 tap 后 class 没加上）
 * 2. .input:focus —— scoped 编译成 .input[data-v-xxx]:focus，但 data-v 属性在
 *    外层 uni-input 上、原生 input 没有，规则匹配不到（实测 :focus=true 但样式没变）
 * :deep 绕过这两层，直接命中浏览器原生焦点状态。
 */

.input.focused {
  border: 4rpx solid var(--navy);
  box-shadow: 0 0 40rpx -34px rgba(20, 33, 61, 0.45);
}
.ph { color: var(--ink-3); font-size: 26rpx; }

.err { color: var(--brick); font-size: 24rpx; margin-bottom: 20rpx; }

/*
 * 字母浮现按钮（基于 btn-53，做了移动端改造）：
 * - 触发从 :hover 改成 .reveal class，由 touchstart 加上 —— 手机没有 hover
 * - 底色用球队藏青，不是原版的纯黑，和整体主题一致
 * - 中文按字拆，错开 100ms 逐个浮上来
 */
.btn-53 {
  -webkit-tap-highlight-color: transparent;
  -webkit-appearance: none;
  border: 2rpx solid var(--navy);
  border-radius: 999rpx;
  box-sizing: border-box;
  display: flex;
  align-items: center;
  justify-content: center;
  font-weight: 900;
  overflow: hidden;
  height: 100rpx;
  margin-top: 8rpx;
  padding: 0;
  position: relative;
  background: var(--navy);
  color: #fff;
}
.btn-53[disabled] { cursor: default; opacity: 0.75; }

.btn-53 .original {
  background: var(--card);
  color: var(--navy);
  display: flex;
  align-items: center;
  justify-content: center;
  inset: 0;
  position: absolute;
  font-size: 30rpx;
  letter-spacing: 4rpx;
  transition: transform 0.2s cubic-bezier(0.87, 0, 0.13, 1);
}
.btn-53.reveal .original { transform: translateY(100%); }

.btn-53 .letters { display: inline-flex; gap: 6rpx; }
.btn-53 .letters text {
  font-size: 30rpx;
  opacity: 0;
  transform: translateY(-30rpx);
  transition: transform 0.2s cubic-bezier(0.87, 0, 0.13, 1), opacity 0.2s;
}
.btn-53 .letters text:nth-child(2n) { transform: translateY(30rpx); }
.btn-53.reveal .letters text { opacity: 1; transform: translateY(0); }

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
