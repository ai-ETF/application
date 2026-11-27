/**
 * ============================================
 * 市场行情 API
 * ============================================
 * 对接后端 /api/market/* 接口（公开，无需 JWT）
 *
 * 后端 2026-10-26 起下线 `/api/market/spot/*`、`/ranking`、`/money-flow` 等场内快照接口，
 * 行情改为「分时 + K 线」两条链路（见 docs/30-接口/03-行情.md）：
 *   · 场内标的实时价格 → GET /api/market/intraday/{code}
 *   · 场内标的历史走势 → GET /api/market/kline/{code}
 *   · 场外基金净值     → GET /api/market/detail/{code} 的 nav_history
 */

import { get } from '@/utils/request';
import type { EtfDetailRaw, IntradayResponseRaw, KlineResponseRaw, SearchResultRaw, ListResponse } from '@/api/types';

/**
 * 按代码查询当日分时行情
 * @param code - 基金代码，如 "588080"
 * @description 无当日分钟线时返回 `items: []` 且摘要全为 0，调用方需自行判断有效性。
 */
export function getIntraday(code: string) {
  console.log('[API] 请求分时行情:', code);
  return get<IntradayResponseRaw>(`/api/market/intraday/${encodeURIComponent(code)}`).then(res => res.data);
}

/**
 * 搜索基金（关键词可为名称或代码）
 * @param keyword - 搜索关键词
 * @param topN - 返回条数，默认 10
 */
export function searchEtf(keyword: string, topN = 10) {
  console.log('[API] 搜索基金:', keyword, 'top_n=', topN);
  return get<ListResponse<SearchResultRaw>>('/api/market/search', {
    data: { keyword, top_n: topN },
  }).then(res => res.data);
}

/**
 * 查询单只基金完整详情（基金档案 + 历史净值）
 * @param code - 基金代码
 * @param navLimit - 历史净值条数上限，默认 500（约近 2 年交易日）
 * @description 目录外代码返回 404，目录内但净值暂不可用返回 503，二者语义不同。
 */
export function getEtfDetail(code: string, navLimit?: number) {
  return get<EtfDetailRaw>(`/api/market/detail/${encodeURIComponent(code)}`, navLimit ? { data: { nav_limit: navLimit } } : undefined)
    .then(res => res.data);
}

/** 查询基金 K 线（仅场内标的有效）。 */
export function getEtfKline(code: string, period = 'daily', limit = 60) {
  return get<KlineResponseRaw>(`/api/market/kline/${encodeURIComponent(code)}`, {
    data: { period, limit },
  }).then(res => res.data);
}
