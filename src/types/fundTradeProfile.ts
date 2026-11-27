/**
 * ============================================
 * 基金交易档案（费率 / 确认节奏 / 风险）
 * ============================================
 * 与 TradeCapability 的分工：
 *   · TradeCapability —— 能不能买（准入）
 *   · FundTradeProfile —— 买的话付多少、几天确认、风险多高（交易条件）
 * 两者来自同一个接口（GET /api/portfolio/funds/{code}），但语义正交，
 * 合在一个结构里会让「暂停申购」也顺手把费率抹掉。
 *
 * 全部字段都是后端的原始事实，前端不做任何默认值兜底：
 *   · 费率分档缺失 → 空数组（页面显示「暂无费率数据」），不写死 0.06%
 *   · confirm_delay 缺失 → null（页面不写 T+1），不猜确认周期
 *   · risk_label 缺失 → null（页面不编风险等级）
 *
 * 后端档位语义（server/services/fund_fee_source.py）：
 *   申购：{"rate": 0.0012, "amount": 1000000}        → 金额 < 100 万（amount 为上界）
 *        {"rate": 0, "amount": 5000000, "inclusive": true} → 金额 ≥ 500 万（末档）
 *        {"rate": 0, "fixed_fee": 1000}              → 每笔 1000 元（无 amount，兜底）
 *        {"rate": 0}                                 → 不限金额（C 类全免）
 *   赎回：{"days": 7, "rate": 0.015}                 → 持有 < 7 日（days 为上界）
 *        {"days": 730, "rate": 0, "inclusive": true} → 持有 ≥ 上一档天数
 *   费率为小数：0.0015 = 0.15%。
 */

/** 一行费率表。label/rateLabel 是后端档位的中文投影，不含任何推测。 */
export interface FeeTierRow {
  label: string;
  rateLabel: string;
}

export interface FundTradeProfile {
  /** 申购确认 T+N（交易日） */
  confirmDelay: number | null;
  /** 赎回到账 T+N（交易日） */
  redeemSettleDelay: number | null;
  riskLevel: string | null;
  riskLabel: string | null;
  /** 年费率，小数（0.005 = 0.5%/年） */
  managementFeeRate: number | null;
  custodyFeeRate: number | null;
  salesServiceFeeRate: number | null;
  purchaseFeeRows: FeeTierRow[];
  redemptionFeeRows: FeeTierRow[];
}

/** 后端 funds 记录中与交易条件相关的字段子集。 */
export interface FundProfileFields {
  confirm_delay?: number | null;
  redeem_settle_delay?: number | null;
  risk_level?: string | null;
  risk_label?: string | null;
  management_fee_rate?: number | string | null;
  custody_fee_rate?: number | string | null;
  sales_service_fee_rate?: number | string | null;
  purchase_fee_tiers?: unknown;
  redemption_fee_tiers?: unknown;
}

export function emptyFundTradeProfile(): FundTradeProfile {
  return {
    confirmDelay: null,
    redeemSettleDelay: null,
    riskLevel: null,
    riskLabel: null,
    managementFeeRate: null,
    custodyFeeRate: null,
    salesServiceFeeRate: null,
    purchaseFeeRows: [],
    redemptionFeeRows: [],
  };
}

function num(value: unknown): number | null {
  if (value == null || value === '') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function int(value: unknown): number | null {
  const number = num(value);
  return number == null ? null : Math.max(0, Math.round(number));
}

function str(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

/** jsonb 可能是数组、也可能是 {tiers:[...]} 或字符串；统一成对象数组。 */
function normalizeTiers(raw: unknown): Record<string, unknown>[] {
  let value = raw;
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value);
    } catch {
      return [];
    }
  }
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    value = (value as { tiers?: unknown }).tiers ?? [];
  }
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object');
}

/** 0.0015 → 0.15%；0 → 免费。最多 3 位小数，去掉无意义的尾零。 */
export function formatFeeRate(rate: number | null): string {
  if (rate == null) return '--';
  const percent = rate * 100;
  if (!Number.isFinite(percent)) return '--';
  if (percent === 0) return '免费';
  return `${percent.toFixed(3).replace(/\.?0+$/, '')}%`;
}

