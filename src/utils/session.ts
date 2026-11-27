/**
 * ============================================
 * 会话管家（唯一的 token 读写入口）
 * ============================================
 * 职责边界：
 *   ✅ 存 / 取 / 清 access_token + refresh_token
 *   ✅ 判断「该续期了」（提前量）
 *   ✅ 续期的单飞（并发请求共享同一个 Promise）
 *   ✅ 续期失败后的冷却（避免网络抖动时请求风暴）
 *   ❌ 不做签发、不做裁决 —— token 有效性最终由后端说了算
 *
 * 设计依据：《后端认证接口实测报告.md》
 *   1. /api/secure-chat/refresh 入参 { refresh_token }，出参同 login
 *   2. refresh 有复用窗口，多链并发会导致后续 401 → 必须单飞且只存最后一次的值
 *   3. refresh 失败返回 401 {"detail":"登录态已失效，请重新登录"}，不存在可重试的错误分支
 */

import { API_BASE } from '@/config';
import { mockRequest } from '@/mock';
import type { AuthSession, AuthUser } from '@/types/auth';

/** 存储键。全部带 auth_ 前缀，与旧版本键区分。 */
export const SESSION_KEYS = {
  token: 'auth_access_token',
  refresh: 'auth_refresh_token',
  expireAt: 'auth_expire_at',
  user: 'auth_user',
} as const;

/** 旧版本遗留键，登录成功或登出时一并清理，避免「幽灵登录态」。 */
const LEGACY_KEYS = ['auth_token', 'auth_login_time', 'auth_expire_time', 'token', 'userInfo'];

/** 提前量：access 剩余不足 60s 就视为「该续期了」，避免请求发出时正好过期。 */
export const REFRESH_SKEW_MS = 60 * 1000;

/** 后端未返回 expires_in 时的兜底时长（实测为 3600s）。 */
const DEFAULT_TTL_MS = 60 * 60 * 1000;

/** 续期失败后的冷却期：期间不再发起新的续期请求，直接让业务请求走 401 兜底。 */
const REFRESH_FAIL_COOLDOWN_MS = 3000;

/** 续期诊断记录键：把「上一次续期为什么失败」持久化，便于在真机上直接回看。 */
const REFRESH_DIAG_KEY = 'auth_refresh_diag';

/**
 * 续期失败的种类。必须区分，因为「能不能救」完全不同：
 *   · no_token  —— 本地压根没有 refresh_token，只能重新登录
 *   · rejected  —— 后端明确拒绝（401/403），会话已死，只能重新登录
 *   · network   —— 没连上后端（超时/断网/DNS），会话仍然有效，**不能踢人**
 *   · cooldown  —— 刚失败过，本地主动挡住重复请求，**更不能踢人**
 *
 * 历史 bug：把后两者也当成「会话失效」处理，导致一次弱网抖动就被登出，
 * 表现为「明明 refresh_token 还在，却每天、每小时被踢一次」。
 */
export type RefreshFailKind = 'no_token' | 'network' | 'rejected' | 'cooldown';

export interface RefreshFailure extends Error {
  kind: RefreshFailKind;
  statusCode?: number;
}

/** 构造带类型的续期错误。 */
function refreshError(kind: RefreshFailKind, message: string, statusCode?: number): RefreshFailure {
  const error = new Error(message) as RefreshFailure;
  error.kind = kind;
  if (statusCode !== undefined) error.statusCode = statusCode;
  return error;
}

/**
 * 这次续期失败是否意味着「会话真的死了」（必须清会话回登录页）。
 *
 * 只有「本地没有 refresh_token」和「后端明确 401/403」才算。
 * 网络失败、冷却中、后端 5xx 一律视为可用会话，让用户继续留在应用里。
 */
export function isSessionDeadError(error: unknown): boolean {
  const failure = error as RefreshFailure | undefined;
  if (!failure?.kind) return false;
  if (failure.kind === 'no_token') return true;
  if (failure.kind !== 'rejected') return false;
  return failure.statusCode === 401 || failure.statusCode === 403;
}

/**
 * 记录一次会话事件，覆盖写最近一条，便于真机上直接查看。
 *
 * 关键：这个键**不在** clearSession 的清理范围内。所以被动登出之后，
 * 开发者工具 → Storage 里仍然能看到最后一次事件的 kind（rejected/network/no_token/logout），
 * 不需要连控制台、也不需要复现，就能判断是谁把会话判死的。
 */
