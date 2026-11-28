/**
 * ============================================
 * 应用配置
 * ============================================
 * 集中管理所有全局配置常量。
 * 环境相关配置通过 Vite 的 import.meta.env 构建期注入，
 * 分别来自 .env.development / .env.production。
 */

const env = import.meta.env;

/** 后端 API 基础地址（构建期注入，兜底为线上地址） */
export const API_BASE = (env.VITE_API_BASE || 'https://ai-etf.xyz') as string;

/** 是否为开发环境（Vite 注入） */
export const IS_DEV = env.DEV === true;

// ==================== Mock 开关 ====================

/**
 * mock 开关的优先级（从高到低）：
 *
 *   1. 运行时覆盖（本地存储 `ai-etf:mock-override`）→ 通过 setMockMode() 写入
 *   2. 构建期变量 `VITE_USE_MOCK`（.env.development.local 里改，需重新构建）
 *   3. 默认关闭，直接连后端
 *
 * 为什么要运行时覆盖：小程序改 .env 必须重新 build + 重新编译，
 * 而 mock 与后端的切换在联调时一天要来回好几次。用存储覆盖可以
 * 在开发者工具控制台一行命令切换，下次启动仍生效。
 */
const ENV_USE_MOCK = env.VITE_USE_MOCK === 'true';
const MOCK_OVERRIDE_KEY = 'ai-etf:mock-override';

/**
 * 当前是否启用 mock
 * @description 运行时求值，不缓存结果，所以切换后无需重启
 */
export function isMockEnabled(): boolean {
  try {
    const override = uni.getStorageSync(MOCK_OVERRIDE_KEY);
    if (override === 'on') return true;
    if (override === 'off') return false;
  } catch {
    // 存储不可用时按环境变量走
  }
  return ENV_USE_MOCK;
}

/**
 * 运行时切换 mock 模式
 * @param enable true=强制开启，false=强制关闭，null=清除覆盖、跟随 .env
 */
export function setMockMode(enable: boolean | null): void {
  try {
    if (enable === null) {
      uni.removeStorageSync(MOCK_OVERRIDE_KEY);
    } else {
      uni.setStorageSync(MOCK_OVERRIDE_KEY, enable ? 'on' : 'off');
    }
  } catch (error) {
    console.warn('[Config] mock 模式切换失败:', error);
  }
  const current = enable === null ? `跟随环境变量（${ENV_USE_MOCK ? '开' : '关'}）` : enable ? '开' : '关';
  console.log('[Config] mock 模式已切换为:', current, '→ 当前生效:', isMockEnabled());
}

/**
 * @deprecated 构建期常量，不感知运行时切换。
 * 需要判断「此刻是否走 mock」请用 isMockEnabled()。
 */
export const USE_MOCK = ENV_USE_MOCK;

/**
 * mock 模式的演示账号
 *
 * mock 的登录接口不校验密码，但前端仍有用户名格式校验，
 * 所以这里给一个「一定合法」的账号，登录页在 mock 模式下会自动预填。
 */
export const MOCK_DEMO_ACCOUNT = {
  username: 'demo',
  password: '12345678',
};

// 开发便利：在开发者工具 Console 里可直接 __mock.on() / __mock.off() / __mock.reset()
if (typeof globalThis !== 'undefined') {
  (globalThis as Record<string, unknown>).__mock = {
    on: () => setMockMode(true),
    off: () => setMockMode(false),
    reset: () => setMockMode(null),
    status: () => {
      const enabled = isMockEnabled();
      console.log(`[Mock] 当前${enabled ? '已启用' : '未启用'}（环境变量默认：${ENV_USE_MOCK ? '开' : '关'}）`);
      return enabled;
    },
  };
}
