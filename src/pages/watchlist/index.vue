/**
 * ============================================
 * 自选页 - 关注/持仓列表
 * ============================================
 * 展示用户关注的 ETF 列表和持仓信息
 *
 * 页面结构：
 * - 顶部 Tab 切换：关注 | 持仓
 * - 关注 Tab：搜索框 + ETF 列表卡片
 * - 持仓 Tab：资产总览卡片 + 持仓列表
 * - 底部导航：TabBar 组件
 *
 * 设计风格：
 * - 背景色：$color-bg-primary（温暖米色）
 * - 卡片背景：$color-bg-card
 * - 卡片边框：$color-border-card
 * - 涨：$color-up（红色）
 * - 跌：$color-down（绿色）
 */

<template>
  <view class="page-container">
    <!-- ==================== 顶部 Tab 切换 ==================== -->
    <!-- 微信胶囊由系统绘制在页面之上。Tab 区只占胶囊左侧的安全区，
         右侧用等宽占位块顶住，Tab 文字不会进入胶囊范围。 -->
    <view class="top-nav" :style="{ paddingTop: navStripTop + 'px' }">
      <view class="top-tab">
        <view
          class="tab-item"
          :class="{ 'tab-item--active': activeTab === 'follow' }"
          @tap="switchTab('follow')"
        >
          <text class="tab-text">关注</text>
          <view v-if="activeTab === 'follow'" class="tab-indicator"></view>
        </view>
        <view
          class="tab-item"
          :class="{ 'tab-item--active': activeTab === 'position' }"
          @tap="switchTab('position')"
        >
          <text class="tab-text">持仓</text>
          <view v-if="activeTab === 'position'" class="tab-indicator"></view>
        </view>
      </view>
      <!-- 胶囊占位：宽度取自 getMenuButtonBoundingClientRect，不写死机型常量 -->
      <view class="top-nav__capsule" :style="{ width: capsuleGutter + 'px' }"></view>
    </view>

    <!-- ==================== 关注列表内容 ==================== -->
    <view v-if="activeTab === 'follow'" class="content-area">
      <!-- 搜索框 -->
      <view class="search-section">
        <view class="search-bar" :class="{ 'search-bar--focused': searchFocused }">
          <SvgIcon name="search" size="36rpx" color="tertiary" />
          <input
            v-model="searchKeyword"
            class="search-input"
            type="text"
            placeholder="搜索 ETF 名称或代码"
            placeholder-class="search-placeholder"
            @focus="searchFocused = true"
            @blur="searchFocused = false"
          />
        </view>
      </view>

      <!-- 列表标题行 -->
      <view class="list-header">
        <text class="header-text header-name">标的</text>
        <text class="header-text header-price">最新价</text>
        <text class="header-text header-ytd">涨跌幅</text>
      </view>

      <!-- ETF 列表（可滚动） -->
      <scroll-view class="list-scroll" scroll-y>
        <!-- 自选列表（无搜索关键词时） -->
        <view v-if="!hasKeyword" class="etf-list">
          <view
            v-for="item in followList"
            :key="item.etfCode"
            class="swipe-row"
            @touchstart="handleSwipeStart($event, item.etfCode)"
            @touchmove="handleSwipeMove($event, item.etfCode)"
            @touchend="handleSwipeEnd(item.etfCode)"
          >
            <!-- 左滑后露出的删除操作区，默认完全隐藏在卡片后方 -->
            <view class="swipe-delete" @tap.stop="handleRemove(item)">
              <SvgIcon name="trash-2" size="34rpx" color="white" />
              <text class="swipe-delete-text">删除</text>
            </view>

            <view
              class="etf-item"
              :style="{ transform: `translateX(${swipeOffset(item.etfCode)}px)` }"
              @tap.stop="handleEtfClick(item)"
            >
              <!-- 标的信息 -->
              <view class="etf-info">
                <text class="etf-name">{{ item.etfName }}</text>
                <view class="etf-meta">
                  <view class="market-tag">{{ item.market }}</view>
                  <text class="etf-code">{{ item.etfCode }}</text>
                </view>
              </view>

              <!-- 最新价格 -->
              <view class="price-section">
                <text class="etf-price">{{ item.hasQuote ? formatPrice(item.latestPrice) : '--' }}</text>
              </view>

              <!-- 涨跌幅：与价格分开判断。后端自选接口不含涨跌幅，
                   缺失时显示 --，绝不能渲染成 +0.00%（那是虚假信息） -->
              <view class="ytd-section">
                <view v-if="item.hasChange" class="ytd-badge" :class="item.changePercent >= 0 ? 'profit' : 'loss'">
                  <text class="ytd-text">{{ formatChange(item.changePercent) }}</text>
                </view>
                <text v-else class="ytd-text muted-value">--</text>
              </view>
            </view>
          </view>
        </view>

        <!-- 搜索结果（有关键词时） -->
        <view v-else class="etf-list">
          <view
            v-for="item in searchResults"
            :key="item.code"
            class="etf-item"
            @tap="goToDetail(item.code)"
          >
            <view class="etf-info">
              <text class="etf-name">{{ item.name }}</text>
                <view class="etf-meta">
                  <view class="market-tag">{{ channelOf(item) }}</view>
                  <text class="etf-code">{{ item.code }}</text>
                  <text v-if="subscribeTag(item)" class="tradeable-label" :class="{ 'tradeable-muted': item.capability?.subscribe.canSubscribe === false }">{{ subscribeTag(item) }}</text>
                </view>
            </view>

            <view class="price-section">
              <text class="etf-price">{{ formatSearchPrice(item) }}</text>
            </view>

            <view class="ytd-section">
              <!-- 未关注 → 显示添加按钮 -->
              <view
                v-if="!isFollowed(item.code)"
                class="add-btn"
                @tap.stop="handleAdd(item)"
              >
                <text class="add-btn-text">+ 添加</text>
              </view>
              <!-- 已关注 → 置灰 -->
              <view v-else class="ytd-badge added-badge">
                <text class="ytd-text">已添加</text>
              </view>
            </view>
          </view>
        </view>

        <view v-if="hasKeyword && watchlistStore.searching" class="search-state">正在搜索基金...</view>

        <view v-if="hasKeyword && watchlistStore.searchError" class="search-state search-error">
          <text>{{ watchlistStore.searchError }}</text>
          <text class="retry" @tap="retrySearch">重新搜索</text>
        </view>

        <!-- 空状态 -->
        <view v-if="showEmpty" class="empty-state">
          <view class="empty-icon-box">
            <SvgIcon :name="hasKeyword ? 'search' : 'bookmark'" size="64rpx" color="tertiary" />
          </view>
          <text class="empty-text">{{ hasKeyword ? '未找到相关基金' : '暂无关注的 ETF' }}</text>
          <text class="empty-hint">{{ hasKeyword ? '换个关键词试试' : '搜索并添加您感兴趣的 ETF' }}</text>
        </view>

        <!-- 清空自选按钮（非搜索态且有数据时显示） -->
        <view v-if="!hasKeyword && followList.length > 0" class="clear-section">
          <view class="clear-btn" @tap="handleClearAll">
            <SvgIcon name="trash-2" size="32rpx" color="tertiary" />
            <text class="clear-btn-text">清空自选</text>
          </view>
        </view>
        <view class="scroll-bottom-placeholder"></view>
      </scroll-view>
    </view>

    <!-- ==================== 持仓列表内容 ==================== -->
    <view v-else class="content-area">
      <scroll-view class="list-scroll" scroll-y>
        <view v-if="positionLoading" class="portfolio-state">正在加载账户和持仓...</view>
        <view v-else-if="positionError" class="portfolio-state">
          <text>{{ positionError }}</text>
          <text v-if="authStore.isAuthenticated" class="retry" @tap="fetchPortfolio">重试</text>
          <text v-else class="retry" @tap="goToLogin">去登录</text>
        </view>
        <template v-else>
        <!-- 资产总览卡片 -->
        <view class="asset-card">
          <!-- 卡片标题 + 交易记录入口 -->
          <view class="card-header">
            <view class="card-title-row">
              <SvgIcon name="briefcase" size="36rpx" color="primary" />
              <text class="card-title">账户资产</text>
            </view>
            <view class="action-btn" @tap="goTrades">
              <text class="action-text">交易记录</text>
            </view>
          </view>

          <!-- 总资产 -->
          <view class="amount-section">
            <text class="amount-value">{{ totalAmountText }}</text>
            <text class="amount-label">总资产</text>
          </view>

          <!-- 收益组：后端仅提供累计盈亏与收益率，不区分“最新/累计”口径 -->
          <view class="earnings-group">
            <text class="earnings-group-label">累计收益</text>
            <text class="earnings-value" :class="totalPnl >= 0 ? 'profit' : 'loss'">{{ totalPnlText }}</text>
            <text class="earnings-percent" :class="totalReturnRate >= 0 ? 'profit' : 'loss'">{{ totalReturnRateText }}</text>
          </view>

          <view class="asset-divider"></view>

          <!-- 可用现金 / 持仓市值 -->
          <view class="asset-grid">
            <view><text>{{ cashText }}</text><text>可用现金</text></view>
            <view><text>{{ positionValueText }}</text><text>持仓市值</text></view>
          </view>

          <!-- 更新时间 -->
          <view class="update-section">
            <text class="update-text">数据更新于 {{ updateDate }}</text>
          </view>
        </view>

        <!-- 持仓列表标题 -->
        <view class="position-list-title">
          <SvgIcon name="clipboard" size="32rpx" color="primary" />
          <text class="title-text">持仓明细</text>
        </view>

        <!-- 持仓列表 -->
        <view class="position-list">
          <PositionItem
            v-for="item in positionList"
            :key="item.fundCode"
            class="position-item"
            :fund-name="item.fundName"
            :fund-code="item.fundCode"
            :holding-amount="item.holdingAmount"
            :holding-shares="item.holdingShares"
            :daily-profit="item.dailyProfit"
            :daily-profit-percent="item.dailyProfitPercent"
            :total-profit="item.totalProfit"
            :total-profit-percent="item.totalProfitPercent"
            :update-date="item.updateDate"
            :market-value-available="item.marketValueAvailable"
            @click="handlePositionClick"
          />
        </view>

        <!-- 空状态 -->
        <view v-if="positionList.length === 0" class="empty-state">
          <view class="empty-icon-box">
            <SvgIcon name="briefcase" size="64rpx" color="tertiary" />
          </view>
          <text class="empty-text">暂无持仓</text>
          <text class="empty-hint">开始您的 ETF 投资之旅</text>
        </view>

        <view class="scroll-bottom-placeholder"></view>
        </template>
      </scroll-view>
    </view>

    <!-- ==================== 底部导航栏 ==================== -->
    <TabBar active="watchlist" />
  </view>
