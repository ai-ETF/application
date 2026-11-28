/**
 * ============================================
 * 认证状态管理 Store
 * ============================================
 * 只做「把 session 层的结果暴露给视图」这一件事：
 *   · token 的存取、续期、失效判断全部在 @/utils/session
 *   · 本 store 不直接碰 storage
 *
 * 关键语义变更（旧版）：isAuthenticated 不再要求 access_token 未过期。
 * access 过期但 refresh_token 仍有效时，用户依旧是登录态，请求层会自己续期。
 */

import { defineStore } from 'pinia';
import { ref, computed } from 'vue';
import type { AuthSession, AuthUser } from '@/types/auth';
import { clearSession, getSession, hasSession, saveSession } from '@/utils/session';

export const useAuthStore = defineStore('auth', () => {
  // ==================== State ====================

  /** 当前用户信息 */
  const user = ref<AuthUser | null>(null);

  /** 当前会话 */
  const session = ref<AuthSession | null>(null);

  /** 初始化加载状态（用于应用启动时恢复会话） */
  const initialized = ref<boolean>(false);

  // ==================== Getters ====================

  /** 是否已登录 */
  const isAuthenticated = computed(() => Boolean(user.value && hasSession()));

  // ==================== Actions ====================

  /**
   * 登录 / 续期成功后写入会话
   * @param input.user 续期时不必传，session 层会沿用上一次的用户信息
   */
  function setSession(input: {
    accessToken: string;
    refreshToken?: string | null;
    expiresIn?: number | null;
    user?: AuthUser;
  }) {
    const saved = saveSession(input);
    session.value = saved;
    user.value = saved.user;
    initialized.value = true;
    console.log('[AuthStore] 会话已更新:', saved.user.id);
  }

  /**
   * 从本地存储恢复会话。
   * @returns 是否存在可用的会话（不判断 access_token 是否过期）
   */
  function restoreSession(): boolean {
    initialized.value = true;
    const stored = getSession();

    if (!stored || !hasSession()) {
      clearAuth();
      return false;
    }

    session.value = stored;
    user.value = stored.user;
    console.log('[AuthStore] 已恢复用户会话:', stored.user.id);
    return true;
  }

  /**
   * 清除用户状态（登出时调用）
   */
  function clearAuth() {
    console.log('[AuthStore] clearAuth 被调用');
    user.value = null;
    session.value = null;
    clearSession();
  }

  return {
    user,
    session,
    initialized,
    isAuthenticated,
    setSession,
    restoreSession,
    clearAuth,
  };
});
