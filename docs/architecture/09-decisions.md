# 09 · 决策台账

> 这份文档是**唯一需要你逐条过目的地方**。其他几篇是论据，这一篇是结论。
> 回复「全按推荐」＝ 我把 §2 的待裁决项按"推荐"落地；也可以只挑其中几条改写。
>
> **编号纪律（2026-10 立）**：`D-xx` 只给**已定**项，`U-xx` 只给**待裁决**项；
> 后来的插入**加字母后缀**（先例 `D-11b`），**不重排** —— 别的文档会按号引用。
> 从各篇并入的开放问题从 `U-16` 起续编（见 §2 末尾）。各篇自己的「待你裁决」段
> 是这些条目的**草稿与论据**；**编号以本表为准**，那里引用本表的号。

## 1 · 已定（你已裁定，或由裁定直接推出）

| # | 决策 | 依据 |
|---|---|---|
| **D-01** | **better-sidebar 是可选依赖**：在 → 注册进它的 tab；不在 → 退回宿主 `sidebarRightTabs`。**两条路互斥**（betterSidebar 注册本身会生成官方胶囊） | 你的 Q1 裁定 = B；[03 §3.1](./03-core-plugin.md) |
| **D-02** | **数据源 = B + C**：内建公开端点 provider（host 半代理 + 限速 + TTL），并把"用户自建源"（HTTP / 本地文件）做成一等公民。同花顺 Pipeline 作第二个 provider，不作唯一真源 | 你的 Q2 裁定；[05 §4](./05-data.md) |
| **D-03** | **覆盖目标是全市场、全生命周期、时空全覆盖**；且"全覆盖"按**契约**判定，数据按 provider 逐格填 | 你的原话 + [01 §2](./01-scope.md) |
| **D-04** | **核心 = `packages/dsh-invest`**：host 半是数据基础架构，client 半是窗口管理器 + 插件宿主 | 你的原话 |
| **D-05** | **回测引擎、AI 交易引擎、金融画布、画板、dashboard 都是子插件**，核心不认识它们 | 你的原话 |
| **D-06** | **两侧服务同名 `ctx.invest`**（host = 数据，client = 工作空间） | [03 §1](./03-core-plugin.md) |
| **D-07** | **子插件永不 value-import 核心**（只 `import type`）；**核心永不 import 子插件**。构建期纯度门守第一条 | [02 §3](./02-repo.md) |
| **D-08** | **npm 包名 `dsh-invest` 不变**：它是模块加载器 id、路由前缀、profile 行 id、locale 命名空间四位一体 | [02 §1](./02-repo.md) |
| **D-09** | **窗口承载面**：浮窗 → `shell.overlay`；整页画布 → `main`；常规面板 → 壳 A / 壳 B | [04 §1](./04-window-manager.md) |
| **D-10** | **绝不把宿主的列当作自己的拖放属地**。dock 区只在**我们自己的**整页面板内部；拖到宿主列上不做任何事 | [04 §0.1](./04-window-manager.md)（`floats` 的死因） |
| **D-11** | **核心自己不碰凭据、不下单、不 spawn 进程**（T0/T1）。**T2/T3 由插件实现**，且必须走凭据服务 + 显式授权 + 审计 —— 架构为它们留了完整位子，这**不是"不做"**而是"不由这一层做" | [07 §1](./07-trust-and-roadmap.md)；留位清单见 [01 §4](./01-scope.md) |
| **D-11b** | **一切能力都必须在插件架构里有位子**。判据：一个新插件能否**只靠已公开的服务面**把这件事做完？不能就是核心缺位子（缺陷），而不是把这件事划成非目标 | 你的裁定；[01 §4](./01-scope.md) |
| **D-12** | **生命周期是三段**：发现 → 研究 → 交易。回测 / 模拟盘 / 实盘都是**交易环节里的执行方式**，AI 交易引擎也在交易环节，且**建在回测引擎之上**（三级插件层级） | 你的裁定；[11](./11-layering.md) |
| **D-12b** | **几何永远走 `ref + 每帧批处理 + 松手提交`**，绝不进 React state；拖拽必须有 abort 路径 | [04 §4](./04-window-manager.md)（better-sidebar #315）。**⚠️ 号是 2026-10 补的**：它原先与 D-12 撞号，按后缀纪律改成 `D-12b` |
| **D-13** | **用户数据的落盘走 storage domain**，不自己写裸 JSON 目录；**不执行外部命令**，出站只有 provider HTTP。⚠️ 范围限定见 [04 §5.0](./04-window-manager.md)：**布局与 tab 列表**那类"属于这台机器"的高频状态走浏览器 `localStorage`，**不进** storage domain | [05 §8](./05-data.md)；[U-06](./09-decisions.md) |
| **D-14** | **「复盘」不是一个阶段，也不建模成反馈环**。它是**用户自己的一类任务**：要复盘时用的仍是发现/研究/交易这三段的动作与产出物。因此 `LIFECYCLE_STAGES` 的第四段 `review` **已收回**（`/dsh-invest/stages` 回三段、界面渲染三段、构建期 marker 与断言同步改完）。归因记录这类产出物将来由复盘类的**窗口/插件**承载，不占阶段的位子 | 你的裁定；[11 §8.1](./11-layering.md)；[01 §1-C](./01-scope.md) |
| **D-15** | **文件存储是一个可插拔的后端端口**：核心**定义端口**（`FileStore`，窄必需：`id` / `append` / `replace` / `read` / `list` / `remove`；可选 `sync?` / `close?` / `describe?`），**具体实现由子插件注册**，我们提供一个**原始的本地存储**作为默认组件（默认实现 = **工作区目录 / 全局文件夹下的本地文件**，不是自研文件格式）。**工作区级与全局级共用这一个端口**，只是根不同。注册语义照 `llm.registerAdapter` 模板（一个后端名一个实现 / 冲突即抛 / 候选集整体校验后原子替换 / 可调用 disposer + `.replace()`）。⚠️ `append` 与 `replace` 是**两个原语不能合并**（前者追加+fsync，后者 tmp+fsync+`rename`） | 你的原话（"允许别的插件进行调整"）；[15 A.4](./15-cache-and-architecture.md)、[A.9 ①](./15-cache-and-architecture.md)；参照 nautilus v2.0.0rc7 的 `CacheDatabaseFactory` / `CacheDatabaseAdapter`（`crates/common/src/cache/database.rs:123-135`、`:138-655`） |
| **D-16** | **权威是文件，不是内存 cache，也不是宿主 domain**：工作区级产物落在**工作区目录**下（根 = `ctx.workspaceRegistry.get(id)?.path`），全局数据（`watchlist`）落在**全局文件夹**下的一个文件。⇒ **不引入 cache 层**（nautilus 的 cache 是"从 event store 导出的写穿投影"，我们没有要导出的东西）、**不引入 event store 子系统**（不需要"把权威再捕获一份"）、**崩溃恢复 = 重读文件**（容忍尾部截断），**"先写日志再发单" = journal 的 `append` + 等待**。⚠️ **"文件即权威"只保证写点唯一，不自动保证"发单前已落盘"** —— 那条保证要求 `append` 的 resolve 早于命令发出，且 nautilus 自己**没做到**（`docs/concepts/event_sourcing.md:110` 逐字 *"Capture is **asynchronous**, not an acceptance gate on dispatch."*） | 你的两条裁定；[15 A.2](./15-cache-and-architecture.md)（含与 nautilus 的逐条对比）；[11 §2.1](./11-layering.md) |
| **D-17** | **四张表全部离开 `dsh_invest` domain ⇒ `InvestDomainSpec` 整体退役**：`watchlist`→全局文件；`fill` / `holding` / `providerConfig`→工作区文件。**不保留极小用途**（两个候选留用都被否："哪些工作区有数据"**可从目录树派生**，给它槽位等于给它一份会撒谎的权威；"上次打开的工作区"逐字命中 [12 §6](./12-user-data.md) 的**宿主偏好面**）。因此 [05 §10.2](./05-data.md) 那条"补 `global` 槽位"**已作废（不删，写明为什么不再需要）**。★ 随之产生三件必须做的事：① **四条能力自建**（原子写 / 版本戳与迁移 / 健康三态 / 往返自检，且"不认识的版本要**报错**而不是像 domain 那样丢弃"）；② **`/health` 改口径**，粒度到**每个根**，保持"两个失败面不合并"的纪律；③ ★ **IO 端口成为地基** —— 文件存储端口建在**同一个 IO 端口**之上，**不许各写一套 `fs` 访问**（照 [06 §5 红线 2](./06-plugin-contract.md) 的"不许绕过"） | 你的两条裁定；[15 A.8 / A.9 / A.10](./15-cache-and-architecture.md) |