</template>

<script setup lang="ts">
import { ref, computed, watch } from 'vue';
import { onLoad, onShow } from '@dcloudio/uni-app';
import TabBar from '@/components/common/TabBar.vue';
import SvgIcon from '@/components/common/SvgIcon.vue';
import PositionItem from '@/components/business/PositionItem.vue';
import { useWatchlistStore } from '@/stores/watchlist';
import { useAuthStore } from '@/stores/auth';
import { useUiStore } from '@/stores/ui';
import { getAccountSummary, getPositions } from '@/api/modules/portfolio';
import { useSystemInfo } from '@/composables/useSystemInfo';
import { formatDateTime, formatMoney, formatPercent } from '@/utils/format';

const { navStripTop, capsuleGutter } = useSystemInfo();
import type { WatchlistItem, HoldingItem } from '@/types/models.d';
import type { SearchResultRaw } from '@/api/types';
import { subscribeStatusLabel } from '@/types/tradeCapability';

// ==================== Store ====================

const watchlistStore = useWatchlistStore();
const uiStore = useUiStore();

// ==================== 状态定义 ====================

/** 当前激活的 Tab：follow(关注) | position(持仓)，持久化避免切 Tab 丢失 */
const activeTab = computed<'follow' | 'position'>({
  get: () => uiStore.watchlistTab,
  set: (value) => {
    uiStore.watchlistTab = value;
  },
});

