# 执行会话「动作」页签设计

> 状态：已批准（2026-11-22）；UI 已按反馈重做为「卡片仪表盘」
> 日期：2026-11-22
> 范围：`dsh-invest-executor-context` 包内新增一个执行会话页签；核心 `dsh-invest` 新增两条只读路由与一份调用痕迹环。

## 1. 意图与为什么

今天 `invest_action` 的能力只能从两个地方看到：

- **模型**：`list_actions` / `view_action` 的文本结果；超过 32k 字符会摘掉 schema，客户端动作只在页面 ready 时出现。
- **人**：agent 会话里那一大段 JSON，或者 CLI `dsh-invest list`。

用户/运营想确认「这台机器上的 agent 现在能做什么」，又想在某个会话里确认「此刻哪些客户端动作 ready、刚才调了什么、成没成」。同时，执行会话自己的 compose executor 也有一套动作（`ExecutorSessionView.actions`），现在只在 agent 上下文里，界面上没有按执行器分组的视图。

所以做一个执行会话页签：**同一个入口**里放「本会话 compose 动作」「全局 invest_action 目录」「本会话调用事件」三块。注入点固定为执行会话的 view tab，不占投资宿主的一级导航。

与 spec 对齐：Compose 卡直接读 `view.actions`（也就是 `compose.actions()` 的 UI action list，保留每个 executor 的 variant，不压平），**不建第二套 action registry**；全局目录只是 `invest_action` 工具清单的只读镜像，不是可注册面。

## 2. 目标 / 非目标 / 反目标

**目标**

- 页签里的全局目录与 agent 看到的 `list_actions` / `view_action` 是**同一份 manifest 与同一份定义**，不是另建一张表。
- Compose 动作卡展示 `view.actions` 的**全部**动作，按 executor（以及 compose）分组，带可用性、风险类、schema 与能力。
- 本会话调用事件：最近的 `invest_action` 调用痕迹、结果与参数摘要（不再展示页面 ready 表头）。
- 所有读取失败都能重试；没有 agent 绑定、路由缺席、没有动作时都有可断言的说明文本。

**非目标**

- 不在界面里执行动作（不做「试运行」）；调试面不能绕过 agent/审批链。
- 不编辑动作、不改配置、不写文件、不持久化调用痕迹。
- 不新增一级导航页，不新增投资宿主窗口。
- v1 不记录完整参数、不记录结果正文、不做跨会话历史；只记脱敏、限长的参数摘要。
- v1 不展示「当前页面会话」的 ready 状态；动作事件卡只认执行会话绑定的 agent 会话（见 §8）。
- 不在 v1 记录「动作由哪个插件注册」（注册表没有这个字段，见 §8）。

**反目标（做了就算失败）**

- 界面显示的动作集合与 agent 的不一致（「清单有、界面没有」或反过来）。
- 为了读清单引入第二份动作定义或第二套示例生成。
- 把客户端动作的「未就绪」画成「不存在」，或把未绑定的会话画成「没有调用」。
- 把未脱敏的参数值（可能含凭据）写进痕迹环或页面。

## 3. 约束与现状

- 页签只能拿到 `ExecutorSessionTabProps`：`view`、`selectedAccountIds`、`stats`。本设计只用 `view`。
- 会话的 agent 绑定在 `view.link`：`{ status, sessionId? }`；没有别的会话 id 来源。
- 全局动作清单在宿主侧：`broker.manifest(context)` 合并宿主注册表与当前 ready 页面自报的客户端动作，并带 `client.connected / paths / path / sessionId / workspace`、`indicatorEngines`。
- 已有 CLI 路由 `GET /dsh-invest/actions` 与 `POST /dsh-invest/actions/:name`，前者有 CLI 令牌门且只返回 host 侧；新 UI 路由**不能**复用 `/actions*` 前缀，否则会被 CLI 门拦下。新路径用 `/action-catalog`、`/action-traces`。
- `view_action` 已经返回 `actionDetailOf(action)`：完整定义 + 按顶层 `required` 生成的示例。目录路由复用同一个函数。
- 唯一页签「上下文」走 `registerExecutorSessionTab`，直接排进 `role="tablist"`；交易动态内容走 `registerExecutorTradeSection` 挂进内置「交易详情」，不再单独占页签。
- 仓库规则：文案只进 `i18nZh/En`；样式全部以 `.dsh-invest-executor-context` 开头、根是容器查询容器、`@media` 只用于 reduced-motion；读取必须有 loading / ready / error 三态，不落进永恒转圈。

