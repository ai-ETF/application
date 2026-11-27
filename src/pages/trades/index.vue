<template>
  <view class="page">
    <!-- 页面头：结构由全局 .app-page-head 定义，三页共用同一视觉契约 -->
    <view class="app-page-head">
      <view class="app-page-head__back" @tap="back">‹</view>
      <text class="app-page-head__title">交易记录</text>
      <view class="app-page-head__extra"></view>
    </view>

    <view class="notice">
      这里只展示后端已确认并写入交易流水的记录；待确认订单需以后端提供查询接口后展示。
    </view>

    <scroll-view class="list" scroll-y :lower-threshold="80" @scrolltolower="loadMore">
      <view v-if="loading" class="app-state">
        <text class="app-state__text">正在加载交易记录...</text>
      </view>

      <view v-else-if="error" class="app-state app-state--error">
        <text class="app-state__text">{{ error }}</text>
        <text class="app-state__action" @tap="load">重新加载</text>
      </view>

      <view v-else-if="items.length === 0" class="app-state">
        <text class="app-state__text">暂无已确认交易记录</text>
      </view>

      <!-- 列表：卡片式，项间距由 .app-list 统一控制，不再逐条写 margin -->
      <view v-else class="app-list">
        <view v-for="item in items" :key="item.id" class="app-list__item app-card trade-card">
          <view class="trade-head">
            <text class="trade-name">{{ item.fund_name }}</text>
            <text class="trade-dir" :class="item.direction === 'buy' ? 'trade-dir--buy' : 'trade-dir--sell'">
              {{ item.direction === 'buy' ? '申购' : '赎回' }}
            </text>
          </view>

          <text class="trade-code">{{ item.fund_code }}</text>

          <view class="trade-row">
            <text class="u-num">金额 {{ format(item.amount) }} 元</text>
            <text class="u-num">份额 {{ Number(item.quantity).toFixed(4) }}</text>
          </view>

          <view class="trade-row trade-row--muted">
            <text class="u-num">净值 {{ Number(item.price).toFixed(4) }} · 费用 {{ format(item.fee) }}</text>
            <text class="u-num">{{ formatDateTime(item.trade_time) }}</text>
          </view>

          <text class="trade-confirmed">已确认</text>
        </view>
      </view>

      <!-- 分页状态：mock 初始有 40+ 条流水，滚动到底才会加载完 -->
      <view v-if="loadingMore" class="load-end">
        <text class="load-end__text">正在加载更多...</text>
      </view>
      <view v-else-if="hasMore" class="load-end">
        <text class="load-end__text">上拉加载更多</text>
      </view>
      <view v-else-if="items.length > 0" class="load-end">
        <text class="load-end__text">共 {{ total }} 条，已全部加载</text>
      </view>

      <view class="u-scroll-end"></view>
    </scroll-view>
  </view>
</template>

<script setup lang="ts">
import { ref } from 'vue';
import { onShow } from '@dcloudio/uni-app';
import { getTradeFlow, type TradeFlowItem } from '@/api/modules/portfolio';
import { useAuthStore } from '@/stores/auth';
import { formatDateTime } from '@/utils/format';

const PAGE_SIZE = 20;

const items = ref<TradeFlowItem[]>([]);
const loading = ref(true);
const loadingMore = ref(false);
const error = ref('');
const total = ref(0);
const page = ref(1);
const hasMore = ref(false);
const authStore = useAuthStore();

onShow(() => { void load(); });

/** 首次加载 / 重新加载：始终回到第一页 */
async function load() {
  authStore.restoreSession();
  if (!authStore.isAuthenticated) {
    items.value = [];
    total.value = 0;
    hasMore.value = false;
    error.value = '登录后查看交易记录';
    loading.value = false;
    return;
  }
  loading.value = true;
  error.value = '';
  page.value = 1;
  try {
    const result = await getTradeFlow(1, PAGE_SIZE);
    items.value = result.items || [];
    total.value = result.total ?? items.value.length;
    hasMore.value = items.value.length < total.value;
  } catch (e: any) {
    console.error('[Trades] 加载失败:', e);
    error.value = e?.message || '交易记录暂时无法获取';
    items.value = [];
    hasMore.value = false;
  } finally {
    loading.value = false;
  }
}

/** 触底加载下一页 */
async function loadMore() {
  if (loading.value || loadingMore.value || !hasMore.value) return;
  loadingMore.value = true;
  const next = page.value + 1;
  console.log('[Trades] 加载第', next, '页');
  try {
    const result = await getTradeFlow(next, PAGE_SIZE);
    const list = result.items || [];
    // 按 id 去重：新下的单会插到列表最前面，分页边界可能取到重复项
    const existing = new Set(items.value.map((it) => it.id));
    items.value = [...items.value, ...list.filter((it) => !existing.has(it.id))];
    total.value = result.total ?? items.value.length;
    page.value = next;
    hasMore.value = list.length === PAGE_SIZE && items.value.length < total.value;
  } catch (e: any) {
    console.error('[Trades] 加载更多失败:', e);
    uni.showToast({ title: '加载更多失败', icon: 'none' });
  } finally {
    loadingMore.value = false;
  }
}

function format(value: number) { return Number(value).toFixed(2); }
function back() { uni.navigateBack({ delta: 1 }); }
</script>

<style lang="scss" scoped>
/* 本文件只保留「交易记录」独有的结构，通用节奏全部来自全局层 */

.page {
  min-height: 100vh;
  padding: 0 $gap-block;
  background-color: $color-bg-primary;
}

/* 页面提示条：暖底 + 小字，说明数据口径 */
.notice {
  margin-bottom: $gap-block;
  padding: $gap-inline $gap-block;
  font-size: $font-size-xs;
  line-height: 1.5;
  color: $color-text-tertiary;
  background-color: $color-brand-bg;
  border-radius: $radius-base;
}

.list {
  height: calc(100vh - 220rpx);
}

/* 交易卡片：仅覆盖内边距，其余（底色/边框/圆角/阴影）继承 .app-card */
.trade-card {
  padding: $gap-block;
}

.trade-head {
  @include flex(row, space-between, center);
}

.trade-name {
  flex: 1;
  min-width: 0;
  font-size: $font-size-md;
  font-weight: $font-weight-semibold;
  color: $color-text-primary;
  line-height: 1.4;
  @include text-ellipsis(1);
}

.trade-dir {
  flex-shrink: 0;
  margin-left: $gap-inline;
  font-size: $font-size-sm;
  font-weight: $font-weight-semibold;
}

.trade-dir--buy {
  color: $color-up;
}

.trade-dir--sell {
  color: $color-down;
}

.trade-code {
  display: block;
  margin-top: $gap-tight;
  font-size: $font-size-xs;
  line-height: 1.3;
  color: $color-text-tertiary;
  @include numeric;
}

.trade-row {
  @include flex(row, space-between, center);
  margin-top: $gap-inline;
  font-size: $font-size-sm;
  color: $color-text-primary;
}

.trade-row--muted {
  color: $color-text-tertiary;
  font-size: $font-size-xs;
}

.trade-confirmed {
  display: block;
  margin-top: $gap-inline;
  font-size: $font-size-xs;
  color: $color-brand-primary;
}

/* 分页提示：轻量，不与卡片争夺注意力 */
.load-end {
  padding: $gap-block 0;
  text-align: center;
}

.load-end__text {
  font-size: $font-size-xs;
  color: $color-text-tertiary;
}
</style>