| **D-18** | ★ **全市场数据供应 = 插件化，并且允许插件声明需要 API_KEY 的数据源**。两条合起来才完整：① **一个源一个包**（`dsh-invest-provider-<slug>`），核心只定义契约（`ProviderDescriptor` / `CoverageCell` / 选源）与实施**出站义务**，除 B 类公开端点外**不内建任何源**；② **需要凭据的源是一等公民**，但**核心永不碰值** —— 声明走已有的 `ProviderDescriptor.credentials: 'none' \| 'user-provided'`（[`coverage.ts:118`](../../packages/dsh-invest/src/shared/market/coverage.ts)），**值由宿主凭据缝持有**（[07 §2](./07-trust-and-roadmap.md) 那条"若宿主提供凭据缝…走它"**已实测为真**），我们只在自己的 config 里放一个 `role('credential-ref')` 的**引用名字段**。⚠️ **T2 的授权落点随之明确**：装这个插件 = 第一次授权、填/选这个引用名 = 第二次（宿主 manifest **没有** permission 字段，见 [17 §5.3](./17-data-source-plugins.md)） | 你的两条指示（2026-10）；[17](./17-data-source-plugins.md)（含逐包核实与三条反例：POST / HMAC 签名 / socket ⇒ 核心**不可能**统一注入鉴权） |

| **D-19** | ★ **`portfolio` 是投资组合 = 账本切片的派生视图，不是实体、不是策略的别名**。`strategy` 是决策者（不携带账户）；`account` 是资金/权限边界（不携带数据源、不反向引用策略/Run）；`run` 是唯一把「策略 + 执行目标 + 数据 + 风控快照」绑成一次尝试的记录，其执行目标是 tagged union（回测无账户）。组合只有两种切片：`account`（场所口径，含现金/权益/对账残差）与 `strategy`（成交归因，无现金）。**旧 `portfolios.json` 不迁移**（不考虑兼容）；`Strategy` 取代 `Portfolio` 成为 `strategies.json` 的实体。理由与迁移对照见 [18](./18-domain-relations.md) | 你的裁定（2026-10：「portfolio 是投资组合，是组合/账本视图，不是策略」）；[18 §2.4/§2.4b](./18-domain-relations.md) |

| **D-20** | ★ **动作按「对前端的依赖」分三类，而不是二类**（`render` / `display` / `headless`）：`render` = 结果只存在于渲染里（截图），必须由画着本会话的页面执行；`display` = 后台就能执行、前端只是展示面（图表文档与 `apply_script`），状态落盘，用户打开界面即可看到；`headless` = 仅后台（账户/策略/Run/交易/设置）。判据只有一条：**结果的权威形态是不是像素**。★ 推论：`chart.*` 的文档与脚本动作**搬回宿主侧**（`chart.json` + 宿主行情 + 宿主引擎三件东西都不在浏览器里），客户端只留 `chart.screenshot`；**后台会话不再需要切到前台**，`list_actions` 打开面板只是展示建议。★ 前端**订阅**这三类：`display` 动作成功后宿主沿实时通道推一帧 `display`（只带动作名，不带文档），页面重读**自己那张图**再套用市场与脚本指标 —— 通知是建议，读失败只告警、不改写动作结果；没有页面时静默，下次挂载按文档补铺。⚠️ `run_script`/`apply_script` 的 bars 来自宿主行情面，不保证与屏幕上一段逐根相同（返回里带 `bars` 便于核对） | 你的裁定（2026-10-22：「除了截图这类依赖前台渲染的 action，其他 action 应该状态会存下来，等用户打开界面就能看到操作结果，在前端的操作渲染只是一种建议」）；[README「动作的三类」](../../packages/dsh-invest/README.md)、`packages/dsh-invest/src/shared/actions.ts` 的 `ActionClass` |

## 2 · 待你裁决

格式：**问题 → 我的推荐 → 不决定的后果**。回「全按推荐」即可。

### 高影响（会改架构形状）

**U-01 · 「空间」的读法。** ✅ **已裁定（2026-10）：两者都做**，见
[D-04](./09-decisions.md)。横截面是**数据能力**，工作区是**数据作用域**；
这正是"核心 = 数据 + 窗口管理器"的由来。

