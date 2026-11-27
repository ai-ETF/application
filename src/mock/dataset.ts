/**
 * ============================================
 * Mock 数据源（单一事实源 / Single Source of Truth）
 * ============================================
 * 所有 mock 路由（行情 / 自选 / 持仓 / 交易 / 详情）都从这里取数，
 * 保证同一只基金在「搜索、自选、持仓、详情、分时、K 线」里
 * 的名称、价格、净值完全一致。
 *
 * 三条硬约束（旧 mock 全部违反，导致 demo 数据看起来是假的）：
 *
 * 1. **日期必须相对今天生成**。
 *    旧实现写死 `2026-10-${30 - i}`，i 到 59 时会拼出 `2026-10--29` 这种非法日期。
 *
 * 2. **随机必须可复现**。
 *    旧实现用 Math.random()，同一只基金每请求一次价格就变，
 *    自选列表数字会跳、K 线每刷新一次形状都不同，无法验证 UI。
 *    这里用「由代码派生的种子 + mulberry32」，同一代码永远得到同一条序列。
 *
 * 3. **必须覆盖场外联接基金**。
 *    产品的申购 / 赎回主场景是场外基金（011608 这类），
 *    旧 mock 只有场内 ETF，搜索「科创」搜不到截图里那些标的。
 */

// ==================== 基金定义 ====================

export type FundKind = 'etf' | 'otc';

export interface MockFund {
  /** 基金代码 */
  code: string;
  /** 展示用全名 */
  name: string;
  /** 详情页标题用的简称 */
  shortName: string;
  /** etf=场内（有分时/K线，二级市场买卖）；otc=场外（只有净值，走申购赎回） */
  kind: FundKind;
  /** 最新价 / 最新单位净值 */
  nav: number;
  /** 当日涨跌幅（%） */
  changePct: number;
  /** 日波动幅度（%），用于生成历史序列 */
  volatility: number;
  company: string;
  manager: string;
  benchmark: string;
  trackingTarget: string;
  /** 净资产规模，带截止日（详情页会解析「截止至」后面的日期） */
  scale: string;
  shareScale: string;
  establishDate: string;
  /** 管理费 / 托管费 / 申购费 / 赎回费文案 */
  managementFee: string;
  custodyFee: string;
  purchaseFee: string;
  redemptionFee: string;
}

// ==================== 标的池 ====================

/**
 * 标的种子：只写「每只基金真正不同的字段」，其余由 buildFund 按类别推导。
 *
 * 为什么改成种子 + 工厂：手写完整对象时，30 只基金要重复 30 遍
 * 费率文案、托管费等几乎相同的字段，改一次费率规则要改 30 处。
 */
export interface FundSeed {
  code: string;
  name: string;
  shortName: string;
  kind: FundKind;
  /** 最新价 / 最新单位净值 */
  nav: number;
  /** 当日涨跌幅（%） */
  changePct: number;
  company: string;
  benchmark: string;
  scale: string;
  establishDate: string;
  /** 场外份额类别，决定申购费文案；场内传 none（默认按 kind 推导） */
  shareClass?: 'A' | 'C' | 'none';
  manager?: string;
  shareScale?: string;
  /** 日波动幅度（%），不传时按类别给默认值 */
  volatility?: number;
  managementFee?: string;
  custodyFee?: string;
}

const DEFAULT_MANAGER = '暂无数据';
const DEFAULT_SHARE_SCALE = '暂无数据';

