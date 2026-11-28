/**
 * login.tsx
 *
 * @auth: sing
 * @date: 2025-03-02
 *
 * 主要功能：
 * - 登录页面 UI
 * - 邮箱密码登录
 * - 跳转注册页
 */

<template>
  <view class="page-container" :style="{ minHeight: windowHeight + 'px', paddingTop: statusBarHeight + 'px' }">
    <view class="login-wrap">
      <!-- LOGO 和标题 -->
      <view class="header-section">
        <view class="logo-slot">
          <BrandLogo :size="144" />
        </view>
        <text class="app-title">AI-ETF</text>
        <text class="app-subtitle">智能投资助手</text>
      </view>

      <!-- 表单区域 -->
      <view class="form-section">
        <!-- 演示入口：开发环境可见；点击后自动切到 mock 并用演示账号登录 -->
        <view v-if="showDemoEntry" class="mock-tip" @tap="handleDemoLogin">
          <view class="mock-tip__main">
            <SvgIcon name="alert-circle" size="28rpx" color="brand" />
            <text class="mock-tip__text">{{ mockMode ? 'Mock 模式 · 任意账号可登录' : '本地演示模式（无需后端）' }}</text>
          </view>
          <text class="mock-tip__action">{{ mockMode ? '一键登录' : '开启并登录' }}</text>
        </view>

        <!-- 用户名输入框；仍兼容旧账号使用邮箱登录 -->
        <view class="input-group">
          <view class="input-icon-wrap">
            <SvgIcon name="user" size="36rpx" color="tertiary" />
          </view>
          <input
            v-model="account"
            class="input-field"
            type="text"
            placeholder="用户名"
            placeholder-class="input-placeholder"
            maxlength="128"
          />
        </view>

        <text class="account-hint">旧账号可继续输入邮箱登录</text>

        <!-- 密码输入框 -->
        <view class="input-group">
          <view class="input-icon-wrap">
            <SvgIcon name="lock" size="36rpx" color="tertiary" />
          </view>
          <input
            v-model="password"
            class="input-field"
            :password="!showPassword"
            placeholder="密码"
            placeholder-class="input-placeholder"
          />
          <view class="input-icon-wrap eye-btn" @tap="togglePassword">
            <!-- 图标表示当前状态：密码可见时显示睁眼，密码隐藏时显示闭眼。 -->
            <SvgIcon :name="showPassword ? 'eye' : 'eye-off'" size="36rpx" color="tertiary" />
          </view>
        </view>

        <!-- 错误提示区 -->
        <view v-if="errorMessage" class="error-box">
          <SvgIcon name="alert-circle" size="28rpx" color="white" />
          <text class="error-text">{{ errorMessage }}</text>
        </view>

        <!-- 登录按钮 -->
        <view
          class="submit-btn"
          :class="{ 'submit-btn--disabled': !canSubmit || isLoading }"
          @tap="handleLogin"
        >
          <text v-if="!isLoading" class="submit-text">登录</text>
          <text v-else class="submit-text">登录中...</text>
        </view>
      </view>

      <!-- 底部链接 -->
      <view class="footer-section">
        <text class="footer-link" @tap="handleForgotPassword">忘记密码</text>
        <view class="footer-divider"></view>
        <text class="footer-link footer-link--highlight" @tap="handleGoRegister">还没有账户？注册</text>
      </view>
    </view>
  </view>
</template>

<script setup lang="ts">
import { ref, computed } from 'vue';
import SvgIcon from '@/components/common/SvgIcon.vue';
import BrandLogo from '@/components/common/BrandLogo.vue';
import { useAuth } from '@/composables/useAuth';
import { useSystemInfo } from '@/composables/useSystemInfo';
import { IS_DEV, MOCK_DEMO_ACCOUNT, isMockEnabled, setMockMode } from '@/config';

/** 窗口高度 + 状态栏高度，用于页面全屏适配 */
const { windowHeight, statusBarHeight } = useSystemInfo();

// ==================== 状态 ====================

