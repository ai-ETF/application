/**
 * ============================================
 * 认证 / 会话 mock 路由：/api/secure-chat/*
 * ============================================
 * 覆盖登录 / 注册 / 登出 / 续期 / 会话列表 / 消息列表 / 删除 / 重命名。
 *
 * 设计原则：mock 必须「自洽」。
 * 只要开了 mock，前端会调用的 secure-chat 端点就必须全部命中 mock 路由，
 * 否则会出现「登录成功 → 首页第一个真实请求 401 → 会话被清 → 弹回登录页」的假故障。
 *
 * 登录：mock 不校验账号密码，任意 3-32 位用户名 + 非空密码都能登录。
 * 演示统一用 demo / 12345678（登录页在 mock 模式下会自动预填）。
 *
 * 注意：AI 流式聊天不在 mock 范围内（开发环境由 isMockEnabled() 显式提示不支持），
 * 这里只提供历史会话与历史消息，保证会话抽屉不是空的。
 */

import type { MockRoute } from './index';
import { formatDate } from './dataset';

const MOCK_USER_ID = 'mock-user-001';
const MOCK_EXPIRES_IN = 3600;

const BASE64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/** Base64URL 编码（仅处理 ASCII，JWT payload 为 ASCII JSON） */
function base64UrlEncode(input: string): string {
  const bytes: number[] = [];
  for (let i = 0; i < input.length; i++) bytes.push(input.charCodeAt(i) & 0xff);
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i];
    const b1 = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const b2 = i + 2 < bytes.length ? bytes[i + 2] : 0;
    out += BASE64_CHARS[b0 >> 2];
    out += BASE64_CHARS[((b0 & 0x03) << 4) | (b1 >> 4)];
    out += i + 1 < bytes.length ? BASE64_CHARS[((b1 & 0x0f) << 2) | (b2 >> 6)] : '=';
    out += i + 2 < bytes.length ? BASE64_CHARS[b2 & 0x3f] : '=';
  }
  return out.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** 生成满足本地会话校验（含 exp）的假 JWT，仅用于 mock 模式 */
function createMockJwt(): string {
  const now = Math.floor(Date.now() / 1000);
  const header = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = base64UrlEncode(JSON.stringify({
    sub: MOCK_USER_ID,
    email: 'demo@ai-etf.xyz',
    iat: now,
    exp: now + MOCK_EXPIRES_IN,
  }));
  return `${header}.${payload}.mock-signature`;
}

/** 假 refresh_token。真实后端每次续期都会轮换，这里也照做，保证前端换值逻辑被走到。 */
function createMockRefreshToken(): string {
  return `mock-refresh-${Date.now().toString(36)}`;
}

/** 登录 / 续期共用的 token 载荷：字段与后端实测响应保持一致 */
function createTokenPayload() {
  return {
    access_token: createMockJwt(),
    refresh_token: createMockRefreshToken(),
    token_type: 'bearer',
    user_id: MOCK_USER_ID,
    expires_in: MOCK_EXPIRES_IN,
  };
}

// ==================== 会话与消息（可变状态） ====================

interface MockChat {
  id: string;
  user_id: string;
  title: string;
  created_at: string;
  updated_at: string;
}

interface MockMessage {
  id: string;
  chat_id: string;
  role: 'user' | 'assistant';
  content: string;
  created_at: string;
}

interface ChatSeed {
  title: string;
  /** 距今天数，用于把会话时间铺开，形成真实的「最近 vs 更早」层次 */
  daysAgo: number;
  /** 起始时间 HH:mm */
  start: string;
  /** 对话轮次：[用户提问, 助手回答]。不传则只有标题、无消息 */
  turns?: Array<[string, string]>;
}

const pad2 = (n: number) => String(n).padStart(2, '0');

function dayText(daysAgo: number): string {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - daysAgo);
  return formatDate(d);
}