## 4. 备选与选择

**A. 一张「动作」页签：Compose 卡 + 全局目录 + 本会话调用事件（选中）**

一个入口服务两类人；宽屏左右分栏、窄屏堆叠；页签空间足够放 schema 与痕迹。

**B. 两张页签：「动作目录」+「会话调试」**

职责更干净，但拆成两个条目会需要来回切；「能做什么」和「此刻 ready 吗」放在同一页对照看。

**C. 目录单独一页签，Compose 卡放进现有「交易动态」页签**

Compose 动作离交易数据近，但动作目录失去会话上下文；交易动态页已经很密。

选 A。页签仍加在现有 `dsh-invest-executor-context` 包里，不新建包。

**动作事件卡描述哪个会话：选「执行会话绑定的 agent 会话」（`view.link.sessionId`）。** 当前页面会话的 ready 状态需要新的页壳接缝（把页面 session id 传进 tab），v1 不做；从别的对话打开旧执行会话时，动作事件卡如实描述绑定会话，并在文案里写明作用域，不假装成眼前面板的状态。

## 5. 信息架构与版式

页签 id `executor-context:actions`，order 17，标题「上下文 / Context」；交易动态作为内置交易详情的扩展区块（order 15）。

视觉方向是**卡片仪表盘**：页头只有标题、会话绑定状态与刷新；下面左边 Compose 与
invest_action 目录，右边数据统计与耗时统计（均为环形图）；底部并排放动作事件与上下文事件。卡片头只有
图标、标题与右对齐的数量，卡内是紧凑列表，卡片 `max-height: 560px`、卡体内部滚动；
不做无意义的前缀分组，也不画逐行分割线。

```
动作                                                     [⟳ 刷新]
已绑定 agent-1 · 已连接                         全部 30 分钟 5 分钟  [⟳]
┌ Compose 动作          4 个动作 · 3/4 可用 ┐ ┌ 数据统计      11 个动作 · 5 次调用 ┐
│ ▌Binance Perp 模拟 2/2                    │ │ ◔ 可用/不可用     ◔ ok/rej/fail      │
│   order.place ...               可用      │ │ ◔ 宿主/客户端                        │
│ ▌Longbridge 实盘 0/1                      │ │ 动作构成 / 类计数                    │
│ ▌Compose 1/1                              │ └─────────────────────────────────────┘
└───────────────────────────────────────────┘ ┌ 耗时统计            5 次调用 ┐
┌ invest_action 目录     11 个动作 ┐          │ ◔ 按动作聚合的耗时环                │
│ [搜索…] 全部 宿主 客户端          │          │ page.screenshot 71% 3.0s           │
│ + executor.sessions           宿主│          │ chart.run_script 28% 1.2s           │
│ + executor.snapshot           宿主│          │ 其他动作 …                          │
│ + executor.actions            宿主│          └─────────────────────────────────────┘
│ + executor.submit             宿主│
│ - chart.run_script            宿主│
│   参数表 / 查看 JSON / 示例       │
└───────────────────────────────────┘
┌ 动作事件  5 条  全部 异常 ────────┐ ┌ 上下文事件  5 条  全部 动作 交易 系统 ┐
│ 15:47 ✓ chart.run_script payload   │ │ ⟩ 15:47 动作回执 chart.run_script       │
│        …                      1180ms│ │ ⚠ 15:46 错误 venue timeout             │
│ 15:45 未完成 order.place risk-limit │ │ ⟩ 15:45 对账漂移                       │
└────────────────────────────────────┘ └────────────────────────────────────────┘
```