function recordRefreshDiag(
  kind: RefreshFailKind | 'ok' | 'logout',
  detail: Record<string, unknown> = {},
) {
  const payload = { at: Date.now(), kind, ...detail };
  try {
    uni.setStorageSync(REFRESH_DIAG_KEY, JSON.stringify(payload));
  } catch {
    // 诊断记录失败不影响主流程
  }
  console.log('[Session] 续期诊断:', payload);
}

/**
 * 记录一次「被动登出」。
 *
 * 必须在 clearSession 之前调用：清理只删会话键，不动这条诊断记录，
 * 于是登出后仍能在 Storage 里回看到底是哪条分支把用户踢走的。
 */
export function noteSessionEnd(reason: string) {
  recordRefreshDiag('logout', { reason });
}

/**
 * 内存缓存。
 * 三态语义：undefined = 尚未读盘；null = 已读盘且确认无会话；对象 = 有会话。
 * 作用：避免高频 uni.getStorageSync，同时保证 clearSession 后不会读到脏数据。
 */
let cache: AuthSession | null | undefined;

/** 单飞锁：同一时刻只允许一个续期请求在飞。 */
let refreshInFlight: Promise<AuthSession> | null = null;

/** 上次续期失败的时刻，用于冷却判断。 */
let lastRefreshFailAt = 0;

function parseJson<T>(raw: unknown): T | null {
  if (!raw) return null;
  if (typeof raw !== 'string') return raw as T;
  try {
    return JSON.parse(raw) as T;
  } catch (error) {
    console.warn('[Session] 本地数据解析失败:', error);
    return null;
  }
}

/**
 * 读取当前会话。无会话返回 null。
 *
 * 注意：这里只缓存「有会话」的正向结果，不缓存 null。
 * 原因：null 会变成陈旧的负向缓存——只要会话是被「别的模块实例」写进存储的
 * （热更新、多入口拆包、或将来引入的第三方 SDK），本模块就会一直认为没登录，
 * 表现为「登录明明成功，路由守卫却把页面拦回登录页」。回读一次存储成本极低。
 */
export function getSession(): AuthSession | null {
  if (cache) return cache;

  const token = String(uni.getStorageSync(SESSION_KEYS.token) || '');
  const refreshToken = String(uni.getStorageSync(SESSION_KEYS.refresh) || '');
  const expireAt = Number(uni.getStorageSync(SESSION_KEYS.expireAt)) || 0;
  const user = parseJson<AuthUser>(uni.getStorageSync(SESSION_KEYS.user));

  if (!token || !user?.id) {
    cache = null;
    return null;
  }

  const loginTime = Number(uni.getStorageSync('auth_login_time')) || 0;
  cache = { token, refreshToken, user, loginTime: loginTime || expireAt - DEFAULT_TTL_MS, expireAt };
  return cache;
}

/**
 * 写入会话。
 * @param input.user 不传时沿用上一次的用户信息（refresh 响应里没有 user 对象）
 */
export function saveSession(input: {
  accessToken: string;
  refreshToken?: string | null;
  expiresIn?: number | null;
  user?: AuthUser;
}): AuthSession {
  const previous = getSession();
  const user = input.user || previous?.user;
  if (!user) {
    // 没有用户信息就没法构造会话；这种情况只可能是调用方漏传，属于编码错误
    throw new Error('[Session] saveSession 缺少 user 信息');
  }

  const now = Date.now();
  const ttlMs = input.expiresIn && input.expiresIn > 0 ? input.expiresIn * 1000 : DEFAULT_TTL_MS;

  const session: AuthSession = {
    token: input.accessToken,
    // 后端未给新 refresh_token 时沿用旧值（实测每次都会给，这里只是容错）
    refreshToken: input.refreshToken || previous?.refreshToken || '',
    user,
    loginTime: previous?.user.id === user.id ? previous.loginTime : now,
    expireAt: now + ttlMs,
  };

  cache = session;
  uni.setStorageSync(SESSION_KEYS.token, session.token);
  uni.setStorageSync(SESSION_KEYS.refresh, session.refreshToken);
  uni.setStorageSync(SESSION_KEYS.expireAt, session.expireAt);
  uni.setStorageSync(SESSION_KEYS.user, JSON.stringify(session.user));
  uni.setStorageSync('auth_login_time', session.loginTime);

  console.log('[Session] 会话已写入，access 到期:', new Date(session.expireAt).toISOString());
  if (!session.refreshToken) {
    // 这条警告是「假登录」的指纹：拿到了 access_token 却没有 refresh_token，
    // 通常是 mock 登录 或 后端漏返回该字段。此时会话只能撑到 access 到期，
    // 到期后无法续期，第一个 401 就会把用户踢回登录页。
    console.warn(
      '[Session] 本次会话没有 refresh_token，无法续期。请确认 VITE_USE_MOCK 未开启，且后端 /login 返回了 refresh_token。',
    );
  }
  return session;
}