**U-02 · 第一个 provider 覆盖哪个市场。**
"全市场"是契约目标，但**实现必须从一格开始**。
- 推荐：**A 股 + 港股 + 美股三个市场的股票/ETF/指数**，用它把"多市场 + 多时区 + 多币种 + 复权"四条难路走通；期货/期权/加密先把 contract 里的能力位留好。
- 不决定：无法排 M1 的验收。

**U-03 · 双时间的适用范围（全篇最贵的一个决定）。**
知识时间会让"复权因子一改，整段历史都是新版本"。
- 推荐：**行情只做单时间 + 全局 `revision` 号；事件类数据（财报/分红/成分变更）做真双时间。** 后者才是前视偏差的主要来源，前者用 revision 已经能保证"同一次回测只用同一代数据"。
- 不决定：M1 的存储层无法定稿，且这条**晚改要重灌全部历史数据**。

**U-04 · 覆盖率棘轮。** ✅ **已裁定（2026-10）：整条移除覆盖率门。**
`coverage` 脚本、vitest 的 `thresholds`、`@vitest/coverage-v8` 与 CI 的那一步全部删除；
行为测试仍跑 `pnpm run test`（`check:all` 与 CI 里都是这一条）。理由：阈值一旦从「新代码
必须有用例」变成「每一行都必须被执行」，剩下的就只有为达标而写的测试，而代价是每次
提交都要多跑一条最贵的命令。

**U-05 · 子插件是否各自发 npm（含包名前缀）。**
- 推荐：**v1 先 workspace-only**（仓库内开发、用 `link:` 装进 profile），等 `ctx.invest` 契约冻结后再逐个发布。前缀用无 scope 的 `dsh-invest-*`（与核心一致）。
- 不决定：现在发布＝把一个随时会改的契约钉成公共 API。

### 中影响（会改实现路径）

**U-06 · 客户端布局状态落哪。** ✅ **已裁定（2026-10）：按"这份状态属不属于这台机器"分两条路。**
- 你的指示：**布局状态的整条处理链路（含落盘）参考 better-sidebar** —— 照办。
- **布局 + tab 列表** → **浏览器 `localStorage`**（key 带命名空间 + `scopeKey`，每分片 200ms 去抖）；
  **偏好** → 宿主的 profile patch 文档；**用户数据**（自选/持仓/成交/数据源配置/dashboard 状态）
  → **host storage domain**。
- **我先前推荐的"布局也进 host storage domain"作废**（与参照实现不一致，而且把"窗口摆哪儿"
  绑在了 [U-07](./09-decisions.md) 的 HTTP 面上）。完整规格见 [04 §5.0](./04-window-manager.md)
  与 [13](./13-layout-state.md)。

**U-07 · HTTP 面的定位与承载。**
- 推荐：① 承诺它**对非插件消费者开放**（agent 调用投资能力的唯一干净入口）；② 因此**改走 `connection.fetch`**，白拿宿主的信任围栏（Host 头 + `sec-fetch-site` + Origin 同源），删掉我们自己那个更弱的 `isLoopback`。
- **代价**：路由前缀从 `/dsh-invest/*` 变成 `/api/dsh-invest/*`——这是 D-08 里"四位一体身份"的一次变更，所以必须你点头。
- 不决定：M1 的路由层一直悬着，且我们继续维护一个比宿主更弱的鉴权门。

**U-08 · 浮窗的默认作用域与任务栏。**
- 推荐：默认**跟随会话**；允许描述符声明 `global`（盯盘类）。被最小化的窗口收进**工作台面板底部**一条任务栏，global 窗口在每条任务栏都可见。
- 不决定：作用域模型要返工（better-sidebar 的教训是"两套持久化会互相打架"）。

**U-09 · 窗口管理器的四个细节。**
- 推荐：① 窗口层 z 预算 **10–19**（宿主浮层 100+、插件面板 30、better-sidebar 面板 25，都不抢）；② 几何存**像素 + 渲染期 clamp**（与帧坐标系一致、可人肉调试）；③ `maximized` = **铺满自己的承载面**（不从 `shell.overlay` 搬家，避免两套坐标系）；④ 关闭方式**只有**关闭按钮 + Esc，不做 outside-click。
- 不决定：这几条各自都会牵动 [04 §4](./04-window-manager.md) 的交互实现。

**U-10 · 时序数据的物理格式。**
- 推荐：**先 `defineDomain` + `layout: 'per-record'` + sqlite 后端**（一 record 一行，点位高频写最优），按 `(resolution, venue, 时间窗)` 分表/分 key；**等性能真的顶不住再上自研列式段文件**。
  理由：不用自己写格式，SQL 就能做区间查询与增量；per-record 的 key 必须匹配 `[a-zA-Z0-9_-]+`（所以别想用 `000001.SZ` 当 key，要编码）。
- 不决定：M1 的存储层无法开工，而它是 M6 回测正确性的地基。

**U-11 · 是否引入 `@deepseek-ai/*` 依赖（为了宿主的 UI 原语）。**

