/**
 * ============================================
 * 基金交易事实（准入 + 交易条件）
 * ============================================
 * 一次性取回「这只基金能不能买」和「买的话费率多少、几天确认、风险多高」。
 * 两者来自同一个后端端点（GET /api/portfolio/funds/{code}），所以共用一份缓存。
 *
 * 数据来源优先级：
 *   1. 搜索结果携带的准入字段（后端 /market/search 已下发）→ 只解决「能不能买」
 *   2. 模块内缓存（成功 10 分钟、失败 30 秒）
 *   3. `GET /portfolio/funds/{code}`，5xx 时退回 `?keyword=` 精确查询
 *
 * 语义边界：
 *   · 拿不到 ≠ 不支持 → 返回 unknown（canSubscribe=null），页面不拦截
 *   · 拿不到费率 ≠ 免费 → 返回空档位，页面显示「暂无费率数据」
 *   · 未登录不发请求（请求层会跳登录页），直接给 unknown 且不缓存
 */

import { ref, unref, type Ref } from 'vue';
import { getTradeableFund } from '@/api/modules/portfolio';
import { hasSession } from '@/utils/session';
import {
  capabilityFromFund,
  unknownCapability,
  unsupportedCapability,
  type FundCapabilityFields,
  type TradeCapability,
} from '@/types/tradeCapability';
import {
  emptyFundTradeProfile,
  profileFromFund,
  type FundTradeProfile,
} from '@/types/fundTradeProfile';

/** 成功结果缓存时长：申购状态与费率都不该被缓存太久。 */
const SUCCESS_TTL = 10 * 60 * 1000;
/** 失败结果缓存时长：避免连续点击/换页时反复打同一个失败请求。 */
const FAILURE_TTL = 30 * 1000;

/** 一次请求能拿到的全部事实。 */
export interface FundTradeFacts {
  capability: TradeCapability;
  profile: FundTradeProfile;
}

interface CacheEntry<T> {
  value: T;
  expireAt: number;
}

/** 由接口响应得到的完整事实。 */
const factsCache = new Map<string, CacheEntry<FundTradeFacts>>();
/** 只有准入结论（来自搜索结果），没有费率；请求失败时用它兜底。 */
const capabilityCache = new Map<string, CacheEntry<TradeCapability>>();
/** 并发去重：详情页与买入页几乎同时进入时只发一次。 */
const pending = new Map<string, Promise<FundTradeFacts>>();

function normalize(code: unknown): string {
  return typeof code === 'string' ? code.trim() : '';
}

function readEntry<T>(store: Map<string, CacheEntry<T>>, key: string): T | null {
  const entry = store.get(key);
  if (!entry) return null;
  if (entry.expireAt <= Date.now()) {
    store.delete(key);
    return null;
  }
  return entry.value;
}

function writeEntry<T>(store: Map<string, CacheEntry<T>>, key: string, value: T, ttl: number) {
  store.set(key, { value, expireAt: Date.now() + ttl });
}

/** 已知的准入结论（搜索下发或此前请求过），不发起网络请求。 */
export function getCachedTradeCapability(code: string): TradeCapability | null {
  const key = normalize(code);
  if (!key) return null;
  return readEntry(capabilityCache, key) ?? readEntry(factsCache, key)?.capability ?? null;
}

/** 搜索结果已带准入字段时写入，列表页可直接标状态、详情页请求失败时可兜底。 */
export function seedTradeCapability(code: string, capability: TradeCapability) {
  const key = normalize(code);
  if (key) writeEntry(capabilityCache, key, capability, SUCCESS_TTL);
}

/** 作废缓存：下单被 400 拒绝、或用户手动刷新时调用。 */
export function invalidateTradeCapability(code?: string) {
  if (code == null) {
    factsCache.clear();
    capabilityCache.clear();
    return;
  }
  const key = normalize(code);
  factsCache.delete(key);
  capabilityCache.delete(key);
}

/**
 * 解析一只基金的全部交易事实。
 * 未登录、请求失败一律降级为 unknown + 空档案，不抛出、不阻塞页面渲染。
 */
