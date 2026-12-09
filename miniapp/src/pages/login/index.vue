<template>
  <view :class="rootClass" class="stage">
    <!--
      背景是一块舞台：顶部一束主光、左下暖反射、右上冷反射、底部压暗，
      再叠一层点阵并用径向遮罩吃掉边缘。
      为什么不做成纯色：卡片要在 3D 里倾，背景太平的话倾起来像在贴纸上面转，
      有层次的背景才会让人相信卡片是浮着的。
    -->
    <view class="bg" />

    <view class="scene">
      <view class="deck" :class="{ lift: success }" :style="deckStyle">
        <!-- 投影：跟着倾角反方向挪，等于「光在上面」 -->
        <view class="cast" />

        <view class="chip c1"><text class="chip-t">12</text></view>
        <view class="chip c2">
          <svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round">
            <circle cx="16" cy="16" r="13" />
            <path d="M3.4 12.6c8.4 2.4 17 2 25-3.4M5.6 25C9 15 14.6 9.2 24.2 5.8M16.8 2.8c-2.6 8.6-2.4 18.6 1.4 26.4" />
          </svg>
        </view>
        <view class="chip c3"><text class="chip-t">二传 · SETTER</text></view>
        <view class="chip c4">
          <view class="bar" style="height: 40%" />
          <view class="bar" style="height: 70%" />
          <view class="bar" style="height: 52%" />
          <view class="bar" style="height: 88%" />
        </view>

        <view
          class="card"
          :class="{ 'is-err': recoiling, ok: success }"
          @touchstart="holdTilt"
          @touchend="releaseTilt"
          @touchcancel="releaseTilt"
          @mousedown="holdTilt"
          @mouseup="releaseTilt"
        >
          <view class="glare" />

          <view class="head">
            <view class="logo">
              <svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round">
                <circle cx="16" cy="16" r="13.2" />
                <path d="M3.2 12.4c8.4 2.6 17.2 2.2 25.4-3.4M5.4 25.4C9 15 14.6 9 24.4 5.6M16.6 2.6c-2.6 8.6-2.4 18.6 1.4 26.6" />
              </svg>
            </view>
            <view class="head-txt">
              <text class="h-t">VOLLEYBALL TEAM</text>
              <text class="h-s">队员端</text>
            </view>
          </view>

          <text class="h1">今天也<text class="accent">练一练</text></text>
          <text class="sub">登录后查看本周训练与请假记录</text>

          <view class="field" :class="{ filled: username.length > 0 }" @tap="focusField(0)">
            <input
              v-model="username"
              class="input"
              type="text"
              placeholder=" "
              placeholder-class="ph"
              :adjust-position="true"
              @confirm="submit"
            />
            <text class="lab">姓名</text>
          </view>

          <view class="field" :class="{ filled: password.length > 0 }" @tap="focusField(1)">
            <input
              v-model="password"
              class="input"
              password
              placeholder=" "
              placeholder-class="ph"
              :adjust-position="true"
              @confirm="submit"
            />
            <text class="lab">队服号码</text>
          </view>

          <view class="cta">
            <text v-if="err" class="err">{{ err }}</text>
            <button
              class="go"
              :class="{ pressed, loading }"
              :aria-label="loading ? '登录中' : '登录'"
              hover-class="none"
              @touchstart="pressed = true"
              @mousedown="pressed = true"
              @touchend="pressed = false"
              @touchcancel="pressed = false"
              @mouseup="pressed = false"
              @mouseleave="pressed = false"
              @tap="submit"
            >
              <view class="face">
                <view class="shine" />
                <text class="tx">登 录</text>
                <view class="lds">
                  <view class="lds-dot" />
                  <view class="lds-dot" />
                  <view class="lds-dot" />
                </view>
              </view>
            </button>
          </view>

          <text class="foot">账号是姓名，密码是队服号码</text>

          <view class="pop" :class="{ on: success }">
            <view class="pop-in">
              <view class="tick">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M4.5 12.5 9.5 17.5 19.5 6.5" />
                </svg>
              </view>
              <text class="pop-t">欢迎归队</text>
              <text class="pop-s">{{ successName }}</text>
            </view>
          </view>
        </view>
      </view>
    </view>

    <!--
      体感开关。这不是装饰：iOS 13+ 的 DeviceOrientationEvent.requestPermission()
      必须挂在一次真实点击里，没有这个按钮，iPhone 上陀螺仪永远拿不到数据。
    -->
    <view class="sense tap" :class="{ on: senseOn, mute: senseMute }" @tap="toggleSense">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <rect x="7" y="2.5" width="10" height="19" rx="2.6" />
        <path d="M11 18.6h2" />
      </svg>
      <text>{{ senseText }}</text>
    </view>

    <view class="theme-btn tap" @tap="toggleTheme">
      <text>{{ theme === 'dark' ? '☀ 浅色' : '☾ 深色' }}</text>
    </view>

    <view
      v-for="c in confs"
      :key="c.id"
      class="conf"
      :style="{ left: c.x + 'px', top: c.y + 'px', background: c.color, '--dx': c.dx + 'px', '--dy': c.dy + 'px', '--rot': c.rot + 'deg', animationDelay: c.delay + 'ms' }"
    />
  </view>
