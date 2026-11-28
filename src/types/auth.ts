/** 当前登录用户的最小公开信息，绝不包含密码或密码哈希。 */
export interface AuthUser {
  id: string;
  username: string;
  displayName: string;
  /** 旧账号可继续使用邮箱登录；普通用户名不会在界面展示内部邮箱。 */
  email?: string;
}

/**
 * 持久化到小程序本地的登录会话。
 *
 * 与旧版本的区别：多存一个 refreshToken，过期判断只看 expireAt（不再有「一小时硬顶」）。
 * 后端契约见《后端认证接口实测报告.md》。
 */
export interface AuthSession {
  /** access_token，随业务请求注入 Authorization 头 */
  token: string;
  /** refresh_token，仅用于换取新 access_token，永不随业务请求发出 */
  refreshToken: string;
  user: AuthUser;
  /** 登录时刻（ms），仅用于排查与展示 */
  loginTime: number;
  /** access_token 的绝对过期时刻（ms） */
  expireAt: number;
}

export interface AuthTokenResponse {
  access_token: string;
  refresh_token?: string;
  token_type?: string;
  user_id: string;
  expires_in: number;
}

/** /api/secure-chat/refresh 的响应，字段与 login 一致。 */
export interface RefreshTokenResponse {
  access_token: string;
  refresh_token: string;
  token_type?: string;
  user_id?: string;
  expires_in: number;
}

export interface RegisterResponse {
  success: boolean;
  needs_email_confirmation: boolean;
  access_token?: string | null;
  refresh_token?: string | null;
  token_type?: string;
  user_id?: string | null;
  expires_in?: number | null;
  message: string;
}
