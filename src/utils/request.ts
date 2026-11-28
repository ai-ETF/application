/**
 * ============================================
 * 统一 HTTP 请求模块
 * ============================================
 * 封装 uni.request，负责：
 *   1. 注入 Authorization（token 由 session 层提供）
 *   2. 主动续期（快过期时先换新 token 再发请求）
 *   3. 被动续期（401 → 续期 → 原请求重放一次）
 *   4. 会话彻底失效时统一跳登录页
 *   5. mock 模式下拦截请求返回本地假数据
 *
 * 401 的三层语义（后端实测结果见《后端认证接口实测报告.md》）：
 *   · /login /register /logout /refresh 的 401 = 业务结果（密码错、会话死）→ 透出，不跳转
 *   · 业务接口首次 401 = access 过期 → 续期后重放一次
 *   · 重放后仍 401 = 会话失效 → 清态并跳登录
 */

import { API_BASE } from '@/config';
import { mockRequest } from '@/mock';
import { expireAuthAndRedirect } from '@/utils/auth';
import {
  ensureFreshToken,
  getSession,
  hasSession,
  isSessionDeadError,
  refreshSession,
} from '@/utils/session';

interface HttpError extends Error {
  statusCode?: number;
  response?: unknown;
}

/**
 * secure-chat 的认证类端点：其 401 属于正常业务结果，而非「会话过期」，
 * 不应触发续期，也不应自动跳转登录页。
 */
function isSecureChatAuthEndpoint(url: string): boolean {
  return /(?:^|\/)api\/secure-chat\/(login|register|logout|refresh|delete-account)/.test(url);
}

/**
 * 无需前置登录态即可访问的接口：行情 + 登录/注册/登出。
 */
function isPublicRequest(url: string): boolean {
  return /(?:^|\/)api\/market\//.test(url) || isSecureChatAuthEndpoint(url);
}

/** 清除登录态并跳转到登录页 */
function handleUnauthorized() {
  console.log('[Request] 会话已失效，清除登录态并跳转登录页');
  expireAuthAndRedirect();
}

function getHttpErrorMessage(data: unknown, statusCode: number): string {
  if (typeof data === 'string' && data.trim()) return data;
  if (data && typeof data === 'object') {
    const body = data as { detail?: unknown; message?: unknown; error?: unknown };
    for (const value of [body.detail, body.message, body.error]) {
      if (typeof value === 'string' && value.trim()) return value;
    }
  }
  return `请求失败（HTTP ${statusCode}）`;
}

/** 对 uni.request 的 Promise 包装，便于在上层用 await 组织续期与重放。 */
function sendRequest<T>(
  options: UniApp.RequestOptions,
  url: string,
  header: Record<string, string>,
): Promise<UniApp.RequestSuccessCallbackResult & { data: T }> {
  return new Promise((resolve, reject) => {
    uni.request({
      ...options,
      url,
      header,
      success(res) {
        resolve(res as UniApp.RequestSuccessCallbackResult & { data: T });
      },
      fail(err) {
        console.error('[Request] 请求失败:', err);
        reject(err);
      },
    });
  });
}

/**
 * 统一请求
 * @description 比 uni.request 多了自动注入 token、401 自动续期重放，以及 mock 模式拦截
 * @param _retried 内部使用：标记该请求是否为续期后的重放，防止无限重试
 */