export async function resolveFundTrade(code: string): Promise<FundTradeFacts> {
  const key = normalize(code);
  if (!/^\d{6}$/.test(key)) {
    return { capability: unsupportedCapability(), profile: emptyFundTradeProfile() };
  }

  const cached = readEntry(factsCache, key);
  if (cached) return cached;

  const inflight = pending.get(key);
  if (inflight) return inflight;

  if (!hasSession()) {
    return {
      capability: readEntry(capabilityCache, key) ?? unknownCapability(),
      profile: emptyFundTradeProfile(),
    };
  }

  const task = (async () => {
    try {
      const fund = await getTradeableFund(key);
      const facts: FundTradeFacts = fund
        ? { capability: capabilityFromFund(fund), profile: profileFromFund(fund) }
        : { capability: unsupportedCapability(), profile: emptyFundTradeProfile() };
      writeEntry(factsCache, key, facts, SUCCESS_TTL);
      return facts;
    } catch (error) {
      console.warn('[FundTrade] 交易事实未能核实，按未知处理:', key, error);
      const facts: FundTradeFacts = {
        // 搜索已经下发过准入结论时，不要因为一次网络失败把它降级成未知。
        capability: readEntry(capabilityCache, key) ?? unknownCapability(),
        profile: emptyFundTradeProfile(),
      };
      writeEntry(factsCache, key, facts, FAILURE_TTL);
      return facts;
    } finally {
      pending.delete(key);
    }
  })();

  pending.set(key, task);
  return task;
}

/**
 * 页面侧封装：持有一份响应式的交易事实，自动去重并丢弃过期结果。
 * @param source 基金代码（ref 或 getter）
 */
export function useTradeCapability(source: Ref<string> | (() => string)) {
  const capability = ref<TradeCapability>(unknownCapability());
  const profile = ref<FundTradeProfile>(emptyFundTradeProfile());
  const loading = ref(false);
  let seq = 0;

  function currentCode(): string {
    const raw = typeof source === 'function' ? source() : unref(source);
    return normalize(raw);
  }

  async function load(): Promise<FundTradeFacts> {
    const code = currentCode();
    const id = ++seq;
    if (!code) {
      capability.value = unknownCapability();
      profile.value = emptyFundTradeProfile();
      return { capability: capability.value, profile: profile.value };
    }
    const cached = readEntry(factsCache, code);
    if (cached) {
      capability.value = cached.capability;
      profile.value = cached.profile;
    } else {
      // 只从搜索结果拿过准入结论时，先把按钮状态定下来，避免首帧闪一下未知态。
      const seeded = readEntry(capabilityCache, code);
      if (seeded) capability.value = seeded;
    }
    loading.value = true;
    try {
      const facts = await resolveFundTrade(code);
      // 期间切换了基金：丢弃这次结果，避免把 A 的资格显示到 B 上。
      if (id === seq) {
        capability.value = facts.capability;
        profile.value = facts.profile;
      }
      return facts;
    } finally {
      if (id === seq) loading.value = false;
    }
  }

  /** 强制重新核实（跳过缓存）。 */
  async function refresh(): Promise<FundTradeFacts> {
    invalidateTradeCapability(currentCode());
    return load();
  }

  return { capability, profile, loading, load, refresh };
}

/** 仅需要准入结论、不关心费率时的轻量封装（搜索结果等场景）。 */
export async function resolveTradeCapability(
  code: string,
  hint?: FundCapabilityFields,
): Promise<TradeCapability> {
  const key = normalize(code);
  if (!/^\d{6}$/.test(key)) return unsupportedCapability();
  // 搜索项带准入字段：零请求即可得出结论，同时写入缓存供其他页面复用。
  if (hint && hint.subscribe_status !== undefined) {
    const seeded = capabilityFromFund(hint);
    writeEntry(capabilityCache, key, seeded, SUCCESS_TTL);
    return seeded;
  }
  const known = getCachedTradeCapability(key);
  if (known) return known;
  return (await resolveFundTrade(key)).capability;
}
