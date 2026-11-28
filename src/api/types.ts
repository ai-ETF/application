/**
 * ============================================
 * 后端 API 响应类型定义
 * ============================================
 * 仅描述后端返回的原始结构（多为 snake_case）。
 * 前端展示模型（EtfInfo / WatchlistItem 等）定义在 @/types/models.d，
 * 二者通过 store 内的适配函数转换。
 */

import type { TradeCapability } from '@/types/tradeCapability';

// ==================== 通用外壳 ====================

/**
 * 带错误外壳的响应
 * @description 行情类接口（spot）使用：{ data, error }
 */
interface ApiResult<T> {
  data: T;
  error: string | null;
}

/**
 * 列表响应外壳
 * @description 搜索、自选列表等使用：{ total, items }
 */
interface ListResponse<T> {
  total: number;
  items: T[];
}

// ==================== 行情 ====================

/**
 * 分时点（/api/market/intraday/:code 返回的 items 元素）
 */
interface IntradayPointRaw {
  /** 分钟时间，如 "09:31" */
  time: string;
  /** 该分钟价格 */
  price: number;
  /** 均价 */
  avg_price?: number | null;
  /** 该分钟成交量 */
  volume?: number | null;
  /** 该分钟成交额 */
  amount?: number | null;
  /** 相对昨收的涨跌幅（百分比） */
  change_pct?: number | null;
}

/**
 * 分时行情（/api/market/intraday/:code）
 * @description 摘要字段由分时点自身汇总；取不到当日分钟线时返回 200 + `items: []` 与全 0 摘要，
 * 调用方必须用 `current > 0` 判断是否为有效行情（见后端文档 03-行情.md）。
 */
interface IntradayResponseRaw {
  code: string;
  name?: string | null;
  /** 数据日期，如 "2026-11-02" */
  date: string;
  prev_close: number;
  open: number;
  current: number;
  high: number;
  low: number;
  /** 涨跌幅（百分比） */
  change_pct: number;
  total_volume: number;
  total_amount: number;
  data_source: string;
  items: IntradayPointRaw[];
}

/**
 * 实时行情快照
 * @deprecated 后端已下线 `/api/market/spot/*`，行情改用 `IntradayResponseRaw`。
 * 该结构与 `EtfDetailRaw.realtime` 一并仅用于兼容旧数据结构（mock / 自选适配），新代码不要使用。
 */
interface SpotQuoteRaw {
  /** 基金代码，如 "512890" */
  code: string;
  /** 基金名称 */
  name: string;
  /** 数据日期，如 "2026-07-24 00:00:00" */
  data_date?: string;
  /** 更新时间，如 "2026-07-24 10:54:48+08:00" */
  update_time?: string;
  /** 最新价 */
  price: number;
  /** 涨跌额 */
  change: number;
  /** 涨跌幅（百分比） */
  change_pct: number;
  /** 昨收 */
  prev_close?: number;
  /** 今开 */
  open?: number;
  /** 最高 */
  high?: number;
  /** 最低 */
  low?: number;
  /** 振幅（百分比） */
  amplitude?: number;
  /** 成交量 */
  volume?: number;
  /** 成交额 */
  amount?: number;
  /** 换手率（百分比） */
  turnover_rate?: number;
  /** 量比 */
  volume_ratio?: number;
  /** 主力净流入额 */
  main_inflow?: number;
  /** 主力净流入占比（百分比） */
  main_inflow_pct?: number;
  /** 总市值 */
  total_mv?: number;
  /** 流通市值 */
  float_mv?: number;
  /** 数据来源 */
  source?: string;
}

/** ETF 详细信息（/api/market/detail/:code）。 */
interface EtfDetailRaw {
  code: string;
  full_name?: string | null;
  short_name?: string | null;
  fund_type?: string | null;
  issue_date?: string | null;
  establish_date?: string | null;
  net_asset_scale?: string | null;
  share_scale?: string | null;
  manager_company?: string | null;
  custodian?: string | null;
  fund_manager?: string | null;
  dividend_history?: string | null;
  management_fee?: string | null;
  custody_fee?: string | null;
  subscription_fee?: string | null;
  purchase_fee?: string | null;
  redemption_fee?: string | null;
  benchmark?: string | null;
  tracking_target?: string | null;
  /** @deprecated 后端已不再返回该字段，行情请改用 `/api/market/intraday/:code` */
  realtime?: SpotQuoteRaw | null;
  nav_history?: NavHistoryRaw[] | null;
  source?: string;
}

interface NavHistoryRaw {
  /** 净值所属基金代码。当前后端尚未提供；详情页据此防止混用其他基金净值。 */
  fund_code?: string;
  date: string;
  nav?: number | null;
  accumulated_nav?: number | null;
  daily_growth?: number | null;
}

interface KlineItemRaw {
  date: string;
  open: number;
  close: number;
  high: number;
  low: number;
  volume: number;
  amount: number;
  amplitude: number;
  change_pct: number;
  change: number;
  turnover_rate: number;
}

interface KlineResponseRaw {
  code: string;
  name?: string | null;
  period: string;
  total: number;
  items: KlineItemRaw[];
}

// ==================== 搜索 ====================

/**
 * 搜索结果项（/api/market/search 返回的 items 元素）
 */
