<template>
  <view class="page-container">
    <view class="page-header" :style="headerStyle">
      <button class="back" aria-label="返回上一页" @tap="goBack">‹</button>
      <view class="header-fund">
        <text class="header-name">{{ fundName }}</text>
      </view>
      <text class="status-tag">{{ followed ? '已自选' : '未自选' }}</text>
    </view>

    <scroll-view class="content" scroll-y :scroll-into-view="scrollTarget" scroll-with-animation>
      <view class="page-body">
      <view v-if="loading" class="state-card"><view class="loading-dot"></view><text>正在加载基金数据...</text></view>
      <view v-else-if="error" class="state-card">
        <text class="state-title">基金数据暂不可用</text>
        <text class="state-description">{{ error }}</text>
        <button class="retry-btn" @tap="load">重新加载</button>
      </view>
      <template v-else-if="detail || canLoadMarket">
        <view class="card summary-card">
          <view class="summary-heading">
            <view class="summary-identity"><text class="fund-name">{{ fundName }}</text><text class="fund-code">{{ code }} · {{ canLoadMarket ? '场内 ETF' : '场外基金' }}</text></view>
          </view>
          <view class="fund-tags"><text class="tag">{{ info.fund_type || '类型暂无数据' }}</text><text class="tag tag-muted">{{ riskLabel }}</text></view>
          <view class="price-hero">
            <view><text class="stat-label">{{ canLoadMarket ? (quote ? '实时行情价格（元）' : '最近收盘价（元）') : '单位净值（元）' }}</text><text class="hero-number" :class="[changeClass(dailyChange), { 'hero-empty': primaryValue == null }]">{{ formatNumber(primaryValue, canLoadMarket ? 3 : 4) }}</text></view>
            <view class="hero-change"><text class="stat-label">涨跌金额 / 涨跌幅</text><text :class="changeClass(dailyChange)">{{ formatSignedNumber(dailyAmount, canLoadMarket ? 3 : 4) }}</text><text :class="changeClass(dailyChange)">{{ formatSignedPercent(dailyChange) }}</text></view>
          </view>
          <view class="summary-stats">
            <view class="summary-stat"><text class="stat-label">近1年涨跌幅</text><text class="summary-number" :class="[changeClass(yearChange), { 'number-empty': yearChange == null }]">{{ formatSignedPercent(yearChange) }}</text></view>
            <view class="summary-stat"><text class="stat-label">日涨跌幅</text><text class="summary-number" :class="[changeClass(dailyChange), { 'number-empty': dailyChange == null }]">{{ formatSignedPercent(dailyChange) }}</text></view>
            <view class="summary-stat"><text class="stat-label">单位净值</text><text class="summary-number" :class="{ 'number-empty': !latestNavItem }">{{ latestNav }}</text><text class="stat-sub">净值日期 {{ latestNavDate }}</text></view>
          </view>
          <text class="update">{{ canLoadMarket ? '行情日期' : '净值日期' }}：{{ canLoadMarket ? quote?.data_date || latestKline?.date || '暂无数据' : latestNavDate }}</text>
          <text v-if="marketError" class="data-note request-warning">{{ marketError }}</text>
          <view v-if="quote || latestKline" class="intraday-grid">
            <view v-for="field in quoteFields" :key="field.label"><text class="mini-value">{{ formatNumber(field.value, 3) }}</text><text class="stat-label">{{ field.label }}</text></view>
          </view>
        </view>

        <view id="performance" class="card performance-card">
          <view class="section-heading"><text class="section-title">业绩表现</text><text class="section-note">{{ canLoadMarket ? '行情 / 净值' : '历史净值' }}</text></view>
          <view class="metric-tabs">
            <button v-for="item in metrics" :key="item.key" class="metric-tab" :class="{ active: metric === item.key }" :aria-selected="metric === item.key" :aria-label="item.label" @tap="metric = item.key">{{ item.label }}</button>
          </view>
          <text class="performance-subtitle">{{ selectedPeriodLabel }}{{ metric === 'growth' ? '涨跌幅' : '单位净值' }}</text>
          <view class="comparison-grid">
            <view><view class="comparison-label"><view class="legend-line"></view><text>本基金</text></view><text class="comparison-value" :class="[metric === 'growth' ? changeClass(intervalChange) : '', { 'muted-value': metric === 'growth' ? intervalChange == null : !latestNavItem }]">{{ metric === 'growth' ? formatSignedPercent(intervalChange) : latestNav }}</text></view>
            <view><view class="comparison-label"><view class="legend-line index-line"></view><text>对应指数</text></view><text class="comparison-value muted-value">暂无数据</text></view>
            <view><view class="comparison-label"><view class="legend-line peer-line"></view><text>同类平均</text></view><text class="comparison-value muted-value">暂无数据</text></view>
          </view>
          <text v-if="info.tracking_target" class="index-description">对应指数：{{ info.tracking_target }}（暂无对比走势）</text>
          <view class="chart-frame">
          <view v-if="klineLoading && canLoadMarket && metric === 'growth'" class="chart-state">走势加载中...</view>
          <view v-else-if="chartPoints.length < 2" class="chart-state"><view class="empty-chart-icon"><view></view><view></view><view></view></view><text>暂无数据</text><text class="empty-sub">{{ chartPoints.length === 1 ? '仅有一个数据点，暂无法展示走势' : '当前区间暂无可展示的历史数据' }}</text></view>
          <canvas v-else canvas-id="etf-kline" id="etf-kline" class="chart" :style="{ height: `${chartHeight}px` }" :width="chartWidth" :height="chartHeight"></canvas>
          <view v-if="chartPoints.length > 1" class="chart-dates"><text>{{ chartPoints[0].date }}</text><text>{{ chartPoints[chartPoints.length - 1].date }}</text></view>
          </view>
          <view class="period-tabs"><button v-for="item in periods" :key="item.months" class="period-tab" :class="{ selected: periodMonths === item.months }" :aria-selected="periodMonths === item.months" @tap="periodMonths = item.months">{{ item.label }}</button></view>
          <text v-if="usesKline && klineError" class="data-note request-warning">{{ klineError }}</text>
          <text class="data-note">{{ chartNote }}</text>
          <text v-if="unverifiedNav" class="data-note request-warning">净值数据暂无法核验所属基金，暂不展示，请以基金正式披露为准。</text>
          <button class="history-link" @tap="showHistory">查看历史净值 <text>›</text></button>
        </view>

        <view v-if="detail" id="profile" class="card">
          <view class="section-heading"><text class="section-title">基金档案</text><text class="section-note">基本信息</text></view>
          <view class="profile-grid"><view><text class="stat-label">成立时间</text><text class="highlight-value">{{ establishmentDate }}</text></view><view><text class="stat-label">基金规模</text><text class="highlight-value">{{ fundScale }}</text></view><view><text class="stat-label">持有人数</text><text class="highlight-value">暂无数据</text></view></view>
          <text v-if="scaleDate" class="data-note">基金规模截至 {{ scaleDate }}</text>
          <text class="sub-heading">基金经理</text>
          <view v-for="manager in managers" :key="manager" class="manager-card">
            <view class="manager-heading"><view class="manager-identity"><view class="manager-avatar">{{ manager === '暂无数据' ? '—' : manager.slice(0, 1) }}</view><text class="manager-name">{{ manager }}</text></view><text class="tag tag-muted">从业时间：暂无数据</text></view>
            <view class="manager-grid"><view><text class="stat-label">年均回报</text><text class="highlight-value">暂无数据</text></view><view><text class="stat-label">任职区间</text><text class="highlight-value">暂无数据</text></view><view><text class="stat-label">任职回报</text><text class="highlight-value">暂无数据</text></view></view>
          </view>
          <view class="company-row"><text class="info-label">基金公司</text><text class="company-name">{{ info.manager_company || '暂无数据' }}</text></view>
          <view v-for="field in infoFields" :key="field.label" class="info-row"><text class="info-label">{{ field.label }}</text><text class="info-value">{{ field.value || '暂无数据' }}</text></view>
        </view>

        <view id="holdings" class="card">
          <view class="section-heading"><text class="section-title">持仓分布</text><text class="section-note">基金组合</text></view>
          <view class="allocation-section"><view class="allocation-placeholder"><text>资产配置</text><text>暂无数据</text></view><view class="allocation-list"><view v-for="(asset, index) in assetLabels" :key="asset" class="allocation-row"><view class="asset-swatch" :class="`asset-${index}`"></view><text>{{ asset }}</text><text class="allocation-value">暂无数据</text></view></view></view>
          <view class="holding-tabs"><button v-for="tab in holdingTabs" :key="tab" :class="{ active: holdingTab === tab }" @tap="holdingTab = tab">{{ tab }}</button></view>
          <view class="holding-table-head"><text class="holding-name-col">名称 / 代码</text><text v-if="holdingTab !== 'ETF 持仓'" class="holding-change-col">涨跌幅</text><text>占净值比</text></view>
          <view class="holding-table-empty"><text>暂无数据</text><text class="empty-sub">暂未提供本基金{{ holdingTab }}披露数据</text></view>
          <button class="holding-explanation" :aria-expanded="holdingNoteOpen" @tap="holdingNoteOpen = !holdingNoteOpen">持仓数据说明 <text>{{ holdingNoteOpen ? '−' : '+' }}</text></button>
          <text v-if="holdingNoteOpen" class="data-note">这里展示基金自身披露的底层资产，不包含您的模拟持仓。联接基金持有的 ETF 与该 ETF 的底层股票应分别披露，不能混用占比。</text>
        </view>

        <view id="rules" class="card">
          <view class="section-heading"><text class="section-title">交易规则</text><text class="section-note">{{ supported ? '场外模拟交易' : '交易说明' }}</text></view>
          <view class="rule-context"><text>买入流程</text><text>北京时间 · 15:00 截止</text></view>
          <view class="buy-flow"><view v-for="step in buySteps" :key="step.title" class="flow-step"><view class="step-dot"></view><text class="step-title">{{ step.title }}</text><text class="step-date">{{ step.date }}</text><text class="stat-sub">{{ step.note }}</text></view></view>
          <text class="rule-description">{{ buyTimingLabel }}</text>
          <text class="fee-title">买入费率</text>
          <view class="fee-table"><view class="fee-row fee-head"><text>项目</text><text>内容</text></view><view class="fee-row"><text>起购金额</text><text>{{ minAmountLabel }}</text></view><view v-for="row in purchaseFeeRows" :key="row.label" class="fee-row"><text>{{ row.label }}</text><text>{{ row.rateLabel }}</text></view><view v-if="!purchaseFeeRows.length" class="fee-row"><text>申购费率</text><text>暂无费率数据</text></view></view>
          <text class="fee-title">赎回费率</text>
          <view class="fee-table"><view class="fee-row fee-head"><text>持有期限</text><text>赎回费率</text></view><view v-for="row in redemptionFeeRows" :key="row.label" class="fee-row"><text>{{ row.label }}</text><text>{{ row.rateLabel }}</text></view><view v-if="!redemptionFeeRows.length" class="fee-row"><text>赎回费率</text><text>暂无费率数据</text></view></view>
          <text v-if="settleNote" class="data-note">{{ settleNote }}</text>
          <text class="data-note">费率为后端返回的平台优惠费率，未配置的档位不展示；日期为周末顺延估算，未接入法定节假日日历，实际扣费与确认时间以订单结果为准。</text>
          <text v-if="subscribeNote" class="data-note">{{ subscribeNote }}</text>
          <text v-if="!supported" class="data-note">{{ canLoadMarket ? '场内 ETF 仅支持行情与自选，以上为场外申赎规则说明。' : capability.supportStatus === 'unknown' ? '交易资格暂未核实，以上仅为规则说明，实际能否申购以提交结果为准。' : '该基金暂未开放模拟申购，以上仅为规则说明。' }}</text>
        </view>

        <view class="card">
          <view class="section-heading"><text class="section-title">常见问答</text><text class="section-note">共 3 条</text></view>
          <view v-for="(faq, index) in faqs" :key="faq.question" class="faq-item"><button class="faq-question" :aria-expanded="faqOpen[index]" @tap="faqOpen[index] = !faqOpen[index]"><text>{{ faq.question }}</text><text class="faq-sign">{{ faqOpen[index] ? '−' : '+' }}</text></button><text v-if="faqOpen[index]" class="faq-answer">{{ faq.answer }}</text></view>
        </view>
        <view class="card risk-note"><text class="risk-title">风险提示</text><text>基金净值与市场价格会随市场波动。历史表现不代表未来收益，模拟交易结果不构成投资建议。</text></view>
        <view v-if="historyOpen" id="nav-history" class="card">
          <view class="section-heading"><text class="section-title">历史净值</text><text class="section-note">最近 10 条</text></view>
          <view class="history-row table-heading"><text>日期</text><text>单位净值</text><text>日涨跌幅</text></view>
          <view v-if="!recentHistory.length" class="history-empty">暂无数据</view>
          <view v-for="item in recentHistory" :key="item.date" class="history-row"><text>{{ item.date }}</text><text>{{ formatNumber(item.nav, 4) }}</text><text :class="changeClass(item.daily_growth)">{{ formatSignedPercent(item.daily_growth) }}</text></view>
        </view>
      </template>
      </view>
    </scroll-view>

    <view class="actionbar-slot"><view class="actionbar">
      <button class="favorite-btn" :class="{ 'favorite-only': !showPurchaseEntry, followed }" :disabled="!code || loading || favoriteLoading" @tap="toggleWatchlist"><text class="favorite-star">{{ followed ? '★' : '☆' }}</text><text>{{ favoriteLoading ? '处理中...' : followed ? '取消自选' : '添加自选' }}</text></button>
      <button v-if="showPurchaseEntry" class="purchase-btn" :class="{ 'purchase-disabled': !canPurchase }" :disabled="!code || loading || !canPurchase" @tap="goPurchase">{{ purchaseLabel }}<text v-if="canPurchase"> ›</text></button>
    </view></view>
  </view>