/** 搜索关键词（本地输入态，驱动 store 搜索），持久化避免切 Tab 丢失 */
const searchKeyword = computed<string>({
  get: () => uiStore.watchlistSearch,
  set: (value) => {
    uiStore.watchlistSearch = value;
  },
});

/** 搜索框是否聚焦（小程序不支持 :focus-within，使用 JS 状态替代） */
const searchFocused = ref<boolean>(false);

/** 左滑删除状态：同一时间只打开一条，避免多个操作区同时露出 */
const swipeCode = ref<string | null>(null);
const swipeOffsetPx = ref(0);
const swipeStartX = ref(0);
const swipeStartY = ref(0);
const swipeInitialOffsetPx = ref(0);
const swipeDragging = ref(false);
const suppressItemTap = ref(false);
const SWIPE_ACTION_WIDTH_RPX = 176;
const swipeActionWidthPx = uni.getSystemInfoSync().windowWidth * SWIPE_ACTION_WIDTH_RPX / 750;

/** 当前登录用户的真实持仓列表。 */
const positionList = ref<HoldingItem[]>([]);
const positionLoading = ref(false);
const positionError = ref('');
const authStore = useAuthStore();
let portfolioRequestId = 0;

/** 资产总金额 */
const totalAmount = ref<number>(0);
const cashAmount = ref(0);
const frozenAmount = ref(0);
const positionAmount = ref(0);
/** 数据更新日期 */
const updateDate = ref<string>('--');
/** 后端账户概况返回的总盈亏与总收益率。 */
const totalPnl = ref(0);
const totalReturnRate = ref(0);

// ==================== 资产卡片格式化 ====================

/** 总资产文案（带 ¥ 与千分位，保留两位小数） */
const totalAmountText = computed(() => formatMoney(totalAmount.value, 2, true));
/** 可用现金文案 */
const cashText = computed(() => formatMoney(cashAmount.value, 2));
/** 持仓市值文案 */
const positionValueText = computed(() => formatMoney(positionAmount.value, 2));
/** 累计收益金额文案（带正负号） */
const totalPnlText = computed(() => {
  const sign = totalPnl.value > 0 ? '+' : '';
  return `${sign}${formatMoney(Math.abs(totalPnl.value), 2)}`;
});
/** 累计收益率文案（带正负号与 %） */
const totalReturnRateText = computed(() => formatPercent(totalReturnRate.value, true, 2));

// ==================== 计算属性 ====================

/** 自选列表（来自 store） */
const followList = computed(() => watchlistStore.followList);

/** 搜索结果（来自 store） */
const searchResults = computed(() => watchlistStore.searchResults);

/** 是否处于搜索态（有关键词） */
const hasKeyword = computed(() => searchKeyword.value.trim().length > 0);

/** 空状态展示条件 */
const showEmpty = computed(() => {
  if (hasKeyword.value) {
    // 搜索态：无结果且不在搜索中
    return searchResults.value.length === 0 && !watchlistStore.searching && !watchlistStore.searchError;
  }
  return followList.value.length === 0;
});

// ==================== 搜索（防抖 400ms） ====================