/** 清空会话（本地 + 内存缓存 + 旧版本遗留键）。不会删除服务端数据。 */
export function clearSession() {
  cache = null;
  Object.values(SESSION_KEYS).forEach((key) => uni.removeStorageSync(key));
  LEGACY_KEYS.forEach((key) => uni.removeStorageSync(key));
  uni.removeStorageSync('auth_login_time');
  console.log('[Session] 本地会话已清除');
}

/** 是否存在可用会话。注意：access 过期不代表未登录，只要有 refresh_token 就仍是登录态。 */
export function hasSession(): boolean {
  const session = getSession();
  return Boolean(session && session.token);
}

/** access_token 是否仍在有效期内（不含提前量）。 */
export function isAccessValid(session = getSession()): boolean {
  return Boolean(session && session.expireAt > Date.now());
}

/** 是否到了该续期的时候（已过期，或剩余不足提前量）。 */
export function needsRefresh(session = getSession()): boolean {
  if (!session) return false;
  return session.expireAt - Date.now() <= REFRESH_SKEW_MS;
}

/** 当前用户 ID；未登录返回空串。 */
export function getCurrentUserId(): string {
  return getSession()?.user.id || '';
}

/** 按用户隔离本地存储键，避免 A 用户的缓存泄漏给 B 用户。 */
export function getUserScopedStorageKey(key: string, userId?: string): string {
  const id = userId || getCurrentUserId();
  return id ? `${key}:${id}` : `${key}:anonymous`;
}

/**
 * 调后端换新 access_token。
 *
 * 直接使用 uni.request 而非 utils/request，原因有二：
 *   1. 避免 request.ts ⇄ session.ts 循环依赖
 *   2. 避免 401 自动刷新逻辑在续期请求上再次触发，形成递归
 *
 * mock 模式下列表里的行情/自选等请求都被本地拦截，续期也必须同样处理，
 * 否则「假 token + 真实 refresh」必然 401，进而把会话清掉（历史上就这么翻车过一次）。
 */
function postRefresh(url: string, payload: { refresh_token: string }) {
  return new Promise<{ statusCode: number; data: unknown }>((resolve, reject) => {
    uni.request({
      url,
      method: 'POST',
      header: { 'Content-Type': 'application/json' },
      data: payload,
      timeout: 10000,
      success(res) {
        resolve({ statusCode: res.statusCode, data: res.data });
      },
      fail(err) {
        reject(err);
      },
    });
  });
}

async function doRefresh(): Promise<AuthSession> {
  const current = getSession();
  if (!current?.refreshToken) {
    recordRefreshDiag('no_token');
    throw refreshError('no_token', 'NO_REFRESH_TOKEN');
  }

  const oldRefreshToken = current.refreshToken;
  console.log('[Session] 开始续期');

  const url = `${API_BASE}/api/secure-chat/refresh`;
  const payload = { refresh_token: oldRefreshToken };

  let res: { statusCode: number; data: unknown };
  try {
    const mocked = mockRequest(url, 'POST', payload);
    res = mocked ? await mocked : await postRefresh(url, payload);
  } catch (error) {
    lastRefreshFailAt = Date.now();
    console.error('[Session] 续期网络失败:', error);
    recordRefreshDiag('network', { message: String((error as any)?.errMsg || (error as Error)?.message || error) });
    throw refreshError('network', '续期请求未能送达后端');
  }

  const body = parseJson<any>(res.data) || {};
  if (res.statusCode === 200 && body.access_token) {
    const session = saveSession({
      accessToken: body.access_token,
      refreshToken: body.refresh_token,
      expiresIn: body.expires_in,
    });
    lastRefreshFailAt = 0;

    // 后端每轮换一次 refresh_token，本地就必须跟着换。
    // 如果这里一直是 false，说明 /refresh 没有下发新的 refresh_token，
    // 本地只能沿用已经作废的旧值 —— 下一次续期必然 401，表现就是
    // 「每小时准点被踢回登录页，且永远不会自愈」。这条日志是那个病根的指纹。
    const rotated = Boolean(session.refreshToken) && session.refreshToken !== oldRefreshToken;
    console.log(
      '[Session] 续期成功，新到期:',
      new Date(session.expireAt).toISOString(),
      '| refresh_token 是否轮换:',
      rotated ? '是' : '否（沿用旧值，风险）',
    );
    recordRefreshDiag('ok', {
      rotated,
      expiresIn: session.expireAt - Date.now(),
    });
    return session;
  }

  // 非 200：按状态码分流，只有 401/403 才是「会话已死」
  lastRefreshFailAt = Date.now();
  const message = body?.detail || body?.message || `HTTP ${res.statusCode}`;
  console.warn('[Session] 续期被拒绝:', res.statusCode, message);
  recordRefreshDiag('rejected', { statusCode: res.statusCode, message });
  throw refreshError('rejected', message, res.statusCode);
}

