/** 认证业务逻辑：对接 FastAPI + Supabase Auth，并维护一小时本地会话。 */
import { ref } from 'vue';
import { request } from '@/utils/request';
import { hasSession } from '@/utils/session';
import { useAuthStore } from '@/stores/auth';
import { useChatStore } from '@/stores/chat';
import { useUserStore } from '@/stores/user';
import { useWatchlistStore } from '@/stores/watchlist';
import type { AuthTokenResponse, AuthUser, RegisterResponse } from '@/types/auth';
import { accountDisplayName, accountToBackendEmail, validateUsername } from '@/utils/auth';

/** 已知错误原文 → 用户可读提示。只放需要改写语义的，未知错误一律透出原文。 */
const errorMap: Record<string, string> = {
  'Invalid login credentials': '用户名或密码错误',
  'Email not confirmed': '账号尚未激活，请联系管理员',
  'Invalid email': '用户名格式不正确',
  'User already registered': '用户名已存在',
  'Password should be at least 6 characters': '密码至少需要 8 位',
  'Password should be at least 8 characters': '密码至少需要 8 位',
};

function translateError(message: string, statusCode?: number): string {
  if (statusCode === 409) return '用户名已存在';

  // Supabase 的 email_address_invalid 会把具体地址拼进消息里，无法精确匹配，改用特征判断
  if (message.startsWith('Email address') && message.includes('is invalid')) {
    return '该邮箱地址不被服务端接受，请联系管理员';
  }

  if (errorMap[message]) return errorMap[message];

  // 关键：拿不到已知映射时优先透出后端原文。
  // 历史 bug：后端返回的中文提示（如"密码长度至少 8 位"）不在 errorMap 中，
  // 被兜底文案覆盖成"用户名或密码错误"，导致永远看不到真实失败原因。
  if (message) {
    console.warn('[useAuth] 未识别的错误响应，已透出原文:', { statusCode, message });
    return message;
  }

  return statusCode === 401 || statusCode === 400 ? '用户名或密码错误' : '请求失败，请稍后重试';
}

function translateNetworkError(error: any): string {
  const errMsg = String(error?.errMsg || error?.message || '');
  const normalized = errMsg.toLowerCase();
  console.error('[useAuth] 网络请求失败:', errMsg || error);
  if (normalized.includes('domain list') || normalized.includes('url not in')) {
    return '请求域名未加入微信小程序合法域名';
  }
  if (normalized.includes('certificate') || normalized.includes('ssl') || normalized.includes('tls')) {
    return 'HTTPS 安全连接失败，请联系管理员检查服务器证书';
  }
  if (normalized.includes('timeout') || normalized.includes('timed out')) {
    return '连接服务器超时，请稍后重试';
  }
  return '网络连接失败，请检查网络或联系管理员';
}

function parseResponseData(raw: unknown): any {
  if (typeof raw !== 'string') return raw;
  try { return JSON.parse(raw); } catch { return { message: raw }; }
}

function responseMessage(data: any): string {
  if (typeof data?.detail === 'string') return data.detail;
  if (Array.isArray(data?.detail)) return data.detail[0]?.msg || '提交信息格式不正确';
  return data?.error || data?.message || '';
}

/**
 * 取后端下发的 refresh_token。
 *
 * 后端字段名历史上有过 `refresh_token` / `Refresh_token` 两种写法，
 * 只认下划线小写会导致「登录正常、但续期永远失败 → 每小时被踢一次」，
 * 且症状完全不体现在登录步骤上。这里做一次宽松兜底。
 */
function pickRefreshToken(data: any): string | undefined {
  const value = data?.refresh_token ?? data?.refreshToken ?? data?.Refresh_token ?? data?.RefreshToken;
  return typeof value === 'string' && value ? value : undefined;
}

/** 登录/注册成功后把会话指纹打出来，续期排查全靠这几行。 */
function logSessionFingerprint(action: string, data: any, refreshToken?: string) {
  console.log(
    `[useAuth] ${action}成功`,
    '| user_id:', data?.user_id,
    '| expires_in:', data?.expires_in,
    '| refresh_token:', refreshToken ? `已下发（${refreshToken.length} 位）` : '❌ 未下发，无法自动续期',
  );
}

/** 清空所有只属于当前用户的内存状态，服务端数据不会被删除。 */
function resetUserMemory() {
  useChatStore().resetForAuthChange();
  useWatchlistStore().resetForAuthChange();
  useUserStore().clearAuth();
}

function buildUser(account: string, userId: string): AuthUser {
  const isLegacyEmail = account.includes('@');
  const displayName = accountDisplayName(account);
  return {
    id: userId,
    username: displayName,
    displayName,
    ...(isLegacyEmail ? { email: account.trim().toLowerCase() } : {}),
  };
}