const account = ref<string>('');
const password = ref<string>('');
const showPassword = ref<boolean>(false);

/**
 * 是否处于 mock 模式
 *
 * 只在进入页面时求值一次：登录过程中切换 mock 没有意义，
 * 反而会让提示条在点下按钮后突然消失。
 */
const mockMode = ref<boolean>(isMockEnabled());

// mock 模式下预填演示账号——mock 不校验密码，但用户名有 3-32 位格式校验，
// 空着手填容易先撞上一次「用户名格式不正确」的假错误。
if (mockMode.value) {
  account.value = MOCK_DEMO_ACCOUNT.username;
  password.value = MOCK_DEMO_ACCOUNT.password;
}

/** 演示入口：开发环境始终可见（哪怕还没开 mock），生产构建只在已开 mock 时出现 */
const showDemoEntry = computed(() => mockMode.value || IS_DEV);

const { login, loading: isLoading, errorMessage } = useAuth();

// ==================== 计算属性 ====================

/** 是否可提交 */
const canSubmit = computed(() => {
  return account.value.trim().length > 0 && password.value.length > 0;
});

// ==================== 方法 ====================

/**
 * 处理登录
 */
async function handleLogin() {
  if (!canSubmit.value || isLoading.value) return;

  console.log('[LoginPage] 开始登录流程', { account: account.value });

  const { error } = await login(account.value.trim(), password.value);

  if (error) {
    console.error('[LoginPage] 登录失败:', error);
  } else {
    console.log('[LoginPage] 登录成功，跳转首页');
    uni.reLaunch({ url: '/pages/index/index' });
  }
}

/**
 * 一键登录（演示入口）
 * @description
 * 没开 mock 时先切到 mock，再填入演示账号并提交；
 * 省去「打开控制台敲 __mock.on() → 回登录页 → 手填账号」这一串操作。
 */
async function handleDemoLogin() {
  if (isLoading.value) return;

  if (!mockMode.value) {
    setMockMode(true);
    mockMode.value = true;
    console.log('[LoginPage] 已切换到 mock 模式');
  }

  account.value = MOCK_DEMO_ACCOUNT.username;
  password.value = MOCK_DEMO_ACCOUNT.password;
  console.log('[LoginPage] mock 一键登录:', MOCK_DEMO_ACCOUNT.username);
  await handleLogin();
}

/**
 * 切换密码可见性
 */
function togglePassword() {
  showPassword.value = !showPassword.value;
}

/**
 * 忘记密码
 */
function handleForgotPassword() {
  console.log('[LoginPage] 点击忘记密码');
  uni.showToast({ title: '请联系客服重置密码', icon: 'none' });
}

/**
 * 跳转到注册页
 */
function handleGoRegister() {
  console.log('[LoginPage] 跳转到注册页');
  uni.navigateTo({ url: '/pages/register/index' });
}
</script>

<style lang="scss" scoped>
/* ==================== 页面容器：全屏垂直居中 ==================== */
.page-container {
  display: flex;
  flex-direction: column;
  justify-content: center;
  padding: 0 32rpx;
  background-color: $color-bg-primary;
  box-sizing: border-box;
}

.login-wrap {
  width: 100%;
  max-width: 640rpx;
  align-self: center;
}

/* ==================== 头部区域 ==================== */
/* Logo ↔ 标题：20px (40rpx) */
.header-section {
  display: flex;
  flex-direction: column;
  align-items: center;
  margin-bottom: 72rpx;  /* 标题 ↔ 邮箱输入框：36px (72rpx) */

  .logo-slot + .app-title {
    margin-top: 40rpx;  /* Logo ↔ AI-ETF：20px */
  }

  .app-title + .app-subtitle {
    margin-top: 16rpx;
  }
}

/* logo 由 BrandLogo 自渲染（白底圆角卡片），这里只管定位 */
.logo-slot {
  @include flex-center;
}
.app-title {
  font-size: $font-size-3xl;
  font-weight: $font-weight-bold;
  color: $color-text-primary;
  letter-spacing: 1rpx;
}

