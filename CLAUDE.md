# CLAUDE.md

## 一、项目概览

AI-ETF 是一个基于 uni-app + Vue 3 的跨平台投资辅助应用。

### 技术栈

| 类别 | 技术 |
|------|------|
| 框架 | uni-app 3.x + Vue 3 (Composition API) |
| 语言 | TypeScript |
| 状态管理 | Pinia (setup 函数模式) |
| 样式 | SCSS (Sass 3.0, `@use` 语法) |
| 构建 | Vite 5.x |

### 文件分工

```
src/
├── api/                # 接口层
├── components/         # 组件
├── composables/        # 组合式函数（业务逻辑复用）
├── config/             # 配置
├── hooks/              # 通用 hooks
├── pages/              # 页面（路由页面，每个目录一个 index.vue）
├── stores/             # Pinia 状态管理
├── styles/             # 全局样式
├── types/              # 类型定义
├── utils/              # 工具函数
├── uni.scss            # uni-app 全局样式变量（自动注入所有组件）
├── main.ts             # 应用入口
├── App.vue             # 根组件
└── pages.json          # 路由与页面配置
```

---

## 二、前端页面设计规范

### 样式分层：令牌 → 混入 → 全局类 → 工具类 → 局部

样式按 5 层组织，依赖只能自上而下，入口唯一：`styles/global.scss`（由 `App.vue` 引入）。

| 层 | 文件 | 职责 | 什么时候用 |
|---|------|------|-----------|
| L0 令牌 | `styles/variables.scss` | 颜色 / 字号 / 间距 / 圆角 / 阴影 | 任何具体数值 |
| L1 混入 | `styles/mixins.scss` | 一组属性的组合（编译期内联） | 需要一个"样式函数" |
| L2 基础 | `styles/reset.scss` | 元素级归一 | 不要直接改 |
| L3 组件 | `styles/components.scss` | 跨页面视觉契约 `.app-*` | 卡片 / 列表 / 行 / 区块 / 空态 / 徽标 |
| L4 工具 | `styles/utilities.scss` | `.u-*` 布局、文本、等宽数字 | 模板里的一次性微调 |
| L5 局部 | `*.vue` 的 `<style scoped>` | 单个组件独有的结构 | 以上都不满足时 |

**决策顺序（照着选，不要跳级）：**

1. 是"一整块部件"？→ 用 `.app-*` 全局类，不要在 scoped 里重画一遍
2. 是"一组固定属性"？→ 用 `@include`（`stack` / `icon-gap` / `divided-row` / `numeric` / `state-block` …）
3. 只是模板里调一次的对齐或留白？→ 用 `.u-*`
4. 都不是 → 写 scoped，且数值必须来自 L0 令牌

#### 列表：两种范式，禁止混用

```html
<!-- 卡片式：项之间留间隙，不加分割线 -->
<view class="app-list">
  <view class="app-list__item app-card"> ... </view>
</view>

<!-- 分隔式：整体一张卡，行之间用 2rpx 分割线（设置菜单、费率明细） -->
<view class="app-list app-list--divided">
  <view class="app-list__item app-row"> ... </view>
</view>
```

```scss
/* 子项类名是自定义的，用 mixin 而不是手写 margin */
.my-list { @include stack('.my-item'); }

/* 图标 + 文字 */
.my-head { @include icon-gap; }
```

#### 禁止事项（都是历史上踩过的坑）

- ❌ 在 `uni.scss` 里新增 `$uni-*` 令牌 —— 该文件已收敛为说明文件，两套间距/圆角会互相污染
- ❌ 再造一套卡片圆角/内边距组合 —— 先确认 `.app-card` 是否已覆盖
- ❌ 用 `$spacing-md`(12px) / `$spacing-lg`(20px) 做结构性间距（不在 8px 栅格上），结构间距一律用 `$gap-*`
- ❌ 列表项之间手写 `margin-top` —— 用 `.app-list` 或 `@include stack()`
- ❌ 自定义组件当列表项却不传 class —— `<PositionItem class="position-item" />`
  （小程序里组件渲染成 `<position-item>` 壳，class 只落在组件内部根节点，
  父页面的 `.list > .item + .item` 会**全部匹配失败**，间距丢失；H5 端却正常）