/**
 * 续期（单飞）。
 *
 * 为什么必须单飞：后端每次续期都轮换 refresh_token，多个并发请求各拿同一个旧值去换，
 * 会产生多条 token 分叉链。本地只能保存一条，其余链下次必然 401 —— 表现为「随机掉线」。
 */
export function refreshSession(): Promise<AuthSession> {
  if (refreshInFlight) {
    console.log('[Session] 复用进行中的续期请求');
    return refreshInFlight;
  }

  if (lastRefreshFailAt && Date.now() - lastRefreshFailAt < REFRESH_FAIL_COOLDOWN_MS) {
    // 冷却只是「别立刻再打一次后端」，不代表会话已死。
    // 带 kind 抛出，让 request 层区分对待，而不是一律清会话。
    throw refreshError('cooldown', 'REFRESH_COOLDOWN');
  }

  refreshInFlight = doRefresh().finally(() => {
    refreshInFlight = null;
  });
  return refreshInFlight;
}

/** 仅测试用：重置内存状态。 */
export function __resetSessionCacheForTest() {
  cache = undefined;
  refreshInFlight = null;
  lastRefreshFailAt = 0;
  if (keepAliveTimer) {
    clearInterval(keepAliveTimer);
    keepAliveTimer = null;
  }
}

/**
 * 取一个可用于请求的 token：临近过期时先续期。
 *
 * 续期失败不抛错，而是返回旧 token —— 让后端 401 去走被动续期兜底。
 * 这样弱网、切后台等场景不会直接把用户踢回登录页。
 *
 * 供 request 层与 SSE 等「绕过 request 的直连请求」共用。
 */
export async function ensureFreshToken(): Promise<string> {
  const session = getSession();
  if (!session) return '';
  if (!needsRefresh(session)) return session.token;

  try {
    const refreshed = await refreshSession();
    return refreshed.token;
  } catch (error) {
    console.warn('[Session] 主动续期失败，沿用旧 token 交由后端判定:', (error as Error)?.message);
    return session.token;
  }
}

/** 保活阈值：access 剩余不足该时长就静默续期（默认 30 分钟，即约每半小时一次）。 */
const KEEP_ALIVE_THRESHOLD_MS = 30 * 60 * 1000;

/** 保活轮询间隔。 */
const KEEP_ALIVE_TICK_MS = 60 * 1000;

let keepAliveTimer: ReturnType<typeof setInterval> | null = null;

/**
 * 静默续期一次：只在「有会话且快到期」时才真的发请求。
 *
 * 失败只打日志，不清会话、不抛错 —— 保活是加分项，不该反过来影响正常流程。
 */
export async function renewSessionSilently(): Promise<void> {
  const session = getSession();
  if (!session?.refreshToken) return;
  if (session.expireAt - Date.now() > KEEP_ALIVE_THRESHOLD_MS) return;

  try {
    await refreshSession();
  } catch (error) {
    console.warn('[Session] 保活续期未成功（保留登录态）:', (error as Error)?.message);
  }
}

/**
 * 启动会话保活（幂等，可重复调用）。
 *
 * 为什么必须有：原来的续期完全挂在「下一次业务请求」上。
 * 用户把小程序挂在后台、或者只是放着不动，access 到期那一刻根本没有任何请求，
 * refresh_token 也就一直躺在本地没被换过。只要后端给 refresh_token 设了固定生命周期，
 * 闲置到期就会失效，用户回来时只能重新登录 —— 表现就是「每小时准点掉线一次」，
 * 而且掉线时往往什么都没操作，日志里也看不到任何报错。
 *
 * 保活之后，会话在小程序存活期间会被持续续期，不再取决于用户有没有点页面。
 */
export function startSessionKeepAlive(): void {
  if (keepAliveTimer) return;
  keepAliveTimer = setInterval(() => {
    void renewSessionSilently();
  }, KEEP_ALIVE_TICK_MS);
  console.log('[Session] 会话保活已启动');
}