/** "10:12" + 6 分钟 → "10:18"（跨小时自动进位） */
function shiftTime(time: string, deltaMinutes: number): string {
  const [h, m] = time.split(':').map(Number);
  const total = h * 60 + m + deltaMinutes;
  return `${pad2(Math.floor(total / 60) % 24)}:${pad2(total % 60)}`;
}

/**
 * 24 条会话种子
 *
 * 刻意覆盖这些边界：
 *  · 超长标题（测会话抽屉单行截断）
 *  · 极短标题（2 个字）
 *  · 同一天多条（测时间分组排序）
 *  · 一条 8 轮的会话（消息列表要能滚）
 */
const CHAT_SEEDS: ChatSeed[] = [
  {
    title: '科创50现在还能加仓吗', daysAgo: 0, start: '10:12',
    turns: [
      ['科创50最近回调了 8%，我持仓成本 1.05，现在还能加仓吗？',
        '先说结论：可以考虑分批加，但不建议一次打满。\n\n三个判断点：\n1. **仓位** —— 你目前科创50 占总资产多少？超过 30% 就不适合再加。\n2. **估值** —— 科创板 50 当前 PE 处于近三年中位数附近，不具备明显的便宜或贵。\n3. **节奏** —— 建议每下跌 3% 加一次，单次不超过总仓位的 5%。\n\n需要我按你的持仓算一下最优加仓区间吗？'],
      ['我持仓占比 22%，帮我算下。',
        '按 22% 的现有仓位，你的加仓空间大约还有 8 个百分点。\n\n以 10 万总资产算：\n- 可加仓上限：8000 元\n- 若分 3 批，每批约 2600 元\n- 对应触发点：净值再跌 3%、6%、9%\n\n超过 30% 后建议停止加仓，转而观察。'],
      ['那如果我一次性加完呢？',
        '一次性加完的风险在于「买入点不可控」。\n\n科创50 近一年最大回撤 21%，单日跌幅超过 2% 的交易日有 17 天。一次性买入后如果立刻遇到 -10% 的调整，你的浮亏会直接放大到账户层面。\n\n分批的意义不是提高收益，而是降低「买在高点」这个单一决策的影响。'],
    ],
  },
  {
    title: '红利低波和沪深300怎么选', daysAgo: 0, start: '09:05',
    turns: [
      ['红利低波和沪深300，长期定投选哪个？',
        '两者解决的问题不一样，不必二选一：\n\n- **沪深300**：宽基，跟经济整体相关，波动更大，长期弹性好。\n- **红利低波**：偏防御，现金流稳定，熊市回撤通常更小。\n\n如果只选一个，定投 5 年以上、能接受 30% 回撤，选沪深300；如果更在意持有体验，选红利低波。\n\n更常见的做法是 7:3 或 6:4 组合，两者相关性不高，能平滑净值曲线。'],
      ['我现在 100% 都是沪深300，要不要换一部分？',
        '不建议一次性换。\n\n两个理由：\n1. 换仓本身有成本（赎回费 + 空仓期）\n2. 你现在的浮盈会变成已实现收益，税和费率上都更被动\n\n更平滑的做法：把**新增定投**的方向改成「沪深300 : 红利低波 = 4 : 1」，用新钱调结构，老仓位不动。半年后自然过渡到目标比例。'],
    ],
  },
  {
    title: '帮我复盘这周的三笔交易', daysAgo: 1, start: '15:40',
    turns: [
      ['帮我复盘一下这周的三笔交易。',
        '本周三笔：买入科创50、买入红利低波、卖出沪深300。\n\n- **买入端**：两笔都是分批建仓，节奏没问题。\n- **卖出端**：沪深300 卖出时持有 2 天，收益 -2.2%，属于止损，但卖出理由记录的是「怕跌」，不是纪律触发。\n\n建议：把止损条件写成具体数字（比如 -8%），下次触发前不手动干预，避免情绪化交易。'],
      ['那我把止损设在 -8% 会不会太宽？',
        '对宽基 ETF 来说，-8% 是合理的。\n\n参考：沪深300 近三年年内最大回撤在 -18% 到 -25% 之间，单次 5% 的调整很常见。-5% 止损会被正常波动频繁扫出，反而增加交易次数。\n\n如果是行业主题基金（半导体、新能源），波动更大约 1.5 倍，止损可以放到 -12%。'],
    ],
  },
  {
    title: '定投频率改成每周还是每月更好', daysAgo: 1, start: '11:30',
    turns: [
      ['我现在是每月定投一次，改成每周会更好吗？',
        '结论：**长期收益差异很小，但每周的波动体验更好**。\n\n月度定投一年只有 12 个买点，运气成分占比高；周定投有 52 个买点，成本更接近区间均价。\n\n代价是操作次数变多。如果嫌麻烦，月定投完全够用——真正决定结果的是「是否坚持」，而不是频率。'],
    ],
  },
  {
    title: '半导体这波行情还能追吗', daysAgo: 2, start: '14:02',
    turns: [
      ['半导体最近涨了不少，现在追进去合适吗？',
        '先分清你追的是「趋势」还是「故事」。\n\n三个观察：\n- 中证半导体指数近 20 个交易日涨幅 18%，已进入短期过热区间\n- 板块整体估值分位约 72%，不算便宜\n- 成交额占全市场比重快速抬升，是典型的情绪驱动特征\n\n如果要参与，建议用「小仓位 + 定投」而不是一次性追高。周期品的回撤通常在 30% 以上。'],
    ],
  },
  {
    title: '我持仓里哪只基金和沪深300重合度最高', daysAgo: 2, start: '10:20',
    turns: [
      ['我持仓有沪深300、红利低波、消费ETF，哪只和沪深300重合度最高？',
        '按前十大权重重合度估算：\n\n1. **消费ETF**（中证主要消费）：与沪深300 重合约 12%，行业集中但成分少\n2. **红利低波**：与沪深300 重合约 28%，但加权方式不同（按股息率加权）\n3. 沪深300 本身：100%\n\n实际上真正需要担心重合的是「沪深300 + 中证A500」这类宽基叠加，你这三只的分散度是够的。'],
      ['那我还需要再加宽基吗？',
        '不需要。\n\n你已经有沪深300 覆盖大盘、红利低波覆盖价值风格、消费覆盖行业暴露，再加宽基只会提高重合度、降低分散效果。\n\n如果要补，补「缺口」更有意义：比如海外（纳指/中概）或债券，这两块你目前没有。'],
      ['海外的话纳指和中概选哪个？',
        '两者风险来源完全不同：\n\n- **纳指100**：科技龙头，和 A 股相关性低（约 0.3），但汇率和美股波动是额外变量\n- **中概互联**：中国互联网公司，和 A 股情绪相关更高，政策敏感\n\n如果目标是「分散 A 股风险」，纳指更有效；如果目标是「买中国资产的低估值」，中概更直接。\n\n常见做法是两者都配一点，各 5%-10%。'],
      ['明白了，那我先各配 5%。',
        '合理。补充两个执行细节：\n\n1. **QDII 有额度限制**，部分纳指 ETF 会溢价交易，买入前看一眼溢价率（超过 2% 就等一等）\n2. **中概波动大**，5% 的仓位跌 30% 对总资产影响约 1.5%，心理压力可控，适合作为起点\n\n配好之后建议每季度再看一次，不用频繁调整。'],
    ],
  },
  {
    title: '帮我算一下现在的仓位是不是太集中', daysAgo: 3, start: '16:15',
    turns: [
      ['我持仓 4 只，科创50 占了 45%，是不是太集中了？',
        '45% 单押一个行业主题，属于**高风险集中**。\n\n参考标准：\n- 单只基金 ≤ 20%：稳健\n- 20%-30%：积极但可控\n- >30%：集中风险显著\n\n科创50 年化波动率约 28%，是沪深300 的 1.8 倍。45% 仓位意味着账户波动几乎完全由它决定。\n\n如果不想减仓，至少做到：不再加仓 + 新增资金投到其他方向。'],
    ],
  },
  {
    title: '创业板50 和 创业板ETF 有什么区别，长期哪个更划算', daysAgo: 3, start: '13:48',
    turns: [
      ['创业板50 和 创业板ETF 有什么区别？',
        '主要差在**成分股数量和集中度**：\n\n- **创业板ETF（159915）**：跟踪创业板指数，100 只成分股，覆盖更全\n- **创业板50（159949）**：只取 50 只流动性最好的龙头，集中度更高\n\n结果就是：创业板50 弹性更大，涨得快也跌得快；创业板ETF 更均衡。\n\n费率上两者接近（管理费 0.15% vs 0.50%），创业板ETF 更低。长期定投选费率低的更占优。'],
    ],
  },
  {
    title: '黄金ETF适合现在配置吗', daysAgo: 4, start: '09:33',
    turns: [
      ['黄金ETF现在还能配吗？已经涨了很多。',
        '黄金的作用不是「赚多少」，而是「和股票不同步」。\n\n配置逻辑：\n- 黄金与 A 股相关性接近 0，5%-10% 仓位能明显降低组合波动\n- 当前位置确实偏高（近一年涨幅超 25%），一次性买入的性价比一般\n- 用定投或分批建仓更稳妥\n\n结论：如果你组合里完全没有黄金，配 5% 是合理的；已经有的不必追加。'],
    ],
  },
  {
    title: '医药已经跌了两年，还要继续拿着吗', daysAgo: 4, start: '20:07',
    turns: [
      ['医药跌了两年，我一直拿着，还要继续吗？',
        '先回答「为什么跌」，再决定「拿不拿」。\n\n医药这两年下跌有三个原因：集采压制利润、创新药融资环境收缩、前期估值过高。前两个已经在边际改善，第三个已经消化了大半（中证医疗 PE 从 60 倍回到 28 倍附近）。\n\n判断标准不是「跌了多久」，而是「买入逻辑是否还成立」。如果你的逻辑是「人口老龄化 + 长期需求」，它没有变。\n\n如果仓位过重影响心态，减到自己能睡着的位置，比死扛更实际。'],
    ],
  },
  {
    title: '什么是夏普比率', daysAgo: 5, start: '10:50',
    turns: [
      ['夏普比率是什么意思？',
        '夏普比率 = （收益 − 无风险利率）÷ 波动率。\n\n它衡量的是「每承担 1 单位波动，换来多少超额收益」。\n\n- 夏普 1 以上：不错\n- 夏普 2 以上：优秀\n- 夏普 < 0：承担了风险却没有超额收益\n\n注意它的局限：把上涨的波动和下跌的波动同等看待，所以不适合单独评价「涨得猛、跌得也猛」的品种。此时看卡玛比率（收益 ÷ 最大回撤）更直观。'],
    ],
  },
  {
    title: '用 10 万块做一个稳健组合', daysAgo: 6, start: '15:05',
    turns: [
      ['我有 10 万，想做一个稳健的组合，怎么配？',
        '先说前提：稳健的核心是「股债比例」，不是选哪只基金。\n\n一个可用的起点（股 4 : 债 6）：\n- 沪深300：2.5 万\n- 红利低波：1.5 万\n- 债券基金：5 万\n- 黄金：1 万\n\n预期年化 4%-6%，最大回撤控制在 10% 以内。\n\n如果这笔钱 3 年内要用，债券比例还应更高；如果是 5 年以上不动，股的比例可以提到 50%。'],
      ['债券基金怎么挑？',
        '三个筛选条件：\n\n1. **类型**：选纯债（中长期纯债 / 短债），不要选「二级债基」——后者含股票，会在股市下跌时一起跌\n2. **规模**：2 亿以上，避免清盘风险\n3. **历史**：近 3 年最大回撤 < 3%，年化 > 3%\n\n不要追求债基的高收益，它的作用是「降低组合波动」，不是赚钱主力。'],
      ['那这 10 万是一次性投还是分批？',
        '按你的资金性质决定：\n\n- 如果这 10 万是**存量闲钱**、5 年以上不用：可以一次性建立债的部分（债波动小），股票部分分 3-6 个月投完\n- 如果是**每月结余攒的**：直接按月定投，不用纠结\n\n最差的做法是「因为怕跌，一直放在货币基金里等」。等待本身也有机会成本。'],
      ['债的部分现在利率低，还值得买吗？',
        '值得，但要降低预期。\n\n利率下行时债基已有浮盈，未来票息收益会变薄。合理的年化预期从 4% 降到 2.5%-3.5%。\n\n如果担心利率上行，可以选**短债**（久期 1-2 年），对利率变化更不敏感，波动更小。'],
      ['好的，我先按这个比例建仓。',
        '可以。最后提醒两点：\n\n1. **建仓后不要天天看**，稳健组合的价值在 1 年以上的维度才会体现\n2. **每半年再平衡一次**：涨多的卖一点、跌多的补一点，比例回到 4:6\n\n再平衡是稳健组合里唯一需要「主动操作」的环节，别省。'],
    ],
  },
  {
    title: '中概互联的风险在哪', daysAgo: 7, start: '11:12',
    turns: [
      ['中概互联跌了这么多，风险到底在哪？',
        '三类风险，按影响排序：\n\n1. **政策风险**：平台经济监管、反垄断、数据合规，这类风险不可预测也难以定价\n2. **退市风险**：ADR 的审计底稿问题，虽有缓解但未彻底消除\n3. **基本面**：流量见顶后增速放缓，从「成长股」变成「价值股」\n\n它的赔率确实高（估值处历史低位），但胜率取决于政策，不是财报。仓位控制在 10% 以内更合适。'],
    ],
  },
  {
    title: '白酒还能回到高点吗', daysAgo: 8, start: '14:30',
    turns: [
      ['白酒还能回到 2021 年的高点吗？',
        '先拆开看：指数回到高点，需要「估值 + 盈利」同时往回走。\n\n- **估值**：中证白酒 PE 从 70 倍回到 22 倍，修复到 40 倍需要市场情绪转向\n- **盈利**：白酒销量见顶，增长靠提价和结构升级，增速已从 20% 降到个位数\n\n所以「回到高点」概率不高，「在低位震荡 + 分红回报」更现实。\n\n如果你持有是因为看好品牌护城河和现金流，逻辑还成立；如果是等回本，需要重新评估。'],
    ],
  },
  {
    title: '我想给孩子做教育金定投，选什么标的', daysAgo: 9, start: '09:20',
    turns: [
      ['孩子 3 岁，想做个 15 年的教育金定投，选什么？',
        '15 年是很长的时间，可以承担较高波动。\n\n建议结构：\n- **沪深300 或中证A500**：60%，宽基打底\n- **海外（纳指/标普）**：20%，分散单一市场\n- **债券**：20%，随孩子年龄增长逐步提高\n\n关键规则：**临近用钱前 3 年逐步把股票换成债券**，避免在熊市里被迫卖出。\n\n教育金最大的风险不是收益不够，而是「用钱时正好在市场底部」。'],
    ],
  },
  {
    title: '赎回费怎么算', daysAgo: 10, start: '16:40',
    turns: [
      ['基金赎回费是怎么算的？',
        '赎回费 = 赎回金额 × 费率，费率按**持有天数**分档。\n\n以场外基金为例：\n- 持有 < 7 天：1.5%（监管强制，惩罚性费率）\n- 7 天 - 30 天：0.75%\n- 30 天 - 1 年：0.5%\n- 1 年以上：0（多数基金）\n\n**C 类份额**通常持有 7 天以上就免赎回费，但按日收销售服务费。短炒选 C，长期持有选 A。\n\n注意：赎回费的 25% 会归入基金资产，所以对留下的持有人略有补偿。'],
    ],
  },
  {
    title: '场内 ETF 和场外联接到底差在哪', daysAgo: 12, start: '10:05',
    turns: [
      ['场内ETF和场外联接，除了交易方式还有什么区别？',
        '四个实质差异：\n\n| 维度 | 场内 ETF | 场外联接 |\n|---|---|---|\n| 交易价 | 实时撮合价，可能溢价/折价 | 每日净值，无溢价 |\n| 费用 | 佣金（万2-万3）+ 管理费 | 申购费（一折后 0.06%）+ 管理费 |\n| 到账 | T+1 可卖 | T+1 确认，T+2 可赎 |\n| 定投 | 需手动，多数券商支持自动 | 平台自动定投，更省心 |\n\n长期定投选场外更省事；大额一次性买入选场内更省费。'],
      ['那我两个都买，会有问题吗？',
        '不会，但要意识到它们跟踪的是同一个指数，**合起来仓位会叠加**。\n\n比如你场内买 5 万科创50ETF、场外买 5 万科创50联接，实际科创50 暴露是 10 万，不是 5 万。\n\n建议：同一指数只保留一个交易通道，避免自己算不清仓位。'],
      ['明白了，我统一到场外。',
        '合理，尤其是你打算长期定投的话。\n\n切换时注意：场内卖出后资金 T+1 可用，场外申购 T+1 确认，中间会有 1-2 天的空仓。如果在意这 1-2 天的涨跌，可以分两次切，不要一次性全换。'],
    ],
  },
  {
    title: '这周市场为什么跌', daysAgo: 14, start: '18:22',
    turns: [
      ['这周大盘跌了 3%，是什么原因？',
        '单周 3% 属于正常波动区间，不用过度归因。但如果要找原因，通常是这几类叠加：\n\n1. **资金面**：临近月末，流动性阶段性收紧\n2. **情绪面**：前期涨幅较大的板块获利了结\n3. **外部**：海外利率预期变化影响外资流向\n\n关键判断：**基本面有没有变**。如果盈利预期没下调，跌的是估值，反而是定投的机会。'],
    ],
  },
  {
    title: '帮我看看这只基金的费率贵不贵', daysAgo: 16, start: '11:48',
    turns: [
      ['易方达蓝筹精选的管理费 1.2%，算贵吗？',
        '对主动权益基金来说，1.2% 属于**中低水平**。\n\n市场常见区间：\n- 指数基金：0.15%-0.50%\n- 主动权益：1.2%-1.5%\n- 增强指数：0.8%-1.0%\n\n但费率不该单独看。1.2% 的主动基金如果年化超额 3%，远比 0.15% 的指数基金划算；反过来，长期跑输指数时，费率就是纯粹的损耗。\n\n判断标准：**近 3 年是否稳定跑赢基准 2% 以上**。'],
    ],
  },
  {
    title: '分批建仓和一次性买入的区别', daysAgo: 18, start: '09:58',
    turns: [
      ['手里有 5 万，应该分批买还是一次性买？',
        '学术研究和大样本回测的结论是：**一次性买入的期望收益更高**，因为市场长期向上，空仓等待有成本。\n\n但分批的价值在于**降低后悔概率**。如果你一次性买入后跌 15%，很可能中途割肉，实际收益远低于理论值。\n\n实用折中：\n- 心态稳、能承受回撤：一次性\n- 容易焦虑、第一次投资：3-6 个月分批\n\n选能让你「拿得住」的那个，而不是理论上最优的。'],
    ],
  },
  {
    title: '为什么我的收益和基金涨幅对不上', daysAgo: 20, start: '20:15',
    turns: [
      ['基金显示涨了 20%，为什么我只赚了 8%？',
        '常见四个原因，按概率排序：\n\n1. **买入时点不同**：基金涨幅是从年初算的，你可能是中途买入\n2. **分批买入摊薄**：后续买入的成本更高，拉低了整体收益率\n3. **有分红未再投**：分红除权后净值下降，现金分红不计入收益率\n4. **费用**：申购费、管理费已经扣在净值里\n\n最准确的口径是看**持仓收益率**（当前市值 ÷ 累计投入 − 1），而不是对比基金涨幅。'],
      ['我确实是分批买的，那怎么算真实收益？',
        '用**内部收益率（IRR）**，也就是资金加权收益率。\n\n简单算法：\n1. 列出每笔投入的金额和日期\n2. 加上当前市值作为「最后一笔回收」\n3. 用 XIRR 公式求出年化\n\nExcel 里 `=XIRR(现金流, 日期)` 就能算。\n\n区别在于：时间加权收益率衡量「基金好不好」，资金加权收益率衡量「你的决策好不好」。你想知道的通常是后者。'],
      ['有没有更简单的估算方法？',
        '有，用「平均成本法」粗算：\n\n真实收益率 ≈ 当前市值 ÷ 累计投入金额 − 1\n\n这个数不年化、不考虑时间价值，但足够回答「我到底赚没赚」。\n\n进阶一点，再除以持有年数得到粗略年化。误差主要来自资金投入时间不均，如果你的定投节奏稳定，误差通常在 1% 以内。'],
    ],
  },
  {
    title: '止盈点设多少合适', daysAgo: 23, start: '14:05',
    turns: [
      ['定投要不要设止盈？设多少合适？',
        '要设。定投不止盈，等于把「低买」的优势又还回去。\n\n三种常用规则：\n1. **目标收益率**：达到 30%-50% 分批止盈（适合行业主题）\n2. **估值分位**：指数 PE 分位 > 80% 时减仓\n3. **时间+收益双条件**：持有 2 年以上且收益 > 20%\n\n关键是**分批卖**：到目标先卖 1/3，再涨 10% 卖 1/3，剩下的设移动止盈。一次性清仓最容易卖飞。'],
    ],
  },
  {
    title: '港股现在值得配置吗', daysAgo: 26, start: '10:40',
    turns: [
      ['港股估值很低，现在值得配置吗？',
        '低估值是事实，但「便宜」需要催化剂才能变成收益。\n\n支撑因素：\n- 恒生指数 PE 约 9 倍，处于近十年 20% 分位\n- 股息率 4% 以上，有安全边际\n\n压制因素：\n- 流动性受美元利率影响大\n- 盈利预期仍在磨底\n\n适合的做法：作为「卫星仓位」配 5%-10%，用恒生ETF 或港股通基金，别指望短期爆发。'],
    ],
  },
  {
    title: '长期年化 10% 现实吗', daysAgo: 30, start: '21:03',
    turns: [
      ['长期年化 10% 现实吗？',
        '分标的看：\n\n- **沪深300 全收益指数**：近 20 年年化约 8%-9%\n- **标普500**：近 30 年年化约 10%（美元计价）\n- **主动基金**：能长期做到 10% 的不足 5%\n\n所以「长期年化 10%」不算离谱，但前提是：\n1. 持有周期足够长（10 年以上）\n2. 承受得住中途 30%-40% 的回撤\n3. 没有在高点一次性 all in\n\n把它当目标合理，当承诺就是骗人。'],
    ],
  },
];