let searchTimer: ReturnType<typeof setTimeout> | null = null;

watch(searchKeyword, (kw) => {
  if (searchTimer) clearTimeout(searchTimer);

  // 关键词清空 → 退出搜索态，回到自选列表
  if (!kw.trim()) {
    watchlistStore.clearSearch();
    return;
  }

  // 防抖，避免每输入一个字符就请求
  searchTimer = setTimeout(() => {
    watchlistStore.searchEtf(kw.trim());
  }, 400);
});

// ==================== 生命周期 ====================

onLoad((query) => {
  if (query?.tab === 'position') activeTab.value = 'position';

  // 关键词已持久化但组件重建，debounce watch 不会重新触发，需手动恢复搜索
  const keyword = searchKeyword.value.trim();
  if (keyword) {
    watchlistStore.searchEtf(keyword);
  }
});

/**
 * 页面每次显示时刷新自选列表
 * @description 用 onShow 而非 onLoad，确保从详情页返回能拿到最新自选
 */
onShow(() => {
  authStore.restoreSession();
  if (activeTab.value === 'follow') {
    if (authStore.isAuthenticated) watchlistStore.fetchFollowList();
    else watchlistStore.resetForAuthChange();
  } else {
    fetchPortfolio();
  }
});

// ==================== 方法 ====================

/**
 * 切换 Tab，切到关注时刷新列表
 */
function switchTab(tab: 'follow' | 'position') {
  activeTab.value = tab;
  authStore.restoreSession();
  if (tab === 'follow') {
    if (authStore.isAuthenticated) watchlistStore.fetchFollowList();
    else watchlistStore.resetForAuthChange();
  } else {
    fetchPortfolio();
  }
  console.log(`[WatchlistPage] 切换 Tab: ${tab}`);
}

/** 格式化价格，缺失时显示 -- */
function formatPrice(price: number): string {
  return price ? price.toFixed(3) : '--';
}

/** 格式化涨跌幅，带正负号 */
function formatChange(value: number): string {
  const sign = value >= 0 ? '+' : '';
  return `${sign}${value.toFixed(2)}%`;
}

/** 由代码推断市场标签（与 store 内 deriveMarket 一致） */
function marketOf(code: string): string {
  const c = code.trim();
  if (/^[56]/.test(c)) return '沪';
  if (/^[01]/.test(c)) return '深';
  return '';
}

function channelOf(item: SearchResultRaw): string {
  // 后端确认在模拟申购名单内的，一律属于场外标的；否则退回代码段推断。
  if (item.data_source === 'fund_detail' || item.capability?.supportStatus === 'supported') return '场外';
  return marketOf(item.code);
}

/**
 * 申购状态标签。只展示后端明确下发的事实：
 * 字段缺失（未核实）或 status=unknown 时不显示标签，而不是显示「未知」或「支持申购」。
 */
function subscribeTag(item: SearchResultRaw): string {
  const capability = item.capability;
  if (!capability || capability.supportStatus !== 'supported') return '';
  const label = subscribeStatusLabel(capability);
  return label === '开放申购' ? '支持申购' : label;
}

function formatSearchPrice(item: SearchResultRaw): string {
  const value = item.price != null && item.price > 0 ? item.price : item.nav;
  return value == null ? '--' : formatPrice(value);
}

function retrySearch() {
  if (searchKeyword.value.trim()) void watchlistStore.searchEtf(searchKeyword.value.trim());
}

/** 是否已关注（搜索结果用） */
function isFollowed(code: string): boolean {
  return watchlistStore.isFollowed(code);
}

/** 返回指定条目的横向位移，供卡片跟手滑动和回弹动画使用 */
function swipeOffset(code: string): number {
  return swipeCode.value === code ? swipeOffsetPx.value : 0;
}

/** 开始记录水平手势；若另一条已打开，先收起它 */
function handleSwipeStart(event: TouchEvent, code: string) {
  const touch = event.touches[0];
  if (!touch) return;
  if (swipeCode.value !== code) {
    swipeCode.value = code;
    swipeOffsetPx.value = 0;
  }
  swipeStartX.value = touch.clientX;
  swipeStartY.value = touch.clientY;
  swipeInitialOffsetPx.value = swipeOffsetPx.value;
  swipeDragging.value = false;
}

/** 只响应明显的水平滑动，避免影响列表上下滚动 */
function handleSwipeMove(event: TouchEvent, code: string) {
  if (swipeCode.value !== code) return;
  const touch = event.touches[0];
  if (!touch) return;
  const deltaX = touch.clientX - swipeStartX.value;
  const deltaY = touch.clientY - swipeStartY.value;
  if (!swipeDragging.value && Math.abs(deltaX) < 8) return;
  if (!swipeDragging.value && Math.abs(deltaY) > Math.abs(deltaX)) return;

  swipeDragging.value = true;
  // 打开状态允许向右回收，关闭状态只允许向左展开；位移基于本次手势起点计算
  swipeOffsetPx.value = Math.max(-swipeActionWidthPx, Math.min(0, swipeInitialOffsetPx.value + deltaX));
}