</template>

<script setup lang="ts">
/**
 * 登录页 —— 「立体切片」。
 *
 * 整页的核心是一条倾斜管线：输入只改 tx/ty 两个目标角度，requestAnimationFrame
 * 里做插值 + 弹簧，最后落到 deck 的 CSS 变量上。所以鼠标、陀螺仪、甩动三者
 * 共用同一个出口，切换输入源不会跳。
 *
 * 三个关键取舍：
 * 1. 每帧只改 deck 上的 4 个 CSS 变量（--rx/--ry/--gx/--gy），漂浮片的位移在 CSS 里
 *    用 calc(var(--ry) * 系数) 算。如果改成在 JS 里逐个 set 每个片，一帧要触发 5 次
 *    响应式更新，手机上白掉帧。变量只写一次，整个子树的 transform 由 CSS 自己算。
 * 2. 陀螺仪用「相对开启那一刻的增量」，不用绝对角度。否则躺着举手机、或者本来斜着
 *    拿，开体感的一瞬间卡片就歪到一边。
 * 3. 卡片自己绝不能同时写 transform-style: preserve-3d 和 overflow: hidden ——
 *    规范里是未定义行为，Chromium 带 transform 时会整层不绘制（只剩一圈投影）。
 *    preserve-3d 只放在 deck 上，卡片只管裁切。
 *
 * 输入框的坑沿用上一版结论：uni-app 把 input 编译成 <uni-input> 套原生 <input>，
 * class 落在外层，:focus 匹配不到真实的 input。焦点态改用 .field:focus-within ——
 * focus-within 判断的是「后代里有谁被聚焦」，作用在外层 view 上，所以能生效。
 */
import { ref, computed, onMounted, onUnmounted } from 'vue';
import { login } from '../../api';
import { applyLogin } from '../../stores/session';
import { theme, toggleTheme } from '../../stores/theme';

const rootClass = computed(() => `page theme-${theme.value}`);

const username = ref('');
const password = ref('');
const loading = ref(false);
const err = ref('');
const pressed = ref(false);
const recoiling = ref(false);
const success = ref(false);
const successName = ref('');

/**
 * 浏览器/密码管理器的自动填充只改 DOM 的 value，不发 input 事件，
 * uni 的 v-model 收不到 —— .filled 就不生效，浮动标签于是压在填好的内容上。
 * 从原生 input 反读一次；只在模型为空时补，避免覆盖用户正在敲的字。
 */
function syncNativeValues() {
  if (typeof document === 'undefined') return;
  const els = document.querySelectorAll<HTMLInputElement>('.field .uni-input-input');
  if (els[0]?.value && !username.value) username.value = els[0].value;
  if (els[1]?.value && !password.value) password.value = els[1].value;
}

/* ══════════════ 倾斜引擎 ══════════════ */

const deckStyle = ref('--rx:0;--ry:0;--gx:50%;--gy:42%');

let tx = 0, ty = 0;         // 目标角度
let cx = 0, cy = 0;         // 插值后的角度
let rafId = 0;
const clampN = (v: number, m: number) => Math.max(-m, Math.min(m, v));

// 甩动弹簧：外力给速度，弹簧拉回原位，阻尼吃掉余振
let svx = 0, svy = 0, sx = 0, sy = 0;

// 手指正按在卡片上时冻结倾斜：3D 一直在微动，按下到抬起之间按钮会从指腹底下
// 溜走，touch 起点/终点落在不同元素，iOS 直接不派发 tap（点了没反应）。
// 冻结时把卡片钉在当前角度，松手再恢复跟随。
let frozen = false;
let releaseTimer = 0;

function frame() {
  if (frozen) { rafId = 0; return; }
  cx += (tx - cx) * 0.11;
  cy += (ty - cy) * 0.11;

  // k=.085 / 阻尼 .905 → 一个来回约 360ms，余振一秒停。
  // k 调大会变成 10Hz 的高频抖动，位移只剩 1°，肉眼根本看不出「晃」
  svx = (svx - sx * 0.085) * 0.905;
  svy = (svy - sy * 0.085) * 0.905;
  sx += svx;
  sy += svy;
  sx = clampN(sx, 8.5);
  sy = clampN(sy, 7);

  // 倾角和甩动各自限幅后再对总和封顶，不然叠加到 20°，整张卡像要翻过去
  const rotY = clampN(cx + sx, 17);
  const rotX = clampN(cy + sy, 15);

  deckStyle.value =
    `--rx:${rotX.toFixed(2)};--ry:${rotY.toFixed(2)};` +
    `--gx:${(50 + rotY * 8).toFixed(1)}%;--gy:${(42 - rotX * 7).toFixed(1)}%`;

  const moving =
    Math.abs(tx - cx) > 0.03 || Math.abs(ty - cy) > 0.03 ||
    Math.abs(sx) > 0.02 || Math.abs(sy) > 0.02 ||
    Math.abs(svx) > 0.02 || Math.abs(svy) > 0.02;
  rafId = moving ? requestAnimationFrame(frame) : 0;
}

