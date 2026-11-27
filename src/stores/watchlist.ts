/**
 * ============================================
 * 自选列表状态管理 Store
 * ============================================
 * 管理关注列表（接入后端 /api/watchlist）与持仓数据
 */
import { defineStore } from 'pinia';
import { ref, computed } from 'vue';
import type { WatchlistItem, PortfolioData } from '@/types/models.d';
import type { WatchlistItemRaw, SearchResultRaw } from '@/api/types';
import {
  getWatchlist,
  addWatchlist,
  removeWatchlist,
  clearWatchlist,
} from '@/api/modules/watchlist';
import { getEtfDetail, getEtfKline, searchEtf as searchEtfApi } from '@/api/modules/market';
import { getCurrentUserId } from '@/utils/auth';
import { capabilityFromSearchItem } from '@/types/tradeCapability';
import { getCachedTradeCapability, seedTradeCapability } from '@/composables/useTradeCapability';

// ==================== 适配层：后端字段 → 前端模型 ====================

/**
 * 由基金代码推断所属市场
 * @description
 * 5/6 开头 = 沪市场内，15/16/18 开头 = 深市场内，0 开头 = 场外基金（无交易所）。
 * 场外基金若也按「0 → 深市」处理，自选列表会给联接基金打上「深」标签，属于错误信息。
 */
function deriveMarket(code: string): string {
  const c = code.trim();
  if (/^[56]/.test(c)) return '沪';
  if (/^0/.test(c)) return '场外';
  if (/^1/.test(c)) return '深';
  return '';
}

/**
 * 取一个有限的数字；null / undefined / '' / NaN 一律视为「没有值」。
 * @description 注意不能用 `Number(v) || 0`：涨跌幅合法值为 0，且 0 与「缺失」语义完全不同。
 */
function finiteOrNull(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : null;
}

/** 取一个有限的正数；0 也视为「没有值」（价格不可能为 0）。 */
function positiveOrNull(value: unknown): number | null {
  const n = finiteOrNull(value);
  return n != null && n > 0 ? n : null;
}

/** 行情补全缓存：避免 onShow 高频刷新时对同一代码反复打行情接口。 */
const QUOTE_CACHE_TTL_MS = 60 * 1000;
const quoteCache = new Map<string, { change: number | null; nav: number | null; at: number }>();

function cachedQuote(code: string) {
  const item = quoteCache.get(code);
  if (item && Date.now() - item.at < QUOTE_CACHE_TTL_MS) return item;
  return null;
}

/**
 * 后端自选项 → 前端展示模型
 *
 * 关键变更（2026-11 后端契约）：
 *   自选接口只下发 `nav` / `nav_date`（最新净值），没有 price，也**没有涨跌幅**。
 *   历史上这里读的是 `raw.price` / `raw.change_pct`，字段被后端改名后两者恒为
 *   undefined，于是 `hasQuote` 永远是 false —— 页面就把「最新价」「涨跌幅」
 *   全部渲染成 `--`。这就是自选列表空白的原因。
 *
 * 现在的取值优先级：后端新字段 → 旧字段（兼容旧后端）→ 行情补全缓存。
 */
function toWatchlistItem(raw: WatchlistItemRaw): WatchlistItem {
  const cached = cachedQuote(raw.fund_code);
  const nav = positiveOrNull(raw.nav) ?? positiveOrNull(cached?.nav);
  const price = positiveOrNull(raw.price) ?? nav;
  const change =
    finiteOrNull(raw.change_pct) ??
    finiteOrNull(raw.daily_growth) ??
    finiteOrNull(cached?.change);

  return {
    etfCode: raw.fund_code,
    etfName: raw.fund_name || raw.fund_code,
    market: deriveMarket(raw.fund_code),
    latestPrice: price ?? 0,
    changePercent: change ?? 0,
    // hasQuote / hasChange 必须分开：有净值不等于有涨跌幅，混用会把缺失渲染成 +0.00%
    hasQuote: price != null,
    hasChange: change != null,
    // 后端自选列表不返回 YTD，置 0；页面改用 changePercent 展示涨跌幅
    ytdChange: 0,
    navDate: raw.nav_date ?? null,
  };
}

/**
 * 补一条基金的涨跌幅。
 *
 * 场外（0 开头）：走 `/market/detail` 的 nav_history.daily_growth（日增长率）。
 * 场内（5/6/1 开头）：走 `/market/kline` 最近两根日线，取最后一条的 change_pct。
 *   —— 不用 intraday，是因为它会把当天全部分时点（数百条）一起返回，
 *      对「一屏十几条自选」来说体量太大；日线足够表达当日涨跌幅。
 */