/** 金额档位：1000000 → 100 万；5000 → 5000 元。 */
function formatBound(amount: number): string {
  if (Math.abs(amount) >= 10000) {
    const wan = amount / 10000;
    return `${Number.isInteger(wan) ? wan : wan.toFixed(2).replace(/\.?0+$/, '')} 万`;
  }
  return `${amount} 元`;
}

function rateLabelOf(tier: Record<string, unknown>): string {
  const fixed = num(tier.fixed_fee);
  if (fixed != null && fixed > 0) return `每笔 ${formatBound(fixed)}`;
  return formatFeeRate(num(tier.rate));
}

/**
 * 申购费分档表。
 * `amount` 是上界（`inclusive=false`，不含）；末档 `inclusive=true` 表示「大于等于」。
 */
function purchaseFeeRows(raw: unknown): FeeTierRow[] {
  const tiers = normalizeTiers(raw);
  const bounded = tiers
    .filter(tier => num(tier.amount) != null)
    .sort((a, b) => num(a.amount)! - num(b.amount)!);
  const universal = tiers.find(tier => num(tier.amount) == null);

  const rows: FeeTierRow[] = [];
  let lower: number | null = null;
  for (const tier of bounded) {
    const bound = num(tier.amount)!;
    const label = tier.inclusive === true
      ? (lower == null ? `≤ ${formatBound(bound)}` : `≥ ${formatBound(lower)}`)
      : lower == null ? `< ${formatBound(bound)}` : `${formatBound(lower)} ～ ${formatBound(bound)}`;
    rows.push({ label, rateLabel: rateLabelOf(tier) });
    lower = bound;
  }
  // 兜底档（每笔固定费用 / C 类全免）永远在最后；已由 inclusive 末档覆盖时不重复。
  if (universal && !rows.some(row => row.label.startsWith('≥'))) {
    rows.push({
      label: lower == null ? '不限金额' : `≥ ${formatBound(lower)}`,
      rateLabel: rateLabelOf(universal),
    });
  }
  return rows;
}

/**
 * 赎回费分档表。
 * `days` 是持有天数上界（不含）；末档 `inclusive=true` 表示「大于等于上一档天数」。
 */
function redemptionFeeRows(raw: unknown): FeeTierRow[] {
  const tiers = normalizeTiers(raw)
    .filter(tier => num(tier.days) != null)
    .sort((a, b) => num(a.days)! - num(b.days)!);

  const rows: FeeTierRow[] = [];
  let lower: number | null = null;
  for (const tier of tiers) {
    const bound = num(tier.days)!;
    const label = tier.inclusive === true
      ? (lower == null ? `≤ ${formatBoundDays(bound)}` : `≥ ${formatBoundDays(lower)}`)
      : lower == null ? `< ${formatBoundDays(bound)}` : `${formatBoundDays(lower)} ～ ${formatBoundDays(bound)}`;
    rows.push({ label, rateLabel: rateLabelOf(tier) });
    lower = bound;
  }
  return rows;
}

function formatBoundDays(days: number): string {
  return `${Number.isInteger(days) ? days : days.toFixed(1)} 日`;
}

/** 把后端基金记录映射为交易档案；字段缺失一律留 null / 空数组。 */
export function profileFromFund(fund: FundProfileFields): FundTradeProfile {
  return {
    confirmDelay: int(fund.confirm_delay),
    redeemSettleDelay: int(fund.redeem_settle_delay),
    riskLevel: str(fund.risk_level),
    riskLabel: str(fund.risk_label),
    managementFeeRate: num(fund.management_fee_rate),
    custodyFeeRate: num(fund.custody_fee_rate),
    salesServiceFeeRate: num(fund.sales_service_fee_rate),
    purchaseFeeRows: purchaseFeeRows(fund.purchase_fee_tiers),
    redemptionFeeRows: redemptionFeeRows(fund.redemption_fee_tiers),
  };
}