export function useAuth() {
  const authStore = useAuthStore();
  const loading = ref(false);
  const errorMessage = ref('');

  function validationError(message: string) {
    errorMessage.value = message;
    return { error: message };
  }

  async function login(account: string, password: string) {
    if (!account.includes('@')) {
      const usernameError = validateUsername(account);
      if (usernameError) return validationError(usernameError);
    }
    if (!password) return validationError('请输入密码');

    console.log('[useAuth] 开始登录:', accountDisplayName(account));
    loading.value = true;
    errorMessage.value = '';
    try {
      const email = accountToBackendEmail(account);
      const res = await request<Partial<AuthTokenResponse> & Record<string, any>>({
        url: '/api/secure-chat/login',
        method: 'POST',
        data: { email, password },
        timeout: 15000,
      });
      const data = parseResponseData(res.data);
      if (data.access_token && data.user_id) {
        const user = buildUser(account, data.user_id);
        const refreshToken = pickRefreshToken(data);
        resetUserMemory();
        authStore.setSession({
          accessToken: data.access_token,
          refreshToken,
          expiresIn: data.expires_in,
          user,
        });
        useUserStore().initAuth();
        // 写盘后立刻自检：没写进去就别跳转，否则只会被路由守卫打回登录页，
        // 用户看到的是「点了登录什么都没发生」。
        if (!hasSession()) {
          console.error('[useAuth] 会话写入失败，取消跳转');
          errorMessage.value = '登录状态保存失败，请重试';
          return { error: errorMessage.value };
        }
        logSessionFingerprint('登录', data, refreshToken);
        return { error: null, user };
      }
      errorMessage.value = translateError(responseMessage(data), res.statusCode);
      return { error: errorMessage.value };
    } catch (error: any) {
      // request() 对非 2xx 会抛出带 statusCode 的 HTTP 错误；无 statusCode 则为网络错误
      errorMessage.value = error?.statusCode
        ? translateError(error.message || '', error.statusCode)
        : translateNetworkError(error);
      return { error: errorMessage.value };
    } finally {
      loading.value = false;
    }
  }

  async function register(username: string, password: string) {
    const usernameError = validateUsername(username);
    if (usernameError) return validationError(usernameError);
    if (!password) return validationError('请输入密码');
    if (password.length < 8) return validationError('密码至少需要 8 位');

    console.log('[useAuth] 开始注册:', username.trim());
    loading.value = true;
    errorMessage.value = '';
    try {
      const email = accountToBackendEmail(username);
      const res = await request<RegisterResponse & Record<string, any>>({
        url: '/api/secure-chat/register',
        method: 'POST',
        data: { email, password },
        timeout: 15000,
      });
      const data = parseResponseData(res.data);
      if (data.success) {
        if (data.access_token && data.user_id) {
          const user = buildUser(username, data.user_id);
          const refreshToken = pickRefreshToken(data);
          resetUserMemory();
          authStore.setSession({
            accessToken: data.access_token,
            refreshToken,
            expiresIn: data.expires_in,
            user,
          });
          useUserStore().initAuth();
          if (!hasSession()) {
            console.error('[useAuth] 注册后会话写入失败，取消跳转');
            errorMessage.value = '登录状态保存失败，请重试';
            return { error: errorMessage.value };
          }
          logSessionFingerprint('注册并自动登录', data, refreshToken);
          return { error: null, autoLoggedIn: true, user };
        }
        return { error: null, autoLoggedIn: false, message: data.message };
      }
      errorMessage.value = translateError(responseMessage(data), res.statusCode);
      return { error: errorMessage.value };
    } catch (error: any) {
      errorMessage.value = error?.statusCode
        ? translateError(error.message || '', error.statusCode)
        : translateNetworkError(error);
      return { error: errorMessage.value };
    } finally {
      loading.value = false;
    }
  }

  async function logout() {
    console.log('[useAuth] 退出登录');
    loading.value = true;
    try {
      if (hasSession()) {
        // token 由 request 层自动从会话注入；logout 的 401 被视为业务结果，不会触发跳转
        await request({
          url: '/api/secure-chat/logout',
          method: 'POST',
          timeout: 10000,
        });
      }
    } catch (error) {
      // 后端不可达时仍清理本地：本地会话清掉后，refresh_token 也就不再被使用。
      console.warn('[useAuth] 后端登出异常，继续清理本地会话:', error);
    } finally {
      authStore.clearAuth();
      resetUserMemory();
      loading.value = false;
    }
    return { error: null };
  }

  return { loading, errorMessage, login, register, logout };
}
