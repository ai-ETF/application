/**
 * ============================================
 * 品牌 Logo 组件
 * ============================================
 * 统一品牌标识的呈现方式，避免各处各写一遍 image 标签 + 容器样式。
 *
 * 为什么不直接在页面里写 image 标签：
 * 1. 小程序 image 必须显式给宽高，缺了会塌陷成 0，每处都得写两行样式；
 * 2. logo 是 256×256 透明底正方形，配不同的底（白卡片 / 白圆形 / 无底）
 *    留白比例不一样，写死在各处必然漂移；
 * 3. 素材路径只应存在于一个地方，换图时不用全项目搜索替换。
 *
 * 用法：
 *   <BrandLogo :size="144" />                     白底圆角卡片（登录页那种）
 *   <BrandLogo :size="72" variant="round" />      白底圆形（聊天头像）
 *   <BrandLogo :size="48" variant="plain" />      纯图形，无底
 */
<template>
  <view class="brand-logo" :class="`brand-logo--${variant}`" :style="boxStyle">
    <image class="brand-logo__img" :src="LOGO_SRC" mode="aspectFit" />
  </view>
</template>

<script setup lang="ts">
import { computed } from 'vue';

/** 唯一素材出口：换 logo 只改这里 */
const LOGO_SRC = '/static/logo.png';

interface Props {
  /** 容器边长（rpx），也决定内部留白比例 */
  size?: number | string;
  /**
   * plain：仅图形，无底色
   * tile ：白底 + 描边 + 投影的圆角卡片
   * round：白底圆形
   */
  variant?: 'plain' | 'tile' | 'round';
}

const props = withDefaults(defineProps<Props>(), {
  size: 72,
  variant: 'tile',
});

/** 各形态的内边距占边长比例：白底需要更多留白才不会显得挤 */
const PAD_RATIO: Record<NonNullable<Props['variant']>, number> = {
  plain: 0,
  tile: 0.125,
  round: 0.18,
};

const sizeRpx = computed(() => {
  const n = Number(props.size);
  return Number.isFinite(n) ? n : 72;
});

const boxStyle = computed(() => {
  const size = sizeRpx.value;
  const pad = Math.round(size * PAD_RATIO[props.variant]);
  return {
    width: `${size}rpx`,
    height: `${size}rpx`,
    padding: `${pad}rpx`,
    // 卡片圆角按边长等比，40rpx 以上才看得出圆角
    borderRadius:
      props.variant === 'tile' ? `${Math.round(size * 0.24)}rpx` : undefined,
  };
});
</script>

<style lang="scss" scoped>
.brand-logo {
  @include flex-center;
  flex-shrink: 0;
  box-sizing: border-box;

  &__img {
    width: 100%;
    height: 100%;
  }

  &--tile {
    background: $color-bg-card;
    border: 1rpx solid $color-border;
    box-shadow: $shadow-base;
  }

  &--round {
    background: $color-bg-card;
    border-radius: $radius-circle;
    box-shadow: $shadow-base;
  }

  &--plain {
    background: transparent;
  }
}
</style>