</template>

<!-- 数据与交易操作仍使用原有接口和用户 Store。 -->

<script setup lang="ts">
import { computed, nextTick, ref, watch, getCurrentInstance } from 'vue';
import { onLoad, onShow, onHide, onUnload } from '@dcloudio/uni-app';
import { getEtfDetail, getEtfKline, getIntraday } from '@/api/modules/market';
import type { EtfDetailRaw, IntradayResponseRaw, KlineItemRaw } from '@/api/types';
import type { WatchlistItem } from '@/types/models.d';
import { useWatchlistStore } from '@/stores/watchlist';
import { useAuthStore } from '@/stores/auth';
import { useTradeCapability } from '@/composables/useTradeCapability';
import { subscribeBlockedReason, subscribeStatusLabel } from '@/types/tradeCapability';
import { formatFeeRate } from '@/types/fundTradeProfile';

const code = ref('');
const detail = ref<EtfDetailRaw | null>(null);
/** 详情接口结果：404=不在场外目录，503=目录内但净值暂不可用，null=网络/未知 */
const detailStatus = ref<number | null>(null);
const detailEmpty = ref(false);
/** 场内分时行情，由 /api/market/intraday 归一化而来 */
type MarketQuote = {
  code: string;
  name?: string;
  data_date?: string;
  price: number;
  change: number | null;
  change_pct: number | null;
  prev_close: number | null;
  open: number | null;
  high: number | null;
  low: number | null;
};
const quote = ref<MarketQuote | null>(null);
// 申购资格完全来自后端（/api/portfolio/funds），前端不再维护任何名单。
const { capability, profile, load: loadCapability } = useTradeCapability(() => code.value);
const supported = computed(() => capability.value.supportStatus === 'supported');
// 场内/场外分流：不在可申购名单内且代码属于场内段。
// load() 里 capability 与详情并发，只有两者都返回后才会读取本值，
// 避免可申购的 LOF（如 161831）在资格未知期间被误判为场内而白拉 K 线。
const canLoadMarket = computed(() => !supported.value && /^(?:5\d{5}|1[568]\d{4})$/.test(code.value));
/** 明确不支持、或已判定为场内标的（场内不能申购）时隐藏入口；未核实时保留。 */
const showPurchaseEntry = computed(() => !canLoadMarket.value && capability.value.supportStatus !== 'unsupported');
/** canSubscribe 为 null（未知）时不拦截。 */
const canPurchase = computed(() => capability.value.subscribe.canSubscribe !== false);
const purchaseLabel = computed(() => {
  const status = capability.value.subscribe.status;
  if (status === 'suspended') return '暂停申购';
  if (status === 'subscribing') return '认购期';
  return '模拟申购';
});
/** 交易规则卡片里的申购说明：状态与金额上限都来自后端，取不到就不写。 */
const subscribeNote = computed(() => {
  const cap = capability.value;
  if (cap.supportStatus !== 'supported') return '';
  const blocked = subscribeBlockedReason(cap);
  if (blocked) return blocked;
  const parts: string[] = [];
  const statusLabel = subscribeStatusLabel(cap);
  if (statusLabel) parts.push(`申购状态：${statusLabel}`);
  if (cap.subscribe.status === 'limited') {
    const max = cap.subscribe.maxDailyAmount;
    parts.push(max == null ? '单日累计上限以交易系统为准' : `单日累计申购上限 ${formatAmount(max)} 元`);
  }
  return parts.join('；');
});
const minAmountLabel = computed(() => {
  const cap = capability.value;
  if (cap.supportStatus === 'unsupported') return '不支持申购';
  if (cap.subscribe.minAmount == null) return '--';
  return `${formatAmount(cap.subscribe.minAmount)} 元`;
});
// 费率、确认节奏、风险全部直接用后端下发的事实；缺失就留空，不用默认值兜底。
const purchaseFeeRows = computed(() => profile.value.purchaseFeeRows);
const redemptionFeeRows = computed(() => profile.value.redemptionFeeRows);
const confirmDelay = computed(() => profile.value.confirmDelay);
const riskLabel = computed(() => (profile.value.riskLabel ? `风险等级：${profile.value.riskLabel}` : '风险等级：暂无数据'));
const settleNote = computed(() => {
  const delay = profile.value.redeemSettleDelay;
  return delay == null ? '' : `赎回到账：预计 T+${delay}（交易日）`;
});
// 详情可能不存在（场内标的），模板统一从这里的空对象取值，避免整页空白。
const info = computed<Partial<EtfDetailRaw>>(() => detail.value || {});
// 详情接口当前不返回 nav_history[].fund_code，净值归属由响应外壳 code 保证（load() 已逐条校验）。
// 一旦后端补齐 fund_code，自动切换为按归属过滤，避免把其他基金的净值安到当前基金上。
const navHistory = computed(() => {
  const items = detail.value?.nav_history || [];
  const tagged = items.filter(item => Boolean(item.fund_code));
  return tagged.length ? items.filter(item => item.fund_code === code.value) : items;
});
const unverifiedNav = computed(() => {
  const items = detail.value?.nav_history || [];
  const tagged = items.filter(item => Boolean(item.fund_code));
  return tagged.length > 0 && !tagged.some(item => item.fund_code === code.value);
});
const klineItems = ref<KlineItemRaw[]>([]);
const loading = ref(true);
const klineLoading = ref(false);
const error = ref('');
const marketError = ref('');
const klineError = ref('');
const watchlistStore = useWatchlistStore();
const authStore = useAuthStore();
const followed = computed(() => Boolean(code.value && watchlistStore.isFollowed(code.value)));
const instance = getCurrentInstance();
const chartWidth = ref(300);
const chartHeight = 210;
const favoriteLoading = ref(false);
const scrollTarget = ref('');
const historyOpen = ref(false);
const metric = ref<'growth' | 'nav'>('growth');
const metrics = [{ key: 'growth' as const, label: '涨跌幅' }, { key: 'nav' as const, label: '单位净值' }];
const periods = [{ months: 1, label: '近1月' }, { months: 3, label: '近3月' }, { months: 6, label: '近6月' }, { months: 12, label: '近1年' }, { months: 24, label: '近2年' }];
const periodMonths = ref(12);
const selectedPeriodLabel = computed(() => periods.find(item => item.months === periodMonths.value)?.label || '');
const assetLabels = ['基金', '现金', '债券', '股票'];
const holdingTabs = ['ETF 持仓', '股票持仓', '前十大持仓'];
const holdingTab = ref(holdingTabs[0]);
const holdingNoteOpen = ref(false);
const faqs = [
  { question: '买入后什么时候确认份额？', answer: '一般场外基金以交易日15:00为截止，之后提交顺延至下一交易日。本页的确认节奏取自该基金的后端交易规则，模拟订单按同样的确认周期处理，实际结果请在交易记录查看。节假日以后台日历为准。' },
  { question: '赎回资金多久到账？', answer: '本项目为模拟交易，赎回确认后资金计入模拟现金，不涉及银行卡到账。确认时间及费用以订单结果为准；页面费率表取自后端交易规则，仅作参考。' },
  { question: '联接基金和ETF有什么区别？', answer: '联接基金主要投资于目标ETF，通常通过基金销售渠道按净值申赎；ETF通过证券账户在交易所买卖，成交价格随市场波动。' },
];
const faqOpen = ref([true, false, false]);
const nowTimestamp = ref(Date.now());
let clockTimer: ReturnType<typeof setInterval> | undefined;
const buySteps = computed(() => calculateBuySteps(nowTimestamp.value, confirmDelay.value));
const buyTimingLabel = computed(() => {
  const now = new Date(nowTimestamp.value + 8 * 60 * 60 * 1000);
  const timing = now.getUTCDay() === 0 || now.getUTCDay() === 6 ? '周末申请顺延受理' : now.getUTCHours() >= 15 ? '15:00及之后申请顺延受理' : '15:00前申请当日受理';
  const schedule = calculateBuySchedule(nowTimestamp.value, confirmDelay.value);
  // 确认天数取不到时不写 T+N，避免把 QDII 基金说成 T+1。
  if (schedule.confirmDelay == null) return `${timing}，预计受理日 ${schedule.acceptedDate}；确认与可查看日期以后台订单结果为准。`;
  return `${timing}，预计受理日 ${schedule.acceptedDate}；预计 T+${schedule.confirmDelay} 确认份额，T+${schedule.confirmDelay + 1} 查看盈亏。`;
});
const systemInfo = uni.getSystemInfoSync();
const headerStyle = ref({ paddingTop: `${(systemInfo.statusBarHeight || 0) + 10}px`, paddingRight: '24rpx', minHeight: '52px' });
// 微信胶囊由系统绘制，给它预留空间，不复制原型的系统状态栏。
// #ifdef MP-WEIXIN
const capsule = uni.getMenuButtonBoundingClientRect();
if (capsule?.width) {
  headerStyle.value = { paddingTop: `${capsule.top}px`, paddingRight: `${systemInfo.windowWidth - capsule.left + 12}px`, minHeight: `${capsule.height + 12}px` };
}
// #endif
// 场内标的常常查不到详情（404），此时用自选里记录的基金名兜底，避免标题只剩代码。
const followedName = computed(() => watchlistStore.followList.find((item: WatchlistItem) => item.etfCode === code.value)?.etfName || '');
const fundName = computed(() => detail.value?.short_name || detail.value?.full_name || quote.value?.name || followedName.value || code.value || '基金详情');
const sortedHistory = computed(() => [...navHistory.value].filter(item => dateTimestamp(item.date) != null).sort((a, b) => dateTimestamp(a.date)! - dateTimestamp(b.date)!));
const recentHistory = computed(() => sortedHistory.value.slice(-10).reverse());
const latestNavItem = computed(() => [...sortedHistory.value].reverse().find(item => finiteNumber(item.nav) != null));
const latestKline = computed(() => [...klineItems.value].filter(item => dateTimestamp(item.date) != null).sort((a, b) => dateTimestamp(a.date)! - dateTimestamp(b.date)!).pop());
const dailyChange = computed(() => canLoadMarket.value ? (quote.value ? finiteNumber(quote.value.change_pct) : finiteNumber(latestKline.value?.change_pct)) : finiteNumber(latestNavItem.value?.daily_growth));
const primaryValue = computed(() => canLoadMarket.value ? finiteNumber(quote.value ? quote.value.price : latestKline.value?.close) : finiteNumber(latestNavItem.value?.nav));
const dailyAmount = computed(() => {
  if (canLoadMarket.value) return finiteNumber(quote.value ? quote.value.change : latestKline.value?.change);
  const latest = latestNavItem.value;
  const growth = finiteNumber(latest?.daily_growth);
  const nav = finiteNumber(latest?.nav);
  // 由同一净值记录的日增长率反算，避免将两个非连续披露日误当日涨跌。
  return nav != null && growth != null && growth > -100 ? nav - nav / (1 + growth / 100) : null;
});
const establishmentDate = computed(() => {
  const raw = detail.value?.establish_date || '';
  const match = raw.match(/\d{4}[-/年]\d{1,2}[-/月]\d{1,2}日?/);
  return match ? match[0].replace(/[年/]/g, '-').replace('月', '-').replace('日', '') : raw.split(/\s*\/\s*/)[0] || '暂无数据';
});
const fundScale = computed(() => detail.value?.net_asset_scale?.split(/[（(]/)[0].trim() || '暂无数据');
const scaleDate = computed(() => detail.value?.net_asset_scale?.match(/截止至[：:]\s*([^）)]+)/)?.[1] || '');
const managers = computed(() => {
  const names = detail.value?.fund_manager?.split(/[、,，;；]/).map(name => name.trim()).filter(Boolean) || [];
  return names.length ? names : ['暂无数据'];
});
const quoteFields = computed(() => [
  { label: quote.value ? '今开' : '开盘', value: quote.value?.open ?? latestKline.value?.open }, { label: '最高', value: quote.value?.high ?? latestKline.value?.high },
  { label: '最低', value: quote.value?.low ?? latestKline.value?.low }, { label: quote.value ? '昨收' : '收盘', value: quote.value?.prev_close ?? latestKline.value?.close },
]);