function buildFund(seed: FundSeed): MockFund {
  const isEtf = seed.kind === 'etf';
  const shareClass = seed.shareClass ?? (isEtf ? 'none' : 'A');

  // 场外 A 类收申购费（一折）、C 类免申购费但按日计提销售服务费，
  // 这是两只同名基金最常被混淆的差异，也是列表里必须显示 A/C 的原因。
  let purchaseFee: string;
  if (isEtf) {
    purchaseFee = '无（二级市场买入）';
  } else if (shareClass === 'C') {
    purchaseFee = '0%（销售服务费 0.20%/年）';
  } else {
    purchaseFee = '0.06%（原费率 0.60%，一折）';
  }

  return {
    code: seed.code,
    name: seed.name,
    shortName: seed.shortName,
    kind: seed.kind,
    nav: seed.nav,
    changePct: seed.changePct,
    volatility: seed.volatility ?? (isEtf ? 1.3 : 1.1),
    company: seed.company,
    manager: seed.manager ?? DEFAULT_MANAGER,
    benchmark: seed.benchmark,
    trackingTarget: seed.benchmark,
    scale: seed.scale,
    shareScale: seed.shareScale ?? DEFAULT_SHARE_SCALE,
    establishDate: seed.establishDate,
    managementFee: seed.managementFee ?? (isEtf ? '0.50%/年' : '1.20%/年'),
    custodyFee: seed.custodyFee ?? (isEtf ? '0.10%/年' : '0.20%/年'),
    purchaseFee,
    redemptionFee: isEtf ? '无（二级市场卖出）' : '持有 7 天以上 0%',
  };
}