> **2026-10 取证更新：这条的前提被推翻了，请重新裁决。**
>
> 我原先写的"零 `@deepseek-ai/*` 依赖，因为一旦声明预检就会开始审查、而且这门关不上"——
> 三处都不准：
>
> 1. **预检只做一件事：读 `peerDependencies` 里的版本范围，用 semver 比对。**
>    判定器 `boot/app-boot/src/plugin-compatibility.ts:61-88`：只读 `peerDependencies`（`:68`）、
>    只认 `@deepseek-ai/dsh` 与 `@deepseek-ai/dsh-*`（`:75`）、只做
>    `semver.satisfies(runtimeVersion, range, { includePrerelease: true })`（`:77`）。
>    **没有 import 扫描，没有包存在性检查，`dependencies` / `peerDependenciesMeta` 一个都不读。**
>    ⇒ "能不能过"是一个**范围**问题，而范围是我们自己写的（`>=0.2.0-rc.2` 无上界）。
> 2. **体积代价是零。** `ui-primitives` 与 `ui-dockkit` 在 `client/web/src/platform.ts:8-14` 的
>    `PLATFORM_MODULES` 里、由 `seed.ts` 静态 import ⇒ **每个 GUI 用户本来就在加载它们**。
>    那句"真身会连带 katex/shiki/simple-icons 一起拉进来"是真的，但它说的是**探针自建 esbuild 打包**
>    的成本，不是插件的运行期成本（插件只多一行 require）。
> 3. **代价的真实形态是"失败方式"，不是"审查"。** 我们是 **bundle**（`dsh.bundle.patch` + profile 的
>    `bundles` 列表里有 `dsh-invest`），而 bundle 路径上 peer 不满足的后果是
>    `skippedBundles` —— **patch 层永不加载 ⇒ tab / 路由 / 设置卡片全没**，
>    而且文档原文说这种跳过 "**nothing is printed**"（`boot/app-boot/src/profile.ts:731-732, 749-765`）。
>    本机**没有** `compatibility.json` 豁免 ⇒ 没有兜底。
>    **⚠️ 这才是真风险：不是"被审查"，是"宿主升版后整个插件静默消失"。**
>
> **顺带一条对参照项目的观察**：`DSH-better-sidebar` 的 12 个 peer 写死 `^0.2.0-rc.2`，
> 而我们本机运行时是 `0.2.0-rc.2`、**下一列（0.3.0-rc.1）实测全是 false**
> ⇒ 它离"宿主升一版就静默消失"只有一步。**要用就用无上界的 `>=`，不要用 caret。**
>
> **推荐（待你批）**：只声明**两个** peer —— `@deepseek-ai/dsh-client-ui-primitives` 与
> `@deepseek-ai/dsh-client-ui-dockkit`，范围 `>=0.2.0-rc.2`，两条都 `optional: true`；
> 两个包同时进**本包自己的** `devDependencies`（pnpm isolated linker，只为类型，
> 于是省掉参照项目那份 426 行手抄 shim）。**不改** `dsh.client.inject`（基线模块隐式可用）。
> 真实代价只有两项：**测试替身**（jsdom 侧要一个最小替身）与 **COMPATIBILITY.md §1 的措辞**
> （现文"本插件在任何 dsh 版本上都会被放行"将不再成立，要补低版本降级路径）。
> 另一条更省的路见 [04 §2.6.9](./04-window-manager.md) 末尾：宿主的 `DockSurface` 就是一棵分栏树。

> **✅ 已定（2026-10，方案 2）**：只声明**两个** peer ——
> `@deepseek-ai/dsh-client-ui-primitives` + `@deepseek-ai/dsh-client-ui-dockkit`，
> 范围 **`>=0.2.0-rc.2`（无上界）**、两条都 `peerDependenciesMeta.optional: true`；
> 同两个包进**本包自己的** `devDependencies`（pnpm isolated linker，只为类型 ⇒ 省掉参照项目
> 那份 426 行手抄 shim）。**不改** `dsh.client.inject`（基线模块隐式可用，加进去是噪音）。
> 不写进 `dependencies` —— 那样能过本地 verify 且预检看不到，但**清单在撒谎**
> （运行期真正解析它的是宿主模块表），还会往用户 profile 里装一份死重。
>
> ⚠️ **一条必须一起记住的残余风险：peer 不满足时我们**无法**做降级提示。**
> 我们是 bundle，不满足的后果是 `skippedBundles` ⇒ **patch 层永不加载 ⇒ 我们的代码一次都不跑**。
> 所以"探不到原语就给升级提示"这种降级**做不到** —— 那时候还没有任何我们的代码在运行。
> 能做的只有三件：① 范围下界选成"确实有这些原语的第一个版本"（`>=0.2.0-rc.2`）；
> ② 在 README/COMPATIBILITY 里**写明**"低于该版本的宿主上本插件会静默不加载"（是宿主的行为，不是我们的）；
> ③ 巡检宿主发布（参照项目有一条 `upstream-watch` 流水线可作模板），把范围维护当成例行事项。
> **用无上界的 `>=`，不要用 caret** —— `DSH-better-sidebar` 的 12 个 `^0.2.0-rc.2` 在下一列
> （`0.3.0-rc.1`）实测全部为 false，它离"宿主升一版就静默消失"只有一步。

> **落地前核实到的两条（2026-10，会咬人）**：
>
> 1. **两个包都能从 registry 装到 `0.2.0-rc.2`**（与本机运行时同版本），所以"devDependency 只为类型"
>    这条路**成立**，那 426 行手抄 shim **不需要**。但 ⚠️ **`pnpm view <包> version` 返回的是
>    `latest` dist-tag，不是你要的版本** —— `primitives` 的 latest 是 **`0.0.1-rc.1`**，
>    直接 `pnpm add` 会装到一个**又旧又不同**的构建上。**devDependency 必须钉死 `0.2.0-rc.2`**；
>    写 `^0.2.0-rc.2` 会解析到 `0.2.1-alpha.3`，那是另一个构建，类型与宿主不一致就是"编译通过、
>    运行期形状不符"这种最难查的错。
> 2. **`dockkit` 不在运行时 `node_modules` 里**（本机 Desktop app 下只有 `primitives` 与 `app-boot`，
>    都是 `0.2.0-rc.2`）—— 它由 shell 的模块表（`PLATFORM_MODULES` + `seed.ts` 静态 import）提供。
>    两个包都是**基线模块**，所以**不需要**在 `dsh.client.external` 里声明它们。
>
> **真正的成本只剩一处：jsdom 测试替身。** 真身入口可能连带 katex/shiki/simple-icons 等重依赖
> （参照项目为此维护了 216 行替身 + 85 个探针引用）。策略是**先试真身**，跑不动再加
> `vitest.config.ts` 的 `resolve.alias` 指向一个最小替身 —— 并且**生产构建必须仍然 external**，
> 产物里对这两个包只该有 `require("…")` 一行，绝不能出现它们的内部代码。
>
> ⚠️ **下面这两行「继续不引入」是旧推荐，已被上面的「✅ 已定（方案 2）」推翻，保留只为留痕：**
> ~~宿主 `ui-primitives` 有 `SegmentedControl`、`Menu`、`Tooltip`、`Modal`、`Toast`、`RiskConfirmation`…
> 都很合手。推荐继续不引入，一旦写进 `peerDependencies` 就跨过了唯一的兼容门。~~
> —— 那次取证的结论相反：**门是要跨的**，因为不跨的代价（`skippedBundles` 静默消失）
> 已经被 2026-10 的实测排除在"可接受"之外。落地情况见 [COMPATIBILITY §1](../../COMPATIBILITY.md)。

**U-12 · 子插件的数据纪律。**
- 推荐：① **子插件必须走核心取数**（红线 2），要接自家数据源就"注册一个 provider"，不许绕过；② **开放受限的跨插件事件总线**（只允许 `<插件短名>:<事件名>`、只广播、无返回值），避免插件间形成隐藏强耦合。
- 不决定：绕过取数会让缓存/限速/审计三件事同时失效；不开事件总线则画板与画布无法协作（"在 K 线上画趋势线"）。