.app-subtitle {
  font-size: $font-size-base;
  color: $color-text-tertiary;
}

/* ==================== 表单区域 ==================== */
.form-section {
  display: flex;
  flex-direction: column;

  /* 输入框间距：16px (32rpx) */
  .input-group + .input-group {
    margin-top: 32rpx;
  }

  .input-group + .error-box {
    margin-top: 32rpx;
  }

  /* 密码框/错误 ↔ 继续按钮：24px (48rpx) */
  .input-group + .submit-btn,
  .error-box + .submit-btn {
    margin-top: 48rpx;
  }
}

/* ==================== Mock 提示条 ==================== */
.mock-tip {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: $spacing-base;
  padding: $spacing-sm 20rpx;
  background-color: rgba($color-brand-primary, 0.08);
  border: 2rpx solid rgba($color-brand-primary, 0.22);
  border-radius: $radius-base;
}

.mock-tip__main {
  display: flex;
  align-items: center;

  .svg-icon + .mock-tip__text {
    margin-left: $spacing-sm;
  }
}

.mock-tip__text {
  font-size: $font-size-sm;
  color: $color-brand-primary;
}

.mock-tip__action {
  flex-shrink: 0;
  font-size: $font-size-sm;
  font-weight: $font-weight-semibold;
  color: $color-brand-hover;
}

.input-group {
  display: flex;
  align-items: center;
  height: 112rpx;
  padding: 0 $spacing-base;
  background-color: $color-bg-card;
  border-radius: $radius-base;
  border: 2rpx solid $color-border;
  box-shadow: $shadow-sm;
  transition: all $transition-fast $ease-in-out;
}

.input-icon-wrap {
  @include flex-center;
  width: 56rpx;
  height: 56rpx;
}

.eye-btn {
  /* 小程序适配：移除 :active（不支持） */
}

.input-field {
  flex: 1;
  height: 100%;
  font-size: $font-size-base;
  color: $color-text-primary;
  background-color: transparent;
}

.input-placeholder {
  color: $color-text-tertiary;
}

.account-hint {
  margin-top: $spacing-sm;
  padding-left: $spacing-base;
  font-size: $font-size-sm;
  color: $color-text-tertiary;
}

.account-hint + .input-group {
  margin-top: $spacing-base;
}

/* ==================== 错误提示区 ==================== */
.error-box {
  display: flex;
  align-items: center;
  padding: $spacing-md $spacing-base;

  .svg-icon + .error-text {
    margin-left: $spacing-sm;
  }
  background-color: rgba($color-up, 0.85);
  border-radius: $radius-md;
}

.error-text {
  font-size: $font-size-base;
  color: $color-text-white;
}

/* ==================== 提交按钮 ==================== */
.submit-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  height: 112rpx;
  background: linear-gradient(135deg, $color-brand-primary, $color-brand-hover);
  border-radius: 24rpx;
  box-shadow: 0 8rpx 24rpx rgba($color-brand-primary, 0.35);
  transition: all $transition-fast $ease-in-out;
}

.submit-btn--disabled {
  opacity: 0.5;
}

.submit-text {
  font-size: $font-size-xl;
  font-weight: $font-weight-semibold;
  color: $color-text-white;
  letter-spacing: 2rpx;
}

/* ==================== 底部区域 ==================== */
/* 登录按钮 ↔ 忘记密码/注册：28px (56rpx)，底部安全区 30px */
.footer-section {
  display: flex;
  align-items: center;
  justify-content: center;
  margin-top: 56rpx;
  padding-bottom: calc(30px + env(safe-area-inset-bottom));

  .footer-link + .footer-divider,
  .footer-divider + .footer-link {
    margin-left: $spacing-base;
  }
}

.footer-link {
  font-size: $font-size-base;
  color: $color-text-secondary;
}

.footer-link--highlight {
  color: $color-brand-primary;
  font-weight: $font-weight-medium;
}

.footer-divider {
  width: 2rpx;
  height: 24rpx;
  background-color: $color-border;
}
</style>
