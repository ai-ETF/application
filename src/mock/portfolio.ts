/**
 * ============================================
 * 组合 / 交易 mock 路由：/api/portfolio/*
 * ============================================
 * 与旧实现的差别：
 *  · 账户数字由持仓实时汇总，不再手写死值（旧版 total_assets 与持仓市值对不上）
 *  · 申购 / 赎回会真的改变持仓与流水，trades 页能看到刚才下的单
 *  · 持仓里包含场外联接基金，覆盖「按份额申购」这条主链路
 *
 * 全部接口共用同一份内存状态，所以「下单 → 持仓变化 → 交易记录」是自洽的。
 * 重启小程序即回到初始数据。
 */

import type { MockRoute } from './index';
import type { MockFund } from './dataset';
import { FUNDS, fundOf, latestBar, recentTradingDays, seededRandom } from './dataset';

const MOCK_USER_ID = 'mock-user-001';

// ==================== 类型 ====================

interface PositionRecord {
  id: string;
  user_id: string;
  fund_code: string;
  fund_name: string;
  quantity: number;
  cost_price: number;
  cost_value: number;
  confirm_date: string;
  available_date: string;
  created_at: string;
  updated_at: string;
}

interface TradeFlowRecord {
  id: string;
  user_id: string;
  fund_code: string;
  fund_name: string;
  direction: 'buy' | 'sell';
  amount: number;
  price: number;
  quantity: number;
  fee: number;
  trade_time: string;
}

// ==================== 初始状态 ====================

/** 45 个交易日 ≈ 9 周，足够铺开 9 只持仓 + 清仓历史的下单时间 */
const tradingDays = recentTradingDays(45);

function round(value: number, digits = 2): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function roundDown(value: number, digits: number): number {
  const factor = 10 ** digits;
  return Math.floor(value * factor) / factor;
}

/** 资金账户：只存现金，其余字段按持仓实时算 */
let cash = 126380.55;

interface PositionSeed {
  code: string;
  /** 当前持有份额 */
  quantity: number;
  /** 持仓成本价 */
  costPrice: number;
  /** 建仓所在的交易日索引（tradingDays 从早到晚） */
  createdIdx: number;
}

/**
 * 9 只持仓
 *
 * 刻意做成「5 盈 4 亏」：涨跌色、盈亏符号、排序都要有真实的混合数据才测得出来。
 * 覆盖宽基 / 行业主题 / 海外 / 黄金 / 场外联接五类，避免全是同一类标的。
 */
const POSITION_SEEDS: PositionSeed[] = [
  { code: '588000', quantity: 20000, costPrice: 1.021, createdIdx: 3 },
  { code: '512890', quantity: 10000, costPrice: 1.102, createdIdx: 7 },
  { code: '011608', quantity: 8000, costPrice: 0.902, createdIdx: 11 },
  { code: '510300', quantity: 5000, costPrice: 4.512, createdIdx: 15 },
  { code: '512480', quantity: 6000, costPrice: 0.986, createdIdx: 19 },
  { code: '513100', quantity: 12000, costPrice: 1.942, createdIdx: 23 },
  { code: '161725', quantity: 15000, costPrice: 0.964, createdIdx: 27 },
  { code: '518880', quantity: 3000, costPrice: 6.512, createdIdx: 31 },
  { code: '007339', quantity: 12000, costPrice: 1.702, createdIdx: 35 },
];

function seedPosition(seed: PositionSeed): PositionRecord {
  const fund = fundOf(seed.code);
  const createdAt = tradingDays[seed.createdIdx];
  const confirmDay = tradingDays[Math.min(tradingDays.length - 1, seed.createdIdx + 1)];
  return {
    id: `pos-${seed.code}`,
    user_id: MOCK_USER_ID,
    fund_code: seed.code,
    fund_name: fund.name,
    quantity: seed.quantity,
    cost_price: seed.costPrice,
    cost_value: round(seed.quantity * seed.costPrice, 2),
    confirm_date: confirmDay,
    available_date: confirmDay,
    created_at: `${createdAt} 09:31:00`,
    updated_at: `${tradingDays[tradingDays.length - 1]} 15:00:00`,
  };
}

