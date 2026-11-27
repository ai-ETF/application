<template>
  <view />
</template>

<script setup lang="ts">
import { onHide, onLaunch, onShow } from '@dcloudio/uni-app';
import { useAuthStore } from '@/stores/auth';
import {
  clearSession,
  getSession,
  hasSession,
  noteSessionEnd,
  renewSessionSilently,
  startSessionKeepAlive,
} from '@/utils/session';
// 全局样式分层入口：reset → 语义组件(.app-*) → 工具类(.u-*)
import './styles/global.scss';
// 内容层样式：rich-text / markdown 渲染，必须全局生效（不能用 scoped）
import './styles/index.scss';

const WHITE_LIST = ['/pages/login/index', '/pages/register/index'];
let initialized = false;

function normalizePath(url: string): string {
  return url.split('?')[0];
}

function currentPath(): string {
  const pages = getCurrentPages();
  const currentPage = pages.length ? pages[pages.length - 1] : null;
  return currentPage?.route ? `/${currentPage.route}` : '';
}

function redirectToLogin() {
  const path = currentPath();
  if (WHITE_LIST.includes(path)) return;
  console.log('[App] 登录态无效，跳转登录页');
  uni.reLaunch({ url: '/pages/login/index' });
}

/** 统一包装导航 API，防止未登录用户直接进入业务页。 */
function setupAuthGuard() {
  const originals = {
    navigateTo: uni.navigateTo.bind(uni),
    redirectTo: uni.redirectTo.bind(uni),
    reLaunch: uni.reLaunch.bind(uni),
    switchTab: uni.switchTab.bind(uni),
  };

  const guard = (fn: Function) => (options: { url: string; [key: string]: any }) => {
    const isWhite = WHITE_LIST.includes(normalizePath(options.url));
    // 只判断「有没有会话」，不判断 access_token 是否过期：
    // 过期由请求层自动续期，不该在跳转这一刻把用户踢走。
    if (!isWhite && !hasSession()) {
      // 拦截时必须给出「为什么判定没有会话」，否则只能看到一个笼统的拦截日志。
      const snapshot = getSession();
      console.warn('[AuthGuard] 拦截未授权页面:', options.url, {
        会话: snapshot ? '存在' : '不存在',
        access: snapshot ? `${snapshot.token.slice(0, 12)}…` : '',
        refreshToken: snapshot ? Boolean(snapshot.refreshToken) : false,
        到期时间: snapshot ? new Date(snapshot.expireAt).toISOString() : '',
      });
      noteSessionEnd(`路由守卫拦截：${options.url}`);
      clearSession();
      originals.reLaunch({ url: '/pages/login/index' });
      return;
    }
    fn(options);
  };

  uni.navigateTo = guard(originals.navigateTo) as typeof uni.navigateTo;
  uni.redirectTo = guard(originals.redirectTo) as typeof uni.redirectTo;
  uni.reLaunch = guard(originals.reLaunch) as typeof uni.reLaunch;
  uni.switchTab = guard(originals.switchTab) as typeof uni.switchTab;
}

onLaunch(() => {
  console.log('[App] 应用启动');
  setupAuthGuard();
  const restored = useAuthStore().restoreSession();
  console.log('[App] 登录态恢复:', restored ? '有效' : '无效');
  if (!restored) redirectToLogin();
  // 有会话就开始保活：不依赖「用户点了页面」才续期。
  if (restored) startSessionKeepAlive();
  initialized = true;
});

onShow(() => {
  if (!initialized) return;
  const valid = hasSession();
  const path = currentPath();
  if (!valid) {
    noteSessionEnd('App.onShow：本地无会话');
    clearSession();
    redirectToLogin();
    return;
  }

  // 回到前台：立刻补一次续期（后台期间定时器可能被系统暂停），再确保保活还在跑。
  startSessionKeepAlive();
  void renewSessionSilently();

  // 有效登录态重新打开小程序时，不停留在登录或注册页。
  if (WHITE_LIST.includes(path)) {
    uni.reLaunch({ url: '/pages/index/index' });
  }
});

onHide(() => {
  console.log('[App] 应用隐藏');
});
</script>

<style>
/* 全局样式由 styles/index.scss 管理。 */
</style>
