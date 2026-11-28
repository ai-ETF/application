/** 当前 JWT 用户的账户概况。 */
import { get, post } from '@/utils/request';

/**
 * 场外基金交易详情（GET /api/portfolio/funds/{fund_code}）。
 * 字段以后端为准，这里只声明前端会用到的部分。
 */
export interface OffExchangeFund {
  fund_code: string;
  fund_name: string;
  fund_type?: string | null;
  share_class?: string | null;
  /** 开放申购 / 限大额 / 暂停申购 / 认购期，存量行可能为 null */
  subscribe_status?: string | null;
  min_purchase_amount?: number | string | null;
  /** 单日累计申购上限（含待确认），不是单笔上限 */
  max_purchase_amount?: number | string | null;
  confirm_delay?: number | null;
  redeem_settle_delay?: number | null;
  management_fee_rate?: number | null;
  custody_fee_rate?: number | null;
  sales_service_fee_rate?: number | null;
  risk_level?: string | null;
  risk_label?: string | null;
  /** 平台佣金费率（小数），当前不展示 */
  commission_rate?: number | null;
  /** 申购费金额分档：{rate, amount, inclusive?} / {rate, fixed_fee} / {rate} */
  purchase_fee_tiers?: unknown;
  /** 赎回费持有天数分档：{days, rate, inclusive?} */
  redemption_fee_tiers?: unknown;
}

/** 场外基金列表（GET /api/portfolio/funds）。 */
export interface FundListResponse {
  total: number;
  page?: number;
  page_size?: number;
  items: OffExchangeFund[];
}

export interface AccountSummary {
  cash: number;
  frozen_cash: number;
  position_value: number;
  total_assets: number;
  total_pnl: number;
  total_return_rate: number;
  position_count: number;
}

export interface PositionSummary {
  id: string;
  user_id: string;
  fund_code: string;
  fund_name: string;
  quantity: number;
  cost_price: number;
  cost_value?: number | null;
  market_price?: number | null;
  market_value?: number | null;
  pnl?: number | null;
  pnl_pct?: number | null;
  confirm_date?: string | null;
  available_date?: string | null;
  created_at: string;
  updated_at: string;
}

export interface PositionListResponse {
  total: number;
  items: PositionSummary[];
  total_pnl: number;
  total_position_value: number;
}

export interface OrderResult {
  fund_code: string;
  fund_name: string;
  amount: number;
  fee: number;
  net_amount?: number | null;
  price: number;
  quantity?: number | null;
  hold_days?: number | null;
  trade_pnl?: number | null;
  position_qty?: number | null;
  cost_price?: number | null;
  confirm_date?: string | null;
  available_date?: string | null;
  settle_date?: string | null;
  cash_remaining?: number | null;
  frozen_cash?: number | null;
  status: string;
  trade_time?: string | null;
}

/** 交易风险提示（后端给出，建议性、不拦截交易）。 */
export interface RiskWarning {
  level: string;
  fund_risk_level: string;
  fund_risk_label: string;
  user_risk_level: string;
  user_risk_label: string;
  message: string;
  suggested_max_pct?: number | null;
}

export interface OrderResponse {
  success: boolean;
  message: string;
  data?: OrderResult | null;
  risk_warning?: RiskWarning | null;
}

export interface TradeFlowItem {
  id: string;
  user_id: string;
  fund_code: string;
  fund_name: string;
  direction: string;
  amount: number;
  price: number;
  quantity: number;
  fee: number;
  trade_time: string;
}

export interface TradeFlowResponse {
  total: number;
  page: number;
  page_size: number;
  total_pages: number;
  items: TradeFlowItem[];
}

export function getAccountSummary() {
  console.log('[API] 查询当前用户账户概况');
  return get<AccountSummary>('/api/portfolio/account').then((res) => res.data);
}

export function getPositions() {
  return get<PositionListResponse>('/api/portfolio/positions', {
    data: { include_quote: true },
  }).then(res => res.data);
}

export function applyPurchase(fundCode: string, amount: number) {
  return post<OrderResponse>('/api/portfolio/apply-purchase', {
    fund_code: fundCode,
    amount,
  }).then(res => res.data);
}

export function applyRedeem(fundCode: string, quantity: number) {
  return post<OrderResponse>('/api/portfolio/apply-redeem', {
    fund_code: fundCode,
    quantity,
  }).then(res => res.data);
}

export function getTradeFlow(page = 1, pageSize = 20) {
  return get<TradeFlowResponse>('/api/portfolio/trade-flow', {
    data: { page, page_size: pageSize },
  }).then(res => res.data);
}

/** 带 HTTP 状态码的请求错误（由 utils/request 抛出）。 */
function statusOf(error: unknown): number | null {
  const code = (error as { statusCode?: unknown })?.statusCode;
  return typeof code === 'number' ? code : null;
}

/**
 * 按代码读取单只场外基金的交易能力字段。
 *
 * 返回值语义：
 *   · 对象 → 在名单内（supportStatus 可判为 supported）
 *   · null → 明确不在名单内（后端 404，或列表 total=0）
 *   · 抛错 → 未能核实，调用方应落到 unknown，不要当成 unsupported
 *
 * 主路径是 `GET /portfolio/funds/{code}`（语义最清楚：404 即不支持）。
 * 该端点线上仍 500（后端已修复待部署），因此 5xx 时退回 `GET /portfolio/funds?keyword=`
 * 按代码精确过滤——该端点当前可用，且 total 语义同样明确。
 */
export async function getTradeableFund(code: string): Promise<OffExchangeFund | null> {
  if (!/^\d{6}$/.test(code)) return null;
  try {
    const res = await get<OffExchangeFund>(`/api/portfolio/funds/${code}`);
    return res.data?.fund_code ? res.data : null;
  } catch (error) {
    const status = statusOf(error);
    if (status === 404) return null;
    // 未登录（401/422）不该被解释成「不支持」，交给上层标为 unknown。
    if (status === 401 || status === 403 || status === 422) throw error;
    if (status != null && status < 500) throw error;

    const res = await get<FundListResponse>('/api/portfolio/funds', {
      data: { keyword: code, page: 1, page_size: 20 },
    });
    const items = res.data?.items || [];
    return items.find(item => item.fund_code === code) ?? null;
  }
}