/** 场内 ETF：有分时与 K 线，二级市场买卖 */
const ETF_SEEDS: FundSeed[] = [
  {
    code: '588000', name: '华夏上证科创板50成份ETF', shortName: '华夏科创50ETF', kind: 'etf',
    nav: 1.083, changePct: -1.15, volatility: 1.6,
    company: '华夏基金管理有限公司', manager: '张弘弢、荣膺', benchmark: '上证科创板50成份指数',
    scale: '412.7亿元（截止至 2026-09-30）', shareScale: '381.2亿份', establishDate: '2020-09-28',
  },
  {
    code: '159915', name: '易方达创业板ETF', shortName: '易方达创业板ETF', kind: 'etf',
    nav: 2.106, changePct: 1.42, volatility: 1.4,
    company: '易方达基金管理有限公司', manager: '成曦、刘树荣', benchmark: '创业板指数',
    scale: '286.4亿元（截止至 2026-09-30）', shareScale: '136.0亿份', establishDate: '2011-09-20',
    managementFee: '0.15%/年', custodyFee: '0.05%/年',
  },
  {
    code: '510300', name: '华泰柏瑞沪深300ETF', shortName: '华泰柏瑞沪深300ETF', kind: 'etf',
    nav: 4.218, changePct: -0.34, volatility: 0.9,
    company: '华泰柏瑞基金管理有限公司', manager: '柳军', benchmark: '沪深300指数',
    scale: '1632.5亿元（截止至 2026-09-30）', shareScale: '387.1亿份', establishDate: '2012-05-04',
    managementFee: '0.15%/年', custodyFee: '0.05%/年',
  },
  {
    code: '512890', name: '华泰柏瑞中证红利低波动ETF', shortName: '华泰柏瑞红利低波ETF', kind: 'etf',
    nav: 1.152, changePct: 0.87, volatility: 0.7,
    company: '华泰柏瑞基金管理有限公司', manager: '李茜', benchmark: '中证红利低波动指数',
    scale: '168.9亿元（截止至 2026-09-30）', shareScale: '146.6亿份', establishDate: '2018-12-19',
  },
  {
    code: '512480', name: '国联安中证全指半导体产品与设备ETF', shortName: '国联安半导体ETF', kind: 'etf',
    nav: 1.0246, changePct: 2.31, volatility: 2.1,
    company: '国联安基金管理有限公司', manager: '黄欣、章椹元', benchmark: '中证全指半导体产品与设备指数',
    scale: '278.3亿元（截止至 2026-09-30）', shareScale: '271.7亿份', establishDate: '2019-06-12',
  },
  {
    code: '513100', name: '国泰纳斯达克100ETF', shortName: '国泰纳斯达克100ETF', kind: 'etf',
    nav: 1.876, changePct: 0.53, volatility: 1.2,
    company: '国泰基金管理有限公司', manager: '朱丹', benchmark: '纳斯达克100指数',
    scale: '124.6亿元（截止至 2026-09-30）', shareScale: '66.4亿份', establishDate: '2013-04-25',
    managementFee: '0.80%/年', custodyFee: '0.25%/年',
  },
  {
    code: '159949', name: '华安创业板50ETF', shortName: '华安创业板50ETF', kind: 'etf',
    nav: 1.024, changePct: 1.68, volatility: 1.5,
    company: '华安基金管理有限公司', manager: '许之彦', benchmark: '创业板50指数',
    scale: '98.2亿元（截止至 2026-09-30）', shareScale: '96.1亿份', establishDate: '2015-06-30',
  },
  {
    code: '512760', name: '国泰CES半导体芯片行业ETF', shortName: '国泰半导体芯片ETF', kind: 'etf',
    nav: 1.216, changePct: 2.45, volatility: 2.2,
    company: '国泰基金管理有限公司', manager: '艾小军', benchmark: '中华交易服务半导体芯片行业指数',
    scale: '152.4亿元（截止至 2026-09-30）', shareScale: '125.3亿份', establishDate: '2019-05-16',
  },
  {
    code: '515790', name: '华泰柏瑞中证光伏产业ETF', shortName: '华泰柏瑞光伏ETF', kind: 'etf',
    nav: 0.876, changePct: -0.62, volatility: 1.8,
    company: '华泰柏瑞基金管理有限公司', manager: '李茜', benchmark: '中证光伏产业指数',
    scale: '214.6亿元（截止至 2026-09-30）', shareScale: '244.9亿份', establishDate: '2020-12-07',
  },
  {
    code: '516160', name: '南方中证新能源ETF', shortName: '南方新能源ETF', kind: 'etf',
    nav: 0.732, changePct: -1.34, volatility: 2.0,
    company: '南方基金管理有限公司', manager: '龚涛', benchmark: '中证新能源指数',
    scale: '63.8亿元（截止至 2026-09-30）', shareScale: '87.2亿份', establishDate: '2021-01-22',
  },
  {
    code: '159928', name: '汇添富中证主要消费ETF', shortName: '汇添富主要消费ETF', kind: 'etf',
    nav: 3.284, changePct: 0.42, volatility: 1.0,
    company: '汇添富基金管理有限公司', manager: '过蓓蓓', benchmark: '中证主要消费指数',
    scale: '78.5亿元（截止至 2026-09-30）', shareScale: '23.9亿份', establishDate: '2013-08-23',
  },
  {
    code: '512010', name: '易方达沪深300医药卫生ETF', shortName: '易方达医药ETF', kind: 'etf',
    nav: 0.648, changePct: -0.88, volatility: 1.3,
    company: '易方达基金管理有限公司', manager: '余海燕', benchmark: '沪深300医药卫生指数',
    scale: '89.3亿元（截止至 2026-09-30）', shareScale: '137.8亿份', establishDate: '2013-09-23',
  },
  {
    code: '512170', name: '华宝中证医疗ETF', shortName: '华宝医疗ETF', kind: 'etf',
    nav: 0.542, changePct: -1.02, volatility: 1.4,
    company: '华宝基金管理有限公司', manager: '胡洁', benchmark: '中证医疗指数',
    scale: '156.8亿元（截止至 2026-09-30）', shareScale: '289.3亿份', establishDate: '2015-05-13',
  },
  {
    code: '159920', name: '华夏恒生ETF', shortName: '华夏恒生ETF', kind: 'etf',
    nav: 1.142, changePct: 1.05, volatility: 1.1,
    company: '华夏基金管理有限公司', manager: '徐猛', benchmark: '恒生指数',
    scale: '118.7亿元（截止至 2026-09-30）', shareScale: '103.9亿份', establishDate: '2012-10-22',
  },
  {
    code: '513050', name: '易方达中证海外中国互联网50ETF', shortName: '易方达中概互联ETF', kind: 'etf',
    nav: 1.386, changePct: 2.12, volatility: 1.9,
    company: '易方达基金管理有限公司', manager: '余海燕', benchmark: '中证海外中国互联网50指数',
    scale: '342.6亿元（截止至 2026-09-30）', shareScale: '247.2亿份', establishDate: '2017-01-16',
  },
  {
    code: '518880', name: '华安黄金易ETF', shortName: '华安黄金ETF', kind: 'etf',
    nav: 6.842, changePct: 0.36, volatility: 0.8,
    company: '华安基金管理有限公司', manager: '许之彦', benchmark: '上海黄金交易所Au99.99现货实盘合约',
    scale: '486.2亿元（截止至 2026-09-30）', shareScale: '71.1亿份', establishDate: '2013-07-18',
  },
];