/** 松手后根据滑动距离决定打开或收起删除区 */
function handleSwipeEnd(code: string) {
  if (swipeCode.value !== code) return;
  if (swipeDragging.value) {
    suppressItemTap.value = true;
    swipeOffsetPx.value = swipeOffsetPx.value <= -swipeActionWidthPx * 0.35 ? -swipeActionWidthPx : 0;
    if (swipeOffsetPx.value === 0) swipeCode.value = null;
    setTimeout(() => { suppressItemTap.value = false; }, 0);
  }
  swipeDragging.value = false;
}

/**
 * 点击搜索结果中的「添加」
 */
async function handleAdd(item: SearchResultRaw) {
  authStore.restoreSession();
  if (!authStore.isAuthenticated) { goToLogin(); return; }
  const ok = await watchlistStore.addToFollow(item.code, item.name);
  if (ok) {
    uni.showToast({ title: '已添加', icon: 'success' });
  }
}

/**
 * 点击自选项（详情页待 P2 接入）
 */
function handleEtfClick(item: WatchlistItem) {
  if (suppressItemTap.value) return;
  if (swipeOffsetPx.value < 0) {
    swipeOffsetPx.value = 0;
    swipeCode.value = null;
    return;
  }
  console.log(`[WatchlistPage] 点击 ETF: ${item.etfName} (${item.etfCode})`);
  uni.navigateTo({ url: `/pages/etf-detail/index?code=${encodeURIComponent(item.etfCode)}` });
}

function goToDetail(code: string) {
  uni.navigateTo({ url: `/pages/etf-detail/index?code=${encodeURIComponent(code)}` });
}

function goToLogin() {
  uni.reLaunch({ url: '/pages/login/index' });
}

/**
 */
/**
 * 点击删除按钮 → 确认移除单条自选
 */
function handleRemove(item: WatchlistItem) {
  uni.showModal({
    title: '移除自选',
    content: `确定移除「${item.etfName}」吗？`,
    confirmColor: '#DC2626',
    success: async (res) => {
      if (res.confirm) {
        const ok = await watchlistStore.removeFromFollow(item.etfCode);
        if (ok) {
          uni.showToast({ title: '已移除', icon: 'none' });
        }
      }
    },
  });
}

/**
 * 清空全部自选 → 二次确认
 */
function handleClearAll() {
  uni.showModal({
    title: '清空自选',
    content: '确定清空所有自选股吗？此操作不可恢复。',
    confirmColor: '#DC2626',
    success: async (res) => {
      if (res.confirm) {
        await watchlistStore.clearFollow();
        uni.showToast({ title: '已清空', icon: 'none' });
      }
    },
  });
}

function goTrades() {
  uni.navigateTo({ url: '/pages/trades/index' });
}

function handlePositionClick(fundCode: string) {
  const item = positionList.value.find(position => position.fundCode === fundCode);
  if (!item) return;
  const quantity = item.availableShares ?? item.holdingShares;
  const price = item.marketPrice ?? '';
  uni.navigateTo({
    url: `/pages/redeem/index?code=${encodeURIComponent(item.fundCode)}&name=${encodeURIComponent(item.fundName)}&quantity=${encodeURIComponent(String(quantity))}&price=${encodeURIComponent(String(price))}`,
  });
}

async function fetchPortfolio() {
  const requestId = ++portfolioRequestId;
  authStore.restoreSession();
  if (!authStore.isAuthenticated) {
    positionList.value = [];
    totalAmount.value = cashAmount.value = frozenAmount.value = positionAmount.value = 0;
    totalPnl.value = totalReturnRate.value = 0;
    positionError.value = '登录后查看持仓';
    return;
  }
  const userId = authStore.user?.id;
  positionLoading.value = true; positionError.value = '';
  try {
    const [account, positions] = await Promise.all([getAccountSummary(), getPositions()]);
    if (requestId !== portfolioRequestId || !authStore.isAuthenticated || authStore.user?.id !== userId) return;
    cashAmount.value = Number(account.cash || 0);
    frozenAmount.value = Number(account.frozen_cash || 0);
    positionAmount.value = Number(account.position_value || 0);
    totalAmount.value = Number(account.total_assets || 0);
    totalPnl.value = Number(account.total_pnl || 0);
    totalReturnRate.value = Number(account.total_return_rate || 0) * 100;
    positionList.value = (positions.items || []).map(item => ({
      fundName: item.fund_name,
      fundCode: item.fund_code,
      holdingAmount: Number(item.market_value || 0),
      holdingShares: Number(item.quantity || 0),
      availableShares: Number(item.quantity || 0),
      marketPrice: item.market_price,
      marketValueAvailable: item.market_value != null,
      costPrice: Number(item.cost_price || 0),
      dailyProfit: Number(item.pnl || 0),
      dailyProfitPercent: Number(item.pnl_pct || 0),
      totalProfit: Number(item.pnl || 0),
      totalProfitPercent: Number(item.pnl_pct || 0),
      updateDate: formatDateTime(item.updated_at),
    }));
    updateDate.value = new Date().toLocaleString('zh-CN');
  } catch (e) {
    if (requestId !== portfolioRequestId) return;
    console.error('[WatchlistPage] 加载持仓失败:', e);
    positionList.value = [];
    totalAmount.value = cashAmount.value = frozenAmount.value = positionAmount.value = 0;
    totalPnl.value = totalReturnRate.value = 0;
    positionError.value = '持仓数据暂时无法获取';
  } finally { positionLoading.value = false; }
}
</script>