const positions: PositionRecord[] = POSITION_SEEDS.map(seedPosition);

const tradeFlows: TradeFlowRecord[] = [];
let seedFlowSeq = 0;

function pushSeedFlow(record: Omit<TradeFlowRecord, 'id' | 'user_id'>) {
  tradeFlows.push({ id: `tf-seed-${seedFlowSeq++}`, user_id: MOCK_USER_ID, ...record });
}

/** 下单时刻池：避开 11:30-13:00 休市、避开开盘头 5 分钟 */
const FLOW_TIMES = ['09:35', '10:12', '11:05', '13:24', '14:18', '14:52'];

/**
 * 为一只持仓生成历史流水：2-4 笔买入 + 0-1 笔卖出
 *
 * 关键约束：**买入总量 − 卖出总量 === 当前持仓量**。
 * 否则会出现「流水显示买了 2 万份、持仓只有 1 万份」这种对不上的数据，
 * 用户核对时第一个就发现 mock 是假的。
 */
function seedFlowsForPosition(seed: PositionSeed): void {
  const fund = fundOf(seed.code);
  const rnd = seededRandom(`${seed.code}:flow`);
  const lastIdx = tradingDays.length - 2;
  let cursor = Math.min(lastIdx - 4, seed.createdIdx);

  const buyCount = 3 + Math.floor(rnd() * 3); // 3-5 笔
  // 45% 概率这笔持仓有过部分卖出，卖出量不超过持仓的 35%
  const sellQty = rnd() < 0.45 ? 0 : round(seed.quantity * (0.15 + rnd() * 0.2), 2);
  const buyTotal = round(seed.quantity + sellQty, 2);

  const weights = Array.from({ length: buyCount }, () => 0.6 + rnd());
  const weightSum = weights.reduce((sum, w) => sum + w, 0);

  let allocated = 0;
  weights.forEach((weight, i) => {
    // 最后一笔吃掉余数，保证累加精确等于 buyTotal（浮点拆分必留零头）
    const quantity = i === buyCount - 1 ? round(buyTotal - allocated, 2) : round((buyTotal * weight) / weightSum, 2);
    allocated = round(allocated + quantity, 2);

    const price = round(seed.costPrice * (0.97 + rnd() * 0.06), 4);
    const amount = round(quantity * price, 2);
    pushSeedFlow({
      fund_code: seed.code,
      fund_name: fund.name,
      direction: 'buy',
      amount,
      price,
      quantity,
      fee: round(amount * (fund.kind === 'otc' ? 0.0006 : 0), 2),
      trade_time: `${tradingDays[Math.min(lastIdx, cursor)]} ${FLOW_TIMES[Math.floor(rnd() * FLOW_TIMES.length)]}:00`,
    });
    cursor = Math.min(lastIdx, cursor + 1);
  });

  if (sellQty > 0) {
    const price = round(seed.costPrice * (1.02 + rnd() * 0.08), 4);
    const amount = round(sellQty * price, 2);
    pushSeedFlow({
      fund_code: seed.code,
      fund_name: fund.name,
      direction: 'sell',
      amount,
      price,
      quantity: sellQty,
      fee: 0,
      trade_time: `${tradingDays[Math.min(lastIdx, cursor)]} ${FLOW_TIMES[Math.floor(rnd() * FLOW_TIMES.length)]}:00`,
    });
  }
}

POSITION_SEEDS.forEach(seedFlowsForPosition);

/**
 * 已清仓标的的历史流水
 *
 * 交易记录页要能测「卖完之后只剩记录、持仓里没有」这种状态，
 * 所以得有 6 只「买入 → 全部卖出」的完整生命周期。
 */
const CLOSED_SEEDS: Array<{ code: string; buyQty: number; sellQty: number }> = [
  { code: '159915', buyQty: 4000, sellQty: 4000 },
  { code: '512170', buyQty: 20000, sellQty: 20000 },
  { code: '011611', buyQty: 10000, sellQty: 10000 },
  { code: '159920', buyQty: 8000, sellQty: 8000 },
  { code: '512010', buyQty: 30000, sellQty: 30000 },
  { code: '110022', buyQty: 2000, sellQty: 2000 },
];