- **背景**：根节点不铺自定义底色，保持与交易动态等页签相同的宿主 surface；卡片本身用
  `var(--ctx-bg)`，内容块用 `var(--ctx-bg-2)`。
- **图标**：内联 Lucide（ISC）路径，不引运行时依赖；只做识别，不做装饰。
- **字体**：标题/卡片标题 Iowan/Palatino 系衬线；正文 Avenir/Segoe；动作名、时间、参数
  用 SFMono 系等宽。字重不超过 500。
- **版式（2026-12-07 更新）**：根是 `container-type: inline-size` 容器；卡片落在 masonry
  网格里（与首页发现页同一套 8px 自动行 + 实测行跨度 + `data-span`）：≥680px 两列、
  ≥1200px 四列、≥1900px 六列；统计与耗时是 1 列窄卡，Compose / 目录 / 趋势 2 列，
  动作事件整行。窄容器单列，<520px 收紧卡片内边距。
- **原则**：卡片内用列表；只保留必要分组（Compose 按 executor、目录不按前缀分组）；
  分割线只保留卡片边界与搜索/筛选的功能下划线；空态/错误是一句话加重试。

## 6. Compose 动作卡（不取数）

**数据**：`view.actions`（`ActionView[]`）、`view.executors`、`view.accounts`。

**分组**

- `target.kind === 'executor'` → 按 `executorId` 分组，顺序跟 `view.executors` 声明顺序；组标题用账户标签 + venue/kind + 模式（账户标签优先，缺省 `<venue>/<kind>`），并给 `executorId` 作为稳定 key。
- `target.kind === 'compose'` → 单独一组「Compose（会话级）」，排在最后；组内按 `view.actions` 原顺序。
- 不属于任何已知 executor 的 executor-target 动作（理论不该有）归到「未知执行器」，不丢。

**每行**

- 动作名、`owner`（compose/executor）、`riskClass`（display/write/danger）、`available` 徽标；不可用不隐藏，只降调并写「不可用」。
- 点击行展开详情（同一时刻可展开多个）：
  - `inputSchema` 美化 JSON；
  - `capabilities`：品种数与前 5 个品种、`orderTypes`、`supportsTpSl`、`supportsReduceOnly`、`priceLimit`（有才画）；
  - `target`（executorId/accountId 或 compose）、`admission`（有才画）。
- 组头显示「可用/总数」；没有动作的组不画。

**空态**：`view.actions` 为空 → 「这个执行会话还没有注册动作」+ 一句「动作由执行器与 compose 在会话启动时注册」。

## 7. 全局 invest_action 目录

**宿主路由**

```
GET /dsh-invest/action-catalog?sessionId=<agent session id>
200 {
  ok: true,
  apiVersion,
  generatedAt: number,
  host: { version, build },
  client: { connected: boolean, paths: string[], path?: string, sessionId?: string, workspace?: string },
  actions: ActionCatalogEntry[]
}
```

- `ActionCatalogEntry = actionDetailOf(action)`（即 `list_actions` 的条目 + `example`），保证「界面详情 = `view_action` 的结果」。
- 数据来源：宿主 broker 的 `manifest({ sessionId })`；`sessionId` 来自 `view.link.sessionId`。**没有 `sessionId` 时不调用 broker 的 legacy 桶**：直接返回 host-only + `client: { connected:false, paths:[] }`，避免把「没有会话 id 的 ready 页面」错算到这个执行会话头上。
- 没有 tools/broker 时同样降级为 host-only + `client.connected:false`，仍返回 200。
- 只允许 GET/HEAD；不接 CLI 令牌门（与 `/charts`、`/health` 同一条本机只读面）；`sessionId` 仅做长度与空白校验。
- 两条新路径与 CLI 的 `/actions`、`/actions/:name` 不共用前缀，不存在被 CLI 门拦截的问题；放在其它只读路由附近即可。

**界面**