<style lang="scss" scoped>
/* ==================== 页面容器 ==================== */
.page-container {
  height: 100vh;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  box-sizing: border-box;
  background-color: $color-bg-primary;
}

/* ==================== 顶部 Tab 样式 ==================== */
/* 留白在这一层：padding 与固定 height 写在同一个元素上时，
   全局 box-sizing: border-box 会让 padding 向内挤压内容区
   （96rpx 高装不下 54px 的 padding，内容区直接被压成 0）。 */
.top-nav {
  flex-shrink: 0;
  display: flex;
  align-items: stretch;
  background-color: $color-bg-primary;
}

/* 胶囊占位块：宽度由内联 style 给出（胶囊实测值），只负责不收缩、不参与均分 */
.top-nav__capsule {
  flex-shrink: 0;
}

.top-tab {
  flex: 1;
  min-width: 0;
  display: flex;
  height: 96rpx;
  background-color: $color-bg-primary;
  padding: 0 $spacing-base;
  .tab-item + .tab-item {
    margin-left: $spacing-xl;
  }
}

.tab-item {
  flex: 1;
  @include flex(column, center, center);
  position: relative;
  transition: all $transition-fast $ease-in-out;
}

.tab-text {
  font-size: $font-size-lg;
  font-weight: $font-weight-normal;
  color: $color-text-tertiary;
  transition: all $transition-fast $ease-in-out;
}

.tab-item--active .tab-text {
  font-weight: $font-weight-semibold;
  color: $color-text-primary;
}

.tab-indicator {
  position: absolute;
  bottom: 0;
  width: 48rpx;
  height: 4rpx;
  background-color: $color-text-primary;
  border-radius: 2rpx;
}

/* ==================== 内容区域 ==================== */
.content-area {
  flex: 1;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  min-height: 0;
  padding: 0 $spacing-base;
}

/* ==================== 搜索框样式 ==================== */
.search-section {
  padding-top: $spacing-md;
  padding-bottom: $spacing-sm;
}

.search-bar {
  @include pill-button;
  padding: 0 $spacing-base;
  border: 2rpx solid $color-border;
  box-shadow: $shadow-sm;
  transition: all $transition-fast $ease-in-out;
  /* 小程序适配：gap 替换为 margin */
  .svg-icon + .search-input {
    margin-left: $spacing-sm;
  }
}

/* 小程序适配：:focus-within 替换为 JS 控制类 */
.search-bar--focused {
  border-color: $color-brand-primary;
  box-shadow: 0 0 0 4rpx rgba($color-brand-primary, 0.1);
}

.search-input {
  flex: 1;
  font-size: $font-size-base;
  color: $color-text-primary;
}

.search-placeholder {
  color: $color-text-tertiary;
}

/* ==================== 列表标题行 ==================== */
.list-header {
  @include flex(row, flex-start, center);
  /* 卡片自身有 16px 内边距，表头必须同样缩进，否则「标的」会比卡片内文字左出 16px */
  padding: $spacing-sm $spacing-base;
  /* 列间距与 .etf-item 一致：列宽相同但起点不同，右对齐列仍会错开 */
  .header-name + .header-price,
  .header-price + .header-ytd {
    margin-left: $spacing-md;
  }
}

.header-text {
  /* 10px + tertiary 会让表头几乎从视觉上消失，失去「这一列是什么」的引导作用 */
  font-size: $font-size-sm;
  color: $color-text-secondary;
  font-weight: $font-weight-medium;
}

.header-name {
  flex: 1;
  min-width: 0;
}

.header-price {
  flex: 0 0 128rpx;
  text-align: right;
}

.header-ytd {
  flex: 0 0 144rpx;
  text-align: right;
}

/* ==================== ETF 列表样式 ==================== */
.list-scroll {
  flex: 1;
  height: 0;
  min-height: 0;
}

.etf-list {
  display: flex;
  flex-direction: column;
  /* 两种渲染结构共用同一项间距：自选列表外层是 .swipe-row，搜索结果是 .etf-item 直排 */
  @include stack('.swipe-row');
  @include stack('.etf-item');
}

.swipe-row {
  position: relative;
  overflow: hidden;
  border-radius: $radius-md;
}

.etf-item {
  position: relative;
  z-index: 1;
  @include flex(row, flex-start, center);
  padding: $spacing-md $spacing-base;
  @include card($radius: $radius-md);
  box-shadow: $shadow-sm;
  transition: transform $transition-fast $ease-in-out;
  /* 列间距：防止价格和涨跌幅紧贴 */
  .etf-info + .price-section,
  .price-section + .ytd-section {
    margin-left: $spacing-md;
  }
}

/* 左侧名称：剩余空间全给它，min-width:0 是截断生效的前提 */
.etf-info {
  flex: 1;
  min-width: 0;
}