CLOSED_SEEDS.forEach((item, i) => {
  const fund = fundOf(item.code);
  const rnd = seededRandom(`${item.code}:closed`);
  const baseIdx = 2 + i * 2;
  const price = round(latestBar(item.code).prevClose, 4);

  pushSeedFlow({
    fund_code: item.code,
    fund_name: fund.name,
    direction: 'buy',
    amount: round(item.buyQty * price, 2),
    price,
    quantity: item.buyQty,
    fee: round(item.buyQty * price * (fund.kind === 'otc' ? 0.0006 : 0), 2),
    trade_time: `${tradingDays[baseIdx]} ${FLOW_TIMES[Math.floor(rnd() * FLOW_TIMES.length)]}:00`,
  });

  const sellPrice = round(price * (1.01 + rnd() * 0.06), 4);
  pushSeedFlow({
    fund_code: item.code,
    fund_name: fund.name,
    direction: 'sell',
    amount: round(item.sellQty * sellPrice, 2),
    price: sellPrice,
    quantity: item.sellQty,
    fee: 0,
    trade_time: `${tradingDays[Math.min(tradingDays.length - 1, baseIdx + 12)]} ${FLOW_TIMES[Math.floor(rnd() * FLOW_TIMES.length)]}:00`,
  });
});

let sequence = 100;

// ==================== 计算 ====================

/** 用最新价格刷新持仓行情字段（不落库，只在响应时计算） */
function withQuote(position: PositionRecord) {
  const bar = latestBar(position.fund_code);
  const marketPrice = bar.close;
  const marketValue = round(position.quantity * marketPrice, 2);
  const pnl = round(marketValue - position.cost_value, 2);
  return {
    ...position,
    market_price: marketPrice,
    market_value: marketValue,
    pnl,
    pnl_pct: position.cost_value ? round((pnl / position.cost_value) * 100, 2) : 0,
  };
}

/** 账户概况：现金 + 持仓市值实时汇总 */
function accountSummary() {
  const valued = positions.map(withQuote);
  const positionValue = round(valued.reduce((sum, p) => sum + p.market_value, 0), 2);
  const totalPnl = round(valued.reduce((sum, p) => sum + p.pnl, 0), 2);
  const costTotal = round(valued.reduce((sum, p) => sum + p.cost_value, 0), 2);
  return {
    cash: round(cash, 2),
    frozen_cash: 0,
    position_value: positionValue,
    total_assets: round(cash + positionValue, 2),
    total_pnl: totalPnl,
    total_return_rate: costTotal ? round((totalPnl / costTotal) * 100, 2) : 0,
    position_count: valued.length,
  };
}

