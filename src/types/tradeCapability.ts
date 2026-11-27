/**
 * ============================================
 * 交易能力模型（申购 / 赎回）
 * ============================================
 * 这里是后端业务事实在前端的**结构化投影**，不是规则本身：
 * 前端不维护名单、不推断状态、不猜金额限制，只负责把后端下发的字段映射成
 * 一个可判空的结构，供页面决定「能不能点、为什么不能点」。
 *
 * 两个正交轴，不要压成一维：
 *   · supportStatus  —— 本系统认不认这只基金（是否在可模拟申购名单内）
 *   · subscribe.status —— 这只基金自己开不开门（开放 / 限大额 / 暂停 / 认购期）
 * 约束：supportStatus !== 'supported' 时，subscribe 一切都是未知（null）。
 *
 * null 的语义是「不知道」，不是「没有」：
 *   · canSubscribe === null   → 未核实，页面不拦截，交给后端最终裁决
 *   · minAmount === null      → 没有可靠的最低申购金额
 *   · maxDailyAmount === null → 没有可靠的金额上限（「限大额 + null」= 上限未知）
 *   · updatedAt === null      → 后端未提供业务事实的生效时间
 * 任何地方都不允许用 `?? 0` 把 null 变成 0，那会让校验恒真、等于删掉校验。
 */

/** 系统支持状态：本系统是否受理这只基金的模拟申购。 */
export type SupportStatus = 'supported' | 'unsupported' | 'unknown';

/** 基金自身的申购状态（后端 subscribe_status 的映射结果）。 */
export type SubscribeStatus = 'open' | 'limited' | 'suspended' | 'subscribing' | 'unknown';

export interface TradeCapability {
  supportStatus: SupportStatus;
  subscribe: {
    status: SubscribeStatus;
    /** 冲突时以本字段为准，status 仅用于解释原因。 */
    canSubscribe: boolean | null;
    minAmount: number | null;
    /** 语义为「单个自然日累计申购上限」（含待确认订单），不是单笔上限。 */
    maxDailyAmount: number | null;
  };
  redeem: {
    /** 后端没有「能否赎回」字段，也没有待确认订单查询接口，只能为 null。 */
    canRedeem: boolean | null;
  };
  /** 后端 funds 列表项目前不返回任何时间戳，等后端补 as_of 后才有值。 */
  updatedAt: string | null;
}

/** 后端 `funds` 列表项 / `funds/{code}` 中与准入相关的字段子集。 */
export interface FundCapabilityFields {
  subscribe_status?: string | null;
  min_purchase_amount?: number | string | null;
  max_purchase_amount?: number | string | null;
}

/** 一切未知：未登录、请求失败、字段缺失时的唯一安全默认值。 */
export function unknownCapability(): TradeCapability {
  return {
    supportStatus: 'unknown',
    subscribe: { status: 'unknown', canSubscribe: null, minAmount: null, maxDailyAmount: null },
    redeem: { canRedeem: null },
    updatedAt: null,
  };
}

/** 明确不在名单内：后端 404 或列表 total=0。 */
export function unsupportedCapability(): TradeCapability {
  return {
    supportStatus: 'unsupported',
    subscribe: { status: 'unknown', canSubscribe: false, minAmount: null, maxDailyAmount: null },
    redeem: { canRedeem: null },
    updatedAt: null,
  };
}

/**
 * 后端 subscribe_status 枚举中文化映射。
 * 后端对存量空值按「开放申购」处理，但响应里没有下发该判断依据，
 * 前端保持 null → unknown（不拦截），既不臆造状态也不阻断用户。
 */
export function mapSubscribeStatus(raw: unknown): SubscribeStatus {
  switch (typeof raw === 'string' ? raw.trim() : '') {
    case '开放申购':
    case '开放':
      return 'open';
    case '限大额':
      return 'limited';
    case '暂停申购':
    case '暂停':
      return 'suspended';
    case '认购期':
      return 'subscribing';
    default:
      return 'unknown';
  }
}

/** status → canSubscribe；unknown 时返回 null 而不是 false。 */
export function deriveCanSubscribe(status: SubscribeStatus): boolean | null {
  if (status === 'open' || status === 'limited') return true;
  if (status === 'suspended' || status === 'subscribing') return false;
  return null;
}

function toAmount(value: unknown): number | null {
  if (value == null || value === '') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

/**
 * 把后端基金记录映射为交易能力。
 * @param fund 后端记录（含 subscribe_status 等字段）
 * @param supportStatus 已知的支撑状态；拿到记录即为 supported
 */
export function capabilityFromFund(
  fund: FundCapabilityFields,
  supportStatus: SupportStatus = 'supported',
): TradeCapability {
  const status = mapSubscribeStatus(fund.subscribe_status);
  const canSubscribe = supportStatus === 'supported' ? deriveCanSubscribe(status) : null;
  return {
    supportStatus,
    subscribe: {
      status: supportStatus === 'supported' ? status : 'unknown',
      canSubscribe,
      // 只有确认在名单内且字段有值时才给出金额，避免把「没查到」表现成「无限制」。
      minAmount: supportStatus === 'supported' ? toAmount(fund.min_purchase_amount) : null,
      maxDailyAmount: supportStatus === 'supported' ? toAmount(fund.max_purchase_amount) : null,
    },
    redeem: { canRedeem: null },
    updatedAt: null,
  };
}

/**
 * 搜索结果条目是否携带准入字段。
 * 老版本后端（2026-11 之前）不返回这三个字段，此时 `subscribe_status` 为 undefined，
 * 必须返回 null 表示「未核实」，不能当成 supported。
 */
export function capabilityFromSearchItem(item: FundCapabilityFields): TradeCapability | null {
  if (item.subscribe_status === undefined) return null;
  return capabilityFromFund(item);
}

/** 申购被拦截时给用户看的原因；可用于按钮文案与提示行。 */
export function subscribeBlockedReason(capability: TradeCapability): string {
  if (capability.supportStatus === 'unsupported') return '该基金不在模拟申购名单内';
  if (capability.subscribe.canSubscribe !== false) return '';
  switch (capability.subscribe.status) {
    case 'suspended':
      return '该基金当前暂停申购，已持有份额仍可赎回';
    case 'subscribing':
      return '该基金处于认购期，暂不接受申购';
    default:
      return '该基金当前不可申购';
  }
}

/** 申购状态的中文短标签；unknown 返回空串（不显示标签，而不是显示「未知」）。 */
export function subscribeStatusLabel(capability: TradeCapability): string {
  if (capability.supportStatus !== 'supported') return '';
  switch (capability.subscribe.status) {
    case 'open':
      return '开放申购';
    case 'limited':
      return '限大额';
    case 'suspended':
      return '暂停申购';
    case 'subscribing':
      return '认购期';
    default:
      return '';
  }
}
