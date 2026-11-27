import type { AuthSession, AuthUser } from '@/types/auth';
import {
  clearSession,
  getCurrentUserId as getSessionUserId,
  getSession,
  getUserScopedStorageKey as getScopedKey,
  hasSession,
  noteSessionEnd,
  saveSession,
} from '@/utils/session';

/**
 * 认证相关的账号工具与兼容层。
 *
 * 说明：token 的存取已经收敛到 `@/utils/session`（唯一读写入口）。
 * 本文件只保留「账号 → 邮箱映射」等纯工具函数，以及供旧调用方使用的兼容导出。
 */

/** @deprecated 会话时长由后端 expires_in 决定，前端不再有硬性上限。 */
export const AUTH_SESSION_TTL_MS = 60 * 60 * 1000;

const USERNAME_PATTERN = /^[A-Za-z0-9_-]{3,32}$/;

/**
 * 内部账号域名。
 *
 * 背景：后端（FastAPI + Supabase Auth）只认 email，前端把用户名拼成
 * `<用户名>@<该域名>` 再提交。因此这个域名必须是 Supabase 能接受的真实域名。
 */
const INTERNAL_ACCOUNT_DOMAIN = 'ai-etf.xyz';

interface JwtPayload {
  exp?: number;
  iat?: number;
  sub?: string;
}

/** Base64URL 解码，使用 ECMAScript 能力以兼容 H5、App 与小程序。 */
function decodeBase64Url(input: string): string {
  let base64 = input.replace(/-/g, '+').replace(/_/g, '/');
  while (base64.length % 4 !== 0) base64 += '=';

  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const bytes: number[] = [];
  for (let i = 0; i < base64.length; i += 4) {
    const c0 = chars.indexOf(base64[i]);
    const c1 = chars.indexOf(base64[i + 1]);
    const c2 = base64[i + 2] === '=' ? 0 : chars.indexOf(base64[i + 2]);
    const c3 = base64[i + 3] === '=' ? 0 : chars.indexOf(base64[i + 3]);
    if (c0 < 0 || c1 < 0 || c2 < 0 || c3 < 0) throw new Error('invalid base64url');
    const value = (c0 << 18) | (c1 << 12) | (c2 << 6) | c3;
    bytes.push((value >> 16) & 0xff);
    if (base64[i + 2] !== '=') bytes.push((value >> 8) & 0xff);
    if (base64[i + 3] !== '=') bytes.push(value & 0xff);
  }

  return decodeURIComponent(bytes.map((byte) => `%${byte.toString(16).padStart(2, '0')}`).join(''));
}

export function parseJwtPayload(token: string): JwtPayload | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    return JSON.parse(decodeBase64Url(parts[1])) as JwtPayload;
  } catch (error) {
    console.warn('[Auth] Token 解析失败:', error);
    return null;
  }
}

/** 校验用户名；邮箱只作为旧账号登录兼容项，不开放邮箱注册。 */
export function validateUsername(username: string): string | null {
  const value = username.trim();
  if (!value) return '请输入用户名';
  if (!USERNAME_PATTERN.test(value)) return '用户名需为 3-32 位字母、数字、下划线或短横线';
  return null;
}

/** 将用户名映射成后端 Supabase Auth 可识别且稳定唯一的内部邮箱。 */
export function accountToBackendEmail(account: string): string {
  const normalized = account.trim().toLowerCase();
  return normalized.includes('@') ? normalized : `${normalized}@${INTERNAL_ACCOUNT_DOMAIN}`;
}

export function accountDisplayName(account: string): string {
  const normalized = account.trim();
  return normalized.includes('@') ? normalized.split('@')[0] : normalized;
}

/**
 * 保存登录会话。
 * @deprecated 新代码请直接使用 `@/utils/session` 的 `saveSession`。
 */
export function saveAuthSession(
  token: string,
  user: AuthUser,
  expiresIn?: number | null,
  refreshToken?: string | null,
): AuthSession {
  return saveSession({ accessToken: token, refreshToken, expiresIn, user });
}

/** 读取会话。无会话或数据损坏返回 null。 */
export function getAuthSession(): AuthSession | null {
  return getSession();
}

/**
 * 是否仍是登录态。
 * @deprecated 语义已放宽为「有会话即可用」——access_token 过期但 refresh_token 仍在时仍算登录。
 *             新代码请使用 `@/utils/session` 的 `hasSession`。
 */
export function isAuthSessionValid(session?: AuthSession | null): boolean {
  if (session) return Boolean(session.token);
  return hasSession();
}

/** 清理所有认证键，不删除任何服务端个人数据。 */
export function clearAuthSession() {
  clearSession();
}

export function getCurrentUserId(): string {
  return getSessionUserId();
}

export function getUserScopedStorageKey(key: string, userId?: string): string {
  return getScopedKey(key, userId);
}

let redirecting = false;

/**
 * 统一处理会话失效：清本地 → 提示 → 回登录页。
 * 只在「续期也救不回来」时调用，不要在普通 401 上直接调用。
 */
export function expireAuthAndRedirect(message = '登录状态已过期，请重新登录') {
  // 先留证据再清会话：诊断键不在清理范围内，登出后仍能在 Storage 里看到原因。
  noteSessionEnd(message);
  clearSession();
  if (redirecting) return;
  redirecting = true;
  uni.showToast({ title: message, icon: 'none', duration: 1800 });
  setTimeout(() => {
    uni.reLaunch({
      url: '/pages/login/index',
      complete: () => {
        setTimeout(() => { redirecting = false; }, 300);
      },
    });
  }, 250);
}
