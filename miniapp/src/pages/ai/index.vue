<template>
  <view :class="rootClass">
    <view :style="{ height: statusBarHeight + 'px' }" />

    <view class="head">
      <text class="title">AI 助手</text>
      <text class="sub">{{ configured ? '问训练、队规、技术动作' : '球队还没配置 AI' }}</text>
    </view>

    <scroll-view
      scroll-y
      class="chat"
      :scroll-into-view="anchor"
      :scroll-with-animation="true"
      :show-scrollbar="false"
    >
      <!-- 空态：给三个真问题，比「开始对话吧」有用 -->
      <view v-if="!messages.length" class="intro">
        <view class="intro-card card">
          <text class="intro-t">它能回答什么</text>
          <text class="intro-s">基于球队的真实数据回答，不是凭空编。比如：</text>
          <view class="suggests">
            <view v-for="s in suggestions" :key="s" class="sug tap" @tap="ask(s)">
              <text class="sug-t">{{ s }}</text>
            </view>
          </view>
        </view>

        <view v-if="!configured" class="warn card">
          <text class="warn-t">还没配 Key</text>
          <text class="warn-s">
            这个队的 AI 由教练在教练端统一配置 API Key。队员不用自己填，也用不了别人的。
          </text>
        </view>
      </view>

      <view v-else class="msgs">
        <view v-for="(m, i) in messages" :key="i" :id="'m' + i" class="msg" :class="m.role">
          <view class="bubble" :class="{ err: m.error }">
            <text v-if="m.pending" class="typing">正在想…</text>
            <text v-else class="bubble-t">{{ m.content }}</text>
          </view>
          <text v-if="m.role === 'assistant' && !m.pending" class="who">AI</text>
        </view>
      </view>

      <view class="pad" />
    </scroll-view>

    <view class="composer">
      <input
        v-model="draft"
        class="input"
        :disabled="sending"
        placeholder="问点什么…"
        placeholder-class="ph"
        confirm-type="send"
        @confirm="send"
      />
      <button class="send tap" :disabled="sending || !draft.trim()" @tap="send">
        {{ sending ? '…' : '发送' }}
      </button>
    </view>
  </view>

  <pill-tabbar :current="3" />
</template>

<script setup lang="ts">
/**
 * AI 助手。
 *
 * Key 归谁：后端是「球队级配置」（team_settings.ai），队员拿不到明文，
 * 也不能自己填自己的 Key。这跟最初设想的「用户提供自己的 API Key」不一样 ——
 * 小程序里那条路走不通（域名白名单 + 本地明文存储），改成球队统一配。
 * 如果以后真要支持个人 Key，得先解决「谁的 Key 谁付钱」这件事。
 *
 * 上下文只带最近 6 轮：再往前对回答质量没帮助，只会让每次请求更贵更慢。
 */
import { ref, computed, nextTick } from 'vue';
import { onShow } from '@dcloudio/uni-app';
import { theme } from '../../stores/theme';
import { requireLogin } from '../../stores/session';
import { aiChat } from '../../api';
import PillTabbar from '../../components/pill-tabbar.vue';

const rootClass = computed(() => `page theme-${theme.value}`);

const statusBarHeight = (() => {
  try {
    return (uni.getSystemInfoSync().statusBarHeight as number) || 20;
  } catch {
    return 20;
  }
})();

interface Msg {
  role: 'user' | 'assistant';
  content: string;
  pending?: boolean;
  error?: boolean;
}

const messages = ref<Msg[]>([]);
const draft = ref('');
const sending = ref(false);
const anchor = ref('');
const configured = ref(true);

const suggestions = ['下次训练是什么时候？', '我这学期出勤率多少？', '一传总接飞，怎么练？'];

function scrollToBottom() {
  nextTick(() => {
    anchor.value = 'm' + Math.max(0, messages.value.length - 1);
  });
}

async function ask(text: string) {
  if (sending.value) return;
  draft.value = text;
  await send();
}

async function send() {
  const text = draft.value.trim();
  if (!text || sending.value) return;

  messages.value.push({ role: 'user', content: text });
  draft.value = '';
  const idx = messages.value.length;
  messages.value.push({ role: 'assistant', content: '', pending: true });
  sending.value = true;
  scrollToBottom();

  // 只带最近 6 轮（12 条），过滤掉还没回来的占位
  const history = messages.value
    .slice(0, idx)
    .filter((m) => !m.pending && !m.error)
    .slice(-12)
    .map((m) => ({ role: m.role, content: m.content }));

  try {
    const reply = await aiChat([...history, { role: 'user', content: text }]);
    messages.value[idx] = {
      role: 'assistant',
      content: reply || '（AI 没有返回内容，再问一次试试）'
    };
    configured.value = true;
  } catch (e) {
    const err = e as Error & { code?: string };
    if (err.code === 'no_ai_config') {
      configured.value = false;
      messages.value[idx] = {
        role: 'assistant',
        content: '这个队还没配置 AI。让教练在教练端的 AI 页面填一个 API Key 就能用了。',
        error: true
      };
    } else {
      messages.value[idx] = {
        role: 'assistant',
        content: err.message || '请求失败了，再试一次',
        error: true
      };
    }
  } finally {
    sending.value = false;
    scrollToBottom();
  }
}