- 搜索：按 `name`、`title` 子串，忽略大小写；与 CLI 的 query 语义一致；Escape 清空。
- 过滤/排序：执行侧 chip（全部/宿主/客户端）与名称/调用次数/执行侧排序；**不按名字前缀分组**，平铺列表；卡头显示命中/总数。
- 列表：紧凑单行，按组标题分组；每行只有展开标记、动作名与执行侧，客户端动作带「ready」徽标（它出现在清单里就说明当前页面 ready）。同一时刻只展开一行。
- 展开：详情直接落在行下方，不再开右侧主从面板——side/class/idempotency/timeoutMs、autoOpen/displayAt（有才画）、顶层参数表（name/type/必填/description），「查看 JSON」按需展开完整 `args` schema，`example`（没有 required 时不编造）与「复制调用」（复制 `{"name": "...", "args": {...}}`，不执行）。与 `references/dsh-context` 的工具行「紧凑列表 + 行内展开 + 参数表 + JSON 开关」同构。
- 空态：没有动作 → 「没有可展示的动作」；搜索无结果 → 「没有匹配的动作」+ 清除搜索。
- 读取态：`loading` 显示文本「正在读取动作清单…」；失败显示可重试横幅，保留上一次成功数据并标「可能已过期」。

## 8. 动作事件卡

**痕迹路由**

```
GET /dsh-invest/action-traces?sessionId=<agent session id>&limit=50
200 { ok: true, apiVersion, since: number, traces: ActionTrace[], total: number }
```

`since` 是痕迹环的创建时刻（宿主本次启动）。页面用它区分「本次启动以来没有调用」和「这个会话从来没有调用」—— 重启清空内存环后，空态不能再断言后者。

`ActionTrace`：

```
{
  at: number,             // 调用开始时间
  action: string,         // invest_action 的 args.name
  meta: boolean,          // list_actions / view_action
  outcome: 'ok' | 'rejected' | 'failed',
  code?: string,          // ActionErrorCode；outcome 非 ok 时给出
  ms: number,
  sessionId?: string,     // exec.agent.session.id；缺席表示没有会话线索
  argKeys: string[],      // 只记顶层键名，排序、上限 20、每个键最长 40
  payload?: string        // 脱敏后的单行参数摘要，≤280 字符；只在本进程内存
}
```

**`outcome` 是「这件事做成了没有」，不是「工具跑完了没有」**：`execute` 的 `ActionResult.ok` 只说明工具跑完，风控/订单门/会话未运行这类拒绝是 `ok:true` + 结果体 `{ ok:false, code, message }`（与 `businessFailureOf` 的判断一致）。所以记录时复用同一套判断：结果体是业务拒绝 → `rejected`；`result.ok === false` → `failed`；否则 `ok`。否则「被风控拒掉的一单」会在上下文事件卡里画成 ✓，而这个页签存在的意义之一就是回答「成没成」。

**`argKeys` 是动作自己的参数对象的顶层键**（`invest_action` 的 `args.args`），不是工具信封的 `['name','args']`；`list_actions` / `view_action` 这类 meta 行记它们自己的参数键（如 `query` / `name`）。`payload` 是**递归脱敏后的单行摘要**（敏感键替换为 `***`、≤280 字符），只在本进程内存，不落盘。

- 在 `invest_action` 的 `execute` 边界记录（`registerInvestActionTool` 新增可选 `trace` 端口），成功、拒绝与失败都记；参数只留键名与脱敏摘要，不记结果正文、提示词。
- 进程内环形缓冲，容量 200，覆盖最旧；`apply` 重建时清空；不落盘、不进遥测。
- `limit` 默认 50、上限 200；按 `sessionId` 过滤（精确匹配，缺省返回全部），新到旧。
- 路由只允许 GET/HEAD，本机只读面。

**界面**

动作事件卡不再有「就绪页面 / 可选页面 / 客户端动作」表头；它只列最近的 `invest_action` 调用。表头右侧是「全部/异常」与复制；耗时卡点选动作后，这里用 chip 显示该动作并可清除。
作用域仍是 `view.link.sessionId`（没有 sessionId 时只显示未绑定说明，不发痕迹请求）。