export async function request<T = any>(
  options: UniApp.RequestOptions,
  _retried = false,
): Promise<UniApp.RequestSuccessCallbackResult & { data: T }> {
  const requestUrl = String(options.url || '');
  const method = options.method || 'GET';

  // mock 模式：命中本地假数据直接返回，不发起真实网络请求，也不经过鉴权
  const mock = mockRequest<T>(requestUrl, method, options.data);
  if (mock) return mock;

  const authEndpoint = isSecureChatAuthEndpoint(requestUrl);
  // refresh 靠 body 里的 refresh_token 认证；login/register 本就是无凭证场景，
  // 都不该触发「先续期」，否则会在登录时白打一次 refresh。
  const skipToken = /(?:^|\/)api\/secure-chat\/(login|register|refresh)$/.test(requestUrl);

  // 未登录保护：非公开接口且本地已无会话，直接判失效，不必浪费一次网络往返
  if (!isPublicRequest(requestUrl) && !hasSession()) {
    handleUnauthorized();
    throw new Error('登录状态已过期，请重新登录');
  }

  const token = skipToken ? '' : await ensureFreshToken();

  const header: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options.header as Record<string, string>) || {}),
  };
  if (token) header.Authorization = `Bearer ${token}`;

  const res = await sendRequest<T>(
    options,
    requestUrl.startsWith('http') ? requestUrl : `${API_BASE}${requestUrl}`,
    header,
  );

  if (res.statusCode === 401) {
    // 认证类接口：401 是业务结果（密码错、会话死），直接透出真实原因
    if (authEndpoint) {
      const error = new Error(getHttpErrorMessage(res.data, 401)) as HttpError;
      error.statusCode = 401;
      error.response = res;
      throw error;
    }

    // 业务接口首次 401：续期后重放一次
    if (!_retried) {
      // 同一个 token 被判 401 的请求往往是一起来的。只有第一个该真正续期：
      // 后来的请求如果发现本地 token 已经换过了，说明别人刚续完，直接重放即可。
      // 否则每个落单的 401 都会再轮换一次 refresh_token —— 续期轮换是「一次性」的，
      // 轮换次数越多，任何一次响应丢失（超时/断网）都会让本地留下一个已作废的旧值，
      // 下一次续期必然 401，用户就被踢回登录页。
      const latestToken = getSession()?.token;
      if (token && latestToken && latestToken !== token) {
        console.log('[Request] token 已被其它请求续期，直接重放:', requestUrl);
        return request<T>(options, true);
      }

      console.log('[Request] 收到 401，尝试续期后重放:', requestUrl);
      try {
        await refreshSession();
      } catch (error) {
        // 关键分流：只有「后端明确拒绝（401/403）」或「本地没有 refresh_token」
        // 才代表会话已死。网络失败、冷却中、后端 5xx 都只是这一趟没换成，
        // 会话本身仍然有效 —— 此时清会话会把一次弱网抖动放大成「被踢回登录页」。
        if (isSessionDeadError(error)) {
          console.warn('[Request] 续期被后端拒绝，判定会话失效:', (error as Error)?.message);
          handleUnauthorized();
          throw new Error('未授权，请重新登录');
        }
        console.warn('[Request] 续期暂时失败（非会话失效），保留登录态:', (error as Error)?.message);
        throw new Error('网络异常，请稍后重试');
      }
      return request<T>(options, true);
    }

    // 重放过仍然 401：会话确实失效
    handleUnauthorized();
    throw new Error('未授权，请重新登录');
  }

  // FastAPI 的业务校验错误通常是 HTTP 400 + { detail }。统一拒绝，
  // 避免页面把没有 success 字段的错误响应误显示为交易成功。
  if (res.statusCode < 200 || res.statusCode >= 300) {
    const error = new Error(getHttpErrorMessage(res.data, res.statusCode)) as HttpError;
    error.statusCode = res.statusCode;
    error.response = res;
    throw error;
  }

  return res;
}

/**
 * GET 请求简写
 */
export function get<T = any>(url: string, options?: Partial<UniApp.RequestOptions>) {
  return request<T>({ url, method: 'GET', ...options } as UniApp.RequestOptions);
}

/**
 * POST 请求简写
 */
export function post<T = any>(url: string, data?: any, options?: Partial<UniApp.RequestOptions>) {
  return request<T>({ url, method: 'POST', data, ...options } as UniApp.RequestOptions);
}

/**
 * DELETE 请求简写
 * @description 用于需要带请求体的删除接口（如 watchlist/remove）
 */
export function del<T = any>(url: string, data?: any, options?: Partial<UniApp.RequestOptions>) {
  return request<T>({ url, method: 'DELETE', data, ...options } as UniApp.RequestOptions);
}