### 低影响（可以边做边定，但先记下来）

**U-13 · `selfCheck()` 是否成为硬门禁。**
- 推荐：**是**。做成 `pnpm run verify` 的一条断言。它抓的是"TS 接口加了字段、zod schema 忘了加"——**写盘成功、下次 open 被 strip**，是静默丢数据，而我们的持仓/成交是嵌套结构，必然踩。

**U-14 · 审计的存处与 T3 的确认粒度。**
- 推荐：审计进**独立的 append-only 文件**（不受 domain 写入链阻塞，代价是自己做轮转与完整性校验）；T3 **默认逐次确认**，只在用户为某条策略显式勾选"允许自动执行，上限 X"之后才走自动路径 + 熔断。

**U-15 · 汇率与多币种是否进 v1。**
- 推荐：**进，但只做日频**。如果 v1 覆盖 A/港/美三市，跨币种组合的净值计算会立刻需要它——你上一代的 `fx-cache.json`（CNY/HKD/USD/USDT）就是被这件事逼出来的。

### 2.1 · 从各篇并入的开放问题（2026-10 补编）

> 它们原先只活在各自篇章的「待你裁决」段里，**没有号**，于是既容易被漏掉、也无法被引用。
> 现在给号续编；各篇对应位置保留论据，引用本节。

**U-16 · 联动位的默认值。**
- 背景：全局 `activeInstrument` × 每窗口 `link` 开关（[04 §2.4](./04-window-manager.md)）。
- 推荐：`link` **默认 true**。盯盘是主场景，"点哪只票所有图跟着走"是用户第一次打开时的预期；
  要"钉死"是一次**显式**操作。反过来（默认 false）会让新用户觉得这个工作台是死的。
- 不决定：默认值会随「第一次打开」的体验一起固化，之后改会让老用户觉得行为变了。

**U-17 · 窗口类型的落点，是建议还是强制。**
- 背景：描述符里的 `home`（[06 §3](./06-plugin-contract.md)）。
- 推荐：**建议**。用户可以把它拖到任意停靠位，插件只给默认落点。
- 不决定：若定成强制，用户就得理解"为什么这块画布不能挪"，而窗口管理器卖点正是可挪。

**U-18 · `paper` 与 `live` 执行器由谁实现。**
- 推荐：**(b)** —— 回测引擎带 `backtest` + `paper`，`live` 由独立的 broker 适配插件提供。
  理由：`live` 是唯一涉及 T3 与凭据的东西，它本来就该单独授权、单独审计。
- 不决定：(a) 会让回测引擎膨胀成"整个交易层"；(c) 最干净但最重，且契约没有实现就无法验证。
- 见 [11 §2](./11-layering.md)。

**U-19 · 策略的载体是代码还是数据。**
- 背景：`decide(context) → OrderIntent[]`。
- 推荐：**两者都要，但先做数据**。数据形态的策略能被非程序员使用、能被 AI 生成、
  能被序列化进回测记录；代码形态（子插件注册）是它的超集。
- 不决定：这决定回测引擎的输入面是"配置"还是"模块"。

**U-20 · 「订单意图 + `unknown`」要不要成为一张表。**
- 背景：nautilus 的实盘实证 —— 命令可能"已到交易所但结果不知道"，本地终态**不等于**交易所确认；
  只有 `fill` 的话，系统会给出**错误的确定感**（[11 §2.1](./11-layering.md)、[12 §5](./12-user-data.md)）。
- 推荐：**要**，与「工作区级注册表状态」一起进 [12 §5](./12-user-data.md) 的补齐清单。
  另两条散在 [12 §5](./12-user-data.md) 的状态已由 **U-06 ✅ 已定** 分流：
  **tab 列表跟布局走 `localStorage`**，**dashboard 状态跟用户数据走 host storage domain**。
- 不决定：M7 的审计与对账没有落点，而那是"先写日志再发单"能不能成立的前提。

**U-21 · cache 的权威在哪。**（**2026-10 从 [15](./15-cache-and-architecture.md) 并入**）
- ✅ **已裁定（2026-10）：第三条 —— 文件即权威。** 既不是 (a) 宿主 domain，也不是 (b) 追加型 journal：
  **工作区级产物在 `workspaceRegistry.get(id).path` 目录下，`watchlist` 在全局文件夹下的一个文件里。**
  见 [D-16](./09-decisions.md) 与 [15 A.2](./15-cache-and-architecture.md)。
- 留下的两条**仍然成立**的论证（不因裁定而失效）：
  ① **"文件即权威"只保证写点唯一，不自动保证"发单前已落盘"** —— 那条保证要求 `append` 的 resolve
  早于命令发出；nautilus 自己**没做到**（`docs/concepts/event_sourcing.md:110` 逐字 *"Capture is
  **asynchronous**, not an acceptance gate on dispatch."*），所以**它没有先例可抄，我们必须自己给屏障语义**
  （[11 §2.1](./11-layering.md) 的结论不变，只是落点从"没落点"变成"journal 的 append"）。
  ② 旧候选 (a)/(b) 的代价逐条**留档**在 [15 A.2.5](./15-cache-and-architecture.md)（将来若真要换成 (b) 要重算）。

**U-22 · 注册原语要不要补第二个（adapter 模式）。**（**2026-10 从 [15](./15-cache-and-architecture.md) 并入**）
- 背景：[14 §5.1](./14-backtest.md) 结尾说 *"实现上都是 `createRegistry`，**不需要第三个原语**"* ——
  这句**对 adapter 模式的行不成立**：`createRegistry`（[`registry.ts:52-92`](../../packages/dsh-invest/src/shared/registry.ts)）
  按**单个 `id`** 注册、没有多 route 的 all-or-nothing、**没有 `.replace()`**、没有 disposed 守卫；
  而 `llm.registerAdapter` 这三样都有（harness `packages/llm/llm/src/index.ts:300-311`、`:381-410`）。
  [14 §5.2](./14-backtest.md) 的表里**有 8 行是 adapter 模式**，[14 §16.3](./14-backtest.md) 又把结果存储后端
  也归到 adapter 模式，[D-15](./09-decisions.md) 的 `FileStore` 注册面**也是**。完整差异见
  [15 §3 第 5 条](./15-cache-and-architecture.md)。