/** 场外联接 / 指数基金：只有净值，走申购赎回 */
const OTC_SEEDS: FundSeed[] = [
  {
    code: '011608', name: '易方达上证科创板50成份ETF联接A', shortName: '易方达科创板50联接A', kind: 'otc',
    nav: 0.918, changePct: -1.09, volatility: 1.5,
    company: '易方达基金管理有限公司', manager: '成曦', benchmark: '上证科创板50成份指数',
    scale: '62.4亿元（截止至 2026-09-30）', shareScale: '68.0亿份', establishDate: '2021-05-25',
  },
  {
    code: '011609', name: '易方达上证科创板50成份ETF联接C', shortName: '易方达科创板50联接C', kind: 'otc',
    nav: 0.913, changePct: -1.11, volatility: 1.5,
    company: '易方达基金管理有限公司', manager: '成曦', benchmark: '上证科创板50成份指数',
    scale: '38.1亿元（截止至 2026-09-30）', shareScale: '41.7亿份', establishDate: '2021-05-25',
    shareClass: 'C',
  },
  {
    code: '011610', name: '华泰柏瑞上证科创板50成份ETF联接A', shortName: '华泰柏瑞科创板50联接A', kind: 'otc',
    nav: 0.940, changePct: -1.05, volatility: 1.5,
    company: '华泰柏瑞基金管理有限公司', manager: '柳军', benchmark: '上证科创板50成份指数',
    scale: '21.7亿元（截止至 2026-09-30）', shareScale: '23.1亿份', establishDate: '2021-06-08',
  },
  {
    code: '011611', name: '华泰柏瑞上证科创板50成份ETF联接C', shortName: '华泰柏瑞科创板50联接C', kind: 'otc',
    nav: 0.927, changePct: -1.07, volatility: 1.5,
    company: '华泰柏瑞基金管理有限公司', manager: '柳军', benchmark: '上证科创板50成份指数',
    scale: '12.5亿元（截止至 2026-09-30）', shareScale: '13.5亿份', establishDate: '2021-06-08',
    shareClass: 'C',
  },
  {
    code: '011612', name: '华夏科创50ETF联接A', shortName: '华夏科创50联接A', kind: 'otc',
    nav: 0.948, changePct: -1.02, volatility: 1.5,
    company: '华夏基金管理有限公司', manager: '荣膺', benchmark: '上证科创板50成份指数',
    scale: '45.9亿元（截止至 2026-09-30）', shareScale: '48.4亿份', establishDate: '2021-06-22',
  },
  {
    code: '011613', name: '华夏科创50ETF联接C', shortName: '华夏科创50联接C', kind: 'otc',
    nav: 0.934, changePct: -1.04, volatility: 1.5,
    company: '华夏基金管理有限公司', manager: '荣膺', benchmark: '上证科创板50成份指数',
    scale: '30.2亿元（截止至 2026-09-30）', shareScale: '32.3亿份', establishDate: '2021-06-22',
    shareClass: 'C',
  },
  {
    code: '007339', name: '易方达沪深300ETF联接A', shortName: '易方达沪深300联接A', kind: 'otc',
    nav: 1.648, changePct: -0.32, volatility: 0.9,
    company: '易方达基金管理有限公司', manager: '余海燕', benchmark: '沪深300指数',
    scale: '82.3亿元（截止至 2026-09-30）', shareScale: '49.9亿份', establishDate: '2019-05-06',
  },
  {
    code: '007340', name: '易方达沪深300ETF联接C', shortName: '易方达沪深300联接C', kind: 'otc',
    nav: 1.632, changePct: -0.34, volatility: 0.9,
    company: '易方达基金管理有限公司', manager: '余海燕', benchmark: '沪深300指数',
    scale: '51.7亿元（截止至 2026-09-30）', shareScale: '31.7亿份', establishDate: '2019-05-06',
    shareClass: 'C',
  },
  {
    code: '000961', name: '天弘沪深300ETF联接A', shortName: '天弘沪深300联接A', kind: 'otc',
    nav: 1.524, changePct: -0.30, volatility: 0.9,
    company: '天弘基金管理有限公司', manager: '张子法', benchmark: '沪深300指数',
    scale: '96.4亿元（截止至 2026-09-30）', shareScale: '63.3亿份', establishDate: '2015-01-20',
  },
  {
    code: '001548', name: '天弘上证50指数A', shortName: '天弘上证50指数A', kind: 'otc',
    nav: 1.342, changePct: 0.18, volatility: 0.8,
    company: '天弘基金管理有限公司', manager: '张子法', benchmark: '上证50指数',
    scale: '38.6亿元（截止至 2026-09-30）', shareScale: '28.8亿份', establishDate: '2015-06-02',
  },
  {
    code: '161725', name: '招商中证白酒指数A', shortName: '招商中证白酒A', kind: 'otc',
    nav: 0.862, changePct: -1.42, volatility: 1.4,
    company: '招商基金管理有限公司', manager: '侯昊', benchmark: '中证白酒指数',
    scale: '128.5亿元（截止至 2026-09-30）', shareScale: '149.1亿份', establishDate: '2015-05-27',
  },
  {
    code: '003096', name: '中欧医疗健康混合A', shortName: '中欧医疗健康A', kind: 'otc',
    nav: 1.784, changePct: -0.94, volatility: 1.3,
    company: '中欧基金管理有限公司', manager: '葛兰', benchmark: '中证医药卫生指数',
    scale: '156.2亿元（截止至 2026-09-30）', shareScale: '87.6亿份', establishDate: '2016-09-29',
    managementFee: '1.50%/年', custodyFee: '0.25%/年',
  },
  {
    code: '005827', name: '易方达蓝筹精选混合', shortName: '易方达蓝筹精选', kind: 'otc',
    nav: 2.146, changePct: 0.62, volatility: 1.2,
    company: '易方达基金管理有限公司', manager: '张坤', benchmark: '沪深300指数',
    scale: '268.9亿元（截止至 2026-09-30）', shareScale: '125.3亿份', establishDate: '2018-09-05',
    managementFee: '1.20%/年', custodyFee: '0.25%/年',
  },
  {
    code: '110022', name: '易方达消费行业股票', shortName: '易方达消费行业', kind: 'otc',
    nav: 3.412, changePct: 0.28, volatility: 1.1,
    company: '易方达基金管理有限公司', manager: '萧楠', benchmark: '中证主要消费指数',
    scale: '89.7亿元（截止至 2026-09-30）', shareScale: '26.3亿份', establishDate: '2010-08-20',
    managementFee: '1.50%/年', custodyFee: '0.25%/年',
  },
  {
    code: '519674', name: '银河创新成长混合A', shortName: '银河创新成长A', kind: 'otc',
    nav: 3.658, changePct: 1.24, volatility: 1.6,
    company: '银河基金管理有限公司', manager: '郑巍山', benchmark: '沪深300指数',
    scale: '42.1亿元（截止至 2026-09-30）', shareScale: '11.5亿份', establishDate: '2010-12-29',
    managementFee: '1.50%/年', custodyFee: '0.25%/年',
  },
];