/* 基金全名很长（「华泰柏瑞上证科创板50成份ETF联接A」约 19 字），
   而信息量集中在尾部（联接 A / 联接 C 是份额类别，费率不同）。
   单行只能放 11 个字，必然把最关键的 A/C 吃掉，所以给两行。 */
.etf-name {
  font-size: $font-size-base;
  font-weight: $font-weight-semibold;
  color: $color-text-primary;
  line-height: 1.35;
  @include text-ellipsis(2);
  /* 中文可在任意字间断行；英文单词（ETF、A/C）保持完整。
     用 break-all 会把 "ETF" 拆成 "E"+"TF"，把份额类别 "联接A" 拆得看不出类别。 */
  word-break: normal;
  overflow-wrap: break-word;
}

.etf-meta {
  @include flex(row, flex-start, center);
  margin-top: $spacing-xs;
  .market-tag + .etf-code {
    margin-left: $spacing-xs;
  }
}

.market-tag {
  @include flex-center;
  min-width: 32rpx;
  height: 36rpx;
  padding: 0 $spacing-sm;
  background-color: $color-brand-bg;
  border-radius: $radius-sm;
  /* 10px 是注释级字号，作为「可读的识别信息」偏小，抬到 11px */
  font-size: 22rpx;
  color: $color-brand-primary;
  font-weight: $font-weight-medium;
}

.etf-code {
  /* 10px 低于移动端可读性下限（iOS HIG / Material 均建议正文 ≥12px），
     代码是用户核对的依据，不能只当装饰 */
  font-size: $font-size-sm;
  color: $color-text-tertiary;
  @include numeric;
}

.tradeable-label {
  margin-left: $spacing-xs;
  color: $color-brand-primary;
  font-size: 22rpx;
}

/* 暂停申购/认购期：保留标签但弱化，避免和「支持申购」同色混淆 */
.tradeable-muted {
  color: $color-text-tertiary;
}

/* 最新价格：固定列宽，右对齐。
   用固定宽度而不是 flex 比例：比例会让列宽随屏幕浮动，
   导致小数点不在同一竖线上，且名称列可用宽度不可预测（截断点乱跳）。 */
.price-section {
  flex: 0 0 128rpx;
  text-align: right;
}

.etf-price {
  /* 价格是列表的数值主体，必须比名称更重：字号 +2px、字重加粗 */
  font-size: 32rpx;
  font-weight: $font-weight-bold;
  color: $color-text-primary;
  line-height: 1.25;
  @include numeric;
}

/* 涨跌幅 / 操作列：固定宽度，容得下「+ 添加」「已添加」「+12.34%」 */
.ytd-section {
  flex: 0 0 144rpx;
  @include flex(row, flex-end, center);
}

/* 涨跌幅容器
 *
 * 原本是「浅色药丸 + 10px 小字」。但那套语言属于**标签**（如「沪」「场外」
 * 「已添加」），套在核心数值上等于主动弱化：涨跌幅是用户最先看的信息，
 * 字号却和代码、表头一样是 10px，层级完全倒挂。
 *
 * 现在改为纯数字：去掉底色与内边距，靠「15px + 加粗 + 饱和色」表达权重，
 * 让数值本身承担视觉重量，而不是依赖一块浅色背景。
 */
/* 药丸基础形态：只有「状态标签」用它（如「已添加」）。
   数值类的 profit / loss 在下面被覆盖成无底色。 */
.ytd-badge {
  padding: $spacing-xs $spacing-sm;
  border-radius: $radius-full;
}

.ytd-badge.profit,
.ytd-badge.loss {
  padding: 0;
  background-color: transparent;
}

.ytd-text {
  /* 10px → 15px：与名称同级、略低于价格，对应「价格 → 涨跌幅 → 名称」的阅读顺序 */
  font-size: 30rpx;
  font-weight: $font-weight-bold;
  line-height: 1.25;
  @include numeric;
}

.ytd-badge.profit .ytd-text {
  color: $color-up;
}

.ytd-badge.loss .ytd-text {
  color: $color-down;
}

/* ==================== 左滑删除操作区 ==================== */
.swipe-delete {
  position: absolute;
  top: 0;
  right: 0;
  bottom: 0;
  width: 176rpx;
  @include flex(column, center, center);
  background-color: $color-up;
  border-radius: $radius-md;
}

.swipe-delete-text {
  margin-top: $spacing-xs;
  color: $color-text-white;
  font-size: $font-size-xs;
  font-weight: $font-weight-semibold;
}

/* ==================== 清空自选按钮 ==================== */
.clear-section {
  padding: $spacing-lg $spacing-base;
  @include flex-center;
}

.clear-btn {
  @include flex(row, center, center);
  padding: $spacing-sm $spacing-lg;
  border: 2rpx solid $color-border;
  border-radius: $radius-full;
  transition: all $transition-fast $ease-in-out;
  /* 小程序适配：gap 替换为 margin */
  .svg-icon + .clear-btn-text {
    margin-left: $spacing-xs;
  }

}

.clear-btn-text {
  font-size: $font-size-sm;
  color: $color-text-tertiary;
}

