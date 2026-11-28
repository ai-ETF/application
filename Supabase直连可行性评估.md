# 前端直连 Supabase 可行性评估

> 议题：注册/登录不再经过 FastAPI，前端直接用 publishable key（旧称 anon key）调用 Supabase Auth，session 由前端管理。
>
> 评估方式：Supabase 官方文档核查 + 微信小程序平台规则核查 + 本地代码检索。
> 结论：**技术可行，但「全量直连」在生产环境有 5 个硬约束，其中 2 个是阻塞级。建议改为「只把 Auth 挪到前端，业务数据继续走后端」的折中路线。**

---

## 一、本地代码现状（先摆事实）

| 检查项 | 结果 | 含义 |
|---|---|---|
| 前端是否已有 Supabase 调用 | `grep "\.from('"` 在 `src/` 下 **0 处命中** | 前端从未直连过 Supabase，改造是从零新增，不是迁移 |
| `src/utils/supabase.ts` | 存在，但 `supabaseUrl = 'https://your-project.supabase.co'`，占位值，且注释标了 `@deprecated` | 客户端初始化代码是死的，未接入 |
| 数据库表清单（`src/types/supabase.ts`） | `ai_requests`、`chats`、`messages`、`documents`、`document_chunks`、`message_chunks`、`files`、`user_allocations`、`user_risk_answers`、`user_risk_profiles`、`risk_questionnaires`、`market_indicators`、`allocation_models` | 其中 6 张是强用户隐私表（对话记录、AI 请求日志、风险测评、持仓配置） |
| `supabase/` 目录 | 空。**没有任何 migration 或 RLS 策略文件** | 无法从代码确认 RLS 是否已开启——这是本次评估最大的信息缺口 |
| `.env.*` | `VITE_API_BASE=https://ai-etf.xyz`，无任何 Supabase 配置 | 当前唯一出入口是自建 FastAPI |
| 注册实现（`useAuth.register`） | `accountToBackendEmail()` 把用户名拼成 `用户名@ai-etf.xyz` 提交给后端 | 见下方「致命冲突 1」 |

**关键背景**：`ai-etf.xyz` 这个域名的注释写得很清楚——它是拿来当"假邮箱域名"用的（`users.ai-etf.xyz` 是 NXDOMAIN 才换成主域）。也就是说你现在的账号体系本质是「用户名 + 伪装的邮箱标识」，不是真邮箱体系。

---

## 二、能力边界：谁能做什么

Supabase 官方对 key 的定义是明确的二分层：

| 能力 | publishable (anon) key | secret (service_role) key |
|---|---|---|
| 定位 | "贴在门上的钥匙，只开大厅" | "主钥匙，揣在自己兜里" |
| 权限 | 受 RLS 约束，只能看到策略允许的行 | **绕过 RLS，全库读写** |
| 浏览器可放 | ✅ 设计如此 | ❌ 绝对不行 |
| 前端该用 | ✅ | ❌ |

所以对「前端直连注册」这件事，能力边界是：

| 前端能做 | 前端不能做 |
|---|---|
| `signUp` 创建 auth.users 记录 | 绕过邮箱验证策略 |
| `signInWithPassword` 换 session | 用 admin API 直接创建「已确认」用户 |
| 持有/刷新/轮换 refresh_token | 写审计日志、做风控、发自定义邮件 |
| 按 RLS 策略读写表 | 跨用户读数据（RLS 会挡） |
| 处理 401/过期/重放 | 执行 service_role 级别的业务初始化 |

一句话：**publishable key 拿到的权限，等于"一个登录用户能做的事"，不等于"后端能做的事"。** 你现在后端在注册时做的那些"看不见的工作"（如果存在），直连之后全部无处安放。

---

## 三、五个硬约束（按严重度排序）

### 🔴 约束 1：微信小程序不允许请求未备案域名 → Supabase 默认域名直接不可用

微信规定：小程序 `request` 合法域名必须**完成 ICP 备案** + 全站 HTTPS + 不能带端口。`xxx.supabase.co` 是境外域名，无法备案，**在小程序真机上会直接报 `url not in domain list`**。

这意味着：

