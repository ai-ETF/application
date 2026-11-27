/**
 * ============================================
 * 自选 mock 路由：/api/watchlist/*（内存态）
 * ============================================
 * 与旧实现的差别：
 *  · 添加自选时从 dataset 取真实名称与最新价，不再返回 price: 1.0 这种占位值
 *  · 列表项的价格 / 涨跌幅与其他模块同源，不会出现「自选里的价格和详情页对不上」
 *  · include_quote=false 时按后端语义返回 null，而不是照样塞价格
 */

import type { MockRoute } from './index';
import { fundOf, latestBar, recentTradingDays } from './dataset';

const MOCK_USER_ID = 'mock-user-001';

interface WatchlistRecord {
  id: string;
  user_id: string;
  fund_code: string;
  fund_name: string;
  sort_order: number;
  created_at: string;
}

let seq = 100;

/**
 * 初始自选：25 只（场内 14 + 场外 11）
 *
 * 数量刻意做多：列表要能滚十几屏、能验证长名称两行截断、
 * 能看出等宽数字是否真的对齐。标的池 31 只，故意留 6 只没加，
 * 这样「搜索 → 添加自选」这条链路仍有东西可加。
 */
const SEED_CODES: string[] = [
  '588000', '011608', '510300', '011610', '512890',
  '159915', '512480', '513100', '011612', '011609',
  '159949', '512760', '007339', '515790', '161725',
  '516160', '003096', '159928', '005827', '512010',
  '110022', '512170', '159920', '513050', '518880',
];

/** 让 25 条自选的「加入时间」分散在最近 25 个交易日，而不是同一秒 */
const seedDays = recentTradingDays(SEED_CODES.length);

const watchlist: WatchlistRecord[] = SEED_CODES.map((code, index) => ({
  id: `wl-${index + 1}`,
  user_id: MOCK_USER_ID,
  fund_code: code,
  fund_name: fundOf(code).name,
  sort_order: index,
  created_at: `${seedDays[index]} ${String(9 + (index % 6)).padStart(2, '0')}:${String((index * 7) % 60).padStart(2, '0')}:00`,
}));

/**
 * 用最新一根日线补齐行情字段。
 * 场内用收盘价（=最新价），场外用单位净值，语义上都是「最新参考价」。
 *
 * 字段与真实后端对齐：自选列表的主字段是 nav / nav_date。
 * 真实后端**不返回** change_pct，mock 这里额外保留，是为了本地开发能看到
 * 「涨跌幅」这一列的完整 UI（否则要等前端补全链路跑完才有数据）。
 */
function withQuote(record: WatchlistRecord, includeQuote: boolean) {
  if (!includeQuote) {
    return { ...record, nav: null, nav_date: null, price: null, change: null, change_pct: null };
  }
  const bar = latestBar(record.fund_code);
  return {
    ...record,
    nav: bar.close,
    nav_date: bar.date,
    price: bar.close,
    change: Math.round((bar.close - bar.prevClose) * 10000) / 10000,
    change_pct: bar.growth,
  };
}

function nowText(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

export const watchlistRoutes: MockRoute[] = [
  {
    method: 'GET',
    pattern: /^\/api\/watchlist\/list$/,
    handler: ({ query }) => {
      // 后端默认 include_quote=true；只有显式传 false 才省略行情
      const includeQuote = query.include_quote !== 'false';
      return {
        total: watchlist.length,
        items: watchlist.map((it, i) => withQuote({ ...it, sort_order: i }, includeQuote)),
      };
    },
  },
  {
    method: 'POST',
    pattern: /^\/api\/watchlist\/add$/,
    handler: ({ body }) => {
      const fundCode = String((body as any)?.fund_code || '').trim();
      if (!fundCode) {
        return { success: false, message: '缺少基金代码', item: null };
      }
      if (watchlist.some((it) => it.fund_code === fundCode)) {
        return { success: false, message: '该基金已在自选中', item: null };
      }
      const fund = fundOf(fundCode);
      const record: WatchlistRecord = {
        id: `wl-${seq++}`,
        user_id: MOCK_USER_ID,
        fund_code: fundCode,
        // 名称以 dataset 为准：搜索页传过来的名字可能被截断或为空
        fund_name: fund.name,
        sort_order: watchlist.length,
        created_at: nowText(),
      };
      watchlist.push(record);
      return { success: true, message: '已添加自选', item: withQuote(record, true) };
    },
  },
  {
    method: 'DELETE',
    pattern: /^\/api\/watchlist\/remove$/,
    handler: ({ body }) => {
      const fundCode = String((body as any)?.fund_code || '').trim();
      const index = watchlist.findIndex((it) => it.fund_code === fundCode);
      if (index < 0) {
        return { success: false, message: '该基金不在自选中', item: null };
      }
      const [removed] = watchlist.splice(index, 1);
      return { success: true, message: '已移除自选', item: withQuote(removed, false) };
    },
  },
  {
    method: 'DELETE',
    pattern: /^\/api\/watchlist\/clear$/,
    handler: () => {
      const removedCount = watchlist.length;
      watchlist.length = 0;
      return { success: true, removed_count: removedCount };
    },
  },
];
