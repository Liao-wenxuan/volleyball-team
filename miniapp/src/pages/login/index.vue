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

      <!--
        错误提示绝对定位在按钮上方的留白里，不占布局高度。
        原因：如果让它挤在文档流里，报错瞬间按钮会往下跳，而手指往往还停在按钮上，
        按钮在指下移动比抖动更让人慌。留白是提前用 .cta 的 margin-top 换来的。
      -->
      <view class="cta">
        <view v-if="err" class="err">{{ err }}</view>
        <!--
          主按钮：实心胶囊 + 三层反馈，都围绕「按下去发生了什么」
          1. 按下：下沉 5rpx、缩到 0.975、压暗 6%、阴影收紧 —— 物理按键的位移感
          2. 涟漪：从手指落点扩散一团光斑 —— 告诉手指「按到的是这里」
          3. 被拒：横向抖动 460ms —— 视线不用离开按钮就知道没进去
          提交中把文字换成三点脉冲，再扫一道高光：表达「在等服务器」，
          而不是「按钮卡死了」。高光用 --btn-ink 画，深浅主题都看得见。
        -->
        <button
          class="login-btn"
          :class="{ pressed, loading, shake: shaking }"
          :disabled="loading"
          :aria-label="loading ? '登录中' : '登录'"
          hover-class="none"
          @touchstart="onPressStart"
          @mousedown="onPressStart"
          @touchend="pressed = false"
          @touchcancel="pressed = false"
          @mouseup="pressed = false"
          @mouseleave="pressed = false"
          @tap="submit"
        >
          <view v-for="r in ripples" :key="r.id" class="ripple" :style="rippleStyle(r)" />
          <text v-if="!loading" class="btn-label">登 录</text>
          <view v-else class="dots">
            <view class="dot" />
            <view class="dot" />
            <view class="dot" />
          </view>
          <view class="sheen" />
        </button>
      </view>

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
 * - 焦点态不能用 :focus 伪类，也不能靠 @focus：uni-app 把 input 编译成
 *   <uni-input> 套原生 <input>，class 落在外层、真实 input 的 class 是 uni-input-input，
 *   scoped 的 .input:focus 编译成 .input[data-v-xxx]:focus，属性在 uni-input 上，
 *   规则匹配不到原生 input（实测 :focus 为 true 但边框没变）。@focus 同理绑在外层。
 *   最终改成外层 field 的 @tap 切 activeField，用 class 驱动样式 —— 绕开框架封装层。
 * - 边框和阴影用 cubic-bezier(0.19,1,0.22,1)，起步极快、收尾极慢，是「顺滑」不是「弹」。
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

/* ---------- 按钮反馈 ---------- */

type Ripple = { id: number; x: number; y: number; d: number };
const ripples = ref<Ripple[]>([]);
const shaking = ref(false);
let seq = 0;
let lastTouch = 0;
let shakeTimer: ReturnType<typeof setTimeout> | null = null;

/**
 * 按下：记录按压态 + 在落点播一圈涟漪。
 * 落点用 getBoundingClientRect 换算成按钮内坐标 —— 涟漪从手指位置扩散，
 * 而不是永远从正中间冒出来，这是「按到了」最直接的证据。
 * 降级：拿不到 rect（小程序端 currentTarget 是普通对象）就退回中心点。
 */
function onPressStart(e: any) {
  const isTouch = !!(e.touches && e.touches.length);
  if (isTouch) lastTouch = Date.now();
  // 触摸结束后浏览器会补发一次 mousedown，别让它再放一圈涟漪
  else if (Date.now() - lastTouch < 700) return;

  pressed.value = true;
  if (loading.value) return;

  const pt = isTouch ? e.touches[0] : e;
  let x = 160;
  let y = 52;
  let w = 320;
  let h = 104;
  const rect = buttonRect(e);
  if (rect) {
    w = rect.width;
    h = rect.height;
    x = (pt.clientX ?? rect.left + w / 2) - rect.left;
    y = (pt.clientY ?? rect.top + h / 2) - rect.top;
  }
  // 直径本来取「到最远角的距离 ×2」，实测那样会整块按钮一起发白，像蒙了层膜；
  // 改成以按钮高度为基准封顶，让光斑只停在指尖周围，才是「按下去亮了一下」
  const reach = Math.hypot(Math.max(x, w - x), Math.max(y, h - y));
  const d = Math.min(reach * 2, h * 2.4);

  const id = ++seq;
  ripples.value.push({ id, x, y, d });
  setTimeout(() => {
    ripples.value = ripples.value.filter((r) => r.id !== id);
  }, 640);
}

/**
 * 取按钮在视口里的盒子。
 * 踩坑：uni-app H5 把事件重包了一层，handler 里的 currentTarget 只有
 * { id, dataset, offsetTop, offsetLeft }，没有 getBoundingClientRect —— 原生监听器里
 * 才有（同一个事件对象，两套壳）。所以 H5 直接查 DOM，小程序端查不到就退回中心点，
 * 涟漪位置略偏不影响可用性。
 */