- ❌ 手写 `.svg-icon + .xxx { margin-left }` —— 用 `@include icon-gap`
- ❌ 金额/价格/涨跌幅不加 `@include numeric` —— 纵向扫读时小数点会跳动
- ❌ 只在选中态加 border（会导致点击时整行位移）—— 基础态写 `border: 2rpx solid transparent`
- ❌ 在组件里硬编码颜色 —— 涨跌色必须用 `$color-up` / `$color-down`

### 品牌风格要求

- **严格遵循** `assert/DESIGN_SYSTEM.md` 和 `frontend-design` 中定义的设计规范
- **暖色调体系**：所有颜色必须与米色背景 `#F9F6F0` 协调，禁止使用冷色调
- **红涨绿跌**：上涨用 `#DC2626`（红色），下跌用 `#16A34A`（绿色），符合中国市场惯例

### 图标规范

- **必须使用 SVG 图标**，通过 `SvgIcon` 组件引入
- **禁止使用任何表情包/emoji** 作为图标替代
- **品牌logo**：界面内统一用 `BrandLogo` 组件（`variant` 可选 `tile` / `round` / `plain`），不要直接写 `image` 标签引 `/static/logo.png`
- **小程序头像**：`assert/mp-icon-144.png`（白底 144×144，上传到微信公众平台「设置-基本设置-小程序头像」，代码无法配置）
- 图标/头像素材改动后执行 `node scripts/gen-icon.js` 重新生成各尺寸
- SVG 图标放在 `src/static/icons/` 目录下
- 使用方式：`<SvgIcon name="icon-name" />`

---

## 三、uni-app 开发规范

### 平台 API

- 使用 `uni.xxx` API，不使用 Web API
  ```ts
  /* ✅ 正确 */
  uni.request({ url: '...' });
  uni.navigateTo({ url: '/pages/detail/index' });
  uni.setStorageSync('key', value);

  /* ❌ 错误 */
  fetch('...');
  router.push('/detail');
  localStorage.setItem('key', value);
  ```

### 路由与页面

- 路由在 `src/pages.json` 中声明，不使用 vue-router
- 路由跳转使用 `uni.navigateTo` / `uni.switchTab` / `uni.redirectTo`
- 页面文件统一放在 `src/pages/xxx/index.vue`

### 组件标签

- 使用 uni-app 基础组件，不使用 HTML 标签
  ```html
  <!-- ✅ 正确 -->
  <view class="container">
    <text class="title">标题</text>
    <image src="..." mode="aspectFill" />
  </view>

  <!-- ❌ 错误 -->
  <div class="container">
    <span class="title">标题</span>
    <img src="..." />
  </div>
  ```

### 生命周期

- 使用 uni-app 生命周期：`onLoad`、`onShow`、`onHide`、`onReady`、`onUnload`
- 页面级逻辑优先用 uni-app 生命周期

### SCSS 变量注入

- **不要**在组件中 `@import` 变量文件，变量已通过 `vite.config.ts` 的 `additionalData` 自动注入
- `uni.scss` 中的变量同样自动注入所有组件，无需 import

### Mock 数据与开关

Mock 是「路由拦截」实现：`utils/request.ts` 在发真实请求前调用 `mockRequest()`，
按「方法 + 路径」命中 `src/mock/*` 里的路由就返回本地数据，未命中才走网络。
业务代码对 mock 完全无感知，不要写 `if (mock)` 分支。

**开关优先级（从高到低）**

1. 运行时覆盖：本地存储 `ai-etf:mock-override`（`on` / `off`）
2. 构建期变量：`.env.development.local` 里的 `VITE_USE_MOCK=true`（需重新 build）
3. 默认关闭，直连后端

**怎么切**

```js
// 微信开发者工具 Console，切换后立即生效，重建缓存也保留
__mock.on()      // 强制走 mock
__mock.off()     // 强制走后端
__mock.reset()   // 清除覆盖，跟随 .env
__mock.status()  // 看当前状态
```

代码里判断用 `isMockEnabled()`（`@/config`），**不要**用 `USE_MOCK` ——
它是构建期常量，感知不到运行时切换。