type ChartPoint = { date: string; timestamp: number; value: number };
const usesKline = computed(() => canLoadMarket.value && metric.value === 'growth' && klineItems.value.length > 0);
const allChartPoints = computed<ChartPoint[]>(() => {
  const source = usesKline.value
    ? klineItems.value.map(item => ({ date: item.date, value: item.close }))
    : sortedHistory.value.map(item => ({ date: item.date, value: item.nav }));
  return source.reduce<ChartPoint[]>((points, item) => {
    const timestamp = dateTimestamp(item.date);
    const value = finiteNumber(item.value);
    if (timestamp != null && value != null && value > 0) points.push({ date: item.date.slice(0, 10), timestamp, value });
    return points;
  }, []).sort((a, b) => a.timestamp - b.timestamp);
});
const chartPoints = computed<ChartPoint[]>(() => {
  const valid = allChartPoints.value;
  // 按最新可用数据日期向前选区间，不补造缺失日期。
  if (!valid.length) return [];
  const last = new Date(valid[valid.length - 1].timestamp);
  const day = last.getDate();
  last.setDate(1);
  last.setMonth(last.getMonth() - periodMonths.value);
  const lastDay = new Date(last.getFullYear(), last.getMonth() + 1, 0).getDate();
  last.setDate(Math.min(day, lastDay));
  return valid.filter(item => item.timestamp >= last.getTime());
});
const yearChange = computed(() => {
  const source = canLoadMarket.value ? klineItems.value.map(item => ({ date: item.date, value: item.close })) : sortedHistory.value.map(item => ({ date: item.date, value: item.nav }));
  const valid = source.filter(item => dateTimestamp(item.date) != null && (finiteNumber(item.value) ?? 0) > 0).sort((a, b) => dateTimestamp(a.date)! - dateTimestamp(b.date)!);
  if (valid.length < 2) return null;
  const latest = valid[valid.length - 1];
  const boundary = new Date(dateTimestamp(latest.date)!);
  boundary.setFullYear(boundary.getFullYear() - 1);
  const base = [...valid].reverse().find(item => dateTimestamp(item.date)! <= boundary.getTime());
  return base ? (Number(latest.value) / Number(base.value) - 1) * 100 : null;
});
const intervalChange = computed(() => {
  const points = chartPoints.value;
  return points.length < 2 ? null : (points[points.length - 1].value / points[0].value - 1) * 100;
});
const chartNote = computed(() => {
  const source = usesKline.value ? '使用K线接口返回的真实收盘价，非单位净值。' : '使用详情接口返回的历史净值。';
  const coverage = chartPoints.value.length > 1 ? `实际覆盖 ${chartPoints.value[0].date} 至 ${chartPoints.value[chartPoints.value.length - 1].date}。` : '';
  return `${source}${coverage}${metric.value === 'growth' ? '涨跌幅按区间首末数据计算，未复权，不代表含分红收益。' : ''}`;
});