- **H5 端**：可以直连（浏览器没有域名白名单）。
- **小程序端**：必须给 Supabase 配 **Custom Domain**，把 `api.ai-etf.xyz`（你已备案的域）CNAME 到 Supabase。

Custom Domain 的代价：
- 属于付费 add-on，**$10/月/项目**，Free 计划不含，必须先上 Pro（$25/月）
- 这是个纯"为了满足平台规则"的额外支出，不带来任何功能

> 若不做 Custom Domain，小程序端就只剩两条路：① 继续走后端代理（回到现状）；② 用微信云托管/云函数代理（同样等于有后端）。**没有第三条。**

### 🔴 约束 2：假邮箱 + 前端直连 = 邮箱验证机制彻底失效

官方文档明确：
- `Confirm email` **开启**时，`signUp` 返回 `user` 但 `session` 为 `null`，用户必须点邮件链接才能登录。
- `Confirm email` **关闭**时，`signUp` 直接返回 `user + session`，且**隐式把所有邮箱标记为已验证**。

你现在的注册是 `用户名 → 用户名@ai-etf.xyz`。这个地址**收不到任何邮件**（`ai-etf.xyz` 没有对应邮箱服务）。于是：

| 选择 | 结果 |
|---|---|
| 开 Confirm email | 用户永远收不到确认邮件，**注册流程直接死锁** |
| 关 Confirm email | 注册可用，但**任何人都能拿任意假邮箱批量注册**，且无法区分真实用户 |

而且后端现在很可能用的是 **admin API + `email_confirm: true`** 来"创建即确认"——这个能力属于 service_role，**前端永远拿不到**。直连之后这部分逻辑必然丢失。

> 这是本方案最硬的一处：**账号标识体系（用户名）和邮箱验证（真实邮箱）在物理上就是冲突的。** 直连 Supabase Auth 等于被迫在"邮箱体系"和"用户名体系"之间做选择。

### 🟠 约束 3：publishable key 暴露的不是"注册接口"，是整个 Data API

这是最容易被低估的一条。前端一旦把 key 打进包里：

```
攻击者拿到 key → 直接 curl https://xxx.supabase.co/rest/v1/ai_requests?select=*
                → 只要这张表 RLS 没开 / 策略有洞，全部数据敞开
```

你的 `ai_requests` 存 prompt 和 response（AI 语料），`documents` + `document_chunks` 是知识库，`messages` 是用户对话。**这些表的存在本身就构成诱因。**

当前架构下 Supabase 的 Data API 完全不在公网暴露面内（所有请求经 FastAPI），这是你现在最大的安全红利。直连会把它一次性交出去。

规避手段只有两个，且必须二选一：

- **A. 全表 RLS 兜底**：14 张表逐张 `ENABLE ROW LEVEL SECURITY` + 写策略，且 `anon`/`authenticated` 的 grant 收紧到最小。工作量取决于策略复杂度，但这是硬性前置条件。
- **B. 关掉 Data API**：`REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon, authenticated;` 只保留 `auth` schema 可用。这样 publishable key 只能调 Auth，读不到任何业务表。

> 推荐 B（配合 A 一起做）。既然业务数据仍走 FastAPI，前端根本不需要 PostgREST 权限。这一刀砍下去，风险面从"14 张表"缩到"只有 auth 端点"。

### 🟡 约束 4：小程序端没有 fetch，官方 SDK 需要适配层

`@supabase/supabase-js` 依赖浏览器 `fetch` / `WebSocket` / 完整 `URL`。小程序环境三者都残缺（微信的 `URL` 实现不可改写且会拒绝部分域名）。

社区方案（`supabase-mp-js`、`@supabase-uni/supabase-js`、`@supabase-wechat/supabase-js`）可解，但都有代价：
- 引入一层非官方维护的适配依赖（长期跟进风险）
- `wx.request` **不支持 PATCH**，PostgREST 的 `.update()` 直接失效（只做 Auth 不受影响）
- 包体积：官方 SDK + 适配层会吃掉几十 KB 主包空间

**更优解：不用 SDK，手写 Auth REST。** 你只需要 4 个端点：