interface SearchResultRaw {
  /** 基金代码 */
  code: string;
  /** 基金名称 */
  name: string;
  /** @deprecated 后端 /market/search 已改为下发 nav，不再返回 price */
  price?: number;
  /** @deprecated 搜索接口不返回涨跌幅（WatchlistItem / SearchItem 均无此字段） */
  change_pct?: number;
  /** @deprecated 同上 */
  change?: number;
  /** 基金类型 */
  fund_type?: string | null;
  /** 净资产规模 */
  net_asset_scale?: number | null;
  /** 管理费 */
  management_fee?: number | null;
  /** 跟踪标的 */
  tracking_target?: string | null;
  /**
   * 申购准入字段（2026-11 起由 /market/search 下发）。
   * 老版本后端不返回这三个字段时，`subscribe_status` 为 undefined，
   * 前端据此判定「未核实」，不能当成 supported。
   */
  subscribe_status?: string | null;
  min_purchase_amount?: number | null;
  max_purchase_amount?: number | null;
  /** 由上面三个字段映射的交易能力；字段缺失时保持 undefined。 */
  capability?: TradeCapability;
  /** 场外基金回退详情中的最新净值。 */
  nav?: number | null;
  /** 场外基金回退详情中的净值日期。 */
  nav_date?: string | null;
  /** 数据来源：market_quote 或 fund_detail。 */
  data_source?: 'market_quote' | 'fund_detail';
}

// ==================== 自选股 ====================

/**
 * 自选项（/api/watchlist/list 返回的 items 元素）
 *
 * 后端 2026-11 起把行情字段统一为「最新净值」：
 *   nav / nav_date ← 取代旧的 price / change_pct / change
 * 自选列表**不返回涨跌幅**（只有单日净值，没有前一日可比），
 * 需要涨跌幅只能另外查行情（场内 intraday/kline、场外 nav_history.daily_growth）。
 *
 * @see https://ai-etf.xyz/openapi.json → components.schemas.WatchlistItem
 */
interface WatchlistItemRaw {
  /** 自选记录 ID */
  id: string;
  /** 用户 ID */
  user_id: string;
  /** 基金代码 */
  fund_code: string;
  /** 基金名称（后端可能为 null，需回退到代码） */
  fund_name: string | null;
  /** 排序序号 */
  sort_order: number;
  /** 创建时间 */
  created_at: string;
  /** 最新净值（include_quote=true 时才有值） */
  nav?: number | null;
  /** 最新净值所属日期，如 "2026-11-03" */
  nav_date?: string | null;
  /** @deprecated 后端已不再返回，仅为兼容旧缓存/旧后端保留 */
  price?: number | null;
  /** @deprecated 后端已不再返回。涨跌幅不会出现在自选列表里。 */
  change_pct?: number | null;
  /** @deprecated 同上 */
  change?: number | null;
  /** 后端若后续在自选列表补发日涨跌幅，前端会自动识别并使用。 */
  daily_growth?: number | null;
}

/**
 * 自选操作（添加/移除）响应
 */
interface WatchlistOpResult {
  /** 是否成功 */
  success: boolean;
  /** 提示信息 */
  message: string;
  /** 受影响的记录（移除时通常为 null） */
  item: WatchlistItemRaw | null;
}

/**
 * 清空自选响应
 */
interface WatchlistClearResult {
  success: boolean;
  /** 被移除的数量 */
  removed_count?: number;
}

// ==================== 风险测评 ====================

/**
 * 问卷题目选项
 */
interface RiskQuestionOption {
  /** 选项文字 */
  text: string;
  /** 选项值 */
  value: string;
}

/**
 * 问卷题目
 */
interface RiskQuestion {
  /** 题目 ID，如 "q1" */
  id: string;
  /** 题目内容 */
  question: string;
  /** 题目分类 */
  category: string;
  /** 选项列表 */
  options: RiskQuestionOption[];
}

/**
 * 问卷响应
 */
interface RiskQuestionnaire {
  /** 问卷 ID */
  id: string;
  /** 版本号 */
  version: string;
  /** 题目列表 */
  questions: RiskQuestion[];
  /** 总题数 */
  total_questions: number;
}

/**
 * 单题答案
 */
interface RiskAnswer {
  /** 题目 ID */
  question_id: string;
  /** 选项值 */
  value: string;
}

/**
 * 提交答案请求体
 */
interface RiskSubmitRequest {
  /** 问卷 ID */
  questionnaire_id: string;
  /** 答案列表 */
  answers: RiskAnswer[];
}

/**
 * 各维度得分
 */
interface RiskDimensionScores {
  [key: string]: number;
}

/**
 * 投资者画像
 */
interface RiskProfile {
  /** 风险等级 moderate/conservative/aggressive */
  risk_level: string;
  /** 风险标签，如 "稳健型" */
  risk_label: string;
  /** 综合得分 */
  total_score: number;
  /** 各维度得分 */
  dimension_scores: RiskDimensionScores;
  /** 测评小结 */
  summary: string;
  /** 创建时间 */
  created_at: string;
}

/**
 * 提交答案响应
 */
interface RiskSubmitResult {
  success: boolean;
  message: string;
  profile: RiskProfile;
}

/**
 * 查询画像响应
 */
interface RiskProfileResult {
  has_profile: boolean;
  profile: RiskProfile | null;
}

// 导出所有类型
export {
  type ApiResult,
  type ListResponse,
  type IntradayPointRaw,
  type IntradayResponseRaw,
  type SpotQuoteRaw,
  type EtfDetailRaw,
  type NavHistoryRaw,
  type KlineItemRaw,
  type KlineResponseRaw,
  type SearchResultRaw,
  type WatchlistItemRaw,
  type WatchlistOpResult,
  type WatchlistClearResult,
  type RiskQuestionOption,
  type RiskQuestion,
  type RiskQuestionnaire,
  type RiskAnswer,
  type RiskSubmitRequest,
  type RiskDimensionScores,
  type RiskProfile,
  type RiskSubmitResult,
  type RiskProfileResult,
};