function kick() {
  if (!rafId && !frozen) rafId = requestAnimationFrame(frame);
}

/** 手指/鼠标按到卡片上：立刻停住 rAF，把倾斜钉在当前角度，按钮不再从指腹下溜走 */
function holdTilt() {
  frozen = true;
  if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
}

/**
 * 松手后延迟恢复。不立刻解冻：立刻恢复会让卡片在 touchend→click 之间又开始动，
 * 等于把刚才修的问题重现一遍。140ms 够 tap 派发完，人眼又感觉不到卡。
 */
function releaseTilt() {
  setTimeout(() => {
    frozen = false;
    // 冻结期间陀螺仪数据仍在到，tx/ty 已经攒着新角度；重新 kick 一次接上
    kick();
  }, 140);
}

/** 点输入框的任意位置（含浮动标签）都把焦点送到真正的原生 input */
function focusField(index: number) {
  if (typeof document === 'undefined') return;
  const el = document.querySelectorAll<HTMLInputElement>('.field .uni-input-input')[index];
  el?.focus();
}

/* ── 输入源 A：指针（桌面预览 / 没有陀螺仪的手机） ── */
function onPointer(e: PointerEvent) {
  if (gyroOn.value) return;              // 体感开着就别让手指和陀螺仪打架
  tx = (e.clientX / window.innerWidth - 0.5) * 15;
  ty = -(e.clientY / window.innerHeight - 0.5) * 11;
  kick();
}
function onPointerLeave() {
  if (gyroOn.value) return;
  tx = 0;
  ty = 0;
  kick();
}

/* ── 输入源 B：陀螺仪 ── */
const gyroOn = ref(false);
const senseOn = ref(false);
const senseMute = ref(false);
const senseText = ref('轻摇手机 · 打开体感');

let baseSet = false;
let b0 = 0, g0 = 0;
let gyroTimer: ReturnType<typeof setTimeout> | null = null;
let lastMag = 0;
let lastShake = 0;

function say(mode: 'on' | 'mute' | '', text: string) {
  senseOn.value = mode === 'on';
  senseMute.value = mode === 'mute';
  senseText.value = text;
}

function readOrient(e: DeviceOrientationEvent) {
  if (e.beta == null && e.gamma == null) return;

  if (!baseSet) {
    // 第一帧只用来取基准，不产生位移；顺手清掉指针留下的倾角
    b0 = e.beta || 0;
    g0 = e.gamma || 0;
    baseSet = true;
    if (gyroTimer) clearTimeout(gyroTimer);
    tx = 0;
    ty = 0;
    kick();
    say('on', '体感已开启 · 倾斜试试');
    return;
  }

  let dB = (e.beta || 0) - b0;
  let dG = (e.gamma || 0) - g0;

  // 横屏时 beta / gamma 的两个轴互换，按屏幕角度换回来
  const a = (screen.orientation && screen.orientation.angle) || 0;
  if (a === 90 || a === 270) {
    const t = dB;
    dB = a === 90 ? dG : -dG;
    dG = a === 90 ? -t : t;
  }

  // 按「手机是一扇窗」映射：往右压看见卡片左侧，和指针右移同向
  tx = clampN(dG * 1.15, 13);
  ty = clampN(dB * 0.85, 11);
  if (!rafId && (Math.abs(tx - cx) > 0.05 || Math.abs(ty - cy) > 0.05)) kick();
}

function readMotion(e: DeviceMotionEvent) {
  const a = e.accelerationIncludingGravity;
  if (!a) return;

  const mag = Math.hypot(a.x || 0, a.y || 0, a.z || 0);
  if (!lastMag) {
    // 第一帧只当基准，否则一开体感卡片先自己抖一下
    lastMag = mag;
    return;
  }
  const jolt = Math.abs(mag - lastMag);
  lastMag = mag;

  const now = performance.now();
  if (jolt > 9 && now - lastShake > 180) {
    lastShake = now;
    // 方向取反：甩出去的一瞬，卡片因为惯性「慢半拍」往反方向倒
    svx = clampN(svx - (a.x || 0) * 0.135, 2.4);
    svy = clampN(svy + (a.y || 0) * 0.1, 2.0);
    kick();
  }
}

async function toggleSense() {
  if (typeof window === 'undefined') return;
  if (gyroOn.value) {
    gyroOn.value = false;
    baseSet = false;
    window.removeEventListener('deviceorientation', readOrient, true);
    window.removeEventListener('devicemotion', readMotion, true);
    if (gyroTimer) clearTimeout(gyroTimer);
    tx = 0;
    ty = 0;
    kick();
    say('', '轻摇手机 · 打开体感');
    return;
  }

  const DOE = (window as any).DeviceOrientationEvent;
  if (!DOE) {
    say('mute', '这个浏览器没有体感');
    return;
  }

  try {
    // 必须在这次真实点击里调用，晚一个 await 就失效
    if (typeof DOE.requestPermission === 'function') {
      const r = await DOE.requestPermission();
      if (r !== 'granted') {
        say('mute', '没给权限 · 用鼠标');
        return;
      }
    }
    const DME = (window as any).DeviceMotionEvent;
    if (DME && typeof DME.requestPermission === 'function') {
      await DME.requestPermission().catch(() => {});
    }
  } catch {
    say('mute', '这台设备不支持体感');
    return;
  }

  gyroOn.value = true;
  baseSet = false;
  lastMag = 0;
  window.addEventListener('deviceorientation', readOrient, true);
  window.addEventListener('devicemotion', readMotion, true);
  say('on', '正在读取陀螺仪…');

  // 1.2 秒一帧都没来 —— 桌面浏览器就是这种情况，退回指针模式并说明原因
  gyroTimer = setTimeout(() => {
    if (baseSet) return;
    gyroOn.value = false;
    window.removeEventListener('deviceorientation', readOrient, true);
    window.removeEventListener('devicemotion', readMotion, true);
    say('mute', '没读到陀螺仪 · 用鼠标');
  }, 1200);
}

