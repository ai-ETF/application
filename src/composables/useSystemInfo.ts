/**
 * ============================================
 * 系统信息 Composable
 * ============================================
 * 提供状态栏高度、安全区域、窗口高度等平台适配信息
 *
 * 使用方式：
 * const { statusBarHeight, windowHeight } = useSystemInfo();
 * // 在模板中绑定: <view :style="{ minHeight: windowHeight + 'px' }">
 */
import { computed, ref } from 'vue';

/** 状态栏高度（px），默认 44px */
const statusBarHeight = ref<number>(44);

/** 窗口可用高度（px），默认 667px（iPhone 6/7/8） */
const windowHeight = ref<number>(667);

/** 窗口宽度（px），默认 375px */
const windowWidth = ref<number>(375);

/** 底部安全区域高度（px） */
const safeAreaBottom = ref<number>(0);

/** 微信右上角胶囊按钮的几何信息（px）；非微信小程序端为 null */
const menuButtonRect = ref<{ top: number; bottom: number; left: number; right: number; width: number; height: number } | null>(null);

try {
  const info = uni.getSystemInfoSync();
  statusBarHeight.value = info.statusBarHeight ?? 44;
  windowHeight.value = info.windowHeight ?? 667;
  windowWidth.value = info.windowWidth ?? 375;
  if (info.safeAreaInsets) {
    safeAreaBottom.value = info.safeAreaInsets.bottom ?? 0;
  }
  // #ifdef MP-WEIXIN
  // 胶囊由微信绘制在最上层，自定义导航栏必须按它的真实坐标避让，
  // 不能用「状态栏高度 + 固定值」估算——胶囊位置在不同机型/基础库上并不一致。
  if (typeof uni.getMenuButtonBoundingClientRect === 'function') {
    const rect = uni.getMenuButtonBoundingClientRect();
    if (rect?.width) {
      menuButtonRect.value = rect;
    }
  }
  // #endif
} catch {
  // 降级使用默认值
}

/**
 * 自定义导航栏的顶部留白（px）—— 「贴状态栏」布局
 *
 * 取胶囊顶边：让导航行与胶囊**同一顶线**，垂直位置与设计稿一致，不额外占高。
 * 水平方向必须配合 capsuleGutter 一起用，否则右侧内容会被胶囊压住。
 * 无胶囊（H5 / App）时退化为「状态栏 + 10」。
 */
const navStripTop = computed(() => (menuButtonRect.value ? menuButtonRect.value.top : statusBarHeight.value + 10));

/**
 * 右侧为胶囊让出的宽度（px）
 *
 * 胶囊左侧到屏幕右缘的整段宽度（含 8px 呼吸位），
 * 用于「Tab 区 + 胶囊占位块」并排布局，或直接作为容器 padding-right。
 * 容器宽度减去它，才是可以安全放交互元素的区域。
 */
const capsuleGutter = computed(() => (menuButtonRect.value ? Math.max(0, windowWidth.value - menuButtonRect.value.left + 8) : 0));

export function useSystemInfo() {
  return { statusBarHeight, windowHeight, windowWidth, safeAreaBottom, menuButtonRect, navStripTop, capsuleGutter };
}
