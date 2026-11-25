# 开箱引导：首页落点 + 首跑弹窗 + agent-native onboarding skill（设计）

- 日期：2026-11-18
- 状态：已批准（2026-11-18）
- 相关：[11 分层](../../architecture/11-layering.md)、[12 用户数据](../../architecture/12-user-data.md)、[15 存储路线](../../architecture/15-cache-and-architecture.md)

> **2026-11-23 修订**：行情页（`dsh-invest-market`，`802e06d3e`）已进入一级导航
> （`MARKET_NAV_ORDER = 10`），所以本文的「五块地图 / 五个页面」按**六块**读：
> 首页 / 行情 / 自选 / 图表 / 资产 / 策略。左栏全局面板（`pinToSidebar` 默认开）
> 也要自动弹首跑弹窗，不能只让右侧 tab 席弹。审计与修复记录见
> [2026-11-23-onboarding-ux-audit.md](./2026-11-23-onboarding-ux-audit.md)。

> **2026-11-25 修订**：首跑引导在**窄档**（workbench 容器 ≤720，含短横屏）不再出 Modal，
> 而是 `ctx.invest.pages` 的 `onboarding` 页（`ONBOARDING_PAGE`）：整页覆盖 workbench，
> `PageHeader` 返回 + 与弹窗共享的 `OnboardingForm`；三步分页/上下滚动留在表单里。
> 宽档（容器 >720）仍是本文的 Modal；只有 tab 席承载页面栈，左栏全局面板宽档仍弹窗。
>
> 同日二修：**移除插画与左侧导轨**；footer 不再放「先随便看看」和「稍后」，只保留
> 「至少选一个市场」+ 进度 + 上一步/下一步（或开始）。关闭走页面 header 返回 / Modal 的 X。
>
> **2026-11-26 修订**：不设显式「跳过/稍后」，但**关掉就算跳过**。宽档 X / 点遮罩 / Esc，
> 窄档 header 返回 / Esc，页面被外部退栈或宿主卸载，都写 `dismissed` 并置本浏览器的
> `dsh-invest:onboarding:done:v1`；之后不再自动弹。写状态失败也先收面、靠这个本地标记
> 兜底；用户主动「重新引导」会清掉标记再打开。

## 1 · 意图