function buttonRect(e: any): { left: number; top: number; width: number; height: number } | null {
  const el = e?.currentTarget;
  if (el && typeof el.getBoundingClientRect === 'function') return el.getBoundingClientRect();
  if (typeof document !== 'undefined') {
    const dom = document.querySelector('.login-btn') as HTMLElement | null;
    if (dom) return dom.getBoundingClientRect();
  }
  return null;
}

function rippleStyle(r: Ripple) {
  return { width: `${r.d}px`, height: `${r.d}px`, left: `${r.x}px`, top: `${r.y}px` };
}

/** 先摘 class 再下一帧加回来，连续两次报错也能重新播放动画 */
function shake() {
  if (shakeTimer) clearTimeout(shakeTimer);
  shaking.value = false;
  setTimeout(() => {
    shaking.value = true;
    shakeTimer = setTimeout(() => (shaking.value = false), 520);
  }, 20);
}

function fail(msg: string) {
  err.value = msg;
  shake();
}

async function submit() {
  if (loading.value) return;
  err.value = '';

  if (!username.value.trim()) {
    fail('先填用户名');
    return;
  }
  if (!password.value) {
    fail('再填密码');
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
    const x = e as Error & { status?: number };
    // 登录接口的 401 只可能是账号密码不对。网关直接回裸 401（没有 message）时
    // 请求层会给到「HTTP 401」，这种话不能给用户看，统一换成能看懂的
    fail(x.status === 401 ? '用户名或密码不对' : x.message || '登录失败');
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
 * 输入框。
 * 两个尺寸坑都是量出来的，不是猜的：
 * 1. uni-input 默认 content-box。只写 width:100% 的话，宽度是 100% + 左右 padding
 *    + 边框，实测 323px，而卡片内容区只有 296px —— 输入框直接顶穿卡片右边（右边缘
 *    370 > 卡片 365）。这就是「输入框跑出边框」的真凶。必须 box-sizing: border-box。
 * 2. 高度同理：height 90rpx 叠加 padding 24rpx×2 后实际 74px，像块砖。改成定高 92rpx
 *    并把内层 input 撑满，才是 48px 的正常输入框。
 * 3. 焦点态用 .focused class（原因见文件头注释），不用 :focus。
 * 4. 内层 input 字号固定 16px：iOS 上小于 16px 时一聚焦就自动放大页面。
 */
.input {
  display: block;
  box-sizing: border-box;
  width: 100%;
  height: 92rpx;
  padding: 0 26rpx;
  border-radius: 20rpx;
  border: 2rpx solid var(--input-line);
  background: var(--card);
  color: var(--ink);
  overflow: hidden;
  outline: none;
  transition: border-color 0.25s cubic-bezier(0.19, 1, 0.22, 1), box-shadow 0.25s cubic-bezier(0.19, 1, 0.22, 1);
}

/* 真正的 <input> 在里层，不撑满的话点上半截没反应、光标也不在中间 */
.input :deep(.uni-input-wrapper),
.input :deep(.uni-input-input) {
  height: 100%;
}
.input :deep(.uni-input-input) {
  background: transparent;
  color: var(--ink);
  font-size: 16px;
  caret-color: var(--navy);
}

/*
 * Chrome 自动填充会往 input 上刷一块浅蓝底，把整个输入框糊成蓝色（截图里就是这个）。
 * :autofill 的底色改不动，只能用超大内阴影盖住；文字色也得单独给，
 * 因为 -webkit-text-fill-color 的优先级高于 color。
 */
.input :deep(.uni-input-input:-webkit-autofill) {
  -webkit-text-fill-color: var(--ink);
  -webkit-box-shadow: 0 0 0 1000px var(--card) inset;
  caret-color: var(--ink);
}

/* 聚焦：描边变藏青 + 一圈很淡的外环，比加粗边框更稳（不会让布局抖 1px） */
.input.focused {
  border-color: var(--navy);
  box-shadow: 0 0 0 6rpx var(--navy-soft);
}

.ph { color: var(--ink-3); font-size: 26rpx; }

.err {
  position: absolute;
  left: 8rpx;
  bottom: calc(100% + 14rpx);
  display: flex;
  align-items: center;
  gap: 10rpx;
  color: var(--brick);
  font-size: 24rpx;
  line-height: 1.2;
  white-space: nowrap;
  animation: err-in 0.18s ease-out;
}
.err::before {
  content: '';
  width: 8rpx;
  height: 8rpx;
  border-radius: 50%;
  background: var(--brick);
  flex: none;
}

@keyframes err-in {
  from { opacity: 0; transform: translateY(-6rpx); }
}

.cta {
  position: relative;
  /* 上面这截留白是给错误提示预留的，报错时按钮不会往下跳 */
  margin-top: 56rpx;
}

/*
 * 主按钮。
 * 一开始搬了一个开源按钮（描边胶囊 + 字母上下浮现），上机之后发现两个问题：
 * 描边在浅色卡片上太轻、按下去只有文字在动，像装饰而不是操作。
 * 改回实心胶囊：底色够重，按下时整个按钮下沉才有「按到一块实体」的手感。
 */
.login-btn {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  height: 104rpx;
  padding: 0;
  border: none;
  border-radius: 999rpx;
  overflow: hidden;
  /* 叠一层很浅的上亮下暗，避免整块纯色在浅色卡片上显得像色块贴纸 */
  background-color: var(--navy);
  background-image: linear-gradient(180deg, rgba(255, 255, 255, 0.1), rgba(255, 255, 255, 0) 45%, rgba(0, 0, 0, 0.1));
  color: var(--btn-ink);
  line-height: 1;
  box-shadow: var(--btn-shadow), inset 0 2rpx 0 rgba(255, 255, 255, 0.16);
  /* 曲线前段快、后段慢：按下瞬间跟手，回弹不拖沓 */
  transition: transform 0.16s cubic-bezier(0.2, 0.8, 0.3, 1), box-shadow 0.16s ease, filter 0.16s ease;
  -webkit-tap-highlight-color: transparent;
}

/* uni-button 默认带一条 ::after 描边，实心按钮不需要 */
.login-btn::after { border: none; }

/* disabled 时 uni 会把底色刷成灰、透明度打七折，这里按加载态自己的规则来
   （只覆盖 background-color，渐变那层留着，加载态和常态才长得一样） */
.login-btn[disabled] {
  opacity: 1;
  background-color: var(--navy);
  color: var(--btn-ink);
}

/* :active 兜住鼠标和部分 WebView；.pressed 兜住 touchstart（原生更跟手） */
.login-btn.pressed:not(.loading),
.login-btn:active:not(.loading) {
  transform: translateY(5rpx) scale(0.975);
  box-shadow: var(--btn-shadow-press), inset 0 2rpx 0 rgba(255, 255, 255, 0.1);
  filter: brightness(0.94);
}

.btn-label {
  position: relative;
  z-index: 2;
  font-size: 32rpx;
  font-weight: 700;
  letter-spacing: 10rpx;
  /* letter-spacing 会在最后一个字右边也留一份间距，不加 text-indent 视觉重心偏左 */
  text-indent: 10rpx;
  color: var(--btn-ink);
}

/* 加载态：三点脉冲，代替「登录中」四个字 —— 动的东西比文字更能表达在跑 */
.dots {
  position: relative;
  z-index: 2;
  display: flex;
  align-items: center;
  gap: 14rpx;
}
.dot {
  width: 16rpx;
  height: 16rpx;
  border-radius: 50%;
  background: var(--btn-ink);
  animation: dot 0.9s ease-in-out infinite;
}
.dot:nth-child(2) { animation-delay: 0.12s; }
.dot:nth-child(3) { animation-delay: 0.24s; }

@keyframes dot {
  0%, 100% { opacity: 0.35; transform: translateY(0) scale(0.8); }
  35% { opacity: 1; transform: translateY(-8rpx) scale(1); }
}

/* 加载态的斜向高光，扫过一遍约 1.15s，暗示还在等服务器 */
.sheen {
  position: absolute;
  top: 0;
  bottom: 0;
  left: 0;
  z-index: 1;
  width: 45%;
  opacity: 0;
  pointer-events: none;
  background: linear-gradient(100deg, transparent, var(--btn-ink), transparent);
}
.login-btn.loading .sheen {
  opacity: 0.26;
  animation: sheen 1.15s linear infinite;
}

@keyframes sheen {
  from { transform: translateX(-120%); }
  to { transform: translateX(340%); }
}

/* 涟漪：从落点扩散，尺寸由 JS 按「到最远角的距离」算好传进来。
 * 用径向渐变而不是实心圆 —— 实心圆在这么矮的按钮上会像一层洗白的膜，
 * 渐变到边缘是透明的，看起来才是「指尖泛了一下光」。 */
.ripple {
  position: absolute;
  z-index: 1;
  border-radius: 50%;
  pointer-events: none;
  background: radial-gradient(circle closest-side, var(--btn-ink) 0%, transparent 100%);
  transform: translate(-50%, -50%) scale(0);
  animation: ripple 0.5s ease-out forwards;
}

@keyframes ripple {
  0% { transform: translate(-50%, -50%) scale(0.25); opacity: 0.5; }
  100% { transform: translate(-50%, -50%) scale(1); opacity: 0; }
}

/* 登录被拒时抖一下：横向衰减，模拟「撞了一下」而不是「在晃」 */
.login-btn.shake {
  animation: shake 0.46s cubic-bezier(0.36, 0.07, 0.19, 0.97);
}

@keyframes shake {
  0%, 100% { transform: translateX(0); }
  14% { transform: translateX(-12rpx); }
  30% { transform: translateX(10rpx); }
  46% { transform: translateX(-8rpx); }
  62% { transform: translateX(6rpx); }
  78% { transform: translateX(-4rpx); }
  90% { transform: translateX(2rpx); }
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