```
POST /auth/v1/signup                              { email, password }
POST /auth/v1/token?grant_type=password           { email, password }
POST /auth/v1/token?grant_type=refresh_token      { refresh_token }
POST /auth/v1/logout
```

全部是标准 JSON + `apikey` 头，`uni.request` 一把梭，零依赖、零适配、零包体积。上一份《会话管理改造方案.md》里的 `session.ts` + `request.ts` 单飞刷新逻辑可以**原样复用**，只是把 `request()` 的 baseURL 指向 Supabase。

### 🟡 约束 5：平台侧的几个隐形上限

| 项目 | 数值 | 影响 |
|---|---|---|
| 内置 SMTP 发信 | **2 封/小时（全项目）** | 开启邮箱验证后，第 3 个注册的用户就收不到邮件。生产必须接自有 SMTP（并有送达率问题） |
| signup 频率 | 60 秒/次（可调） | 用户连点两次会失败，需要前端做节流 |
| token refresh | 1800 次/小时/IP | 足够，但说明官方对滥用有预期 |
| refresh_token | **永不过期，且只能用一次** | 必须严格单飞 + 轮换写回，否则并发即失效（详见会话管理方案） |
| 滥用防护 | 支持 CAPTCHA（hCaptcha/Turnstile） | 小程序里接 CAPTCHA 体验很差，可选项有限 |

---

## 四、还有一个绕不开的事实：微信登录

如果未来要做「微信一键登录」，链路必然是：

```
wx.login() → code → (AppSecret 在后端) → code2session 换 openid → 签发 session
```

**`AppSecret` 绝不能进前端**。所以微信登录永远需要一个服务端。直连 Supabase 只能覆盖"邮箱密码"这一种登录方式，覆盖不了最主流的国内登录形态。

---

## 五、三档方案对比

| | A. 全量直连 | B. 只挪 Auth（推荐） | C. 维持现状 + 后端加 refresh |
|---|---|---|---|
| 注册/登录 | 前端 → Supabase | 前端 → Supabase | 前端 → FastAPI → Supabase |
| 业务数据 | 前端 → Supabase（需全量 RLS） | 前端 → FastAPI（不变） | 前端 → FastAPI |
| session 管理 | 前端（SDK/自写） | 前端（自写，复用现有方案） | 前端（自写，等后端加接口） |
| 小程序可用性 | 需 Custom Domain（$10/月 + Pro） | 同左 | ✅ 无额外成本 |
| 数据暴露面 | 全部 14 张表 | 仅 auth 端点（关 Data API 后） | 零变化 |
| 邮箱体系 | 需重构（假邮箱不可用） | 需重构（同左） | 保持现状 |
| 后端改动 | 可砍掉 auth 模块 | 砍掉 auth，保留业务 | 只加 `/refresh` |
| 风控/审计/初始化 | ❌ 丢失 | ⚠️ 需用 Auth Hooks 补 | ✅ 保留 |
| 微信登录扩展 | ❌ 走不通 | ⚠️ 需另开后端通道 | ✅ 顺畅 |

### 关于 B 档的关键细节

B 档能成立的前提是：**后端不再签发 token，只校验 token。**

这完全可行，因为 Supabase 签发的 JWT 就是标准 JWT，后端用项目 JWT secret（或 JWKS）验证即可：

```python
# FastAPI 侧：从"签发者"变成"校验者"
payload = jwt.decode(token, SUPABASE_JWT_SECRET, algorithms=["HS256"], audience="authenticated")
user_id = payload["sub"]
```

用户 ID 仍是 `auth.users.id`，`chats.user_id`、`user_risk_profiles.user_id` 这些外键**不需要迁移**。这是 B 档最舒服的地方——数据模型零改动。

但 B 档要补两块：

1. **注册后的业务初始化**（如果现在后端在注册时写了 `user_risk_profiles` 等记录）→ 改用 Supabase 的 **Auth Hook（`after user created`）** 或数据库 trigger 在 `auth.users` 插入时自动建行。
2. **用户名唯一性**：现在靠"假邮箱唯一"间接保证。直连后如果改成真邮箱，用户名会变成可重复字段，需要单独加唯一索引 + 前端查重（而查重又需要读表权限…… 会绕回约束 3）。