const chats: MockChat[] = [];
const messages: Record<string, MockMessage[]> = {};

CHAT_SEEDS.forEach((seed, index) => {
  const id = `chat-mock-${String(index + 1).padStart(3, '0')}`;
  const date = dayText(seed.daysAgo);
  const turns = seed.turns ?? [];
  // 没有对话的会话也给一点时长，避免 created_at === updated_at 看起来像异常数据
  const span = Math.max(8, turns.length * 4);

  chats.push({
    id,
    user_id: MOCK_USER_ID,
    title: seed.title,
    created_at: `${date} ${seed.start}:00`,
    updated_at: `${date} ${shiftTime(seed.start, span)}:00`,
  });

  const list: MockMessage[] = [];
  turns.forEach(([question, answer], turnIndex) => {
    const base = shiftTime(seed.start, turnIndex * 4);
    list.push({
      id: `${id}-m${turnIndex * 2 + 1}`,
      chat_id: id,
      role: 'user',
      content: question,
      created_at: `${date} ${base}:00`,
    });
    list.push({
      id: `${id}-m${turnIndex * 2 + 2}`,
      chat_id: id,
      role: 'assistant',
      content: answer,
      created_at: `${date} ${shiftTime(seed.start, turnIndex * 4 + 2)}:00`,
    });
  });
  messages[id] = list;
});