watch([chartPoints, metric, loading, klineLoading], async () => {
  await nextTick();
  if (loading.value || (usesKline.value && klineLoading.value)) return;
  drawChart();
});

const latestNav = computed(() => {
  return latestNavItem.value == null ? '暂无数据' : formatNumber(latestNavItem.value.nav, 4);
});

const latestNavDate = computed(() => {
  return latestNavItem.value?.date || '暂无数据';
});

const infoFields = computed(() => [
  { label: '托管人', value: detail.value?.custodian || '' },
  { label: '跟踪标的', value: detail.value?.tracking_target || detail.value?.benchmark || '' },
  { label: '发行日期', value: detail.value?.issue_date || '' },
  { label: '份额规模', value: detail.value?.share_scale || '' },
  { label: '管理费', value: detail.value?.management_fee || annualFeeLabel(profile.value.managementFeeRate) },
  { label: '托管费', value: detail.value?.custody_fee || annualFeeLabel(profile.value.custodyFeeRate) },
  { label: '最高申购费', value: detail.value?.purchase_fee || '' },
  { label: '最高赎回费', value: detail.value?.redemption_fee || '' },
  { label: '最高认购费', value: detail.value?.subscription_fee || '' },
  { label: '分红记录', value: detail.value?.dividend_history || '' },
]);

onLoad((query) => {
  // 兼容上一版搜索回退曾传入的“110020（前端）”等展示用代码。
  const rawCode = String(query?.code || '').trim();
  code.value = rawCode.match(/^\d{6}/)?.[0] || rawCode;
  load();
});