- 推荐：**要** —— 补一个 route/replace 语义的原语（或给 `createRegistry` 加上这组语义）。
  至少 9 个面在等它：文件后端（[D-15](./09-decisions.md)）、结果存储后端（[14 §16](./14-backtest.md)）、
  撮合 / 费率 / 滑点 / 延迟 / 净值 / 日历（[14 §5.2](./14-backtest.md)）。
- 不决定：每落一个 adapter 面都要现编一套，且**必然各编一套**（[08 §5](./08-engineering.md) 的
  "两个地方各存一份权威状态"）。⚠️ 对**文件后端**尤其危险：`replace` 非原子 ⇒
  **同一份日志的前半段与后半段写到两个后端**。

**U-23 · 会话与工作区两条分区轴的关系。**（**2026-10 从 [15](./15-cache-and-architecture.md) 并入**）
- 背景：宿主给我们的分区轴是**会话**（`ctx.jobs` 的 `JobSpec.owner?: SessionId`、`shell.overlay` 的 scope、
  tab 的 `sessionId`），我们引入的分区轴是**工作区**（`workspaceId`，其目录来自 `Workspace.path`）。
  **两者不是包含关系**：① 一个会话可以切到另一个工作区；
  ② [05 §10.3](./05-data.md):315 逐字 *"**`global` 是"全部工作区"，不是"没有工作区"。**"*；
  ③ 未分组会话**不进聚合**（同处 `:313`）。逐条论证见 [15 B.3](./15-cache-and-architecture.md)。
- 推荐：先写清"**一个会话同时打开两个工作区时，谁持有哪个实例**"，
  并**明令禁止**"把 `workspaceId` 传空串表示全部"（[05 §10.1 ③](./05-data.md):270-273 已点名）。
- 不决定：[05 §10.1](./05-data.md) 的四条强制后果里 ①② 原封不动地留着
  —— provider 注册表（[`providers/registry.ts:77`](../../packages/dsh-invest/src/host/providers/registry.ts)）
  与缓存键**今天仍是全局一份**。
- ⚠️ **D-16 之后这条更硬**：文件后端的根是**一个目录**，所以"哪个实例持有它"不再是缓存键的分区问题，
  而是**"谁拿到了那个目录的写权"** —— 两个实例同时往同一个 `journal/orders-*.jsonl` 追加会让
  **"一行一条"的假设失效**（交错写入）。nautilus 是**一进程一节点**（[10 §4.3](./10-reference-review.md)），
  所以它**从构造上**不可能遇到这件事 ⇒ **这条没有先例可抄**。

**U-24 · `watchlist` 落哪。**（**2026-10 从 [15](./15-cache-and-architecture.md) 并入**）
- ✅ **已裁定（2026-10）：全局文件夹下的一个文件**（与工作区文件同一套机制，只是不在某个工作区内）。
  见 [D-16](./09-decisions.md) 与 [15 A.7.2](./15-cache-and-architecture.md)（含四条好处与四条代价）。
- 一并留下的定义（"不需要 cache"的可判定版本，见 [15 A.7.1](./15-cache-and-architecture.md)）：
  **"不做 cache" = 不做"参与写路径的第二读源"**；只读快照与按需重读**是允许的**。
  判据一句话：*"写失败时，它需要被回滚或被记账吗？"*

**U-25 · `holding` 与 `providerConfig` 是否也移出 domain。**（**2026-10 从 [15](./15-cache-and-architecture.md) 并入**）
- ✅ **已裁定（2026-10）：要移。** 四张表**全部**离开 `dsh_invest` domain ⇒ 见 [D-17](./09-decisions.md)。
- 随之产生的一处**论证修正**：[05 §3.4](./05-data.md) 第 2 条原先靠"**没有跨表事务**"来论证
  "`holdings` 是 `fills` 的物化缓存"；现在两者**在同一个工作区目录里**，我们可以自己设计原子性，
  所以那个**前提塌了** —— 但 [12 §3](./12-user-data.md) 那条理由（"外部世界的说法" vs "已发生的事实"）
  **与事务无关**，它继续成立 ⇒ **持仓仍应从流水重算，只是理由要换**（[15 §3 差异 4](./15-cache-and-architecture.md)）。

**U-26 · 端口的"一行一条"（JSONL）是不是端口契约。**（**2026-10 从 [15](./15-cache-and-architecture.md) 并入**）
- 背景：[D-15](./09-decisions.md) 的 `append` / `read` 把"一条记录 = 一行"放在**端口契约**里，
  于是"按范围读"在任何后端上含义相同（不需要把编码泄漏给调用方）。代价：钉死了 JSONL
  （parquet 这类不能按行追加的后端只能以"整文件替换/分片文件"适配，语义变弱），
  且一行的**大小上限未找到**依据。逐条见 [15 A.4.4](./15-cache-and-architecture.md)。
- 推荐：**是**（保留"一行一条"）。
- 不决定：每个后端各定一套"记录"的边界 ⇒ **换后端 = 改所有调用点**，与"允许别的插件调整"直接冲突。

**U-27 · "用哪个文件后端"由谁怎么选。**（**2026-10 从 [15](./15-cache-and-architecture.md) 并入**）
- 三个方向：① 跟着工作区配置走（每工作区一条"后端名"）；② 全局选一个（一个部署一个后端）；
  ③ 按产物类型分别选（journal 与 runs 可以不同）。
- 推荐：本文**不定**（需要你给方向）。
- 不决定：默认实现之外的后端**注册得进来但用不上**。

**U-28 · ★ IO 端口要不要按用途分裂（provider 只拿只读端口 / 文件存储拿读写端口）。**（**2026-10 从 [15](./15-cache-and-architecture.md) 并入**）
- 背景：[D-17](./09-decisions.md) 把"文件存储端口建在同一个 IO 端口之上、不许各写一套 `fs` 访问"
  定为地基（照 [06 §5 红线 2](./06-plugin-contract.md) 的"不许绕过"）。而 `ProviderPorts`
  （[`providers/types.ts:30-47`](../../packages/dsh-invest/src/host/providers/types.ts)）今天**只有读**
  （`readTextFile` / `getJson` / `now` / `warn`）⇒ 要补写、列举、删除、`stat`、`fsync`。
  ⚠️ **补"写"会扩大整个 IO 端口的面，而它同时是 provider 拿到的端口。**
- 推荐：**分裂** —— provider 只拿**只读**端口，文件存储拿**读写**端口（类型上就限制 provider 不可能写文件，
  让红线继续"写在类型里"）；或一个端口 + 按调用者收窄的**能力标签**（照逐字原则
  *"名称即权限,读代码的人一眼能看出这个 provider 会碰什么"*）。逐条见
  [15 A.10.3](./15-cache-and-architecture.md)。