onMounted(() => {
  if (typeof document === 'undefined') return;
  document.addEventListener('pointermove', onPointer);
  document.documentElement.addEventListener('pointerleave', onPointerLeave);

  // Chrome/Safari 自动填充会触发 :-webkit-autofill 的 animationstart，
  // 这是唯一能立刻知道「有人替我填好了」的钩子；定时器兜住不触发的浏览器。
  document.querySelectorAll<HTMLInputElement>('.field .uni-input-input').forEach((el) => {
    // uni 把 placeholder 渲染成一个 div，原生 input 上没这个属性，
    // :placeholder-shown 就永远不成立。补一个空格占位符给上面的 CSS :has() 用。
    if (!el.hasAttribute('placeholder')) el.setAttribute('placeholder', ' ');
    el.addEventListener('animationstart', syncNativeValues);
    el.addEventListener('change', syncNativeValues);
  });
  [80, 400, 1200].forEach((ms) => setTimeout(syncNativeValues, ms));
});

onUnmounted(() => {
  if (typeof document !== 'undefined') {
    document.removeEventListener('pointermove', onPointer);
    document.documentElement.removeEventListener('pointerleave', onPointerLeave);
  }
  if (typeof window !== 'undefined') {
    window.removeEventListener('deviceorientation', readOrient, true);
    window.removeEventListener('devicemotion', readMotion, true);
  }
  if (gyroTimer) clearTimeout(gyroTimer);
  if (rafId) cancelAnimationFrame(rafId);
});

/* ══════════════ 成功碎片 ══════════════ */

type Conf = { id: number; x: number; y: number; dx: number; dy: number; rot: number; delay: number; color: string };
const confs = ref<Conf[]>([]);

function burst() {
  const sys = uni.getSystemInfoSync();
  const cx0 = sys.windowWidth / 2;
  const cy0 = sys.windowHeight * 0.46;
  const colors = ['#a6402c', '#14213d', '#7f9dd8', '#2f7d5e', '#e0a06a'];
  const out: Conf[] = [];
  for (let i = 0; i < 28; i++) {
    const a = Math.random() * Math.PI * 2;
    const r = 100 + Math.random() * 170;
    out.push({
      id: i,
      x: cx0,
      y: cy0,
      dx: Math.round(Math.cos(a) * r),
      dy: Math.round(Math.sin(a) * r - 50),
      rot: (Math.random() * 720) | 0,
      delay: Math.round(Math.random() * 120),
      color: colors[i % colors.length]
    });
  }
  confs.value = out;
  setTimeout(() => (confs.value = []), 1400);
}

/* ══════════════ 登录 ══════════════ */

/** 先摘 class 再下一帧加回来，连续两次报错也能重新播动画 */
function recoil() {
  recoiling.value = false;
  setTimeout(() => {
    recoiling.value = true;
    setTimeout(() => (recoiling.value = false), 520);
  }, 20);
}

function fail(msg: string) {
  err.value = msg;
  recoil();
}

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

async function submit() {
  if (loading.value) return;
  // 提交前再捞一次：就算标签还没浮起来，填好的内容也得能登进去
  syncNativeValues();
  err.value = '';
  pressed.value = false;

  if (!username.value.trim()) return fail('先填用户名');
  if (!password.value) return fail('再填密码');

  loading.value = true;
  try {
    const resp = await login(username.value.trim(), password.value);
    loading.value = false;

    // 校验响应形状再落库。踩过的坑：网关抽风时返回的是 HTML，uni.request 不解 JSON
    // 直接把字符串给回来，applyLogin 里读 resp.user.id 会抛 TypeError，
    // 那句「Cannot read properties of undefined」就直接显示在按钮上了
    if (!resp || !resp.token || !resp.user || !resp.team) {
      return fail('服务器没返回登录信息，请稍后重试');
    }
    applyLogin(resp);

    if (resp.mustChangePassword) {
      // 初始密码必须先改，否则退出后密码还是那个一次性的。
      // 等用户点掉弹窗再跳转 —— 上一版是先弹窗后立刻 reLaunch，弹窗等于没出现
      await new Promise<void>((resolve) => {
        uni.showModal({
          title: '请先改密码',
          content: '这是初始密码，改完再进。',
          showCancel: false,
          complete: () => resolve()
        });
      });
    }

    const roleText = resp.role === 'coach' ? '教练' : resp.role === 'admin' ? '管理员' : '队员';
    successName.value = resp.user?.name ? `${resp.user.name} · ${roleText}` : '';
    success.value = true;
    burst();
    await sleep(720);
    uni.reLaunch({ url: '/pages/index/index' });
  } catch (e) {
    loading.value = false;
    const x = e as Error & { status?: number };
    // 登录接口的 401 只可能是账号密码不对。网关直回裸 401（没有 message）时
    // 请求层会给到「HTTP 401」，这种话不能给用户看
    if (x.status === 401) return fail('用户名或密码不对');
    if (x.status) return fail(x.message || '登录失败');
    // 没有状态码 = 请求根本没到服务器
    fail('连不上服务器，检查网络');
  }
}
</script>