---

## 六、结论与建议

**可行性判定：**

| 维度 | 结论 |
|---|---|
| 技术可行性 | ✅ 可行。Supabase Auth 的公开端点 + publishable key 就是为浏览器/移动端直连设计的 |
| 小程序端可行性 | ⚠️ 有条件。必须 Custom Domain + 已备案域名，否则真机拦截 |
| 生产安全性 | ⚠️ 取决于 RLS。当前代码库看不到任何策略文件，**在确认 RLS 全覆盖之前不建议上线** |
| 架构收益 | ❌ 收益有限。你这套 auth 的复杂度不在"经过后端"，而在"用户名伪装邮箱"这个自定义体系 |
| 架构代价 | 账号体系重构 + $10/月 + 数据暴露面扩大 + 丢失服务端风控 |

**我的建议：不要为了"直连"而直连。**

你现在真正的痛点是「token 1 小时到期就要重新登录」，而这个痛点**跟"注册走不走后端"没有因果关系**。C 档（后端加一个 `/refresh`）用最小的改动就能解决它，且不引入任何新的安全面。

如果确实想减少后端职责（这本身是合理目标），走 **B 档**，但按这个顺序推进：

1. **先查 RLS**：在 Supabase Dashboard 跑一遍各表的 `rowsecurity` 状态，把结果落到 `supabase/` 目录的 migration 里（现在这个目录是空的，本身就是个隐患）。
2. **关 Data API**：`REVOKE` 掉 anon/authenticated 对 public schema 的权限，让 publishable key 只能碰 auth。
3. **配 Custom Domain**：`api.ai-etf.xyz` → Supabase，上 Pro + $10/月。
4. **解决账号体系**：先定死「继续用户名伪装邮箱」还是「切真邮箱」。前者必须关 Confirm email 并接受无验证注册；后者要改注册表单和现有用户数据。
5. **接自有 SMTP**：如果选真邮箱，内置 2 封/小时必然不够。
6. **前端落地**：复用《会话管理改造方案.md》，只把 baseURL 换成 Supabase，手写 4 个 REST 调用。
7. **后端改造**：从"签发 + 代理"改为"只验 JWT"，用 JWKS 验签，补 Auth Hook 做业务初始化。

**不推荐 A 档**：收益（省掉一个 auth 模块）远小于代价（14 张表全量 RLS + 包体积 + 适配层 + 丢失风控 + 微信登录走不通）。

---

## 七、需要你确认的 4 件事

1. **RLS 现状**：14 张表里，有几张开了 RLS？现在有没有 `anon` 能读的策略？（这决定第 3 条风险是否致命）
2. **后端注册时做了什么**：除了 `auth.signUp` / admin create user，有没有写 `user_risk_profiles`、`watchlist` 之类的初始化数据？
3. **账号体系走向**：保持"用户名伪装邮箱"（那就得关邮箱验证），还是切真邮箱（那要改注册流程 + 存量用户）？
4. **上线平台优先级**：只上小程序？还是小程序 + H5 都要？H5 可以绕开备案约束，小程序绕不开。

---

## 附：核查来源

- Supabase《API keys》：anon/service_role 将于 **2026 年底弃用**，改用 `sb_publishable_` / `sb_secret_`；publishable key 可公开，安全依赖 RLS
- Supabase《Securing your data》：publishable key 设计上就是可暴露的，但必须配 RLS + 最小权限 grant
- Supabase《Production Checklist》：内置发信 **2 封/小时**；signup 60 秒/次；token refresh 1800 次/小时/IP；支持 CAPTCHA
- Supabase Auth 参考：`Confirm email` 开启时 `signUp` 的 `session` 为 `null`；refresh_token **永不过期但只能用一次**
- Supabase《Custom Domains》：$0.0137/小时（$10/月/项目），Free 计划不含，需 Pro
- 微信小程序规则：request 合法域名必须 ICP 备案 + HTTPS + 无端口；未备案域名真机报 `url not in domain list`
- `supabase-mp-js` / `@supabase-uni/supabase-js`：小程序需替换 fetch/storage/WebSocket；`wx.request` 不支持 PATCH