async function fetchChange(code: string): Promise<{ change: number | null; nav: number | null }> {
  const cached = cachedQuote(code);
  if (cached) return { change: cached.change, nav: cached.nav };

  let change: number | null = null;
  let nav: number | null = null;

  if (deriveMarket(code) === '场外') {
    const detail = await getEtfDetail(code, 5);
    const latest = [...(detail.nav_history || [])]
      .reverse()
      .find(item => finiteOrNull(item.nav) != null);
    change = finiteOrNull(latest?.daily_growth);
    nav = finiteOrNull(latest?.nav);
  } else {
    const kline = await getEtfKline(code, 'daily', 2);
    // 后端不保证 items 排序，按日期取最后一条，避免拿到最早那根。
    const sorted = [...(kline.items || [])].sort((a, b) => String(a.date).localeCompare(String(b.date)));
    const last = sorted[sorted.length - 1];
    change = finiteOrNull(last?.change_pct);
    nav = finiteOrNull(last?.close);
  }

  quoteCache.set(code, { change, nav, at: Date.now() });
  return { change, nav };
}

/**
 * 自选列表 Store
 * @description 管理关注列表和持仓列表数据
 */
export const useWatchlistStore = defineStore('watchlist', () => {
  // ==================== State ====================

  /** 当前激活的 Tab：follow(关注) 或 position(持仓) */
  const activeTab = ref<'follow' | 'position'>('follow');

  /** 搜索关键词 */
  const searchKeyword = ref<string>('');

  /** 关注列表数据 */
  const followList = ref<WatchlistItem[]>([]);

  /** 搜索结果（用于添加自选） */
  const searchResults = ref<SearchResultRaw[]>([]);

  /** 持仓数据（包含资产总览和持仓列表） */
  const portfolioData = ref<PortfolioData | null>(null);

  /** 是否正在加载自选列表 */
  const loading = ref<boolean>(false);

  /** 是否正在搜索 */
  const searching = ref<boolean>(false);

  /** 搜索请求失败信息；与“请求成功但无结果”区分。 */
  const searchError = ref<string>('');
  let searchRequestId = 0;

  // ==================== Getters ====================

  /** 已关注代码集合，用于搜索结果判断是否已添加 */
  const followCodeSet = computed(() => new Set(followList.value.map(i => i.etfCode)));

  // ==================== Actions ====================

  /**
   * 切换 Tab
   * @param tab - 目标 Tab 类型
   */
  function switchTab(tab: 'follow' | 'position') {
    activeTab.value = tab;
    console.log(`[WatchlistStore] 切换 Tab 至: ${tab}`);
  }

  /**
   * 设置搜索关键词
   * @param keyword - 搜索关键词
   */
  function setSearchKeyword(keyword: string) {
    searchKeyword.value = keyword;
  }

  /**
   * 设置持仓数据
   * @param data - 持仓完整数据
   */
  function setPortfolioData(data: PortfolioData) {
    portfolioData.value = data;
  }

  /**
   * 拉取自选列表（含实时行情）
   */
  async function fetchFollowList() {
    const requestedUserId = getCurrentUserId();
    if (!requestedUserId) {
      followList.value = [];
      return;
    }
    loading.value = true;
    try {
      const res = await getWatchlist(true);
      // 退出或切换用户期间，旧请求返回的数据不能回写到新用户状态。
      if (getCurrentUserId() !== requestedUserId) return;
      followList.value = (res.items || []).map(toWatchlistItem);
      console.log('[WatchlistStore] 自选列表加载完成:', followList.value.length, '条');
      // 列表先渲染；自选接口不含涨跌幅，缺失部分异步补全
      if (followList.value.some(item => !item.hasQuote || !item.hasChange)) {
        void enrichFollowQuotes();
      }
    } catch (e) {
      if (getCurrentUserId() !== requestedUserId) return;
      console.error('[WatchlistStore] 加载自选列表失败:', e);
      uni.showToast({ title: '加载自选失败，请稍后重试', icon: 'none' });
    } finally {
      loading.value = false;
    }
  }

  /**
   * 异步补全缺失的价格/涨跌幅。
   *
   * 为什么要补：`/api/watchlist/list` 只给最新净值，不给涨跌幅，
   * 而页面有「涨跌幅」这一列。不补的话这一列永远是 `--`。
   *
   * 设计约束：
   *   · 不阻塞渲染 —— 列表先显示净值，行情回来后再逐条回填；
   *   · 限并发 3 —— 小程序 request 并发上限是 10，自选多时不能一次打满；
   *   · 60s 缓存 —— onShow 每次刷新列表都会走到这里，不能重复打同一个代码；
   *   · 单条失败静默 —— 一条行情挂了不能让整列变成错误态。
   */
  async function enrichFollowQuotes() {
    const requestedUserId = getCurrentUserId();
    const queue = followList.value.filter(item => !item.hasQuote || !item.hasChange);
    if (!queue.length) return;

    const CONCURRENCY = 3;
    const worker = async () => {
      while (queue.length) {
        const item = queue.shift();
        if (!item) break;
        try {
          const quote = await fetchChange(item.etfCode);
          // 期间可能已经切换账号或列表被重置，回填前再确认一次归属
          if (getCurrentUserId() !== requestedUserId) return;
          const target = followList.value.find(row => row.etfCode === item.etfCode);
          if (!target) continue;
          if (!target.hasQuote && quote.nav != null) {
            target.latestPrice = quote.nav;
            target.hasQuote = true;
          }
          if (!target.hasChange && quote.change != null) {
            target.changePercent = quote.change;
            target.hasChange = true;
          }
        } catch (error) {
          console.info('[WatchlistStore] 行情补全失败:', item.etfCode, (error as Error)?.message);
        }
      }
    };

    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, queue.length) }, worker));
  }

  /**
   * 搜索 ETF（用于添加自选）
   * @param keyword - 搜索关键词
   */
  async function searchEtf(keyword: string) {
    const kw = keyword.trim();
    if (!kw) {
      searchResults.value = [];
      searchError.value = '';
      return;
    }
    const requestId = ++searchRequestId;
    searching.value = true;
    searchError.value = '';
    searchResults.value = [];
    try {
      const res = await searchEtfApi(kw, 15);
      if (requestId !== searchRequestId) return;
      searchResults.value = (res.items || []).map(item => {
        // 后端 /market/search 已下发准入字段时，能力可直接落地并写入缓存，
        // 详情页与买入页就能零请求复用，不必再查一次基金名单。
        const capability = capabilityFromSearchItem(item);
        if (capability) seedTradeCapability(item.code, capability);
        return {
          ...item,
          capability: capability ?? undefined,
          data_source: 'market_quote' as const,
        };
      });

      // 行情搜索只覆盖场内 ETF。对六位代码再调用现有详情接口，
      // 让场外基金也能通过真实后端数据进入搜索结果；不生成虚构价格。
      if (searchResults.value.length === 0 && /^\d{6}$/.test(kw)) {
        try {
          const detail = await getEtfDetail(kw);
          if (requestId !== searchRequestId) return;
          const latestNav = [...(detail.nav_history || [])]
            .reverse()
            .find(item => item.nav != null);
          // 后端场外详情可能返回展示用代码（如“110020（前端）”）。
          // 搜索结果后续会把 code 作为详情接口路径，必须保留用户输入的六位代码。
          const code = /^\d{6}$/.test(detail.code || '') ? detail.code! : kw;
          const name = detail.short_name || detail.full_name;
          if (name) {
            searchResults.value = [{
              code,
              name,
              fund_type: detail.fund_type || null,
              price: detail.realtime?.price,
              change_pct: detail.realtime?.change_pct,
              change: detail.realtime?.change,
              nav: latestNav?.nav ?? null,
              nav_date: latestNav?.date ?? null,
              // 详情回退拿不到准入字段：有缓存就用缓存，没有就留给页面按需核实。
              capability: getCachedTradeCapability(code) ?? undefined,
              data_source: 'fund_detail',
            }];
          }
        } catch (fallbackError) {
          // 主搜索成功但代码不存在时仍应显示“无结果”，不误报为网络故障。
          console.info('[WatchlistStore] 代码详情回退无结果:', fallbackError);
        }
      }
      console.log('[WatchlistStore] 搜索完成:', searchResults.value.length, '条');
    } catch (e) {
      if (requestId !== searchRequestId) return;
      console.error('[WatchlistStore] 搜索失败:', e);
      searchResults.value = [];
      // 主搜索失败时仍尝试按代码查详情；只有两个接口都失败才显示网络错误。
      if (/^\d{6}$/.test(kw)) {
        try {
          const detail = await getEtfDetail(kw);
          if (requestId !== searchRequestId) return;
          const latestNav = [...(detail.nav_history || [])].reverse().find(item => item.nav != null);
          // 后端场外详情可能返回展示用代码（如“110020（前端）”）。
          // 搜索结果后续会把 code 作为详情接口路径，必须保留用户输入的六位代码。
          const code = /^\d{6}$/.test(detail.code || '') ? detail.code! : kw;
          const name = detail.short_name || detail.full_name;
          if (name) {
            searchResults.value = [{
              code,
              name,
              fund_type: detail.fund_type || null,
              price: detail.realtime?.price,
              change_pct: detail.realtime?.change_pct,
              change: detail.realtime?.change,
              nav: latestNav?.nav ?? null,
              nav_date: latestNav?.date ?? null,
              // 详情回退拿不到准入字段：有缓存就用缓存，没有就留给页面按需核实。
              capability: getCachedTradeCapability(code) ?? undefined,
              data_source: 'fund_detail',
            }];
            return;
          }
        } catch (fallbackError) {
          console.info('[WatchlistStore] 搜索失败后的代码回退失败:', fallbackError);
        }
      }
      searchError.value = '搜索服务暂时无法连接，请稍后重试';
    } finally {
      if (requestId === searchRequestId) searching.value = false;
    }
  }

  /** 清空搜索结果 */
  function clearSearch() {
    searchRequestId += 1;
    searchResults.value = [];
    searchError.value = '';
  }

  /**
   * 判断是否已关注
   * @param fundCode - 基金代码
   */
  function isFollowed(fundCode: string): boolean {
    return followCodeSet.value.has(fundCode);
  }

  /**
   * 添加自选
   * @param fundCode - 基金代码
   * @returns 是否添加成功
   */
  async function addToFollow(fundCode: string, fundName?: string): Promise<boolean> {
    try {
      const res = await addWatchlist(fundCode, fundName);
      if (res.success) {
        console.log('[WatchlistStore] 添加自选成功:', fundCode);
        // 刷新列表以拿到后端回填的名称与行情
        await fetchFollowList();
        return true;
      }
      uni.showToast({ title: res.message || '添加失败', icon: 'none' });
      return false;
    } catch (e) {
      console.error('[WatchlistStore] 添加自选失败:', e);
      uni.showToast({ title: '添加失败，请稍后重试', icon: 'none' });
      return false;
    }
  }

  /**
   * 移除自选
   * @param etfCode - 基金代码
   * @returns 是否移除成功
   */
  async function removeFromFollow(etfCode: string): Promise<boolean> {
    try {
      const res = await removeWatchlist(etfCode);
      if (res.success) {
        // 本地直接过滤，避免再请求一次行情
        followList.value = followList.value.filter(item => item.etfCode !== etfCode);
        console.log('[WatchlistStore] 移除自选成功:', etfCode);
        return true;
      }
      uni.showToast({ title: res.message || '移除失败', icon: 'none' });
      return false;
    } catch (e) {
      console.error('[WatchlistStore] 移除自选失败:', e);
      uni.showToast({ title: '移除失败，请稍后重试', icon: 'none' });
      return false;
    }
  }

  /**
   * 清空自选
   */
  async function clearFollow() {
    try {
      await clearWatchlist();
      followList.value = [];
      console.log('[WatchlistStore] 已清空自选');
    } catch (e) {
      console.error('[WatchlistStore] 清空自选失败:', e);
    }
  }

  /** 用户切换或退出时只清空前端内存，不改动服务端自选数据。 */
  function resetForAuthChange() {
    activeTab.value = 'follow';
    searchKeyword.value = '';
    followList.value = [];
    searchResults.value = [];
    portfolioData.value = null;
    loading.value = false;
    searching.value = false;
    searchError.value = '';
    console.log('[WatchlistStore] 已清空用户数据内存');
  }

  return {
    // state
    activeTab,
    searchKeyword,
    followList,
    searchResults,
    searchError,
    portfolioData,
    loading,
    searching,
    // getters
    followCodeSet,
    // actions
    switchTab,
    setSearchKeyword,
    setPortfolioData,
    fetchFollowList,
    searchEtf,
    clearSearch,
    isFollowed,
    addToFollow,
    removeFromFollow,
    clearFollow,
    resetForAuthChange,
  };
});