onShow(() => {
  requireLogin();
});
</script>

<style scoped>
.head {
  padding: 24rpx 40rpx 16rpx;
}

.title {
  display: block;
  font-size: 52rpx;
  font-weight: 800;
  color: var(--ink);
  letter-spacing: 2rpx;
}

.sub {
  display: block;
  margin-top: 8rpx;
  font-size: 24rpx;
  color: var(--ink-3);
}

.chat {
  /* 状态栏 + head + 输入框 + 自定义 tabBar 164rpx */
  height: calc(100vh - 540rpx);
  box-sizing: border-box;
}

.intro {
  padding: 20rpx 32rpx;
  display: flex;
  flex-direction: column;
  gap: 20rpx;
}

.intro-card {
  padding: 32rpx;
}

.intro-t {
  display: block;
  font-size: 30rpx;
  font-weight: 700;
  color: var(--ink);
}

.intro-s {
  display: block;
  margin-top: 12rpx;
  font-size: 24rpx;
  color: var(--ink-3);
  line-height: 1.6;
}

.suggests {
  margin-top: 24rpx;
  display: flex;
  flex-direction: column;
  gap: 14rpx;
}

.sug {
  padding: 22rpx 24rpx;
  border-radius: 14rpx;
  background: var(--card-2);
}

.sug-t {
  font-size: 26rpx;
  color: var(--ink-2);
}

.warn {
  padding: 28rpx;
  border-left: 6rpx solid var(--brick);
}

.warn-t {
  display: block;
  font-size: 26rpx;
  font-weight: 700;
  color: var(--brick);
}

.warn-s {
  display: block;
  margin-top: 10rpx;
  font-size: 22rpx;
  color: var(--ink-3);
  line-height: 1.65;
}

.msgs {
  padding: 20rpx 32rpx;
  display: flex;
  flex-direction: column;
  gap: 26rpx;
}

.msg {
  display: flex;
  flex-direction: column;
  max-width: 82%;
}

.msg.user {
  align-self: flex-end;
  align-items: flex-end;
}

.msg.assistant {
  align-self: flex-start;
  align-items: flex-start;
}

.bubble {
  padding: 24rpx 26rpx;
  border-radius: 20rpx;
  background: var(--card);
  border: 1rpx solid var(--line);
}

.msg.user .bubble {
  background: var(--navy);
  border-color: transparent;
  border-bottom-right-radius: 6rpx;
}

.msg.assistant .bubble {
  border-bottom-left-radius: 6rpx;
}

.bubble.err {
  border-color: var(--brick);
  border-left-width: 6rpx;
}

.bubble-t {
  font-size: 28rpx;
  color: var(--ink);
  line-height: 1.75;
  white-space: pre-wrap;
  word-break: break-word;
}

.msg.user .bubble-t {
  color: #fff;
}

.typing {
  font-size: 26rpx;
  color: var(--ink-3);
}

.who {
  margin-top: 8rpx;
  font-size: 18rpx;
  color: var(--ink-3);
  letter-spacing: 1rpx;
}

.pad {
  height: 40rpx;
}

.composer {
  position: fixed;
  left: 0;
  right: 0;
  /* 抬到自定义 tabBar 上方，否则输入框被药丸盖住 */
  bottom: 164rpx;
  padding: 18rpx 32rpx calc(18rpx + env(safe-area-inset-bottom));
  background: var(--card);
  border-top: 1rpx solid var(--line);
  display: flex;
  gap: 16rpx;
  align-items: center;
}

.input {
  flex: 1;
  height: 84rpx;
  background: var(--card-2);
  border-radius: 42rpx;
  padding: 0 30rpx;
  font-size: 28rpx;
  color: var(--ink);
}

.ph {
  color: var(--ink-3);
  font-size: 26rpx;
}

.send {
  width: 140rpx;
  height: 84rpx;
  line-height: 84rpx;
  border-radius: 42rpx;
  background: var(--navy);
  color: #fff;
  font-size: 26rpx;
  font-weight: 600;
  margin: 0;
}

.send[disabled] {
  background: var(--card-2);
  color: var(--ink-3);
}
</style>
