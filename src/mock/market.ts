/**
 * ============================================
 * 行情类 mock 路由：/api/market/*
 * ============================================
 * 覆盖：分时(intraday)、按名称查分时、搜索(search)、详情(detail)、K 线(kline)
 *
 * 全部数据来自 ./dataset，保证与其他 mock 模块一致。
 * 不含 /api/market/ranking —— 后端已于 2026-10-26 下线该接口，
 * mock 里保留只会让前端继续依赖一个已不存在的端点。
 */

import type { MockRoute } from './index';
import { FUNDS, detailOf, intradayOf, klineOf, searchFunds } from './dataset';

export const marketRoutes: MockRoute[] = [
  // 按名称查分时行情（模糊匹配第一条），必须排在通用 :code 路由之前
  {
    method: 'GET',
    pattern: /^\/api\/market\/intraday\/name\/(.+)$/,
    handler: ({ match }) => {
      const name = decodeURIComponent(match[1]);
      const hit = FUNDS.find((f) => f.name.includes(name) || f.shortName.includes(name));
      return intradayOf(hit ? hit.code : FUNDS[0].code);
    },
  },
  // 按代码查当日分时行情
  {
    method: 'GET',
    pattern: /^\/api\/market\/intraday\/([^/]+)$/,
    handler: ({ match }) => intradayOf(decodeURIComponent(match[1])),
  },
  // 搜索基金（名称或代码）
  {
    method: 'GET',
    pattern: /^\/api\/market\/search$/,
    handler: ({ query }) => {
      const items = searchFunds(query.keyword || '', Number(query.top_n) || 10);
      return { total: items.length, items };
    },
  },
  // 基金详情（档案 + 历史净值）
  {
    method: 'GET',
    pattern: /^\/api\/market\/detail\/([^/]+)$/,
    handler: ({ match }) => detailOf(decodeURIComponent(match[1])),
  },
  // 日 K 线
  {
    method: 'GET',
    pattern: /^\/api\/market\/kline\/([^/]+)$/,
    handler: ({ match, query }) => klineOf(decodeURIComponent(match[1]), Number(query.limit) || 60),
  },
];