/**
 * 完整标的池：16 只场内 ETF + 15 只场外基金 = 31 只。
 *
 * 数量刻意做多：自选列表要能滚、搜索要能命中多页、
 * 持仓和交易记录要能覆盖「同标的多次买卖」，所以标的池不能只有个位数。
 */
export const FUNDS: MockFund[] = [...ETF_SEEDS, ...OTC_SEEDS].map(buildFund);

const FUND_MAP = new Map(FUNDS.map((f) => [f.code, f]));

/** 按代码取基金，未收录时给出一个占位基金（保证任何代码都不会崩） */
export function fundOf(code: string): MockFund {
  return (
    FUND_MAP.get(code) || {
      code,
      name: `${code} 基金`,
      shortName: `${code} 基金`,
      kind: /^0/.test(code) ? 'otc' : 'etf',
      nav: 1,
      changePct: 0,
      volatility: 1,
      company: '暂无数据',
      manager: '暂无数据',
      benchmark: '暂无数据',
      trackingTarget: '暂无数据',
      scale: '暂无数据',
      shareScale: '暂无数据',
      establishDate: '2020-01-01',
      managementFee: '暂无数据',
      custodyFee: '暂无数据',
      purchaseFee: '暂无数据',
      redemptionFee: '暂无数据',
    }
  );
}