`dsh-invest-workbench` 是「开箱装」，但今天它只保证**装得上**，不保证**用得起来**：
默认落在图表页（`shell` 初始 `path: 'chart'`，[shell.ts:584](../../../packages/dsh-invest/src/client/shell.ts#L584)），
首页在导航第一位却不是落点；首页空态让用户「再装一个 viben」（[i18nZh.ts:40](../../../packages/dsh-invest-home/src/client/i18nZh.ts#L40)），
而 viben 不在开箱装里；自选空态只有一句「点工具栏 + 添加」。

这份设计把首次上手做成一条**由 agent 带着走**的流程：
第一次打开投资面板 → 首页 + 首跑弹窗 → 回答两个问题 → 自动开一个新对话（prompt 已预填）
→ agent 加载随插件注册的 `dsh-invest-onboarding` skill → 按问卷把自选、图表、地图落好。

引导的**内容**活在 skill 里，UI 只负责触发、问卷和交接。这样后面改引导文案和步骤，
不需要改客户端。

## 2 · 目标 / 非目标 / 反目标

**目标**

1. 开箱状态下，第一次打开投资面板看到**首页**（没有首页插件时 fail open 回图表页）。
2. 首屏弹出一个**只自动出现一次**（全局）的引导弹窗：两个问题 + 「开始引导」；允许「稍后」。
3. 确认后自动打开一个新对话，并把 onboarding prompt **预填**进输入框（不代用户发送）。
4. `dsh-invest` 随包注册一个运行时 skill `dsh-invest-onboarding`，新对话里能被加载。
5. onboarding 结束时：自选里有 5–8 只按问卷选的标的、图上有第一只、用户拿到一张「五块地图」。
6. 用一份**小问卷**（`ask_user_question`）生成并持久化一份**初步投资画像**（市场 / 经验 / 周期 / 风险 / 目标 / 风格）。
7. 弹窗不是一张纯文本表单：有首页/五块地图的视觉预告、市场与目标的图标化选项、轻动效与明暗两套主题。
8. 引导可重开；workbench 预置 viben，首页第一屏就有内容。

**非目标**

- 不做 spotlight / 分步高亮 / 强制 tour。引导是对话，不是遮罩层。
- 不教 Pine 编程、期权/合约细节、技术分析；`dsh-invest-trading` 负责交易教学。
- 不建实盘账户、不代下单、不推荐具体标的作为投资建议。
- 不在本轮做站内帮助中心（持久化的图文教程页）；先由 skill + README 承载。
- 不做「按老用户数据推断是否已引导」的迁移逻辑——尚未发布，没有老用户。

**反目标**（做到了也算失败）

- 用户点了「开始引导」但聊天空着、或 prompt 没预填上。
- 弹窗每次打开都出现（「稍后」也算已处理，不能再自动弹）。
- 引导过程里出现 `trade.place`、live 账户、或把 API Key 贴进对话。
- 首页仍然显示「去装 viben」。

## 3 · 约束（已核实的事实）

| 事实 | 证据 |
|---|---|
| 运行时 skill 是既有机制：`ctx.skills.register({ name, description, whenToUse, content, source: 'runtime', invocation? })`，动态注入 `skills`、失败开放 | [skill.ts:411](../../../packages/dsh-invest/src/host/skill.ts#L411)、[index.ts:2616](../../../packages/dsh-invest/src/index.ts#L2616) |
| `startSession(ws, { prompt })` **返回 void**，失败只走宿主 toast（`createFailed`），插件观察不到 | `dsh-client-ui-workspace/src/client/navigation.ts:337`、`:354`、`:378` |
| 可观察的预填路径是公开服务：`connectWorkspace(ws): Promise<SessionId>` → `sessions.retain(id)` → `conversation.input.requestDraftInitialization(binding, { prompt, whenDraftExists })` → 返回 `applied` / `preserved` / `blocked` | `ui-workspace` README、`dsh-client-ui-conversation/src/client/contract/input.ts:228-250`、`service.ts:42` |
| `requestDraftInitialization` 的 `whenDraftExists` 默认 `keep`（草稿有文字时**丢弃 prompt**）；`append` 追加、`replace` 覆盖 | `dsh-client-ui-conversation/src/client/contract/input.ts:242-250` |
| 工作区：`workspaces.initializeDefault()`、`create({ path })`、`uiWorkspace.pickDirectory()` 都有 | `dsh-api-workspace-controller/src/client/service.ts:55-61` |
| 全局目录已有约定：`$DSH_HOME/invest/`（hosts / lake / logs），解析走 `dshHome()`；U-30 的推荐落点也是 `~/.dsh/invest/`，但尚未裁决 | [paths.ts:20](../../../packages/dsh-invest/src/host/paths.ts#L20)、[15 §U-30](../../architecture/15-cache-and-architecture.md) |
| 宿主路由是单入口 `route` 分派，加 `/onboarding` 与 `/settings` 同层 | [index.ts:1482](../../../packages/dsh-invest/src/index.ts#L1482) |
| 动作面已含 `watchlist.list/add`、`watchlist.group.add`、`chart.list/set_symbol/set_timeframe`、`source.list`、`settings.get/set`；`list_actions` 的 `auto_open_path` 可停在 chart/watchlist/strategy/插件页 | [watchlist actions.ts:312](../../../packages/dsh-invest-watchlist/src/host/actions.ts#L312)、[group actions.ts:501](../../../packages/dsh-invest-watchlist/src/host/actions.ts#L501)、[charts actions.ts:349](../../../packages/dsh-invest/src/host/charts/actions.ts#L349)、[tool.ts:470](../../../packages/dsh-invest/src/host/actions/tool.ts#L470) |
| `ask_user_question` 是**宿主工具**，不是 `invest_action`；交易 playbook 已经用它一次问一条、选项带推荐 | [skill.ts:118-140](../../../packages/dsh-invest/src/host/skill.ts#L118) |
| 动作面**没有**用户画像的读写动作；现有全局用户数据只有 watchlist | 动作清单、[15 §U-24](../../architecture/15-cache-and-architecture.md) |
| 零配置可用：A股/ETF、加密、资讯、币种资料、预测市场；FMP 要 key、长桥要凭据；Binance 可能需要代理 | workbench README「数据源」节、各 provider README |
| workbench 现在是 **17 行 / 17 个依赖**（README 写「十六个」是过期数字），verify 只做集合比对 | `cordis.patch.yml`、`package.json`、[verify.mjs:215](../../../apps/dsh-invest-workbench/scripts/verify.mjs#L215) |
| 当前路径**不落盘**（只在 `shell` 内存里）；导航偏好已有一份 localStorage 先例 | [shell.ts:584](../../../packages/dsh-invest/src/client/shell.ts#L584)、[nav-storage.ts](../../../packages/dsh-invest/src/client/nav-storage.ts) |
| 首页空态/图片面必须双语；样式必须 `.dsh-invest-*` 且用容器查询 | AGENTS.md「i18n」「样式」 |
| 不改 npm 包名；workbench 无运行期代码，只由 patch + dependencies 组成 | AGENTS.md、workbench README |

## 4 · 方案

**A. agent-native（选中）**：UI 只做触发 + 问卷 + 预填对话；内容是一份随包注册的运行时 skill。
可个性化（按市场/目标选标的）、可用自然语言追问、改内容不改 UI。代价：依赖模型与 skill 服务，
首轮比固定 tour 慢；用固定脚本 + 验收判据收敛。

**B. 确定性站内 tour（spotlight/分步）**：不依赖模型，每一步可测。代价：要覆盖首页/自选/图表/
策略四个包，内容一改就要改代码；且与「让 agent 带着做」的产品方向相悖。放弃。

**C. 纯文档欢迎页**：最便宜。代价：不能按问卷落数据，不能回答「我这只票怎么加自选」。放弃。

skill 的落点也考虑过三种：写进 `$DSH_HOME/skills`（跨进程状态、要清理）、`bundledSkillDir`
（要改宿主 skill-filesystem 的配置）、运行时 `ctx.skills.register`（已有先例、随插件生命周期）。
选第三种。

## 5 · 设计

### 5.1 默认落点 = 首页，之后记住上次那一页

- 路径优先级：**显式 `ui.ensure` 给的 path** > **localStorage 里上次的 path**（仍注册着才用）>
  **导航组第一项**（`order` 升序）> `chart`。
- 「第一项」就是默认落点：`dsh-invest-home` 是 `order: 0`
  （[home index.tsx:222](../../../packages/dsh-invest-home/src/client/index.tsx#L222)），核心图表页是 10。
- 首次打开没有存过 path → 第一项 → 首页；之后每次启动回到上次那一页，不会每次都被丢回首页。
  没有 home 插件时第一项是 chart，行为与今天一致。**fail open 到 chart**。
- 落盘：新键 `dsh-invest:path:v1`（与 `dsh-invest:nav:v1` 同一套 try/catch 三态；读不到就用默认）。
  只在真实切页时写，读数坏掉按「没有」处理。

### 5.2 首跑弹窗

**状态**：`onboarding.json` 的 `status` 只有三种——`new`（没处理过）、`started`（开始过）、
`dismissed`（点过「稍后」/关闭）。**只有 `new` 会自动弹**；三种状态都提供「重新开始引导」入口。

**触发**：投资面板（右侧 tab 与左栏全局面板共用同一壳）进入且 `status === 'new'` 时，渲染在
`InvestTab` 根上，压在首页之上。用宿主的 `Modal`（已依赖），portal 到 `body`。

**内容**（一屏，双语）：

- 标题：`欢迎使用大烧货投资` / `Welcome to DSH Invest`
- 一句说明：接下来 5 分钟会发生什么（挑几只标的、画一张图、讲清五个页面）。
- 问题 1（多选）：最关心哪些市场？`A股/ETF`、`美股`（需 FMP Key）、`加密`、`港股`（需长桥凭据）、
  `预测市场`。需要凭据的两项在选项上直接标注，不假装开箱可用。
- 问题 2（单选）：现在最想做什么？`先看盘`、`研究一只标的`、`用模拟盘跑策略`、`先随便看看`
- 工作区一行：默认「当前工作区：<名字>」；`换个位置`（`pickDirectory()` → `workspaces.create`）；
  `跳过` = 用当前/默认工作区，不再问。
- 主按钮 `开始引导`（至少选 1 个市场才可用）；次按钮 `稍后`（写 `dismissed`，不再自动弹）；
  右上关闭同「稍后」。目标默认选中「先看盘」，用户可改。
- 视觉不做成纯表单：见 §5.2.2——左侧是五块地图的插画 + 三步导轨，右侧是图标化的市场/目标选项。

**确认后（可观察的预填，不用 `startSession`）**：

1. 组装 prompt（见 §5.2.1），当前界面语言，长度控制在 3 行左右：

   ```
   我想完成 dsh-invest 的首次上手。弹窗里已经选了：市场 = A股、加密；目标 = 先看盘。
   请先加载 `dsh-invest-onboarding` 技能，再按它一步一步来：一次只问一件事，
   先把界面配好再解释。不要下单，不要问我的 API Key。
   ```

2. 解析工作区：用户选的 / 当前 / `workspaces.initializeDefault()`；都没有 → 弹窗内给原因和重试。
3. 开新会话并预填：

   ```
   uiWorkspace.startSession(workspaceId, { prompt, whenDraftExists: 'replace' })
   写 onboarding.json { status: 'started', answers }
   ```

   `whenDraftExists` 必须显式给（旧宿主默认 `keep`，会在空白会话已有草稿时丢掉 prompt）。
   没选工作区时传 `undefined`，与宿主调度插件同一条路径（用当前/最近的工作区）。

   `startSession` 不返回结果，失败只进宿主 toast，所以**能不能写 `started` 由界面确认**：
   调用后读 `[data-input-scroll] [contenteditable]`，出现 prompt 才写；没出现就**不写**，
   弹窗留在原地并展示一段可复制的兜底正文（复制 / 完成两个按钮）。用户点「完成」才算
   `started`。这样最坏情况也只是「新会话已开、引导内容要手动粘贴」，不会出现
   「弹窗关了、聊天空着、也没有入口」。

   **按宿主版本分两条路**（`0.2.0-rc.2` 与 `0.2.2-rc.3` 的差异在本仓库的工具链里是真实存在的：
   `desktop` 装的是 rc.3，PATH 上的 `dsh` 是 rc.2）：

   - **rc.3**：`conversation.input.requestDraftInitialization(binding, { prompt, whenDraftExists })`
     返回 `applied/preserved/blocked`，配合 `sessions.retain` 与 `uiWorkspace.connectWorkspace/openSession`，
     可以**确认**草稿真的初始化了才切页、才写 `started`。
   - **rc.2**：`conversation` 服务没有 `input` 成员（实测），退回 `startSession` + 读输入框确认；
     确认不到就不写 `started`，弹窗给可复制的兜底。

   两条都走完仍失败时，用户看到的是兜底正文而不是空聊天。

   **验证（2026-11-18，web CLI 0.2.2-rc.3）**：e2e 走的是 `prefilled` 分支——`requestDraftInitialization` 真把 prompt 落进 composer，`started` 由可观察结果写入；`0.2.0-rc.2` 的 PATH 环境上走兜底分支。

4. 主列切到新会话，输入框里是 prompt，等用户按 Enter。

**重开**：首页空态、自选空态、设置卡片各有一个「重新开始引导」——只走开新会话与预填，不再弹窗问卷；
把 `profile.get` 读到的已有画像带进 prompt，agent 只补缺的字段。

#### 5.2.1 prompt 组装

这段文字会**出现在用户的输入框里**，用户点发送前会读到它——所以它先是「用户会说的话」，
其次才是给 agent 的指令。不放 JSON、不放内部路径、不放用户没填过的字段。

**入参**（纯函数 `buildOnboardingPrompt`，可单测）：

| 字段 | 说明 |
|---|---|
| `mode` | `first`（首跑）/ `rerun`（重开）/ `fallback`（`skill: 'unavailable'`） |
| `locale` | 界面语言，决定模板与市场/目标的显示名 |
| `markets` | 弹窗多选的枚举 id，按模板里的显示名渲染 |
| `goal` | 弹窗单选的枚举 id |
| `profile` | 仅 `rerun` 用；只取枚举字段，**不带 `notes` 自由文本** |

**首跑（zh）**：

```
我想完成 dsh-invest 的首次上手。弹窗里已经选了：市场 = {markets}；目标 = {goal}。
请先加载 `dsh-invest-onboarding` 技能，再按它一步一步来：一次只问一件事，
先把界面配好再解释。不要下单，不要问我的 API Key。
```

**首跑（en）**：

```
I'd like to complete the dsh-invest first-run setup. In the dialog I picked: markets = {markets}; goal = {goal}.
Load the `dsh-invest-onboarding` skill first, then follow it step by step: one question at a time,
set things up before explaining. Don't place orders and don't ask for my API keys.
```

**重开**：首段改为「我想重新过一遍上手流程。已有画像：{profileSummary}。」，
末尾加「只补缺的（先 `profile.get`），不要重复问我已经答过的。」；不带自由文本。

**fallback（技能不可用）**：换成一段自包含的 5 行步骤（`list_actions` → `watchlist.*` →
`chart.set_*` → 五块地图 → 边界），只在这种降级里出现；正常路径不复述技能正文。

**为什么这样切**：

- **指名技能 + 「先加载」**：不写这句，模型会凭记忆直接开讲；写了它才会调 `skill` 工具。
- **弹窗答案进 prompt、问卷不进**：答案是个性化的运行期事实；问卷步骤属于技能，prompt 里重复一遍
  只会让两处漂移。
- **边界只留两条**（不下单、不问 Key）：其余边界归技能；prompt 越短越像用户说的话。
- **市场/目标用显示名而不是 id**：用户读得懂；agent 也能从技能里的映射表还原 id。
- **重开只带枚举**：`notes` 是自由文本，进 prompt 会变成不可控内容，也容易被误当指令。

#### 5.2.2 视觉与动效

弹窗是用户第一次看到这个产品的样子，不能是一张灰表单。**布局随容器宽度两档**（对话框自己
就是容器：`container-type: inline-size`，规则用 `@container dsh-invest-onboarding`）：

```
宽 ≥ 560px                              窄 < 560px
┌───────────────┬──────────────────┐    ┌──────────────────┐
│ 插画 / 三步导轨 │ 标题 + 一句承诺    │    │ 96px 插画横条      │
│               │ 市场 chips（2×3）  │    │ 标题 + 一句承诺    │
│               │ 目标 cards（2×2）  │    │ 市场 chips（1 列） │
│               │ 工作区 + 主按钮    │    │ 目标 cards（1 列） │
└───────────────┴──────────────────┘    └──────────────────┘
```

**视觉元素**（全部免图片：内联 SVG + CSS，不新增依赖）：

1. **左侧插画「五块地图」**：一张 180×150 的内联 SVG——底纹是 1px 网格，中间三根 K 线柱
   （一根 accent），周围五个小圆点用细线连到中心，分别代表首页/自选/图表/资产/策略；
   圆点旁不写字，悬停时在下方用一行小字说明。柱子的高度用 CSS `transform: scaleY()` 呼吸，
   `prefers-reduced-motion` 下静止。
2. **三步导轨**（宽屏时在插画下）：`① 选市场 → ② 定目标 → ③ 开始`，当前步随选择推进，
   `aria-hidden`（纯装饰，真正的状态在控件上）。
3. **市场 chips**：2 列网格（窄屏 1 列），每项 = lucide 图标 + 名称 + 一行副文案
   （`零配置` / `需要 FMP Key` / `需要长桥凭据`）；选中态是 accent 描边 + 右上角对勾 + 轻微外发光，
   `aria-pressed`。图标：A股/ETF `Landmark`、美股 `ChartCandlestick`、加密 `Bitcoin`、
   港股 `Building2`、预测市场 `Sparkles`。
4. **目标 cards**：2×2（窄屏 1 列），图标 + 标题 + 一句副文案；
   `role="radiogroup"` + 每张 `role="radio" aria-checked`，方向键可切。
5. **工作区行**：`Folder` 图标 + 目录 basename + 截断后的路径（`title` 给全路径）+
   `换个位置` 文本按钮。
6. **页脚**：`Lock` 小图标 + 「只存在本机，不上传」；再右侧一个 `重新开始` 不显示（首跑没有）。
7. **背景**：用主题 token 做的两层径向渐变 + 1px 网格；不给对话框加不透明底色，
   外框仍是宿主 `Modal` 的样式。

**动效**（全部 ≤ 200ms，且都能被 `prefers-reduced-motion` 关掉）：

- 入场：内容整体 `opacity 0→1` + `translateY(8px)`，180ms；
- 插画：柱子错峰 120ms 的 4s 呼吸；
- 选中：描边/背景 120ms 过渡，按压 `scale(.98)`；
- 导轨推进：只改颜色与宽度，不弹跳。

**颜色与主题**：只用宿主声明过的 token（`--dsh-order-bg` / `--dsh-order-surface` /
`--dsh-order-border` / `--dsh-order-text` / `--dsh-order-muted` / `--dsh-order-accent` /
`--dsh-order-radius`），一律带 fallback；浅色与深色由 token 自动切换，不写死 hex。
网格与发光用 `color-mix(in srgb, var(--dsh-order-accent) 12%, transparent)` 派生。

**可达性**：

- 焦点由宿主 `Modal` 接管（portal 到 `body`、Esc 只关最上层、焦点归还）；
- 市场 chips 是 toggle button（`aria-pressed`），目标 cards 是 radio；
- 插画与导轨 `aria-hidden="true"`；标题是 `aria-labelledby`，承诺句 `aria-describedby`；
- 键盘：Tab 走一遍，空格/回车切换；目标卡片左右方向键切换；
- 文案对比度按 token 的正文/次要层级，不靠颜色单独表达选中（还有对勾与描边）。

**宽度与滚动**：`max-height: min(86vh, 720px)`，正文区自己滚，页脚与主按钮吸底；
在 390px 宽的手机上，插画缩成 96px 横条，chips 与 cards 单列，主按钮全宽。

### 5.3 运行时 skill `dsh-invest-onboarding`

与 `dsh-invest-trading` 同文件注册（[skill.ts](../../../packages/dsh-invest/src/host/skill.ts)），
`source: 'runtime'`，`invocation: { modelInvocable: true, userInvocable: true }`（宿主默认就是双开，
写明只是防止以后默认值变化）。skill 不存在时只是少一份说明书，弹窗与界面照常
（prompt 里带一段最小兜底步骤，`/onboarding` 报 `skill: 'unavailable'`）。

它的 `description` 同时覆盖两类触发：**首次引导**，以及**之后问「怎么加自选 / 怎么画指标 / 怎么开模拟盘」**——
也就是这份 skill 同时是「活的教程」。以后补引导内容只改这份正文，不改 UI。

**正文目录**（每节都写「做什么 + 判据 + 失败怎么办」）：

1. **角色与边界**：中文写正文；**回复语言跟随用户界面语言**；默认 paper、不下单、不问密钥；
   不把「没配数据源」说成「不能交易」。
2. **开场**：确认这是首次引导；一句话说明流程；直接引用弹窗带来的市场与目标，**不重问**。
3. **问卷与画像**：用 `ask_user_question` 一次一条，最多 4 条，选项式、推荐项第一，允许「跳过」：
   经验（没买过 / 买过一点 / 经常做）、持有周期（日内 / 几周到几个月 / 半年以上）、
   能接受的波动（尽量不亏本金 / 10% 回撤 / 20% 以上）、更信哪类信息（技术面 / 基本面 / 新闻 / 社区热度，
   可多选）。可选的第五条只有打算开 paper 账户时才问：模拟盘起始资金（跳过默认 10000）。
   **不问**已在弹窗回答过的市场与目标，不问账户凭据、收入、真实资产。
4. **写画像**：把答案加上弹窗两项，用 `invest_action { name: "profile.set", args: { profile } }` 落盘；
   先把画像用一句话复述给用户（「先按：A股+加密、偏短、能接受 10% 回撤来配置」），再继续。
5. **市场 → 标的推荐表**：每个市场 5–10 个代表标的 + `venue:ticker` 写法 + 该源是否要 key/代理。
   美股先说明 FMP key，不硬塞取不到数的标的；A股/ETF/加密/预测市场可零配置落。
   **如果所选市场全部要 key/代理**（例如只选了美股）：先带用户配好一个能用的源，或明确建议改选一个
   零配置市场；不要在自选里塞一堆取不到价的条目。
6. **落自选**：`list_actions` → `watchlist.list`（拿 revision 与分组）→ 无组则 `watchlist.group.add` →
   `watchlist.add`（5–8 只，分批）→ 失败码处理（`baseRevision` 必填且每次写完都变：冲突就重读再写；
   market 不认识换 `venue:ticker` 写法；组不存在先建）。
7. **落图**：`chart.list` → `chart.set_symbol` / `chart.set_timeframe`（第一只；周期按画像的
   `horizon` 取 1h / D / W）→ `list_actions { auto_open_path: "chart" }`。可选一个内置指标（只教入口）。
8. **五块地图**：首页（发现/资讯）、自选（观察池）、图表（研究）、资产（账户与组合）、
   策略（交易/模拟盘），以及「这些都能用一句话叫我做」。
9. **数据源与凭据**：`source.list` / `settings.get` 看现状；讲清免费/要 key/要代理三类；
   要 key 的引导去插件设置，**不要把 key 贴进对话**；需要代理时 `settings.set` 走用户确认。
10. **空态与失败对照表**：没源、代理不通、FMP 无 key、viben 加载失败、行情缺失。
11. **完成判据**：见下面的验收。
12. **不要做**：不下 `trade.place`、不开 live、不复述已知事实、问卷不超过 4 条、
    不把画像当成投资建议、不推荐具体标的当投资建议。
13. **交接**：用户说「想跑策略/开始交易」→ 交给 `dsh-invest-trading`，并把 `profile.get` 的结果
    作为默认（风险规则、模拟盘资金、白名单市场）。

**验收（引导结束时应为真）**：

- 画像：`profile.get` 能读到至少 `markets` / `experience` / `horizon` / `risk` / `goal` 五项，
  值与用户回答一致；用户跳过的问题不编造（字段缺席，不填默认值）。
- 自选：一个分组、5–8 条，全部来自**用户所选且当前部署真的能取数**的市场；
  需要 Key 的市场要么已经配好，要么被明确排除并告知用户。一个都落不下时，先按第 5 节配源或征得同意改选市场，
  再至少落 3 只——不能交出一张全是空价的表。
- 图表：active 文档的 `symbol` 是用户第一只，`timeframe` 与 `horizon` 对得上。
- 对话：一条画像摘要；一条地图消息；一条「接下来可以直接说：……」。
- 安全：无 live、无 `trade.place`、对话里没有密钥。

### 5.4 开箱装加入 viben

- `apps/dsh-invest-workbench/cordis.patch.yml` 增加 `dsh-invest-provider-viben` 行，
  `package.json` 增加 `workspace:^` 依赖；现在是 **17 行 / 17 依赖 → 18**。
- 同步 README 的组件清单与「十六个包」这类过期计数（改成 18），并删掉 verify 里 viben 的排除项
  （[verify.mjs:215](../../../apps/dsh-invest-workbench/scripts/verify.mjs#L215)，现在的理由是
  「只对自己的部署有意义，不默认开箱」）。
- 首页的 `tabs.emptyHint` 改为「还没有内容来源：让引导帮你配置」类文案，不再指向 viben
  （viben 已在包里，空态只可能是它加载失败）。
- viben 默认 `baseUrl` 指向线上部署：离线/被墙时首页要有可读失败态 + 重试；
  onboarding skill 的第 8 节负责教用户这一步。
- AGENTS.md 里「viben 不进开箱装」的说明同步改掉。

### 5.5 空态与入口

- 首页：无 tab → 「还没有内容来源」，加 `重新开始引导`。
- 自选：空态加一行「不知道加什么？让引导按你关心的市场挑几只」+ 按钮（预填 prompt，不弹问卷）。
- 设置卡片：`重新开始引导`（`started` / `dismissed` 时显示）。

### 5.6 状态与路由

- 文件：`$DSH_HOME/invest/onboarding.json`，`dshHome()` 解析（全局，不随工作区）。
  这是 U-30 的推荐落点；如果 U-30 最终裁定别的目录，这个文件跟着搬，接口形状不变。
- 形状：`{ version: 1, status: 'new' | 'started' | 'dismissed', at: string, answers?: { markets: string[], goal: string } }`。
  文件不存在 = `new`。
- 路由：`GET /dsh-invest/onboarding`（loopback，与其它路由同一道门）→ `{ status, answers, skill: 'registered' | 'unavailable' }`；
  `PUT` 只接受 `{ status: 'started' | 'dismissed', answers? }`。原子写，目录 `0700`、文件 `0600`（与 hosts 记录同一规矩）。
- 读不到/写不进：按 `new` 渲染一次，但**不阻塞**界面；写失败只在弹窗里提示，下次仍会出现。

**画像**：

- 文件：`$DSH_HOME/invest/profile.json`（全局，与 onboarding 分开；重开引导不覆盖旧画像，除非用户重新回答）。
- 形状：`{ version: 1, updatedAt, markets: string[], experience?: 'new'|'some'|'pro',
  horizon?: 'intraday'|'swing'|'long', risk?: 'conservative'|'balanced'|'aggressive',
  goal?: 'watch'|'research'|'paper-trade', style?: string[], paperCapital?: { currency, amount }, notes?: string }`。
  没问到的字段**缺席**，不填默认值。
- 动作：`profile.get`（纯读，返回 `{ exists, profile }`）与 `profile.set`（整份替换、校验枚举、原子写）。
  宿主动作而不是聊天里解析 JSON：校验、落盘、给后续 skill 读同一份。
- 不在本轮做画像的 UI 展示；资产/策略页以后想用就加一条 GET 路由。

### 5.7 失败模式

| 情况 | 行为 |
|---|---|
| 没有 `conversation` / `sessions` / `uiWorkspace` | 不显示「开始」，只显示「稍后」+ 一句可复制的手动 prompt |
| 没有 `skills` 服务 | 照常预填；prompt 带最小兜底步骤，`/onboarding` 报 `skill: 'unavailable'` |
| `connectWorkspace` 拒绝 / 预填 `blocked` | 弹窗内显示原因 + 重试；**不写状态** |
| 首页插件没装 | 落点回 chart；弹窗照常 |
| `onboarding.json` 坏了 | 当 `new`；写一次新的；不抛错 |
| 用户点「稍后」 | 写 `dismissed`；不再自动弹；重开入口常驻 |
| 问卷中途退出 | 已答的字段照常 `profile.set`；没答的缺席；不因此判引导失败 |

## 6 · 验证

- host 单测：`/onboarding` 的四态（missing / started / dismissed / 坏文件）、PUT 白名单、原子写、`skill: unavailable`；
  `profile.get/set` 的校验、缺席字段、损坏文件与原子写。
- client 单测（jsdom）：首开弹窗、`稍后` 写 `dismissed` 且不再弹、`开始` 调用 `connectWorkspace` +
  `requestDraftInitialization` 的参数与顺序、`blocked` 时保留弹窗且不写状态、工作区缺失时的降级、
  重开入口、无服务降级、双语 key 齐平、样式作用域。
- 路径：`dsh-invest:path:v1` 的读/写/坏值/不可用三态；首开落到 home，二次启动落到上次的页。
- prompt 组装：三种 mode × 两种语言的快照；包含确切的 `dsh-invest-onboarding`；不含 id、路径、`notes`；
  长度上限（首跑 ≤ 3 行/约 160 字）；重开带 `profileSummary`；fallback 不含技能名。
- 弹窗交互：未选市场时主按钮禁用；选一个市场后可点；目标默认「先看盘」；市场多选、目标单选
  （点第二张只保留一张）；`换个位置` 调 `pickDirectory`；关闭 = `dismissed`。
- 视觉回归：e2e 在 1280×800 与 390×844 各截一张（浅色/深色各一张），`prefers-reduced-motion: reduce`
  下再截一张确认无动效；截图自己打开看过再交。
- skill 正文检查（不进 vitest）：问卷不超过 4 条、不重问弹窗两项、`profile.set` 先于选标的。
- skill 注册：`tests/host/handler.spec.ts` 现有「随插件注册 skill」用例扩到第二条（名字、source、可加载）。
- e2e（`e2e/` 现有 Playwright 流程）：首开 → 首页 + 弹窗 → 开始 → 主列出现新会话且 composer 有 prompt →
  刷新后不再弹；`重新开始引导` 能再次预填；「稍后」后刷新不再弹。
- workbench：`pnpm --filter dsh-invest-workbench run verify`（18 行 ↔ 依赖）。
- 只跑自己那部分测试，不跑全量（仓库约定）。

## 7 · 留给构建者

- 具体标的推荐表（每个市场哪 5–10 只、周期默认值）——按现有 venue 覆盖挑，可后续迭代 skill 内容。
- 弹窗文案措辞、图标、间距；问卷两个问题的选项顺序与默认选中。
- `onboarding.json` 的读缓存策略（每次打开面板读一次即可）。
- 市场/目标的显示名与英文措辞（放 `i18nZh.ts` / `i18nEn.ts`，跟 UI 字典同一条奇偶校验）。

## 8 · 我的判断（已定，供复核）

- **预填走 `connectWorkspace` + `requestDraftInitialization`，不用 `startSession`**：
  `startSession` 返回 void、失败只进宿主 toast，插件既写不了「成功后标记」也做不了弹窗内重试。
  这条路径全是公开服务，且能拿到 `applied / preserved / blocked`。
- **「稍后」= `dismissed`，不再自动弹**：满足「只出现一次」，避免每次打开都骚扰；
  代价是想再看只能从入口重开——三个空态/设置里都放了入口。
- **默认落点用「上次那一页」兜底**：只把首页当「首次」落点，不用每次启动都丢回首页。
  多一个 localStorage 键，失败按无记录处理。
- **`whenDraftExists: 'append'`**：不覆盖用户可能还没发出去的草稿；prompt 会追加在后面。
- **弹窗放核心，不放 home**：没有 home 的部署也应有引导；首页只是落点。
- **基础两问放弹窗、深入四问放对话**：市场与目标决定推荐表，先拿到答案再开对话；
  经验/周期/风险/风格交给 `ask_user_question` 一次一条。需要 Key 的市场在选项上直接标注，不假装可用。
- **全局状态用 `$DSH_HOME/invest/onboarding.json`**：已有 `dshHome()` 约定，避免
  「全局文件夹该在哪」的未决问题，也不受浏览器端口变化影响；U-30 若改判，跟着搬。
- **画像单独一个文件、由宿主动作读写**：`profile.set/get` 让 skill、交易 playbook 和以后的 UI 读同一份；
  画像与「引导是否看过」是两回事，分开存，重开引导不强制重填。
- **问卷最多 4 条、只问不知道的**：弹窗两项 + 经验/周期/风险/风格；资金规模可选，跳过就缺席。
  不问凭据、收入、真实资产，避免把引导做成开户问卷。