/* ==================== 添加按钮（搜索结果） ==================== */
.add-btn {
  @include flex-center;
  padding: $spacing-xs $spacing-sm;
  border-radius: $radius-full;
  background-color: $color-brand-bg;
  transition: all $transition-fast $ease-in-out;
}

.add-btn-text {
  font-size: 22rpx;
  font-weight: $font-weight-semibold;
  color: $color-brand-primary;
}

/* 已添加置灰态：它是状态标签，不是数值，保持小字号药丸形态 */
.ytd-badge.added-badge {
  background-color: $color-border-light;
}

.ytd-badge.added-badge .ytd-text {
  color: $color-text-tertiary;
  font-size: 22rpx;
  font-weight: $font-weight-medium;
}

/* ==================== 资产卡片样式 ==================== */
.asset-card {
  @include card;
  padding: $card-padding;
  margin: $spacing-md 0;
  box-shadow: $shadow-base;
}

.card-header {
  @include flex(row, space-between, center);
}

.card-title-row {
  @include flex(row, flex-start, center);
  /* 小程序适配：gap 替换为 margin */
  .svg-icon + .card-title {
    margin-left: $spacing-sm;
  }
}

.card-title {
  font-size: $font-size-2xl;
  font-weight: $font-weight-semibold;
  color: $color-text-primary;
}

.action-btn {
  @include flex(row, center, center);
  padding: $spacing-xs $spacing-md;
  border: 2rpx solid $color-border;
  border-radius: $radius-full;
  transition: all $transition-fast $ease-in-out;
  /* 小程序适配：gap 替换为 margin */
  .svg-icon + .action-text {
    margin-left: $spacing-xs;
  }
}

.action-text {
  font-size: $font-size-sm;
  color: $color-text-secondary;
}

/* 金额展示区域 */
.amount-section {
  margin-top: $spacing-base;
  text-align: center;
}

.amount-value {
  font-size: $font-size-4xl;
  font-weight: $font-weight-bold;
  color: $color-text-primary;
}

.amount-label {
  display: block;
  font-size: $font-size-base;
  color: $color-text-tertiary;
  margin-top: $spacing-xs;
}

.asset-grid { display:flex; }
.asset-grid view { flex:1; display:flex; flex-direction:column; align-items:center; }
.asset-grid view + view { border-left:2rpx solid $color-border-light; }
.asset-grid text:first-child { font-size:$font-size-base; font-weight:$font-weight-semibold; color:$color-text-primary; }
.asset-grid text:last-child { margin-top:$spacing-xs; font-size:$font-size-xs; color:$color-text-tertiary; }
.portfolio-state { padding:100rpx 0; text-align:center; color:$color-text-tertiary; }
.retry { display:block; margin-top:24rpx; color:$color-brand-primary; }
.search-state { padding: 64rpx 0; text-align: center; color: $color-text-tertiary; font-size: $font-size-sm; }
.search-error { color: $color-up; }
.muted-value { color: $color-text-tertiary; }

/* 更新时间行 */
.update-section {
  @include flex(row, center, center);
  margin-top: $spacing-sm;
}

.update-text {
  font-size: $font-size-sm;
  color: $color-text-tertiary;
}

/* 收益组：标签在上，金额与收益率在下，居中 */
.earnings-group {
  @include flex(column, center, center);
  margin-top: $spacing-base;
}

.earnings-group-label {
  font-size: $font-size-xs;
  color: $color-text-tertiary;
}

.earnings-value {
  margin-top: $spacing-xs;
  font-size: $font-size-lg;
  font-weight: $font-weight-bold;
}

.earnings-percent {
  margin-top: $spacing-xs;
  font-size: $font-size-sm;
  font-weight: $font-weight-medium;
}

.earnings-value.profit,
.earnings-percent.profit {
  color: $color-up;
}

.earnings-value.loss,
.earnings-percent.loss {
  color: $color-down;
}

/* 收益组与资金行之间的分割线 */
.asset-divider {
  @include divider;
  margin: $spacing-base 0;
}

/* ==================== 持仓列表样式 ==================== */
.position-list-title {
  @include flex(row, flex-start, center);
  padding: $spacing-md 0 $spacing-sm;
  /* 小程序适配：gap 替换为 margin */
  .svg-icon + .title-text {
    margin-left: $spacing-sm;
  }
}

.title-text {
  font-size: $font-size-lg;
  font-weight: $font-weight-semibold;
  color: $color-text-primary;
}

.position-list {
  display: flex;
  flex-direction: column;
  @include stack('.position-item');
}

/* ==================== 空状态样式 ==================== */
.empty-state {
  @include flex(column, center, center);
  padding: $spacing-2xl 0;
}

.empty-icon-box {
  @include flex-center;
  width: 120rpx;
  height: 120rpx;
  background-color: $color-brand-bg;
  border-radius: $radius-circle;
  margin-bottom: $spacing-md;
}

.empty-text {
  font-size: $font-size-lg;
  font-weight: $font-weight-medium;
  color: $color-text-secondary;
  margin-bottom: $spacing-sm;
}

.empty-hint {
  font-size: $font-size-base;
  color: $color-text-tertiary;
}

/* ==================== 底部占位 ==================== */
.scroll-bottom-placeholder {
  height: $spacing-xl;
}
</style>