**演示账号**

mock 的登录接口不校验密码，任意 **3-32 位字母/数字/下划线/短横线** 的用户名 + 非空密码都能登录。

- 统一用 `demo` / `12345678`（定义在 `config/index.ts` 的 `MOCK_DEMO_ACCOUNT`）
- mock 模式下登录页会**自动预填**这两个值，点提示条可一键登录
- 用户名规则来自 `utils/auth.ts` 的 `validateUsername`，邮箱（含 `@`）作为旧账号兼容同样放行

**初始数据规模**（用于验证长列表、分页、截断、涨跌色）

| 模块 | 数量 | 覆盖的边界 |
|---|---|---|
| 标的池 | 31 只（16 场内 + 15 场外） | A/C 份额、超长名称、宽基/行业/海外/黄金 |
| 自选 | 25 只 | 长列表滚动；另有 6 只未加入，可测「搜索→添加」 |
| 会话 | 24 条 / 78 条消息 | 超长标题、同日多条、多轮对话 |
| 持仓 | 9 只（5 盈 4 亏） | 涨跌色、盈亏排序 |
| 交易流水 | 56 条（3 页） | 分页加载、已清仓标的 |

**加数据只改一个文件**

标的池、历史序列、分时/K 线/净值生成全在 `src/mock/dataset.ts`。
新增基金往 `ETF_SEEDS` 或 `OTC_SEEDS` 里加一条种子即可（费率按类别自动补全），
搜索、自选、详情、持仓会同时生效。**不要**直接改 `FUNDS`，它是 seeds 经 `buildFund()` 的产物。

三条硬约束（改 mock 时必须遵守）：

- **日期相对今天生成**：不要写死日期，`recentTradingDays()` 会自动跳过周末
- **随机必须可复现**：用种子随机，同一代码每次返回同一条序列，否则列表数字会跳
- **账目必须自洽**：持仓的「买入总量 − 卖出总量」要等于持仓份额，
  改 `portfolio.ts` 的种子数据后请重新核对，否则用户一算就发现是假数据

mock 开着却没命中路由时，控制台会打印
`[Mock] 未命中 mock 路由，将走真实网络请求`，
看到这行说明该端点漏配了——历史上正是这类漏配造成了「登录成功又被打回登录页」的假故障。

---

## 四、代码规范

### 注释要求

**关键逻辑必须添加注释**，便于调试和定位问题：

```ts
// ✅ 正确 — 说明意图和原因
// 从本地缓存恢复 token，避免每次启动都要重新登录
const savedToken = uni.getStorageSync('token');

// ✅ 正确 — 复杂逻辑分步骤注释
// 步骤1: 校验持仓数量
if (positions.length > MAX_POSITIONS) {
  // 步骤2: 超出上限时触发风险提示
  showRiskWarning();
  return;
}

// ❌ 错误 — 注释只是重复代码
// 获取 token
const token = getToken();
```

### 调试信息

**在关键节点添加调试日志**，使用统一的前缀格式便于过滤：

```ts
// 接口请求
console.log('[API] 请求发起:', url, params);
console.log('[API] 响应成功:', url, response);
console.error('[API] 请求失败:', url, error);

// 状态变更
console.log('[Store] 用户登录:', userInfo.nickname);
console.log('[Store] Token 过期，清除认证状态');

// 页面生命周期
console.log('[Page] ETF详情页加载:', etfCode);
```

---

## 五、会话行为规范

### 回答前信息对齐

在回答用户的任何问题或执行任何任务之前，必须先做以下三件事：

1. **复述理解**：用自己的话概括你理解的用户指令和需求
2. **列出获取的信息**：列出你从当前会话、文件、搜索结果中获取到的所有相关信息
3. **说明假设**：列出你尚未确认但正在采用的假设（如果有）

这样做是为了确保我们信息对齐，避免因理解偏差导致无效工作。

```markdown
<!-- 示例格式 -->

**我理解的你的需求：**
- 需求1：...
- 需求2：...

**我获取的信息：**
- 信息1：...
- 信息2：...

**我的假设：**
- 假设1：...
- 假设2：...
```