// ==================== 日期工具 ====================

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

/** Date → "YYYY-MM-DD" */
export function formatDate(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

/** Date → "YYYY-MM-DD HH:mm:ss" */
export function formatDateTime(d: Date): string {
  return `${formatDate(d)} ${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
}

/** 今天是周末时，行情日期应回退到最近一个交易日 */
export function lastTradingDay(): string {
  const cursor = new Date();
  cursor.setHours(0, 0, 0, 0);
  while (cursor.getDay() === 0 || cursor.getDay() === 6) {
    cursor.setDate(cursor.getDate() - 1);
  }
  return formatDate(cursor);
}

/**
 * 最近 count 个交易日（升序）
 * @description 跳过周六周日；不含节假日（mock 场景足够）
 */
export function recentTradingDays(count: number): string[] {
  const days: string[] = [];
  const cursor = new Date();
  cursor.setHours(0, 0, 0, 0);
  while (days.length < count) {
    const dow = cursor.getDay();
    if (dow !== 0 && dow !== 6) days.push(formatDate(cursor));
    cursor.setDate(cursor.getDate() - 1);
  }
  return days.reverse();
}

// ==================== 可复现随机 ====================

/** FNV-1a：把字符串映射成 32 位种子 */
function hashSeed(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** mulberry32：同一 seed 永远产出同一串 [0,1) 随机数 */
function createRandom(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * 按字符串种子生成可复现随机数发生器
 *
 * mock 里的随机必须是「看起来随机、实际固定」的：
 * 用 Math.random() 会导致每次进入页面数据都变，无法复现问题、也无法截图对比。
 */
export function seededRandom(key: string): () => number {
  return createRandom(hashSeed(key));
}

/** 四舍五入到指定小数位，返回 number */
export function round(value: number, digits = 4): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

// ==================== 历史序列 ====================

interface DailyBar {
  date: string;
  close: number;
  prevClose: number;
  open: number;
  high: number;
  low: number;
  volume: number;
  amount: number;
  /** 当日涨跌幅（%） */
  growth: number;
}

const SERIES_DAYS = 250;
const seriesCache = new Map<string, DailyBar[]>();

/**
 * 构造一只基金最近 250 个交易日的日线序列
 *
 * 关键点：**从最新一天往前推**，保证
 *   · 最后一天 close === fund.nav
 *   · 最后一天 growth === fund.changePct
 * 这样详情页主价格、自选列表价格、K 线最后一根收盘价能对上。
 */
function buildSeries(fund: MockFund): DailyBar[] {
  const cached = seriesCache.get(fund.code);
  if (cached) return cached;

  const dates = recentTradingDays(SERIES_DAYS);
  const random = createRandom(hashSeed(fund.code));
  // 从今天的价格往回滚，随机游走生成历史收盘价
  const closes: number[] = new Array(dates.length);
  closes[dates.length - 1] = fund.nav;

  for (let i = dates.length - 2; i >= 0; i--) {
    // 反向复利：明天的 close = 今天的 close * (1 + g)，所以今天 = 明天 / (1 + g)
    const step = (random() - 0.5) * 2 * fund.volatility;
    const growth = i === dates.length - 2 ? fund.changePct : step;
    closes[i] = closes[i + 1] / (1 + growth / 100);
  }

  const bars: DailyBar[] = dates.map((date, i) => {
    const close = round(closes[i], 4);
    const prevClose = i === 0 ? round(close / (1 + fund.changePct / 100), 4) : round(closes[i - 1], 4);
    const base = fund.nav || 1;
    const open = round(prevClose * (1 + (random() - 0.5) * 0.006), 4);
    const high = round(Math.max(open, close) * (1 + random() * 0.006), 4);
    const low = round(Math.min(open, close) * (1 - random() * 0.006), 4);
    const volume = Math.round(base * 1e6 * (0.6 + random() * 1.4));
    return {
      date,
      close,
      prevClose,
      open,
      high,
      low,
      volume,
      amount: round(volume * close, 2),
      growth: round(prevClose ? ((close - prevClose) / prevClose) * 100 : 0, 2),
    };
  });

  // 最后一天强制对齐基金定义，避免浮点误差导致展示值与定义值差 0.001
  const last = bars[bars.length - 1];
  last.close = fund.nav;
  last.growth = fund.changePct;
  last.prevClose = round(fund.nav / (1 + fund.changePct / 100), 4);
  last.high = round(Math.max(last.high, last.close, last.open), 4);
  last.low = round(Math.min(last.low, last.close, last.open), 4);

  seriesCache.set(fund.code, bars);
  return bars;
}

/** 最近 days 天日线（升序） */
export function dailyBars(code: string, days: number): DailyBar[] {
  const bars = buildSeries(fundOf(code));
  return bars.slice(Math.max(0, bars.length - days));
}

/** 某只基金最新一根日线 */
export function latestBar(code: string): DailyBar {
  const bars = buildSeries(fundOf(code));
  return bars[bars.length - 1];
}

// ==================== 各接口的响应构造 ====================

/** 分时分钟标签：09:30-11:30 + 13:01-15:00，共 241 个点（A 股真实节奏） */
function minuteLabels(): string[] {
  const labels: string[] = [];
  const push = (startHour: number, startMinute: number, count: number) => {
    let h = startHour;
    let m = startMinute;
    for (let i = 0; i < count; i++) {
      labels.push(`${pad2(h)}:${pad2(m)}`);
      m += 1;
      if (m === 60) {
        m = 0;
        h += 1;
      }
    }
  };
  push(9, 30, 121);
  push(13, 1, 120);
  return labels;
}

/** 构造分时行情（/api/market/intraday/:code） */
export function intradayOf(code: string): Record<string, unknown> {
  const fund = fundOf(code);
  const bar = latestBar(code);
  const labels = minuteLabels();
  const random = createRandom(hashSeed(`${code}:${bar.date}`));
  const lastIndex = labels.length - 1;

  // 先随机游走，再做线性校正，保证最后一个点精确落在最新价上
  const raw: number[] = [];
  let price = bar.open;
  const drift = (bar.close - bar.open) / lastIndex;
  for (let i = 0; i < labels.length; i++) {
    price += drift + (random() - 0.5) * bar.prevClose * 0.0016;
    raw.push(price);
  }
  const gap = bar.close - raw[lastIndex];
  const items = raw.map((value, i) => {
    const adjusted = round(value + (gap * i) / lastIndex, 4);
    const volume = Math.round((bar.volume / labels.length) * (0.4 + random() * 1.2));
    return {
      time: labels[i],
      price: adjusted,
      avg_price: round(bar.open + (bar.close - bar.open) * (i / lastIndex), 4),
      volume,
      amount: round(volume * adjusted, 2),
      change_pct: round(((adjusted - bar.prevClose) / bar.prevClose) * 100, 2),
    };
  });

  const prices = items.map((it) => it.price);
  return {
    code,
    name: fund.name,
    date: bar.date,
    prev_close: bar.prevClose,
    open: bar.open,
    current: bar.close,
    high: round(Math.max(...prices), 4),
    low: round(Math.min(...prices), 4),
    change_pct: fund.changePct,
    total_volume: items.reduce((sum, it) => sum + (it.volume || 0), 0),
    total_amount: round(items.reduce((sum, it) => sum + (it.amount || 0), 0), 2),
    data_source: 'mock',
    items,
  };
}

/** 构造 K 线（/api/market/kline/:code） */
export function klineOf(code: string, limit: number): Record<string, unknown> {
  const fund = fundOf(code);
  const bars = dailyBars(code, Math.max(1, Math.min(limit, SERIES_DAYS)));
  return {
    code,
    name: fund.name,
    period: 'daily',
    total: bars.length,
    items: bars.map((bar) => ({
      date: bar.date,
      open: bar.open,
      close: bar.close,
      high: bar.high,
      low: bar.low,
      volume: bar.volume,
      amount: bar.amount,
      amplitude: round(((bar.high - bar.low) / bar.prevClose) * 100, 2),
      change_pct: bar.growth,
      change: round(bar.close - bar.prevClose, 4),
      turnover_rate: round(0.6 + (bar.volume % 1000) / 400, 2),
    })),
  };
}

/** 构造历史净值（/api/market/detail/:code 的 nav_history） */
export function navHistoryOf(code: string, limit = 120): Record<string, unknown>[] {
  return dailyBars(code, limit)
    .slice()
    .reverse()
    .map((bar) => ({
      fund_code: code,
      date: bar.date,
      nav: bar.close,
      accumulated_nav: round(bar.close * 1.18, 4),
      daily_growth: bar.growth,
    }));
}

/** 构造基金详情（/api/market/detail/:code） */
export function detailOf(code: string): Record<string, unknown> {
  const fund = fundOf(code);
  return {
    code,
    full_name: fund.name,
    short_name: fund.shortName,
    fund_type: fund.kind === 'etf' ? '股票型 ETF' : '联接基金',
    issue_date: fund.establishDate,
    establish_date: fund.establishDate,
    net_asset_scale: fund.scale,
    share_scale: fund.shareScale,
    manager_company: fund.company,
    custodian: '中国证券登记结算有限责任公司',
    fund_manager: fund.manager,
    dividend_history: '近一年未分红',
    management_fee: fund.managementFee,
    custody_fee: fund.custodyFee,
    subscription_fee: fund.purchaseFee,
    purchase_fee: fund.purchaseFee,
    redemption_fee: fund.redemptionFee,
    benchmark: fund.benchmark,
    tracking_target: fund.trackingTarget,
    nav_history: navHistoryOf(code, 120),
    source: 'mock',
  };
}

/** 搜索结果项：场内带实时价，场外带最新净值 */
export function searchItemOf(fund: MockFund): Record<string, unknown> {
  const bar = latestBar(fund.code);
  if (fund.kind === 'etf') {
    return {
      code: fund.code,
      name: fund.name,
      price: bar.close,
      change: round(bar.close - bar.prevClose, 4),
      change_pct: bar.growth,
      fund_type: '股票型 ETF',
      net_asset_scale: undefined,
      management_fee: 0.005,
      tracking_target: fund.trackingTarget,
      // 场内标的没有场外申购资格：不下发 subscribe_status，前端据此保持 unknown
      // （不显示申购标签、不臆造「不支持」）。
      data_source: 'market_quote',
    };
  }
  return {
    code: fund.code,
    name: fund.name,
    nav: bar.close,
    nav_date: bar.date,
    fund_type: '联接基金',
    tracking_target: fund.trackingTarget,
    // 与后端 /market/search 一致：准入字段随搜索结果下发
    subscribe_status: '开放申购',
    min_purchase_amount: 10,
    max_purchase_amount: null,
    data_source: 'fund_detail',
  };
}

/** 按关键词搜索标的（代码前缀 / 代码包含 / 名称包含） */
export function searchFunds(keyword: string, topN: number): Record<string, unknown>[] {
  const kw = keyword.trim();
  if (!kw) return [];
  const lower = kw.toLowerCase();
  return FUNDS.filter(
    (fund) => fund.code.includes(kw) || fund.name.toLowerCase().includes(lower) || fund.shortName.toLowerCase().includes(lower),
  )
    .slice(0, topN)
    .map(searchItemOf);
}