- 不决定：**一个第三方 provider 就拿到了"能删用户工作区文件"的能力**。

**U-29 · 工作区文件夹的位置 / 要不要自动改 `.gitignore` / 能不能被 git 共享。**（**2026-10 从 [15](./15-cache-and-architecture.md) 并入**）
- 三问相关，合成一条（逐条代价见 [15 A.11](./15-cache-and-architecture.md) 的 Q1/Q2/Q4）：
  - **位置**：`<workspace path>/.dsh-invest/`（写进用户的**项目目录**）vs 别处（如 `~/.dsh/invest/workspaces/<id>/`）。
  - **`.gitignore`**：**自动加** vs **只文档说明 + 首次写入提示一次**。
  - **git 共享**：默认不可共享 vs 明确可被有意提交（**隐私**：持仓/成交额进 git 历史，提交后删不干净）。
- 推荐：位置 = **`<workspace path>/.dsh-invest/`**（你原话"工作区里对应的文件夹下"）；
  `.gitignore` = **只文档说明 + 提示一次**（★ 不自动改 —— 那是"改用户的仓库文件"，
  比写数据更重：会进 `git diff`、可能冲突、可能改掉用户精心维护的文件）；
  共享 = **默认不共享**，但明确写出"可以被有意提交"，且**持仓/成交/自选不进共享路径**。
- 不决定：落地时无处可写；或写进用户仓库却没提醒 ⇒ **隐私事故**。

**U-30 · 全局文件夹的位置。**（**2026-10 从 [15](./15-cache-and-architecture.md) 并入**）
- 候选：`~/.dsh/invest/`（宿主的 home，跨项目）vs 别处。
- 推荐：**`~/.dsh/invest/`** —— 与现成的 `~/.dsh/invest/blocks/`（行情段文件）**同级**，
  而 [05 §8](./05-data.md):225-229 那张表里已有 `~/.dsh/cache/dsh-invest/` 与它两个先例；
  宿主也给了路径工具（`resolveDshHome` / `dshHomePath`，`packages/util/home-paths/src/index.ts:135,160`）。
  ⚠️ 但 **DSH 没有"插件全局数据目录"的 API（未找到）** ⇒ 目录名与创建/清理策略都由我们定。
- 不决定：全局文件（`watchlist`）没有根。

**U-31 · 只读工作区 / 权限失败：降级为"只读历史"还是报错。**（**2026-10 从 [15](./15-cache-and-architecture.md) 并入**）
- 背景：工作区可能在容器或只读挂载里 ⇒ 目录存在但**写不进去**。
- 推荐：**降级为"只读历史"** + ① 显式标注（"这个工作区不可写，只能看历史"）、
  ② 任何写入路径（含回测产物的落盘）**在动作前拒绝**、③ ★ **发单路径必须硬失败**
  （不能假装记了日志 —— [15 A.2.4](./15-cache-and-architecture.md)）。
  它与"读得到、写不进去"这个已有的失败面天然对应（`persistent: false`，[15 A.9 ③](./15-cache-and-architecture.md)）。
- 不决定：只读挂载/容器里的工作区会变成"整个面板不可用"，而它**能读**。

> **编号说明（别以为是漏号）**：**`U-32` 不存在** —— 那一号在本轮被**自行判断并直接定成
> [D-17](./09-decisions.md)**（你的指示原文是"请自己判断并给理由"，所以它不该以"待裁"形式登记）。
> 按本表编号纪律（**不重排**），后面的号从 `U-33` 继续，**不回填**。

**U-33 · "失败档位"是文件类型的属性还是调用点的属性（+ 三条落地要求）。**（**2026-10 从 [15](./15-cache-and-architecture.md) 并入**）
- 背景：`stock-research-system` 的失败语义是**成文的三档**（[15 A.15](./15-cache-and-architecture.md)）：
  **缓存失败 ⇒ 静默降级**（`server/src/quant/quantCache.ts:18` 逐字 *"缓存是加速器，不是数据源，读不到就当未命中"*）；
  **台账失败 ⇒ 不阻断主流程**（`server/src/quant/factorLedger.ts:9-10`、`improvementLedger.ts:15-16` 逐字
  *"记录失败绝不阻断主流程——台账是研究资产，不是数据源"*）；
  **配置失败 ⇒ 必须让用户知道**（`harnessPolicy.ts:213-216` 逐字 *"写盘失败同样返回 `ok=false` ——
  内存里生效而盘上没有，重启即丢失，属于**假保留**"*）。
  而我们今天只有**一条**判据（[AGENTS.md](../../AGENTS.md)：每次读取必须落到「数据」或「可重试的失败说明」），
  它**与"能不能重算"（[D-16](./09-decisions.md) 的推广规则）没有接上**。
- 推荐：**档位是调用点的属性，不是文件类型的属性**。同一份 journal：
  **研究/回测写它** ⇒ 第二档（不阻断，但必须记账）；**发单路径写它** ⇒ **第三档（`append` 失败必须硬失败）**，
  因为那正是 [D-16](./09-decisions.md) 的那条屏障。
- 一并附三条落地要求（都在 [15 A.14](./15-cache-and-architecture.md)，可直接照做）：
  ① **`FileStore` 必须显式选一种并发策略** —— 实证是 `factorLedger.ts:156` 逐字
  *"原子替换，避免半写状态（**tmp+rename 只防半写，不防丢更新**，见上方串行锁）"*，
  而丢更新的形态在同文件 `:106`：*"并发调用会各自读到同一份旧文件后整体覆盖，最多 `MAX_LEDGER_ITEMS` 条实验记录静默消失"*。
  它给出的三种策略（`withLedgerStoreLock` / 全同步 `atomicWriteJson` / `withWriteSection` 重入合并）**都真的用了**。
  ⚠️ 我们的写入路径**天然异步** ⇒ 不能靠"反正很快"糊过去。
  ② **每个 store 一条 `MAX_*` 常量 + 淘汰规则 + 超限时如实披露**（`routes/watchlist.ts:37-50` 逐字
  *"而不是静默截断（用户会以为加成功了）"*）。
  ③ ★ **"读失败"绝不许折成"空数据"** —— `watchlistService.ts:18-20` 的实证逐字：
  *"此前是 `fs.writeFileSync` 直接覆盖目标文件：进程若在写盘中途被杀/断电，盘上留下的是**截断的 JSON**，
  读侧 `catch` 后静默返回 `[]`——用户看到的就是「自选清单被清空了」。"*