<style scoped>
/* ══ 舞台 ══ */
.stage {
  position: relative;
  /* content-box 下 min-height:100vh 会把上下 padding 加在外面，页面凭空多出一截滚动条 */
  box-sizing: border-box;
  min-height: 100vh;
  overflow-x: hidden;
  display: flex;
  flex-direction: column;
  justify-content: center;
  padding: calc(120rpx + env(safe-area-inset-top)) 0 calc(160rpx + env(safe-area-inset-bottom));
}

.bg {
  position: fixed;
  left: 0;
  right: 0;
  top: 0;
  bottom: 0;
  z-index: 0;
  background:
    radial-gradient(80% 55% at 50% -10%, var(--stage-hi) 0%, rgba(255, 255, 255, 0) 58%),
    radial-gradient(55% 38% at 12% 106%, var(--glow-warm), transparent 70%),
    radial-gradient(50% 34% at 92% 8%, var(--glow-cool), transparent 72%),
    linear-gradient(180deg, var(--stage-a), var(--stage-b));
}

/* 点阵：中间清楚、边缘被遮罩吃掉，视觉焦点自然收在卡片上 */
.bg::after {
  content: '';
  position: absolute;
  left: 0;
  right: 0;
  top: 0;
  bottom: 0;
  background-image: radial-gradient(var(--dots) 1.6rpx, transparent 1.6rpx);
  background-size: 42rpx 42rpx;
  -webkit-mask-image: radial-gradient(circle at 50% 45%, #000 10%, transparent 68%);
  mask-image: radial-gradient(circle at 50% 45%, #000 10%, transparent 68%);
  opacity: 0.5;
}

/* ══ 3D 场景 ══ */
.scene {
  position: relative;
  z-index: 2;
  width: 100%;
  padding: 0 48rpx;
  box-sizing: border-box;
  perspective: 820px;
  perspective-origin: 50% 50%;
}

.deck {
  position: relative;
  transform-style: preserve-3d;
  transform: rotateX(calc(var(--rx, 0) * 1deg)) rotateY(calc(var(--ry, 0) * 1deg));
}

/* 投影跟着倾角反方向挪：光在上面，卡片往哪边倒影子就甩到另一边 */
.cast {
  position: absolute;
  left: 6%;
  right: 6%;
  bottom: -52rpx;
  height: 120rpx;
  z-index: -2;
  background: radial-gradient(50% 50% at 50% 50%, rgba(20, 33, 61, 0.42), transparent 72%);
  filter: blur(16px);
  transform: translate3d(calc(var(--ry, 0) * -1.4px), calc(var(--rx, 0) * 1.2px), -40px);
  pointer-events: none;
}

/*
 * 漂浮片。位移系数 = 基础系数 × 层深系数（k = 1 + z/120），
 * 越靠前的片跟得越多，这是「有厚度」的来源。
 * 全部用 calc(var(--ry) * n * 1px) 算：CSS 变量是纯数字，乘出来才是长度。
 */
.chip {
  position: absolute;
  background: var(--chip-bg);
  border: 1rpx solid var(--chip-edge);
  box-shadow: 0 18rpx 34rpx -16rpx rgba(20, 33, 61, 0.4);
  border-radius: 32rpx;
  display: flex;
  align-items: center;
  justify-content: center;
  font-weight: 900;
  color: var(--navy);
  -webkit-backdrop-filter: blur(7px);
  backdrop-filter: blur(7px);
  transition: opacity 0.3s ease;
  /* 纯装饰：倾斜时可能飘到按钮/输入框上方，绝不能抢走点击 */
  pointer-events: none;
}
.chip-t {
  font-size: 26rpx;
  font-weight: 900;
  letter-spacing: 0.02em;
}

.c1 {
  width: 104rpx;
  height: 104rpx;
  left: 50rpx;
  top: -110rpx;
  z-index: 5;
  border-radius: 30rpx;
  background: linear-gradient(160deg, #a6402c, #c2553c);
  color: #fff;
  border-color: rgba(255, 255, 255, 0.3);
  transform: translate3d(calc(var(--ry, 0) * 2.216px), calc(var(--rx, 0) * -1.9px), 70px);
}
.c1 .chip-t {
  font-size: 38rpx;
}

.c2 {
  width: 114rpx;
  height: 114rpx;
  right: 54rpx;
  top: -122rpx;
  z-index: -1;
  border-radius: 34rpx;
  background: linear-gradient(160deg, #1d2f57, #14213d);
  color: #8fa9d6;
  transform: translate3d(calc(var(--ry, 0) * 1.05px), calc(var(--rx, 0) * -0.9px), -30px);
}
.c2 svg {
  width: 46rpx;
  height: 46rpx;
}

.c3 {
  right: 50rpx;
  bottom: -46rpx;
  z-index: 5;
  padding: 17rpx 26rpx;
  border-radius: 999rpx;
  color: var(--ink-2);
  transform: translate3d(calc(var(--ry, 0) * 1.867px), calc(var(--rx, 0) * -1.6px), 40px);
}
.c3 .chip-t {
  font-size: 21rpx;
  letter-spacing: 0.12em;
  color: var(--ink-2);
}

.c4 {
  left: 50rpx;
  bottom: -58rpx;
  z-index: 5;
  width: 138rpx;
  height: 84rpx;
  border-radius: 24rpx;
  display: flex;
  align-items: flex-end;
  gap: 6rpx;
  padding: 15rpx;
  box-sizing: border-box;
  transform: translate3d(calc(var(--ry, 0) * 1.167px), calc(var(--rx, 0) * -1px), -20px);
}
.bar {
  flex: 1;
  background: linear-gradient(180deg, #7f9dd8, #4d6ea8);
  border-radius: 4rpx;
}

/* ══ 主卡片 ══ */
.card {
  position: relative;
  background: linear-gradient(168deg, var(--plate-a) 0%, var(--plate-b) 100%);
  border: 1rpx solid var(--plate-edge);
  border-radius: 56rpx;
  padding: 56rpx 48rpx 44rpx;
  box-sizing: border-box;
  box-shadow:
    0 44rpx 70rpx -34rpx rgba(20, 33, 61, 0.5),
    0 4rpx 12rpx rgba(20, 33, 61, 0.06);
  overflow: hidden;
  transition: transform 0.6s cubic-bezier(0.34, 1.4, 0.64, 1), box-shadow 0.4s ease;
}

/* 高光跟着倾角走，模拟头顶一盏灯扫过卡面 */
.glare {
  position: absolute;
  left: 0;
  right: 0;
  top: 0;
  bottom: 0;
  pointer-events: none;
  border-radius: inherit;
  mix-blend-mode: soft-light;
  background: radial-gradient(360px circle at var(--gx, 50%) var(--gy, 42%), #fff, transparent 58%);
  opacity: 0.9;
}

/* 登录被拒：整张卡前后撞一下，比按钮抖更有「被顶回来」的感觉 */
.card.is-err {
  animation: recoil 0.5s cubic-bezier(0.34, 1.3, 0.64, 1);
}

@keyframes recoil {
  0% { transform: translate3d(0, 0, 0) rotateX(0); }
  30% { transform: translate3d(0, 4rpx, -26px) rotateX(-7deg); }
  62% { transform: translate3d(0, -2rpx, 10px) rotateX(3deg); }
  100% { transform: translate3d(0, 0, 0) rotateX(0); }
}

.card.ok {
  transform: translateY(-10rpx) scale(1.015);
  box-shadow: 0 60rpx 100rpx -40rpx rgba(20, 33, 61, 0.45);
}

.deck.lift .chip {
  opacity: 0;
}

/* ══ 卡头 ══ */
.head {
  display: flex;
  align-items: center;
  gap: 20rpx;
  margin-bottom: 42rpx;
}
.logo {
  width: 64rpx;
  height: 64rpx;
  border-radius: 21rpx;
  background: linear-gradient(150deg, #1d2f57, #0e1830);
  display: flex;
  align-items: center;
  justify-content: center;
  color: #fff;
  flex: none;
  box-shadow: 0 14rpx 28rpx -14rpx rgba(14, 24, 48, 0.9);
}
.logo svg {
  width: 40rpx;
  height: 40rpx;
}
.head-txt {
  display: flex;
  flex-direction: column;
}
.h-t {
  font-size: 21rpx;
  font-weight: 800;
  letter-spacing: 0.16em;
  color: var(--ink-3);
}
.h-s {
  font-size: 27rpx;
  font-weight: 900;
  color: var(--ink);
  margin-top: 4rpx;
}

.h1 {
  display: block;
  font-size: 56rpx;
  font-weight: 900;
  letter-spacing: -0.03em;
  color: var(--ink);
  line-height: 1.16;
}
.h1 .accent {
  color: var(--brick);
}
.sub {
  display: block;
  font-size: 24rpx;
  color: var(--ink-3);
  margin-top: 16rpx;
  line-height: 1.6;
}

/* ══ 输入 ══ */
.field {
  position: relative;
  margin-top: 30rpx;
}

/* 浮动的标签：有焦点或有内容就缩到左上角，省掉一行「用户名」的常驻占位 */
.lab {
  position: absolute;
  left: 30rpx;
  top: 30rpx;
  font-size: 29rpx;
  color: var(--ink-3);
  pointer-events: none;
  transition: top 0.3s cubic-bezier(0.22, 1, 0.36, 1), font-size 0.3s, color 0.3s, letter-spacing 0.3s;
}
/*
 * 第三条靠 CSS 自己看原生 input 有没有值，不依赖 Vue 的 v-model：
 * 有的浏览器（尤其 iOS/微信内的密码管理器）填充得又晚又不发任何事件，
 * animationstart 也未必来。占位符是空格，:placeholder-shown 在「空」时成立，
 * 所以 :not(:placeholder-shown) 就是「里面真有东西」——包括 autofill。
 */
.field:focus-within .lab,
.field.filled .lab,
.field:has(.uni-input-input:not(:placeholder-shown)) .lab {
  top: 16rpx;
  font-size: 18rpx;
  letter-spacing: 0.2em;
  color: var(--brick);
}

/*
 * 尺寸坑（上一版量出来的）：
 * uni-input 默认 content-box，只写 width:100% 会变成 100% + padding + 边框，
 * 直接顶穿卡片右边；高度也会叠加 padding。必须 box-sizing:border-box + 定高。
 */
.input {
  display: block;
  box-sizing: border-box;
  width: 100%;
  height: 104rpx;
  padding: 40rpx 30rpx 8rpx;
  border-radius: 28rpx;
  border: 1rpx solid var(--input-line);
  background: var(--card);
  color: var(--ink);
  overflow: hidden;
  outline: none;
  transition: border-color 0.25s cubic-bezier(0.19, 1, 0.22, 1), box-shadow 0.25s cubic-bezier(0.19, 1, 0.22, 1), transform 0.25s cubic-bezier(0.22, 1, 0.36, 1);
}

.field:focus-within .input {
  border-color: var(--navy);
  box-shadow: 0 0 0 6rpx var(--navy-soft);
  transform: translateY(-2rpx);
}

/* 真正的 <input> 在里层，不撑满点上半截没反应；16px 是为了 iOS 聚焦不缩放页面 */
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

/* Chrome 自动填充会刷一块浅蓝底，只能用超大内阴影盖住；文字色要单独给 */
.input :deep(.uni-input-input:-webkit-autofill) {
  -webkit-text-fill-color: var(--ink);
  -webkit-box-shadow: 0 0 0 1000px var(--card) inset;
  caret-color: var(--ink);
}

.ph {
  color: transparent;
}

/* ══ 按钮 ══ */
.cta {
  position: relative;
  /* 这截留白是给错误提示预留的：报错时按钮不会往下跳 */
  margin-top: 76rpx;
}

.err {
  position: absolute;
  left: 0;
  right: 0;
  top: -42rpx;
  text-align: center;
  font-size: 22rpx;
  font-weight: 700;
  color: var(--brick);
  white-space: nowrap;
  animation: err-in 0.2s ease-out;
}

@keyframes err-in {
  from { opacity: 0; transform: translateY(6rpx); }
}

/*
 * 实体按钮：底下垫 14rpx 的深色边，按下去整块位移，边被压没 —— 这是「按进去」
 * 而不是「变透明」。这套在手机上比缩放可信，因为手指挡住了一半按钮，
 * 唯一能看清的就是边缘厚度在变。
 *
 * 为什么位移的是里面的 .face 而不是 button 自己：
 * 鼠标按下时元素往下跑 7px，如果指针正好在按钮上沿附近，mouseup 就落到按钮外面，
 * 浏览器会把 click 派发到最近的共同祖先（.cta）上 —— 按钮点了没反应。
 * 触屏没这个问题（touch 的目标在手指按下时就锁定了），桌面预览必踩。
 * 所以 button 只当一块不动的热区，动的是里面那张「面板」。
 */
.go {
  position: relative;
  display: block;
  width: 100%;
  height: 124rpx;
  padding: 0;
  margin: 0;
  border: none;
  background: transparent;
  -webkit-tap-highlight-color: transparent;
}
.go::after {
  border: none;
}

.face {
  position: absolute;
  left: 0;
  right: 0;
  top: 0;
  height: 108rpx;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 30rpx;
  background: linear-gradient(180deg, var(--go-a), var(--go-b));
  color: #fff;
  font-size: 28rpx;
  font-weight: 900;
  letter-spacing: 0.36em;
  text-indent: 0.36em;
  overflow: hidden;
  box-shadow:
    0 14rpx 0 var(--go-edge),
    0 40rpx 60rpx -30rpx rgba(13, 24, 48, 0.85),
    inset 0 2rpx 0 rgba(255, 255, 255, 0.14);
  transition: transform 0.12s cubic-bezier(0.2, 0.8, 0.3, 1), box-shadow 0.12s ease;
}

.go.pressed .face {
  transform: translateY(14rpx);
  box-shadow:
    0 0 0 var(--go-edge),
    0 14rpx 24rpx -14rpx rgba(13, 24, 48, 0.7),
    inset 0 2rpx 0 rgba(255, 255, 255, 0.1);
}

/* 平时慢慢扫过的高光，按下去会被压住看不见（位移了） */
.shine {
  position: absolute;
  top: -60%;
  bottom: -60%;
  width: 40%;
  left: -60%;
  background: linear-gradient(90deg, transparent, rgba(255, 255, 255, 0.25), transparent);
  animation: shine 4s ease-in-out infinite;
  pointer-events: none;
}

@keyframes shine {
  0%, 55% { left: -60%; }
  100% { left: 120%; }
}

.tx {
  position: relative;
  z-index: 2;
  transition: opacity 0.2s, transform 0.3s;
}
.go.loading .tx {
  opacity: 0;
  transform: translateY(-6rpx);
}

.lds {
  position: absolute;
  left: 0;
  right: 0;
  top: 50%;
  transform: translateY(-50%);
  display: flex;
  justify-content: center;
  gap: 12rpx;
  opacity: 0;
  z-index: 2;
  transition: opacity 0.2s;
}
.go.loading .lds {
  opacity: 1;
}
.lds-dot {
  width: 12rpx;
  height: 12rpx;
  border-radius: 50%;
  background: #fff;
  opacity: 0.4;
  animation: bounce 0.9s infinite;
}
.lds-dot:nth-child(2) { animation-delay: 0.12s; }
.lds-dot:nth-child(3) { animation-delay: 0.24s; }

@keyframes bounce {
  0%, 100% { transform: translateY(0); opacity: 0.3; }
  50% { transform: translateY(-10rpx); opacity: 1; }
}

.foot {
  display: block;
  text-align: center;
  margin-top: 30rpx;
  font-size: 21rpx;
  color: var(--ink-3);
}

/* ══ 成功层 ══ */
.pop {
  position: absolute;
  left: 0;
  right: 0;
  top: 0;
  bottom: 0;
  z-index: 6;
  border-radius: inherit;
  display: flex;
  align-items: center;
  justify-content: center;
  background: linear-gradient(168deg, var(--plate-a), var(--plate-b));
  opacity: 0;
  pointer-events: none;
  transition: opacity 0.28s ease 0.04s;
}
.pop.on {
  opacity: 1;
}
.pop-in {
  text-align: center;
  transform: scale(0.86);
  transition: transform 0.55s cubic-bezier(0.34, 1.56, 0.64, 1);
}
.pop.on .pop-in {
  transform: scale(1);
}
.tick {
  width: 120rpx;
  height: 120rpx;
  border-radius: 50%;
  margin: 0 auto 24rpx;
  display: flex;
  align-items: center;
  justify-content: center;
  background: linear-gradient(150deg, var(--ok-a), var(--ok-b));
  color: #fff;
  box-shadow: 0 20rpx 34rpx -16rpx rgba(30, 107, 76, 0.7);
}
.tick svg {
  width: 56rpx;
  height: 56rpx;
  stroke-dasharray: 30;
  stroke-dashoffset: 30;
}
.pop.on .tick svg {
  animation: draw 0.4s 0.16s cubic-bezier(0.65, 0, 0.35, 1) forwards;
}

@keyframes draw {
  to { stroke-dashoffset: 0; }
}

.pop-t {
  display: block;
  font-size: 36rpx;
  font-weight: 900;
  color: var(--ink);
}
.pop-s {
  display: block;
  font-size: 21rpx;
  color: var(--ink-3);
  margin-top: 12rpx;
  letter-spacing: 0.14em;
}

/* ══ 碎片 ══ */
.conf {
  position: fixed;
  width: 14rpx;
  height: 14rpx;
  border-radius: 4rpx;
  z-index: 9;
  pointer-events: none;
  opacity: 0;
  animation: conf 0.95s cubic-bezier(0.15, 0.7, 0.3, 1) forwards;
}

@keyframes conf {
  0% { opacity: 1; transform: translate3d(0, 0, 0) rotate(0) scale(1); }
  100% { opacity: 0; transform: translate3d(var(--dx), var(--dy), 0) rotate(var(--rot)) scale(0.5); }
}

/* ══ 悬浮控件 ══ */
.sense {
  position: fixed;
  left: 0;
  right: 0;
  bottom: calc(28rpx + env(safe-area-inset-bottom));
  z-index: 30;
  width: max-content;
  margin: 0 auto;
  display: flex;
  align-items: center;
  gap: 12rpx;
  padding: 16rpx 28rpx;
  border-radius: 999rpx;
  background: var(--chip-bg);
  border: 1rpx solid var(--line);
  box-shadow: 0 20rpx 40rpx -28rpx rgba(20, 33, 61, 0.9);
  font-size: 22rpx;
  font-weight: 800;
  color: var(--ink-2);
  white-space: nowrap;
}
.sense svg {
  width: 26rpx;
  height: 26rpx;
  flex: none;
  transition: transform 0.3s;
}
.sense.on {
  color: var(--ok-a);
}
.sense.on svg {
  transform: rotate(-90deg);
}
.sense.mute {
  opacity: 0.55;
}

.theme-btn {
  position: fixed;
  right: 28rpx;
  top: calc(28rpx + env(safe-area-inset-top));
  z-index: 30;
  padding: 12rpx 24rpx;
  border-radius: 999rpx;
  background: var(--chip-bg);
  border: 1rpx solid var(--line);
  font-size: 22rpx;
  color: var(--ink-2);
}
</style>