- 痕迹列表：时间、动作名 + `payload` 摘要、`outcome`（✓ / 未完成 / 失败）、耗时、meta 徽标；展开看 `argKeys` 与参数摘要。筛选「全部 / 异常」（异常 = rejected + failed）；空态按 `since` 区分「本次宿主启动以来没有调用」「没有该会话的调用」「读不到调用痕迹」，并在卡片脚注说明「痕迹只保留本次宿主启动以来，重启会清空」。
- 刷新：目录在挂载时、`sessionId` 变化时、点「刷新」时取；痕迹每 5s 轮询一次（页签只在激活时挂载，卸下即停）。两者失败都保留旧数据 + 可重试说明。
- 时间范围：页头「全部/30 分钟/5 分钟」同时过滤数据统计、耗时统计与动作事件。
- 窗口：直接复用 `references/dsh-context` 的 `useRowWindow.ts`（锚点、测量、焦点恢复）；方向键/PageUp/Home/End roving 焦点；耗时卡支持按总耗时/平均/次数/名称排序，hover 与点选跨卡联动。
- 目录请求与痕迹请求独立失败：一边失败不拖垮另一边。

### 8.1 上下文事件卡（executor session 事件流）

`view.activity` 是执行会话自己的事件流（`action/*`、`order/*`、`fill/*`、`session/*`、`error/*`、`reconcile/*`）。
用 `dynamicsRows(view, [], 60)` 投影成新到旧的行，再按「全部 / 动作 / 交易 / 系统」过滤，最多显示 20 行。

- 动作：`action`
- 交易：`order` / `fill` / `risk` / `venue`
- 系统：`session` / `error` / `reconcile`

行内是时间、事件图标、事件名（`titleKey`）与标的/动作/错误码；不做就绪状态表头；空态一句话。
与「动作事件」分开：那边是 `invest_action` 工具调用痕迹，这边是执行会话事件。

## 9. 宿主改动

| 文件 | 改动 |
|---|---|
| `src/host/actions/catalog.ts`（新，单文件承载） | 路由 wire 类型、`ActionTrace`、容量/上限常量、`argKeysOf`、`actionDetailOf`/示例、`traceOutcomeOf`、`withActionTrace`（在 tools.register 处包一层 execute）、trace ring、`createActionCatalogSource()` |
| `src/index.ts` | apply 里建 catalog source；`InvestHandlerExtras` 增加 `actionCatalog` / `actionTraces`；在 `createInvestHandler` 内按现有风格内联两条 GET 路由（CLI `/actions*` 之前）；用 `withActionTrace(tools, source.trace)` 包住工具注册面；tools/broker 就绪后绑定 manifest |

`tool.ts` **不改**：它当前带着另一份未提交的 `view_action` 改动；调用边界记录改在 `tools.register` 的包装层完成，效果相同且不会碰别人的 WIP。`actionDetailOf` 的 canonical 版本落在 `catalog.ts`，将来 `tool.ts` 的 `view_action` 可改为从它导入去重。

- 不新增持久化、不改遥测、不动 CLI 行为。
- 路由读取失败（没有 face）返回 host-only 降级，而不是 503；只有请求方法错误才 405。

## 10. 客户端改动（`dsh-invest-executor-context`）

| 文件 | 改动 |
|---|---|
| `src/client/action-catalog.ts`（新） | wire 类型与 `fetchCatalog(sessionId)` / `fetchTraces(sessionId, limit)`；同源相对路径，错误折成可读结果（不抛给渲染层） |
| `src/client/actions-model.ts`（新） | Compose 分组（§6）、目录平铺/搜索/过滤、统计与上下文事件投影、痕迹筛选的纯函数；不碰 DOM、不拿翻译 |
| `src/client/components/actions-tab.tsx`（新，单文件） | 五张卡片（Compose / 目录 / 统计 / 事件 / 调试）与容器：取数、状态机、痕迹轮询与刷新 |
| `src/client/icons.tsx`（新） | 内联 Lucide 线性图标（ISC），不引入运行时依赖 |
| `src/client/index.tsx` | 唯一「上下文」页签贡献 + 交易详情扩展区块；语言切换时只重注册页签，区块不重挂；组件身份稳定 |
| `src/client/i18nZh/En.ts` | `executor.actions.*` 全部文案（含空态、错误、按钮、分组标题） |
| `src/client/styles.ts` | `.dsh-invest-executor-context-actions*` 样式；容器查询；reduced-motion |
| `tests/...` | §11 |