- 不决定：三档混成一档 ⇒ 要么"缓存坏了也弹错误"（噪音），要么"**发单没记上日志却照发**"（那条一等保证失效）；
  无上限 ⇒ 无界增长；读失败折成空 ⇒ 重演它踩过的那个坑。

**U-34 · provider 插件的粒度：一个源一个包，还是一个市场一个包。**（**2026-10 新增**，来自 [D-18](./09-decisions.md)）
- 背景：全市场必须是**并集**（[coverage.ts](../../packages/dsh-invest/src/shared/market/coverage.ts) 文件头逐字
  *"全覆盖 ≠ 现在就握有全部数据"*），所以问题只剩"怎么切包"。
- 推荐：**一个源一个包**。理由：**凭据、限速、许可、抓取脆弱性全是每个源的属性**；
  合成"一个市场一个包"之后，"这个源坏了"与"这个市场没有源"在界面上变成同一句话 ——
  而 `ProviderPlan` 刻意把这两件事分成 `serve` 与 `missing`。
- 不决定：包的边界与"坏了是谁的错"永远说不清，且**许可与限速要按源声明**这条落不下去。
- 逐条见 [17 §4](./17-data-source-plugins.md)。

**U-35 · ★「需要 API_KEY」的声明落在哪：config 的 role，还是要求插件页的 T2 授权位。**（**2026-10 新增**）
- 背景（**实测**）：宿主**有**凭据缝（`@deepseek-ai/dsh-credentials` + `dsh-credentials-local`），
  而先例 `dsh-web-search-deepseek` 的做法是 config 里一个
  `z.string().role('credential-ref')` 的**引用名字段** + `ctx.credentials.resolve(ref)`（逐条行号见
  [17 §5.3](./17-data-source-plugins.md)）。⚠️ **但** [07 §1](./07-trust-and-roadmap.md) 那句
  *"等级是插件清单里的声明，运行时由用户在插件页授予"* **在宿主里今天没有位子**：
  `@deepseek-ai/dsh-package-manifest` 的 `DshManifest` 只有 `manifestVersion` / `bundle.patch` / `client`。
- 推荐：**接受 config role 这个落点** —— 装插件 = 第一次授权，填/选引用名 = 第二次；
  **不为"插件页 T2 徽章"另造一套**（那是宿主的位子，不是我们的）。
- 不决定：要么每次装一个 key 源都重新讨论"授权在哪"，要么我们自造一套与宿主平行的授权面
  （两套真相，且 [D-11b](./09-decisions.md) 的判据会被自己绕过）。

**U-36 · 凭据的**值**怎么交给 provider：核心注入，还是调用点解析。**（**2026-10 新增**）
- 背景：**核心不可能实现"一个带好鉴权的出站"** —— 三类反例：Tushare Pro 是 **POST body 带 token**；
  ccxt 私有接口是 **HMAC 签名**（时间戳 + nonce）；券商是 **socket / protobuf**（[17 §5.4](./17-data-source-plugins.md)）。
- 推荐：**调用点解析**（provider 每次操作 `resolve(ref)` 拿值 → 自己拼请求 → 仍经核心出站端口发出），
  并配三条**有先例**的约束：① 值只在调用点存在，不落字段/日志/`descriptor`
  （先例逐字 *"without retaining a credential on the provider"*）；
  ② **审计记 ref，不记值**（[07 §4](./07-trust-and-roadmap.md) 的审计形状里没有值的位置）；
  ③ **缺值 = `*_CREDENTIAL_MISSING` 的可重试失败说明**，不是异常（[AGENTS.md](../../AGENTS.md) 的数据态约定）。
- 不决定：要么核心长出一张"每个源的鉴权方式"表（每加一个源就改核心，**正好违反 [D-11b](./09-decisions.md)**），
  要么值散落到各处而没有任何一条"记 ref 不记值"的审计纪律。

**U-37 · 出站端口的能力面：`getJson(url)` 只有 GET，够不够。**（**2026-10 新增**）
- 背景：[`providers/types.ts:42`](../../packages/dsh-invest/src/host/providers/types.ts) 的签名是
  `getJson(url: string): Promise<unknown>` —— **没有 POST、没有自定义 header、没有流、没有 WS**。
  而 [D-18](./09-decisions.md) 要接的 key 源里，POST（Tushare）、签名（ccxt）、推送（券商）三类**今天连接口都没有**。
- 推荐：**只补到"能带 header 与 POST"**（覆盖第一、二批源），
  WS / socket 类源**明确不进**第一批（它们需要的是长连接生命周期与背压，是另一个设计问题，别混进来）。
- 不决定：所有 key 源都只能走"把 token 拼进 URL"这一条路 —— 那正是**最容易被日志与审计泄漏**的一种写法。

## 3 · 已否决（记下来是为了两年后不必重新论证）

| 方案 | 否决理由 |
|---|---|
| better-sidebar 硬依赖 | 它是第三方插件，且历史上真删过 API；静态 inject 只有"必需"语义，服务不来插件永不激活 |
| 保留官方右侧栏 tab 作为"总览"（双份） | betterSidebar 注册本身会生成官方胶囊，同一页面出现两次 |
| 把唯一真源绑在同花顺 Pipeline | 带 Authorization 的内部链，插件就只在你机器上活着；它应该做第二个 provider |
| 在 v1 就把时序做成自研列式段文件 | 先要证明 storage domain + sqlite 真的顶不住；自研格式会吞掉 M1 的全部预算 |
| 复用 better-sidebar 的分栏树当窗口管理器 | 它只有一棵树、被宿主列宽锁死、无 x/y/w/h；且它的浮窗是因为"宿主收回了属地"而死的 |
| 把窗口几何塞进 `tab.meta` | 无大小限制、无版本、无 schema；一个塞满 meta 的 tab 会让该会话整份布局写不进去 |
| 在宿主列上停靠 / 结构性改写宿主 DOM / 用 `!important` 抢 z-index | 生态里已经用一次删除换来的教训 |
| 给子插件提供"核心代管私有设置" | harness **没有**通用 per-plugin 偏好面；`pluginSettings` 是 better-sidebar 自己发明的 |

## 4 · 执行顺序（与 [07 §6](./07-trust-and-roadmap.md) 的里程碑一致）

1. **本轮**：docs（已完成） → 仓库重构为 workspace → `packages/dsh-invest` 可构建可验证（M0）。
2. 你过一遍 §2 → 我把裁决写回各篇 → 开工 M1。