// ==================== 路由 ====================

export const secureChatRoutes: MockRoute[] = [
  {
    method: 'POST',
    pattern: /^\/api\/secure-chat\/login$/,
    // mock 不做账号密码校验：任意 3-32 位用户名 + 非空密码都能进。
    // 密码格式校验仍由前端 useAuth 负责，这里不重复实现，避免掩盖真实校验逻辑。
    handler: () => createTokenPayload(),
  },
  {
    method: 'POST',
    pattern: /^\/api\/secure-chat\/register$/,
    handler: () => ({
      success: true,
      needs_email_confirmation: false,
      ...createTokenPayload(),
      message: '注册成功（mock）',
    }),
  },
  {
    method: 'POST',
    pattern: /^\/api\/secure-chat\/refresh$/,
    handler: () => createTokenPayload(),
  },
  {
    method: 'POST',
    pattern: /^\/api\/secure-chat\/logout$/,
    handler: () => ({ success: true }),
  },
  {
    method: 'GET',
    pattern: /^\/api\/secure-chat\/chats$/,
    handler: ({ query }) => {
      // 前端固定传 limit=50，这里真的按 limit 截断，让分页参数不是摆设
      const limit = Math.max(1, Math.min(Number(query.limit) || 50, 200));
      const sorted = [...chats].sort((a, b) => b.updated_at.localeCompare(a.updated_at));
      return {
        chats: sorted.slice(0, limit),
        total: sorted.length,
        has_more: sorted.length > limit,
      };
    },
  },
  {
    method: 'GET',
    pattern: /^\/api\/secure-chat\/chats\/([^/]+)\/messages$/,
    handler: ({ match }) => {
      const chatId = decodeURIComponent(match[1]);
      const chat = chats.find((c) => c.id === chatId);
      const list = messages[chatId] || [];
      return {
        chat_id: chatId,
        chat_title: chat?.title || '新会话',
        total: list.length,
        messages: list,
      };
    },
  },
  {
    method: 'DELETE',
    pattern: /^\/api\/secure-chat\/chats\/([^/]+)$/,
    handler: ({ match }) => {
      const chatId = decodeURIComponent(match[1]);
      const index = chats.findIndex((c) => c.id === chatId);
      if (index >= 0) chats.splice(index, 1);
      delete messages[chatId];
      return { success: true };
    },
  },
  {
    method: 'PUT',
    pattern: /^\/api\/secure-chat\/chats\/([^/]+)\/title$/,
    handler: ({ match, body }) => {
      const chatId = decodeURIComponent(match[1]);
      const chat = chats.find((c) => c.id === chatId);
      const title = String((body as any)?.title || '').trim();
      if (chat && title) {
        chat.title = title;
        chat.updated_at = `${formatDate(new Date())} ${pad2(new Date().getHours())}:${pad2(new Date().getMinutes())}:00`;
      }
      return { success: Boolean(chat && title), title: chat?.title || '' };
    },
  },
];

/** 供调试与文档引用：mock 模式的演示账号 */
export const MOCK_DEMO_ACCOUNT = { username: 'demo', password: '12345678' };