onShow(() => {
  authStore.restoreSession();
  if (authStore.isAuthenticated) void watchlistStore.fetchFollowList();
  nowTimestamp.value = Date.now();
  if (!clockTimer) clockTimer = setInterval(() => { nowTimestamp.value = Date.now(); }, 1000);
});
function stopClock() { if (clockTimer) clearInterval(clockTimer); clockTimer = undefined; }
onHide(stopClock);
onUnload(stopClock);

async function load() {
  if (!code.value) {
    error.value = '缺少基金代码';
    loading.value = false;
    return;
  }
  loading.value = true;
  error.value = '';
  marketError.value = '';
  klineError.value = '';
  detail.value = null;
  detailStatus.value = null;
  detailEmpty.value = false;
  quote.value = null;
  klineItems.value = [];
  authStore.restoreSession();
  if (authStore.isAuthenticated) void watchlistStore.fetchFollowList();

  // 详情与申购资格并发：资格请求约 480B，但决定场内/场外分流，不能串行等待。
  await Promise.all([loadDetail(), loadCapability()]);

  if (canLoadMarket.value) {
    // 场内标的：详情只用于补基金档案，行情与走势走分时 + K 线，互不阻塞。
    await loadMarket();
    loading.value = false;
    if (!detail.value && !quote.value && !klineItems.value.length) {
      error.value = detailEmpty.value
        ? '基金详情接口未返回有效数据'
        : detailStatus.value != null
          ? getDetailErrorMessage(detailStatus.value)
          : '场内行情暂时无法获取，请检查网络后重试';
    }
    return;
  }

  // 场外基金：净值只来自详情接口，取不到就没有可展示的数据。
  loading.value = false;
  if (!detail.value) {
    error.value = detailEmpty.value ? '基金详情接口未返回有效数据' : getDetailErrorMessage(detailStatus.value);
  }
}

/** 读取基金详情；失败只记录状态，由 load() 决定是否降级为「仅场内行情」。 */
async function loadDetail() {
  try {
    const detailResult = await getEtfDetail(code.value);
    if (String(detailResult?.code).match(/^\d{6}/)?.[0] !== code.value) throw new Error('基金详情代码与请求不一致');
    if (!detailResult?.nav_history?.length && !detailResult?.short_name && !detailResult?.full_name) {
      detailEmpty.value = true;
      return;
    }
    detail.value = detailResult;
  } catch (e) {
    detailStatus.value = getHttpStatus(e);
    console.warn(`[EtfDetail] 加载详情失败: HTTP ${detailStatus.value ?? 'network'}`, e);
  }
}

/** 读取场内分时行情与 K 线；两者独立降级，任一失败不影响另一个。 */
async function loadMarket() {
  klineLoading.value = true;
  try {
    const [intradayResult, klineResult] = await Promise.allSettled([
      getIntraday(code.value),
      getEtfKline(code.value, 'daily', 600),
    ]);
    if (intradayResult.status === 'fulfilled') {
      const normalized = normalizeQuote(intradayResult.value);
      if (normalized) quote.value = normalized;
      // 非交易日或当日尚无分钟线时后端返回 200 + 全 0 摘要，这不是错误，回落到 K 线收盘价。
      else marketError.value = '暂无当日分时数据，已改用最近交易日收盘行情。';
    } else {
      marketError.value = '分时行情加载失败，可重新加载后重试。';
    }
    if (klineResult.status === 'fulfilled' && String(klineResult.value?.code).match(/^\d{6}/)?.[0] === code.value) {
      klineItems.value = klineResult.value.items || [];
    } else {
      klineError.value = klineResult.status === 'rejected' ? '历史行情加载失败，可重新加载后重试。' : '历史行情代码不匹配，未展示该数据。';
    }
  } finally {
    klineLoading.value = false;
  }
}

/** 把分时响应归一化为页面行情模型；无有效价格（全 0 摘要）时返回 null。 */
function normalizeQuote(raw: IntradayResponseRaw | null | undefined): MarketQuote | null {
  if (!raw || String(raw.code).match(/^\d{6}/)?.[0] !== code.value) return null;
  const price = finiteNumber(raw.current);
  if (price == null || price <= 0) return null;
  const prevClose = finiteNumber(raw.prev_close);
  return {
    code: raw.code,
    name: raw.name || undefined,
    data_date: raw.date,
    price,
    change: prevClose != null && prevClose > 0 ? Number((price - prevClose).toFixed(4)) : null,
    change_pct: finiteNumber(raw.change_pct),
    prev_close: prevClose,
    open: finiteNumber(raw.open),
    high: finiteNumber(raw.high),
    low: finiteNumber(raw.low),
  };
}

