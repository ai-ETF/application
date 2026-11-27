/**
 * ============================================
 * 组件统一导出入口
 * ============================================
 * 导出所有公共组件，支持按需引入和全局注册
 */

// 通用组件
// NavBar / Loading / Empty 三个占位文件已移除：
// 它们是 0 字节空文件且从未被引用，保留只会让后来者以为已有现成组件。
// 空态/加载态请使用全局样式类 .app-state（见 styles/components.scss），
// 确实需要带交互的组件时再新建，并在此处补充导出。
export { default as TabBar } from './common/TabBar.vue';
export { default as SvgIcon } from './common/SvgIcon.vue';
export { default as BrandLogo } from './common/BrandLogo.vue';

// 业务组件
export { default as EtfCard } from './business/EtfCard.vue';
export { default as PositionItem } from './business/PositionItem.vue';