/** 下一个交易日（跳过周末），offset=1 即 T+1 */
function nextTradingDay(offset: number): string {
  const cursor = new Date();
  cursor.setHours(0, 0, 0, 0);
  let remaining = offset;
  while (remaining > 0) {
    cursor.setDate(cursor.getDate() + 1);
    if (cursor.getDay() !== 0 && cursor.getDay() !== 6) remaining -= 1;
  }
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${cursor.getFullYear()}-${pad(cursor.getMonth() + 1)}-${pad(cursor.getDate())}`;
}

function nowText(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

/** 申购费率：场外 0.06%（一折），场内 ETF 二级市场买入无申购费 */
function purchaseFeeRate(code: string): number {
  return fundOf(code).kind === 'otc' ? 0.0006 : 0;
}

/** 赎回费率：场外持有 7 天内 1.5%，其余 0；ETF 卖出无赎回费 */
function redeemFeeRate(code: string, holdDays: number): number {
  if (fundOf(code).kind !== 'otc') return 0;
  return holdDays < 7 ? 0.015 : 0;
}

function pushTradeFlow(record: Omit<TradeFlowRecord, 'id' | 'user_id'>) {
  tradeFlows.unshift({ id: `tf-${sequence++}`, user_id: MOCK_USER_ID, ...record });
}

// ==================== 路由 ====================

/** 场外基金交易规则：与后端 /portfolio/funds 列表项的准入字段对齐（mock 里全部可申购）。 */
function fundTradeRule(fund: MockFund): Record<string, unknown> {
  return {
    fund_code: fund.code,
    fund_name: fund.name,
    fund_type: '联接基金',
    subscribe_status: '开放申购',
    min_purchase_amount: 10,
    max_purchase_amount: null,
    confirm_delay: 1,
    redeem_settle_delay: 2,
    management_fee_rate: 0.005,
    custody_fee_rate: 0.001,
    risk_level: 'moderate',
    risk_label: '中等风险',
    // 档位语义与后端一致：amount 为金额上界（不含），inclusive 表示「大于等于」，
    // 无 amount 的档为兜底（每笔固定费用或 C 类全免）。
    purchase_fee_tiers: [
      { rate: 0.0012, amount: 1000000 },
      { rate: 0.0008, amount: 5000000 },
      { rate: 0, fixed_fee: 1000 },
    ],
    redemption_fee_tiers: [
      { days: 7, rate: 0.015 },
      { days: 30, rate: 0.0075 },
      { days: 365, rate: 0.0025 },
      { days: 365, rate: 0, inclusive: true },
    ],
  };
}

export const portfolioRoutes: MockRoute[] = [
  {
    method: 'GET',
    pattern: /^\/api\/portfolio\/account$/,
    handler: () => accountSummary(),
  },
  // 单只基金的准入字段：不在场外名单（含场内 ETF、未知代码）返回空对象，
  // 前端据此判定 unsupported，与后端「不在白名单返回 404」语义等价。
  {
    method: 'GET',
    pattern: /^\/api\/portfolio\/funds\/(\d{6})$/,
    handler: ({ match }) => {
      const fund = FUNDS.find(item => item.code === match[1] && item.kind === 'otc');
      return fund ? fundTradeRule(fund) : {};
    },
  },
  {
    method: 'GET',
    pattern: /^\/api\/portfolio\/funds$/,
    handler: ({ query }) => {
      const keyword = String(query.keyword || '').trim();
      const items = FUNDS
        .filter(item => item.kind === 'otc' && (!keyword || item.code === keyword))
        .map(fundTradeRule);
      return { total: items.length, page: 1, page_size: 100, items };
    },
  },
  {
    method: 'GET',
    pattern: /^\/api\/portfolio\/positions$/,
    handler: () => {
      const valued = positions.map(withQuote);
      return {
        total: valued.length,
        items: valued,
        total_pnl: round(valued.reduce((sum, p) => sum + p.pnl, 0), 2),
        total_position_value: round(valued.reduce((sum, p) => sum + p.market_value, 0), 2),
      };
    },
  },
  {
    method: 'POST',
    pattern: /^\/api\/portfolio\/apply-purchase$/,
    handler: ({ body }) => {
      const payload = (body || {}) as { fund_code?: string; amount?: number };
      const code = String(payload.fund_code || '').trim();
      const amount = round(Number(payload.amount) || 0, 2);

      if (!code) return { success: false, message: '缺少基金代码', data: null };
      if (amount <= 0) return { success: false, message: '申购金额必须大于 0', data: null };
      if (amount > cash) return { success: false, message: '可用资金不足', data: null };

      const fund = fundOf(code);
      const price = latestBar(code).close;
      const fee = round(amount * purchaseFeeRate(code), 2);
      const netAmount = round(amount - fee, 2);
      const quantity = roundDown(netAmount / price, 2);

      // 现金 → 持仓
      cash = round(cash - amount, 2);
      const existing = positions.find((p) => p.fund_code === code);
      if (existing) {
        const costValue = round(existing.cost_value + netAmount, 2);
        const totalQty = round(existing.quantity + quantity, 2);
        existing.quantity = totalQty;
        existing.cost_value = costValue;
        existing.cost_price = round(costValue / totalQty, 4);
        existing.updated_at = nowText();
      } else {
        positions.push({
          id: `pos-${code}`,
          user_id: MOCK_USER_ID,
          fund_code: code,
          fund_name: fund.name,
          quantity,
          cost_price: price,
          cost_value: netAmount,
          confirm_date: nextTradingDay(1),
          available_date: nextTradingDay(2),
          created_at: nowText(),
          updated_at: nowText(),
        });
      }

      pushTradeFlow({
        fund_code: code,
        fund_name: fund.name,
        direction: 'buy',
        amount,
        price,
        quantity,
        fee,
        trade_time: nowText(),
      });

      const positionQty = positions.find((p) => p.fund_code === code)?.quantity || 0;
      return {
        success: true,
        message: `申购申请已受理，预计 ${nextTradingDay(1)} 确认份额`,
        data: {
          fund_code: code,
          fund_name: fund.name,
          amount,
          fee,
          net_amount: netAmount,
          price,
          quantity,
          position_qty: positionQty,
          confirm_date: nextTradingDay(1),
          available_date: nextTradingDay(2),
          settle_date: nextTradingDay(2),
          cash_remaining: round(cash, 2),
          frozen_cash: 0,
          status: 'pending',
          trade_time: nowText(),
        },
      };
    },
  },
  {
    method: 'POST',
    pattern: /^\/api\/portfolio\/apply-redeem$/,
    handler: ({ body }) => {
      const payload = (body || {}) as { fund_code?: string; quantity?: number };
      const code = String(payload.fund_code || '').trim();
      const quantity = round(Number(payload.quantity) || 0, 2);

      const position = positions.find((p) => p.fund_code === code);
      if (!position) return { success: false, message: '未持有该基金', data: null };
      if (quantity <= 0) return { success: false, message: '赎回份额必须大于 0', data: null };
      if (quantity > position.quantity) return { success: false, message: '赎回份额超过持仓', data: null };

      const fund = fundOf(code);
      const price = latestBar(code).close;
      const grossAmount = round(quantity * price, 2);
      const holdDays = Math.max(
        0,
        Math.round((Date.now() - new Date(position.created_at.replace(' ', 'T')).getTime()) / 86400000),
      );
      const fee = round(grossAmount * redeemFeeRate(code, holdDays), 2);
      const netAmount = round(grossAmount - fee, 2);
      const tradePnl = round((price - position.cost_price) * quantity, 2);

      // 持仓 → 现金
      cash = round(cash + netAmount, 2);
      position.quantity = round(position.quantity - quantity, 2);
      position.cost_value = round(position.cost_value - position.cost_price * quantity, 2);
      position.updated_at = nowText();
      if (position.quantity <= 0) {
        positions.splice(positions.indexOf(position), 1);
      }

      pushTradeFlow({
        fund_code: code,
        fund_name: fund.name,
        direction: 'sell',
        amount: netAmount,
        price,
        quantity,
        fee,
        trade_time: nowText(),
      });

      return {
        success: true,
        message: `赎回申请已受理，资金预计 ${nextTradingDay(3)} 到账`,
        data: {
          fund_code: code,
          fund_name: fund.name,
          amount: netAmount,
          fee,
          net_amount: netAmount,
          price,
          quantity,
          hold_days: holdDays,
          trade_pnl: tradePnl,
          position_qty: position.quantity > 0 ? position.quantity : 0,
          confirm_date: nextTradingDay(1),
          available_date: nextTradingDay(3),
          settle_date: nextTradingDay(3),
          cash_remaining: round(cash, 2),
          frozen_cash: 0,
          status: 'pending',
          trade_time: nowText(),
        },
      };
    },
  },
  {
    method: 'GET',
    pattern: /^\/api\/portfolio\/trade-flow$/,
    handler: ({ query }) => {
      const page = Math.max(1, Number(query.page) || 1);
      const pageSize = Math.max(1, Number(query.page_size) || 20);
      // 按时间倒序：新下的单要排在最前面
      const sorted = [...tradeFlows].sort((a, b) => b.trade_time.localeCompare(a.trade_time));
      const start = (page - 1) * pageSize;
      return {
        total: sorted.length,
        page,
        page_size: pageSize,
        total_pages: Math.max(1, Math.ceil(sorted.length / pageSize)),
        items: sorted.slice(start, start + pageSize),
      };
    },
  },
];

/** 供调试：把初始标的池里的代码暴露出去，方便在控制台拼测试请求 */
export const MOCK_FUND_CODES = FUNDS.map((f) => f.code);