function drawChart() {
  if (chartPoints.value.length < 2) return;
  // 使用实际渲染宽度，解决原图固定690px在手机上被裁切的问题。
  const query = uni.createSelectorQuery();
  if (instance) query.in(instance.proxy);
  query.select('#etf-kline').boundingClientRect(async (result) => {
    if (!result || Array.isArray(result) || !result.width) return;
    chartWidth.value = result.width;
    await nextTick();
    const points = chartPoints.value;
    if (points.length < 2) return;
    const values = points.map(item => metric.value === 'growth' ? (item.value / points[0].value - 1) * 100 : item.value);
    const low = Math.min(...values);
    const high = Math.max(...values);
    const padding = (high - low) * 0.12 || Math.max(Math.abs(high) * 0.01, 0.01);
    const min = low - padding;
    const max = high + padding;
    const width = chartWidth.value;
    const left = 54, right = width - 8, top = 16, bottom = chartHeight - 18;
    const ctx = uni.createCanvasContext('etf-kline', instance?.proxy);
    ctx.clearRect(0, 0, width, chartHeight);
    ctx.setFontSize(10);
    ctx.setTextAlign('left');
    for (let index = 0; index < 5; index++) {
      const y = top + (bottom - top) * index / 4;
      const tick = max - (max - min) * index / 4;
      ctx.setFillStyle('#96908A');
      ctx.fillText(metric.value === 'growth' ? `${tick.toFixed(1)}%` : tick.toFixed(4), 0, y + 4);
      ctx.setStrokeStyle('#EEEAE3');
      ctx.setLineWidth(0.5);
      ctx.beginPath(); ctx.moveTo(left, y); ctx.lineTo(right, y); ctx.stroke();
    }
    ctx.setStrokeStyle('#BC7C24');
    ctx.setLineWidth(2);
    ctx.beginPath();
    const timeSpan = points[points.length - 1].timestamp - points[0].timestamp;
    values.forEach((value, index) => {
      const fraction = timeSpan > 0 ? (points[index].timestamp - points[0].timestamp) / timeSpan : index / (points.length - 1);
      const x = left + (right - left) * fraction;
      const y = bottom - (value - min) / (max - min) * (bottom - top);
      if (index === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    });
    ctx.stroke(); ctx.draw();
  }).exec();
}

async function toggleWatchlist() {
  if (favoriteLoading.value || !code.value) return;
  authStore.restoreSession();
  if (!authStore.isAuthenticated) {
    uni.reLaunch({ url: '/pages/login/index' });
    return;
  }
  const name = quote.value?.name || detail.value?.short_name || detail.value?.full_name;
  const wasFollowed = followed.value;
  favoriteLoading.value = true;
  try {
    const ok = wasFollowed
      ? await watchlistStore.removeFromFollow(code.value)
      : await watchlistStore.addToFollow(code.value, name || undefined);
    if (ok) uni.showToast({ title: wasFollowed ? '已取消自选' : '已添加自选', icon: 'success' });
  } finally {
    favoriteLoading.value = false;
  }
}

function goPurchase() {
  // 暂停申购/认购期由后端状态决定，前端只做入口拦截，不代替后端判断。
  if (!canPurchase.value || !code.value) return;
  const name = quote.value?.name || detail.value?.short_name || detail.value?.full_name || '';
  uni.navigateTo({
    url: `/pages/purchase/index?code=${encodeURIComponent(code.value)}&name=${encodeURIComponent(name)}`,
  });
}

function finiteNumber(value: unknown): number | null {
  if ((typeof value !== 'number' && typeof value !== 'string') || (typeof value === 'string' && !value.trim())) return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function dateTimestamp(value: string): number | null {
  const matched = /^(\d{4})[-/](\d{2})[-/](\d{2})/.exec(value);
  if (!matched) return null;
  const [, year, month, day] = matched;
  const date = new Date(Number(year), Number(month) - 1, Number(day));
  return date.getFullYear() === Number(year) && date.getMonth() === Number(month) - 1 && date.getDate() === Number(day) ? date.getTime() : null;
}

function changeClass(value: unknown) {
  const number = finiteNumber(value);
  return number == null || number === 0 ? '' : number > 0 ? 'up' : 'down';
}

async function showHistory() {
  historyOpen.value = true;
  await scrollTo('nav-history');
}

async function scrollTo(id: string) {
  scrollTarget.value = '';
  await nextTick();
  scrollTarget.value = id;
}

/** 仅处理北京时间15:00截止及周末；无交易日历接口，法定休市日不猜测。 */
function calculateBuySteps(timestamp: number, confirmDelay: number | null) {
  return calculateBuySchedule(timestamp, confirmDelay).steps;
}

/** 按北京时间估算买入流程；确认周期来自后端 confirm_delay，取不到就留空。 */
function calculateBuySchedule(timestamp: number, confirmDelay: number | null) {
  const now = new Date(timestamp + 8 * 60 * 60 * 1000);
  const submission = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const isWeekend = (date: Date) => date.getUTCDay() === 0 || date.getUTCDay() === 6;
  const nextTradingDay = (date: Date) => {
    const next = new Date(date.getTime());
    do { next.setUTCDate(next.getUTCDate() + 1); } while (isWeekend(next));
    return next;
  };
  const advanceTradingDays = (date: Date, days: number) => {
    let cursor = new Date(date.getTime());
    for (let index = 0; index < days; index += 1) cursor = nextTradingDay(cursor);
    return cursor;
  };
  let effective = new Date(submission.getTime());
  if (isWeekend(effective)) { while (isWeekend(effective)) effective.setUTCDate(effective.getUTCDate() + 1); }
  else if (now.getUTCHours() >= 15) effective = nextTradingDay(effective);
  const delay = confirmDelay == null ? null : Math.max(0, confirmDelay);
  const confirmed = delay == null ? null : advanceTradingDays(effective, delay);
  // 盈亏在确认后的下一交易日才能看到，与后端「确认日 → 可用日」的关系一致。
  const visible = confirmed ? nextTradingDay(confirmed) : null;
  const format = (date: Date) => `${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(date.getUTCDate()).padStart(2, '0')}`;
  const pendingNote = '确认周期未知';
  return {
    acceptedDate: format(effective),
    confirmDelay: delay,
    steps: [
      { title: '现在买入', date: format(submission), note: '提交申请' },
      { title: '确认份额', date: confirmed ? format(confirmed) : '--', note: delay == null ? pendingNote : `预计 T+${delay}` },
      { title: '查看盈亏', date: visible ? format(visible) : '--', note: delay == null ? pendingNote : `预计 T+${delay + 1}` },
    ],
  };
}

function formatSignedNumber(value: number | null, digits: number) {
  return value == null ? '暂无数据' : `${value >= 0 ? '+' : ''}${value.toFixed(digits)}`;
}

function formatNumber(value: number | null | undefined, digits: number): string {
  return finiteNumber(value) == null ? '暂无数据' : Number(value).toFixed(digits);
}

/** 金额展示：整数不带小数（起购 10 元而不是 10.00 元）。 */
function formatAmount(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(2);
}

/** 年费率（管理费/托管费）：0.005 → 0.5%/年；缺失返回空串，交给调用方显示「暂无数据」。 */
function annualFeeLabel(rate: number | null): string {
  if (rate == null) return '';
  if (rate === 0) return '0%/年';
  return `${formatFeeRate(rate)}/年`;
}

function formatSignedPercent(value: number | null | undefined): string {
  if (finiteNumber(value) == null) return '暂无数据';
  return `${Number(value) >= 0 ? '+' : ''}${Number(value).toFixed(2)}%`;
}

function getHttpStatus(errorValue: unknown): number | null {
  if (!errorValue || typeof errorValue !== 'object') return null;
  const statusCode = (errorValue as { statusCode?: unknown }).statusCode;
  return typeof statusCode === 'number' ? statusCode : null;
}

function getDetailErrorMessage(statusCode: number | null): string {
  if (statusCode === 400) return '基金代码格式无效';
  // 后端语义：404=目录外代码（含场内 ETF），503=目录内但历史净值暂时不可用，二者不能混为一谈。
  if (statusCode === 404) return canLoadMarket.value ? '该代码不在基金目录内，且暂无可用场内行情' : '该基金不在支持目录内（当前仅收录场外基金）';
  if (statusCode === 503) return '该基金历史净值暂时不可用，请稍后重试';
  if (statusCode != null && statusCode >= 500) return '基金详情服务暂时不可用，请稍后重试';
  if (statusCode != null) return `基金详情加载失败（HTTP ${statusCode}）`;
  return '基金详情暂时无法获取，请检查网络后重试';
}

function goBack() { uni.navigateBack({ delta: 1 }); }
</script>

<style lang="scss" scoped>
.page-container { display: flex; flex-direction: column; height: 100vh; overflow: hidden; background: #F7F4ED; color: #29251F; font-size: 26rpx; }
button { margin: 0; padding: 0; border-radius: 0; background: transparent; color: inherit; font-size: inherit; line-height: 1.4; }
button::after { border: 0; }
button[disabled] { opacity: .45; background: transparent; color: inherit; }
.page-header { flex-shrink: 0; display: flex; align-items: center; padding: 0 24rpx 16rpx; background: #F7F4ED; }
.back { flex-shrink: 0; width: 72rpx; height: 80rpx; line-height: 72rpx; text-align: left; font-size: 64rpx; font-weight: 300; }
.header-fund { flex: 1; min-width: 0; }
.header-name { display: block; font-size: 28rpx; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.status-tag { flex-shrink: 0; margin-left: 12rpx; padding: 7rpx 12rpx; border: 1rpx solid #E8D9BE; border-radius: 24rpx; color: #9D712D; font-size: 20rpx; }
.content { flex: 1; height: 0; min-height: 0; }
.page-body { padding: 12rpx 24rpx 28rpx; }
.card { padding: 32rpx; margin-bottom: 24rpx; background: #fff; border-radius: 28rpx; border: 1rpx solid #F0EBE2; }
.summary-card { padding-top: 36rpx; box-shadow: 0 8rpx 28rpx rgba(69, 51, 23, .025); }
.price-hero { display: flex; align-items: flex-end; justify-content: space-between; gap: 16rpx; padding: 30rpx 0 4rpx; }
.hero-number { display: block; margin-top: 8rpx; font-size: 68rpx; font-weight: 650; letter-spacing: -2rpx; line-height: 1.2; font-variant-numeric: tabular-nums; }
.hero-empty { font-size: 36rpx; letter-spacing: 0; color: #918A7F; }
.hero-change { flex-shrink: 0; display: flex; flex-direction: column; gap: 6rpx; text-align: right; font-size: 28rpx; font-weight: 550; font-variant-numeric: tabular-nums; }
.hero-change .stat-label { font-weight: 400; }
.stat-sub { display: block; margin-top: 8rpx; font-size: 19rpx; color: #918A7F; line-height: 1.5; }
.chart-frame { padding: 16rpx 8rpx; border: 1rpx solid #EFEAE1; border-radius: 12rpx; }
.request-warning { color: #9A6725; }
.manager-identity { display: flex; align-items: center; gap: 14rpx; }
.manager-avatar { display: flex; align-items: center; justify-content: center; width: 64rpx; height: 64rpx; border-radius: 50%; background: #EFE4CE; color: #92672B; font-size: 28rpx; }
.holding-tabs { display: flex; gap: 24rpx; margin-top: 28rpx; border-bottom: 1rpx solid #F1EEE8; }
.holding-tabs button { padding: 16rpx 0; font-size: 24rpx; color: #918A7F; }
.holding-tabs .active { border-bottom: 4rpx solid #BA812E; color: #A56E21; font-weight: 600; }
.holding-table-empty text { display: block; margin-top: 10rpx; }
.holding-explanation { display: flex; align-items: center; justify-content: space-between; width: 100%; padding: 20rpx 0 0; color: #8D7D63; font-size: 22rpx; text-align: left; }
.rule-context { display: flex; justify-content: space-between; gap: 12rpx; margin-bottom: 24rpx; font-size: 24rpx; font-weight: 550; }
.rule-context text:last-child { font-size: 20rpx; font-weight: 400; color: #918A7F; }
.summary-heading { display: flex; align-items: flex-start; justify-content: space-between; gap: 16rpx; }
.summary-identity { flex: 1; min-width: 0; }
.fund-name { display: block; font-size: 36rpx; line-height: 1.45; font-weight: 650; word-break: break-all; }
.fund-code { display: block; margin-top: 8rpx; color: #989083; font-size: 23rpx; letter-spacing: 1rpx; }
.fund-tags { display: flex; flex-wrap: wrap; gap: 10rpx; margin-top: 24rpx; }
.tag { padding: 6rpx 14rpx; border-radius: 8rpx; background: #F7F1E7; color: #9B722F; font-size: 20rpx; }
.tag-muted { color: #8A8379; background: #F6F5F2; }
.summary-stats { display: flex; align-items: flex-start; margin-top: 28rpx; padding-top: 28rpx; border-top: 1rpx solid #F1EEE8; gap: 16rpx; }
.summary-stat { flex: 1; min-width: 0; }
.stat-label { display: block; color: #918A7F; font-size: 22rpx; line-height: 1.5; }
.summary-number { display: block; margin-top: 12rpx; font-size: 34rpx; line-height: 1.5; font-weight: 600; font-variant-numeric: tabular-nums; }
.number-empty { font-size: 24rpx; color: #9A9286; line-height: 2.25; font-weight: 400; }
.up { color: #D6554D; }.down { color: #329474; }
.update { display: block; margin-top: 22rpx; color: #A0988C; font-size: 21rpx; }
.market-price-row { display: flex; justify-content: space-between; align-items: center; gap: 12rpx; margin-top: 24rpx; padding-top: 22rpx; border-top: 1rpx solid #F1EEE8; font-size: 26rpx; font-variant-numeric: tabular-nums; }
.intraday-grid { display: flex; margin-top: 28rpx; padding-top: 24rpx; border-top: 1rpx solid #F1EEE8; }
.intraday-grid > view { flex: 1; text-align: center; }
.intraday-grid > view + view { border-left: 1rpx solid #F1EEE8; }
.mini-value { display: block; font-size: 26rpx; font-weight: 500; margin-bottom: 6rpx; }
.section-heading { display: flex; align-items: center; justify-content: space-between; gap: 12rpx; margin-bottom: 24rpx; padding-bottom: 18rpx; border-bottom: 1rpx solid #EEE9E0; }
.section-title { font-size: 32rpx; font-weight: 650; }
.section-note { color: #A29A8D; font-size: 20rpx; }
.metric-tabs { display: flex; gap: 36rpx; border-bottom: 1rpx solid #F0EDE7; }
.metric-tab { position: relative; padding: 0 0 20rpx; font-size: 26rpx; color: #948C81; text-align: left; min-height: 64rpx; }
.metric-tab.active { color: #B47A24; font-weight: 600; }
.metric-tab.active::before { content: ''; position: absolute; bottom: 0; left: 0; width: 36rpx; height: 5rpx; border-radius: 4rpx; background: #BC812D; }
.performance-subtitle { display: block; margin-top: 24rpx; font-size: 24rpx; font-weight: 500; }
.comparison-grid { display: flex; gap: 12rpx; margin: 22rpx 0; }
.comparison-grid > view { flex: 1; min-width: 0; }
.comparison-label { display: flex; align-items: center; gap: 8rpx; color: #968D81; font-size: 21rpx; }
.legend-line { width: 24rpx; border-top: 4rpx solid #BC7C24; }
.index-line { border-color: #B7A488; border-top-style: dashed; }
.peer-line { border-color: #BFC3BF; border-top-style: dotted; }
.comparison-value { display: block; margin-top: 12rpx; font-size: 30rpx; font-weight: 600; font-variant-numeric: tabular-nums; }
.muted-value { color: #A39B8F; font-size: 23rpx; line-height: 1.8; font-weight: 400; }
.index-description { display: block; margin-bottom: 12rpx; color: #A39B8F; font-size: 20rpx; line-height: 1.6; }
.chart { width: 100%; display: block; }
.chart-dates { display: flex; justify-content: space-between; padding-left: 108rpx; margin-top: 8rpx; color: #9A938A; font-size: 19rpx; }
.chart-state { height: 350rpx; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 16rpx; color: #918A80; font-size: 26rpx; }
.empty-sub { display: block; font-size: 21rpx; color: #AEA69A; }
.empty-chart-icon { display: flex; align-items: flex-end; gap: 8rpx; width: 60rpx; height: 52rpx; margin-bottom: 8rpx; }
.empty-chart-icon view { width: 12rpx; height: 28rpx; background: #E9E2D6; border-radius: 4rpx; }
.empty-chart-icon view:nth-child(2) { height: 48rpx; }.empty-chart-icon view:nth-child(3) { height: 36rpx; }
.period-tabs { display: flex; margin-top: 24rpx; border: 1rpx solid #E9E0CF; border-radius: 12rpx; overflow: hidden; }
.period-tab { flex: 1; min-width: 0; padding: 20rpx 0; font-size: 22rpx; color: #817869; border-left: 1rpx solid #E9E0CF; }
.period-tab:first-child { border-left: 0; }
.period-tab.selected { color: #fff; background: #AE792D; font-weight: 600; }
.data-note { display: block; margin-top: 18rpx; color: #A39B8F; font-size: 20rpx; line-height: 1.65; }
.history-link { display: flex; align-items: center; justify-content: center; gap: 12rpx; margin-top: 22rpx; padding-top: 22rpx; min-height: 52rpx; border-top: 1rpx solid #F0EDE7; color: #A97A32; font-size: 23rpx; }
.history-link text { font-size: 32rpx; }
.profile-grid, .manager-grid { display: flex; gap: 16rpx; }
.profile-grid > view, .manager-grid > view { flex: 1; min-width: 0; }
.profile-grid { padding-bottom: 20rpx; border-bottom: 1rpx solid #F1EEE8; }
.highlight-value { display: block; margin-top: 10rpx; line-height: 1.5; font-size: 25rpx; font-weight: 500; word-break: break-all; }
.sub-heading { display: block; margin: 28rpx 0 20rpx; font-size: 25rpx; font-weight: 600; }
.manager-card { padding: 24rpx; margin-top: 16rpx; background: #FAF8F4; border: 1rpx solid #F0EAE0; border-radius: 18rpx; }
.manager-heading { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12rpx; padding-bottom: 20rpx; margin-bottom: 18rpx; border-bottom: 1rpx solid #EEE7DB; }
.manager-name { font-size: 28rpx; font-weight: 600; }
.manager-grid .highlight-value { color: #968D81; font-size: 22rpx; font-weight: 400; }
.company-row { display: flex; align-items: center; justify-content: space-between; gap: 20rpx; margin-top: 28rpx; padding: 24rpx 0; border-bottom: 1rpx solid #F1EEE8; }
.company-name { flex: 1; text-align: right; font-size: 27rpx; font-weight: 500; }
.info-row { display: flex; justify-content: space-between; align-items: flex-start; gap: 24rpx; padding: 24rpx 0; border-bottom: 1rpx solid #F1EEE8; }
.info-row:last-child { border: 0; padding-bottom: 4rpx; }
.info-label { flex-shrink: 0; width: 132rpx; font-size: 24rpx; color: #968D81; line-height: 1.6; }
.info-value { flex: 1; min-width: 0; text-align: right; font-size: 25rpx; line-height: 1.6; word-break: break-all; }
.allocation-section { display: flex; align-items: center; gap: 32rpx; padding: 16rpx 0 12rpx; }
.allocation-placeholder { flex-shrink: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10rpx; width: 208rpx; height: 208rpx; border: 16rpx solid #F0EBE2; border-radius: 50%; box-sizing: border-box; color: #A39B8F; font-size: 21rpx; }
.allocation-list { flex: 1; min-width: 0; }
.allocation-row { display: flex; align-items: center; gap: 10rpx; padding: 12rpx 0; font-size: 22rpx; }
.asset-swatch { width: 10rpx; height: 10rpx; flex-shrink: 0; border-radius: 2rpx; background: #B7A488; }
.asset-1 { background: #D0C2AC; }.asset-2 { background: #BFC3BF; }.asset-3 { background: #D9D5CB; }
.allocation-value { flex: 1; text-align: right; color: #A39B8F; font-size: 21rpx; }
.holding-table-head { display: flex; gap: 12rpx; padding: 18rpx 0; border-bottom: 1rpx solid #F1EEE8; color: #A39B8F; font-size: 21rpx; }
.holding-name-col { flex: 1; }.holding-change-col { width: 114rpx; text-align: right; }
.holding-table-empty { padding: 32rpx 0; text-align: center; color: #A39B8F; font-size: 24rpx; border-bottom: 1rpx solid #F1EEE8; }
.buy-flow { position: relative; display: flex; padding: 8rpx 0 24rpx; }
.buy-flow::before { content: ''; position: absolute; top: 19rpx; left: 16%; right: 16%; height: 2rpx; background: #EBDFC6; }
.flow-step { flex: 1; min-width: 0; text-align: center; z-index: 1; }
.step-dot { width: 16rpx; height: 16rpx; margin: 0 auto 18rpx; background: #C7974B; border: 4rpx solid #FFF; border-radius: 50%; box-sizing: content-box; }
.step-title { display: block; font-size: 24rpx; font-weight: 500; }.step-date { display: block; margin-top: 10rpx; color: #A47932; font-size: 30rpx; font-variant-numeric: tabular-nums; }
.rule-description { display: block; color: #968D80; font-size: 23rpx; line-height: 1.8; }
.fee-title { display: block; margin: 28rpx 0 16rpx; font-size: 25rpx; font-weight: 600; }
.fee-table { overflow: hidden; border: 1rpx solid #EEE9E0; border-radius: 16rpx; }
.fee-row { display: flex; align-items: center; justify-content: space-between; gap: 18rpx; padding: 22rpx; border-bottom: 1rpx solid #F0ECE5; font-size: 24rpx; }
.fee-row:last-child { border: 0; }.fee-row > text:first-child { color: #928A7E; }.fee-row > text:last-child { text-align: right; }
.fee-head { background: #FAF8F3; font-size: 21rpx; color: #928A7E; }
.fee-content { display: flex; flex-direction: column; gap: 6rpx; text-align: right; color: #AD7729; font-weight: 600; }
.fee-original { color: #A39B8F; font-size: 20rpx; font-weight: 400; }
.faq-item { border-bottom: 1rpx solid #F0ECE5; }.faq-item:last-child { border: 0; }
.faq-question { display: flex; align-items: center; justify-content: space-between; gap: 12rpx; width: 100%; min-height: 88rpx; padding: 18rpx 0; box-sizing: border-box; text-align: left; font-size: 25rpx; }
.faq-sign { flex-shrink: 0; width: 36rpx; text-align: center; color: #B68A45; font-size: 32rpx; }
.faq-answer { display: block; padding: 0 0 24rpx; color: #978D80; font-size: 23rpx; line-height: 1.9; }
.history-row { display: flex; align-items: center; padding: 22rpx 0; border-bottom: 1rpx solid #F1EEE8; font-size: 23rpx; font-variant-numeric: tabular-nums; }
.history-row text { flex: 1; text-align: right; }.history-row text:first-child { text-align: left; flex: 1.3; }
.table-heading { color: #A0998D; font-size: 21rpx; padding-top: 4rpx; }.history-row:last-child { border: 0; }
.history-empty { text-align: center; padding: 40rpx 0; color: #9C9387; }
.risk-note { color: #A49B8F; font-size: 21rpx; line-height: 1.8; }.risk-title { display: block; color: #8D8171; font-size: 23rpx; margin-bottom: 10rpx; }
.actionbar-slot { flex-shrink: 0; height: 126rpx; height: calc(126rpx + env(safe-area-inset-bottom)); }
.actionbar { position: fixed; bottom: 0; left: 0; right: 0; z-index: 30; box-sizing: border-box; height: 126rpx; height: calc(126rpx + env(safe-area-inset-bottom)); display: flex; align-items: center; gap: 20rpx; padding: 18rpx 28rpx; padding-bottom: calc(18rpx + env(safe-area-inset-bottom)); border-top: 1rpx solid #ECE6DB; background: #fff; box-shadow: 0 -4rpx 20rpx rgba(64, 46, 22, .025); }
.favorite-btn { flex: 1; display: flex; justify-content: center; align-items: center; gap: 10rpx; min-height: 88rpx; border-radius: 18rpx; color: #A2722B; font-size: 26rpx; background: #FCF5E6; }
.favorite-star { font-size: 36rpx; }.favorite-only { background: #F6E8CB; }
.purchase-btn { flex: 1.6; min-height: 88rpx; line-height: 88rpx; border-radius: 18rpx; color: #fff; background: #BB7F28; font-size: 28rpx; font-weight: 600; }.purchase-btn text { margin-left: 16rpx; font-size: 32rpx; }
.purchase-btn[disabled] { background: #BB7F28; color: #fff; }
/* 暂停申购/认购期：按钮保留在原来的位置，只作灰化说明，不隐藏入口。 */
.purchase-btn.purchase-disabled, .purchase-btn.purchase-disabled[disabled] { background: #CFC5B4; color: #FFFDF8; font-weight: 500; }
.state-card { margin-top: 24rpx; padding: 72rpx 36rpx; display: flex; flex-direction: column; align-items: center; gap: 24rpx; background: #fff; border-radius: 28rpx; color: #978D7F; text-align: center; }
.state-title { font-size: 30rpx; color: #5D5142; }.state-description { font-size: 25rpx; line-height: 1.7; }
.retry-btn { padding: 18rpx 40rpx; background: #F7EACF; color: #A36D20; border-radius: 14rpx; }
.loading-dot { width: 44rpx; height: 44rpx; border: 4rpx solid #F1E6CF; border-top-color: #BC812D; border-radius: 50%; animation: spin 1s linear infinite; }
@keyframes spin { to { transform: rotate(360deg); } }
</style>