- 不改 `ExecutorSessionTabProps`：session 用 `view.link.sessionId`，Compose 用 `view.actions`。
- 不执行动作；复制示例是唯一写剪贴板的动作。
- 交易动态改为内置「交易详情」的扩展区块，不再占页签；扩展区块与页签共用同一个 locale hub。

## 11. 验收

**宿主（node）**

- `catalog.ts`：`argKeys` 取动作参数顶层键（不是 `name`/`args`）且不记值/排序/截断；source 在无 session 时 host-only 且不读 bound manifest；带 session 时用 manifest；manifest 抛错回退 host-only；返回条目含 `example`；ring 容量/新到旧/session 过滤/limit/`since`；trace 委托。
- `createInvestHandler` 内联路由：`/action-catalog` GET/HEAD 200、POST 405、session 查询、host-only 降级；`/action-traces` limit 钳制、空态、`since`；CLI `/actions` 行为不变。
- `catalog.ts` 的包装层：三种 `outcome`、meta、缺名、sessionId、`argKeys`，且不改 tool.ts。

**插件（jsdom）**

- Compose 分组：executor 顺序、compose 组最后、可用/总数、未知 target 不丢、空态。
- 目录：搜索、宿主/客户端过滤、平铺行、行内展开、参数表/JSON 开关、示例/复制、无匹配空态。
- 调试：未绑定、loading、error+retry、ready 客户端动作、痕迹（成功/失败/meta/argKeys）、5s 轮询在卸载后停止。
- i18n：中英切换；样式前缀/容器查询/reduced-motion 门禁。
- `apply`：注册一个页签 + 一个交易详情区块、语言切换只重注册页签、二次挂载不重复、卸载都撤。

**命令**

```
pnpm --filter dsh-invest-executor-context run check:all
pnpm --filter dsh-invest-executor-ui exec tsc --noEmit -p tsconfig.json
pnpm --filter dsh-invest exec vitest run tests/client/executor-session-page.spec.tsx
pnpm --filter dsh-invest exec tsc --noEmit -p tsconfig.json
pnpm --filter dsh-invest-workbench run check:all
```

再按 `writing-e2e-ui-checks` 做一次真实页面截图（1200 / 860 / 360），确认窄屏无横向溢出。

## 12. 留给构建者

- 具体视觉令牌与间距、分组是否默认折叠、列表是否需要虚拟滚动（先按 100+ 全量渲染，实测卡再引入）。
- 详情里 schema 的树形/JSON 呈现方式；复制按钮的反馈时长。
- 痕迹轮询 5s 是否合适；是否默认隐藏 meta 调用。
- 文案措辞与英文大小写。
- 是否在 `view_action` 的工具结果里加「在上下文页签打开」的入口（二期，涉及页面栈与 nav 的打开方式）。
- 是否把 `indicatorEngines` 也放进目录响应并画出来（v1 不接，避免无消费方字段）。

## 13. 风险与后续

- **清单体积**：100+ 动作 + schema + 示例一次返回可能到几百 KB；本机回环可接受，实测过大再拆「列表 / 详情」两端点。
- **痕迹只在内存**：宿主重启即清空；需要历史时二期从 agent 会话日志读 `tool/call` / `tool/result`。
- **没有 owner/source**：目录平铺后只能靠名字识别来源，不能显示「哪个插件提供」。给 `InvestAction` 加可选 `source` 是后续契约改动。
- **可发现性**：插件页签直接出现在 tablist；页签标题与「动作」文案要足够显眼。
- **未绑定会话**：动作事件卡只能显示全局目录，不能猜某个会话的调用；文案必须说清；上下文事件卡仍读 `view.activity`，不依赖 agent link。
- **绑定会话 ≠ 当前页面会话**：从别的对话打开旧执行会话时，动作事件卡描述的是绑定会话；这是 v1 的刻意取舍，文案与空态不能读成「眼前这个面板没 ready」。
