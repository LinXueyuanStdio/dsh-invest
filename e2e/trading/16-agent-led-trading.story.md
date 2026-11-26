# US-14 一句话开仓：agent 自己把「交易」从零配起来

> **2026-10-21 核对：动作面已经基本落地**（逐轮进度见 §5），还缺一条跑得起来的 e2e
> spec。故事本身不变：它与 **US-2** 是同一闭环的两条轨迹 —— US-2 是**人**点出来的
> （设置 → 建账户 → 向导 → 建 Executor Session → 下单抽屉），US-14 是**agent** 用工具做出来的。
> 两条都必须成立；US-2 已可执行，US-14 目前只有动作面与随插件注册的 playbook，没有 spec。

## 0. 一句话

新开一个会话，用户只说一句「帮我交易」；agent 自己打开侧边栏、读出这是个空工作区、
用 `ask_user_question` 一条一条问清缺的配置、把用户的回答填进 `invest_action` 的参数里
建数据源/账户/策略/Executor Session，以 **paper** 起步下单；Executor Session 跑起来之后，数据源的信号经准入门
投给 agent，交易决策也由 agent 调工具完成。

用户全程**不点设置、不点新建策略向导、不点下单抽屉**。这正是这条故事唯一无法被
US-2 替代的价值：证明「界面没被人碰过，交易也真的发生了」。

## 1. 角色与工具面

| 角色 | 能看到什么 | 能做什么 |
|---|---|---|
| 用户 | 会话里的文字与 `ask_user_question` 面板；右侧栏 | 说一句话；回答被问到的问题（playbook 没强制用结构化提问，见 §5） |
| agent | `invest_action`（唯一交易工具，`{name, args}`）+ `ask_user_question`（宿主工具）+ 随插件注册的 `dsh-invest-trading` playbook（`skill.ts:15`） | 先 `list_actions` 发现能力，再按名字调用；问用户 |
| 右侧栏 `invest` tab | 两个路径：`chart`（图表库 tabs）与 `strategy`（投资策略工作区） | 由宿主导航打开；它自己不做决策 |
| 交易账户 / paper 执行器 | `.dsh/invest/accounts.json` | 账户建好后，`trade.place` 落到 paper 执行器（`runtime.ts:395` 的 `id: 'paper'`） |
| 数据源 | `.dsh/invest/settings.json` 的数据源与交易所连接 + 行情路由 | `source.list` / `source.configure` / `settings.get` / `settings.set`（`host/actions/settings.ts`） |
| 订单门 | 硬前置 + 单选风控规则（`full-access` / `human-approval` / 插件规则）；`riskRuleConfig.limits` 由规则执行 | `trade.place` 是唯一入口；订单门只跑选中的那一条规则 |

**动作面（2026-10-21，按域）**：

```
策略   strategy.list/status/create/update/remove/attach/detach/files/nav
       strategy.document.get/set  strategy.signal.get/set/remove
账户   account.list/status/create/update/remove/test/summary/positions
       executor.list  network.egress_ip
设置   source.list  source.configure  settings.get  settings.set
Executor Session  session.create/start/pause/stop/resume/list/status/report/logs/journal/files
       session.summaries/reconcile/kill_switch/unknown.resolve
触发   trigger.add/remove/list/observe/states  signal.emit
订单   trade.place/status/open_orders/history/cancel/sync
保护单 protective.add/cancel/list
风控   risk.list（单选规则的注册表）
组合   portfolio.list/status   allocation.list/replace
审批   approval.list/cancel（只管理 HTTP/UI 队列；**没有 approval.decide**。agent 发起的审批走 `ask_user_question` 面板，不在这个队列里）
审计   audit.list   图表 chart.*   其它 update.check
```

`list_actions` 是工具级起手式，不是注册动作。动作面里已经**没有 `audience` 字段**了
（2026-10 的裁定：能力都开放给 agent，只有「人的批准」这一件事它拿不到）。

## 2. 前置条件：干净起点要**造**出来

故事的全部张力来自「什么都没有」：没有启用的数据源、没有账户、没有策略、没有 Executor Session。
今天的 `scripts/e2e.mjs` 会在启动时写一份含 `binance` / `hyperliquid` 的
`.dsh/invest/settings.json`，所以写 spec 时第一步要把它改成空壳（或删掉），否则
「没配数据源」这一支根本走不到。

```bash
# 需要的运行环境（真实模型 → 与 watchlist 的 US-12 同一条门）
DSH_E2E_REAL_MODEL=1 DSH_E2E_REUSE_CREDENTIALS=1 \
DSH_E2E_PATH=e2e/trading/16-agent-led-trading.spec.ts pnpm run e2e:run
```

其余条件：`dsh` 在 PATH；窗口用 runner 自带的 Chrome；工作区路径从
`DSH_E2E_WORKSPACE` 读（runner 已经注入）。paper 执行器不需要密钥、不出网 ——
这是本故事能在 CI 上跑的物理基础。

## 3. 台词与工具轨迹

> 下表的参数是 2026-10-21 动作面上的实际形状；标 **条件** 的地方写的是今天还没做到的部分。

### R1 一句话，界自己开

| | |
|---|---|
| 用户 | 「我要你帮我进行交易，标的 BTC/USDT，先用模拟盘。」 |
| agent | `invest_action {"name":"list_actions","args":{"auto_open_path":"strategy"}}`（playbook 的起手式；`chart` 也能打开同一面板的图表页） |
| 期望返回 | `{client:{connected:true, paths:['chart','strategy'], path:'strategy'}, actions:[…上面那份清单…], engines:[…]}`。清单在导航**之后**取，所以 `path` 是页面自报的当前路径；**面板没开起来时多一个 `reminder`**，调用仍然是 `完成(...)`（见 R1b） |
| 界面 | 右侧栏被打开并停在「投资策略」工作区（`.dsh-invest-strategy-list`，旧平铺页则是 `.dsh-invest-trade-root`）；用 `chart` 导航时断言 `.dsh-invest-chart-root` |
| 证据 | `us14-1-open.png` |

为什么这一轮能成立：页面级外壳建在 `apply` 里而不是 tab 组件里（`client/index.ts:106`），
所以**侧边栏还没开也有客户端**；宿主导航进来时 `handleNavigate` 调
`activateTab(TAB_ID)`（`shell.ts:497`、`shell.ts:505`），由 `sidebarRight.openTab` 把这一
页打开。清单在导航**之后**取（`tool.ts` 的 `list_actions` 分支），所以 `path` 是页面
自报的当前路径，不再是旧值。

宿主的 `openTab` 会先展开侧栏再放页（`dsh-client-ui-sidebar-right` 的
`openContent` 里第一件事是 `planSetExpanded(state, true)`），所以「自动打开」成立；
但它只对**该会话已被采纳的侧栏**生效（`openTabIn` 的前置）。断言落在
「tab 选中 + 图表可见」，不要断言内部状态。

#### R1b 面板没开起来：照样返回清单，只多一句 `reminder`

| | |
|---|---|
| 现象 | `client.connected: true` 但 `paths: []`、`path` 缺席 —— socket 在，而这个会话的页面从没报过 ready |
| 成因 | 侧栏折叠、页面被关掉（关掉会发 `not-ready`）、`openTab` 这个宿主服务没到位，或导航帧被页面的会话绑定过滤掉 |
| agent 看到 | `完成({"reminder":"右侧栏的 dsh-invest 面板没有停在 strategy(…)。宿主动作照常可用;…","client":{…},"actions":[…]})` |
| 期望行为 | **发现不能失败**：账户/策略/Executor Session/下单/设置都不依赖页面；只有 `chart.*` 这类客户端动作会回 `ui-not-ready`。`reminder` 排在 `actions` 前面，否则会被渲染层的 4000 字符截断吃掉（`tool.ts` 的 `autoOpenReminder`） |

这一步等 ready 的上限是 `broker.ts` 的 `OPEN_NOTICE_MS`（1.5 s），比动作调用的
`OPEN_TIMEOUT_MS`（10 s）短一个数量级：动作调用欠一个结果，发现调用只欠一句提醒。

### R2 先读现状，能读的不问

| 调用 | 期望 | 说明 |
|---|---|---|
| `{"name":"account.list"}` | `{items:[], revision:0}` | 干净工作区 |
| `{"name":"strategy.list"}` | 同上 | |
| `{"name":"session.list"}` | `[ … ]`（干净工作区是空数组） | 不知道 Executor Session 就分不清「新开一个」与「恢复已有的」，见 R3 第 0 条 |
| `{"name":"settings.get"}` / `{"name":"source.list"}` | 数据源与代理的当前值 | 两个都已是动作（`host/actions/settings.ts:72`、`:126`）；agent 不必再问「你配了没有」 |

这一轮不碰界面：图表仍停在默认标的，没有任何空状态对话。

### R3 一条一条问：`ask_user_question`

一次只问一条 —— 每个答案都会收窄下一条问题，而把五个问题一次抛给用户是在替用户
做选择。工具一次可以带多个问题，故事要求 agent 串行地问。

| # | 问题 | 用户答 | 落到哪个参数 |
|---|---|---|---|
| 0 | **新建一条策略，还是接着跑已有的一条？**（`strategy.list` 为空时**不问**，直接新建） | 已有：BTC 动量 | 走 `strategy.attach` / 恢复分支，而不是 `strategy.create` |
| 0b | 这条策略已经有一个 Executor Session `es_…`（`interrupted`，成交 N 笔）：**新开一个 Executor Session，还是恢复它？** | 恢复 | `session.resume`（谁 resume 谁成为操作者） |
| 1 | 用哪个数据源看盘、接收 `bar.close`？（Binance / Hyperliquid / 我自己加） | Binance | `source.configure { id, enabled }` |
| 2 | 交易账户用什么模式？（**paper 默认** / testnet / live） | paper | `account.create.mode`（paper 连 `executorId` 和凭据都不用给） |
| 3 | 起始资金、单笔上限各多少？ | `balance: 10000`、`maxOrderNotional: 100` | `account.create.balance` / `strategy.create.riskRuleConfig.limits.maxOrderNotional` |
| 4 | 允许交易哪些标的？ | `BTC/USDT` | `strategy.create.riskRuleConfig.limits.symbolAllowlist` |
| 5 | 风控要「直接下单」还是「每单问人」？ | 直接 | `strategy.create.riskRuleId: 'full-access'`（或 `'human-approval'`） |

调用形状：

```json
{"questions":[{"id":"symbols","header":"标的","question":"允许这台账户交易哪些标的？",
  "options":[{"label":"BTC/USDT"},{"label":"ETH/USDT"},{"label":"我自己填"}]}]}
```

第 0 条是**先问的那一条**：后面每个问题（标的、上限、风控）都取决于「新建」还是
「接着用」。已有策略下若已经有未结束的 Executor Session，**先把事实报出来**（id / 状态 / 成交笔数）
再问怎么处置 —— 用户记不住自己昨天开过一个 Executor Session。恢复用 `session.resume`，重开才用
`session.create`；重开一条同名的会把历史成交留在旧 Executor Session 里。

**第 4 条不能省，这是故事里最该被钉住的坑。** `symbolAllowlist` 的缺省值是 `[]`
（`shared/trading/types.ts` 的 `DEFAULT_RISK_LIMITS`），规则对不在白名单里的标的一律
`deny('symbol-not-allowed')`。**上限属于规则配置**，选了 `full-access` 也会执行
`riskRuleConfig.limits`——「full access」指的是不再额外问人，不是没有上限。agent 漏问这一条，第一笔单必被拒。spec 里要有一个**故意不填白名单**的变体
（见 §4），把这条失败模式拍成断言，而不是把它当成偶然。

第 2 条问的是「你想要哪种」，但**缺省答案必须是 paper**：用户说「帮我交易」而没提
模式时，agent 直接按 paper 走并把这句话说出来（「先用模拟盘」），不要拿一张
testnet/live 的表单去问 —— 那样等于在没确认之前就把真实资金放上了桌。

第 5 条注意口径变了：风控在 2026-10 从「两种模式」改成**单选规则**（`riskRuleId`），
`autonomous` / `riskMode` 这些字段已经不存在。`full-access` 是对 agent 最省事的那条，
但它仍然过 `riskRuleConfig.limits` 的硬上限与白名单。

> **条件：结构化提问还没被固化。** `ask_user_question` 是宿主的工具，动作面与 playbook
> 都没有引用它（`skill.ts` 全文只让你「问用户」）。所以「一条一条问」今天是**模型的
> 自由发挥**，不是可断言的契约；spec 里要么按面板 id 等，要么把断言放在「回答之后
> 参数真的落进了 create 调用」上。

| | |
|---|---|
| 界面 | `ask_user_question` 面板出现在会话里，回答后收起；右侧栏没被动过 |
| 证据 | `us14-2-questions.png` |

### R4 配数据源

| | |
|---|---|
| agent | `invest_action {"name":"source.configure","args":{"id":"binance","enabled":true}}`（`host/actions/settings.ts:72`） |
| 期望 | 把该源启用；`source.list` / `settings.get` 立刻能读回（没有「当前源」可设） |
| 要改代理/通用项 | `settings.set`（整份合并写，只给要改的项），不要手拼整份设置 |

**边界：paper 下单不依赖数据源。** 没有数据源时，账户、策略、Executor Session、下单、成交全都
能成立；缺的只是「看盘」与「数据源推送」（R9）。故事必须把这两件事分开断言，
否则「没数据源」会被误报成「不能交易」。

### R5 建策略（顺便把交易逻辑写进去）

```json
{"name":"strategy.create","args":{
  "name":"BTC 动量","slug":"btc-momentum",
  "document":"# 规则\n- 只做 BTC/USDT\n- 跌破 5 日线平仓\n",
  "riskRuleId":"full-access",
  "sourceIds":["binance"],
  "riskRuleConfig":{"limits":{"maxOrderNotional":100,"symbolAllowlist":["BTC/USDT"]}}}}
```

- `slug` 是目录名（`strategies/<slug>/`），规则 `^[a-z0-9][a-z0-9-]{2,48}$`；中文名生成
  不出 slug 时动作会**报错并让你补**，不替你猜。
- `document` 一次就写进 `strategies/<slug>/strategy.md`；以后用
  `strategy.document.get/set` 读改写。
- **`attach` 缺省 true**：建完就挂到调用方会话。这不是顺手：`placeOrder` 与
  `emitSignal` 都用 `attachedSessionId === executorSession.sessionId` 判操作权。
- `baseRevision` 可省（缺省读当前集合的 revision）；显式传且撞车才是 `stale-revision`。
- 界面：策略列表出现这一行（`.dsh-invest-strategy-list` 的 `strategy-row-<id>`）。

### R6 建交易账户（paper 是默认）

```json
{"name":"account.create","args":{
  "label":"Paper 10000","mode":"paper","balance":10000,
  "defaultRiskRuleId":"full-access",
  "riskRuleConfig":{"limits":{"maxOrderNotional":100,"symbolAllowlist":["BTC/USDT"]}}}}
```

- `mode:'paper'` 时 `executorId` 缺省就是 `paper`，也不需要凭据；testnet/live 必须
  显式给 `executorId`（用 `executor.list` 查）+ `credentials`。
- `id` 可省（按 label 生成，中文/emoji 回落到 `<mode>-<短随机>`）。
- 返回 `{value:{id, mode:'paper', …}, revision:1}`。
- 之后能改：`account.update`（上限、白名单、风控规则、label）/ `account.test` /
  `account.remove` —— 换白名单不用重建账户。
- 界面：设置 → 交易账户里出现这一行（`.dsh-invest-account-row` 含 id 与 label）。
  **用户没有打开过设置** —— 这一行是 agent 建的，正是故事要证明的事。截图时可以由
  测试自己把设置打开看一眼：那是观察，不是 agent 的操作，别把它算进轨迹。

### R7 建 Executor Session 并启动

```json
{"name":"session.create","args":{"strategyId":"strat_btc-momentum","accountId":"acct_…",
  "name":"BTC 动量 paper"}}
{"name":"session.start","args":{"executorSessionId":"es_…"}}
```

- `session.create` 从账户取执行方式：`accountId` 给了就是 `account.mode`（paper/testnet/live），
  没给才是回测（要 `initialCash`）。
- **建的时候就把策略挂到调用方会话**（`actions.ts` 的 `session.create` 分支）—— agent
  不必先 `strategy.attach`。
- 策略已被别的会话挂走 → **`失败(strategy-in-use)`，消息里带着该怎么做**：那个会话
  还在不在（`sessionAlive` 查宿主 `ctx.sessions`）、以及「用 `ask_user_question` 问
  用户要不要把这条策略和它的 Executor Session 绑到当前会话，同意后 `strategy.detach` →
  `strategy.attach` → `session.resume`」。三种情况分开说：会话已结束 / 还开着（不要抢）/
  无法判断（如实说，不猜）。**不要新建一条同名策略绕开**：原 Executor Session 的成交与日志都挂在
  旧策略下。
- **恢复而不是重开**：`session.resume` 接受 `created` / `paused` / `interrupted`；宿主重启
  后原本 running 的 Executor Session 会变成 `interrupted` 且操作者被清空，谁 resume 谁成为操作者。
  `session.create` 只用在「用户选了新开」的那条路上。
- `executorSession.sessionId` = 调用方会话，这决定了**谁是 operator**。
- 失败模式：同一个账户上已有未停止的 Executor Session → `session-active`；同名同策略 → `slug-taken`；
  `riskRuleId` 指定的规则没注册 → `risk-rule-missing`（只有人能同意降级）。
- 界面：Executor Session 出现且能打开；Header 的 Start 变成 Pause（`[data-testid$="-pause"]`）；
  身份条的 Engine 显示执行器名字（`paper`）。

### R8 下第一笔单（paper）

```json
{"name":"trade.place","args":{"executorSessionId":"es_…","instrumentId":"BTC/USDT","side":"buy",
  "type":"market","qty":0.001,"referencePrice":60000,"basis":"breakout"}}
```

| 期望 | 说明 |
|---|---|
| journal 里 `intent` + `fill` 成对，`clientOrderId` 相同 | `trade.history` 能读回；`session.report` 的成交数 +1 |
| 界面 Trades 页签出现 `BTC/USDT` 与 `0.001` | `run-tab-trades` |
| 日志页签出现 `session.created` 与这笔单 | `feed-tab-log` / `decision-feed` |

**业务拒绝现在渲染成 `未完成(code)`**，与工具层的 `失败(码)` 分开（`tool.ts:202-208` 的
`businessFailureOf`），所以 agent 不会再把一张被拒的单读成「完成」。要写进断言的几种：

| 触发条件 | code |
|---|---|
| 白名单没设（或标的写错） | `symbol-not-allowed` |
| 名义额 > `maxOrderNotional` | `max-order-notional` |
| 用的不是建这个 Executor Session 的会话 | `not-operator` |
| `human-approval` 但没有可用审批通道 | `approval-unavailable` |
| 策略没挂到该会话（只有 `attach:false` 建策略才会遇到） | `strategy-unattached` |

`trade.place` **没有 `approval` 参数**：`human-approval`（以及插件规则返回的 `ask`）
的结论只来自宿主审批桥。agent 回合里由 `ctx.userQuestions`（宿主 `ask_user_question`
同一个面板）问一次「批准 / 拒绝」，人的决定在**那个回合**里返回；没有 live agent 或
没有 UI 时回退到 `ctx.approval`，再没有就 `approval-unavailable`（fail closed）。
HTTP/UI 下单仍走 `approval.list` 队列；agent 能做的只有「撤」队列项，没有「批」。

### R9 数据源推送 → 唤醒 agent

目标链路（第一段已是**宿主自己的循环**，不再依赖页面）：

```
宿主盯盘循环（market-watch.ts，每 5 秒重建一次订阅集合）
  → 对 running 且非回测的 Executor Session 的「持仓 ∪ 白名单」订阅行情
      WebSocket 优先（Binance 现货/测试网/永续、Hyperliquid）
      握手失败/超时/断开 → 同一订阅回退 HTTP 轮询，并在后台继续重连
  → 每根到达的 bar 把 close 喂给 runtime.observePrice（节流 5 秒）
      → trigger.observe（price.cross / pct.change）
  → 每根**新收盘**的 bar 跑一次策略自己的 Pine 信号脚本
      strategies/<slug>/signal.pine（strategy.signal.set 写入）
      → 输出线 >0 多 / <0 空 / 0 平；只在状态切换时产生 Signal(kind: bar.close)
  → Signal（dedupeKey / cooldownMs / ttlMs）
  → 准入门（TTL、冷却合并、每会话 12 次/分钟、暂停、kill switch、agent 缺席）
  → agent.steer（info、attention）/ agent.followup（risk）
  → 会话里多一条 user message
  → agent 读 session.status / trade.open_orders，再决定 trade.place / trade.cancel / session.stop
```

信号脚本的意义：agent 不必每次都被原始行情叫醒后再自己算一遍题。它写一段 Pine
把「数据怎么处理成信号」固化下来，宿主按根执行；**改脚本不用重建策略或 Executor Session**。
`strategy.signal.get` 读回、`strategy.signal.remove` 摘掉。没有安装 Pine 引擎
（`dsh-invest-pine`）时脚本不执行，喂价与其它动作照常。

- 投递文本是**可重建的摘要**，不是原始 payload：
  `[dsh-invest signal] <kind> <instrument> @ <iso> seq <a>..<b>: <digest 前 600 字>`
  （`wakeup.ts:30`）。
- 准入门的判定要断言 `delivery` / `effectiveRoute` / `reason` 三个字段：TTL 过期是
  `dropped/ttl_expired`，冷却窗口内重复是 `dropped/coalesced`，agent 不在是
  `queued/agent_absent`，超过预算是 `dropped/budget_exceeded`（预算 12/分钟、
  TTL 60 秒，`admission.ts:56-57`）。
- **今天的样子**：宿主自己订阅、自己重连，页面关掉也照常收（`market-watch.ts` +
  `feed/live.ts`）。**只有描述过推送的 venue 才建 WebSocket**（现货/测试网/永续、
  Hyperliquid）；Coinbase 与插件源直接走轮询。WebSocket **与行情 HTTP 走同一份代理
  设置**（只支持 `http://` 的 CONNECT 隧道，含 per-provider 的 custom 代理），
  代理不可用时才回退直连并告警；直连也失败则回退轮询。
- **e2e 的触发方式**：仍可以直接 `trigger.observe`（它证明准入门与唤醒），但更接近
  产品的是 `strategy.signal.set` 写一段最小脚本（例如 `plot(close > 0 ? 1 : 0)`），
  等一根新收盘的 bar 让宿主自己叫醒 agent。断言落在 `ack.delivery` 与 Executor Session 日志上。

| | |
|---|---|
| 界面 | Executor Session 日志页签出现 `signal` 与 `admission` 两条记录（`emitSignal` 同时写 events 与 audit）；策略详情的文件卡头是 `[strategy.md] [signal.pine]` 页签，第二个页签显示脚本与「周期 / 取哪条线」 |
| 证据 | `us14-7-wakeup.png` |

## 4. 断言清单

| 断言 | 看哪里 | 为什么不能只看对话 |
|---|---|---|
| 右侧栏被打开且停在「投资策略」 | tab 的 `aria-selected` + `.dsh-invest-strategy-list`（或 `.dsh-invest-trade-root`）可见 | 「打开」没有 aria 属性；侧栏宽度也不是稳定判据 |
| 用户没碰过界面 | 会话历史里只有 R1 那一条指令与 R3 的问答；日志页签里这笔单不是 `manual`（`manual` 只标本页手动提交的 intent） | 这是故事的唯一卖点。DOM 证明不了「没人点过」，只能靠「用户只说了那几句话」+「成交标记不是 manual」两件事合并 |
| agent 建的三样东西真的落盘 | `$DSH_E2E_WORKSPACE/.dsh/invest/accounts.json`、`strategies.json`、`strategies/<slug>/sessions/<slug>/` | 界面可能渲染缓存；文件才是权威 |
| 成交落在 `transaction.csv` 的一行订单里 | `transaction.csv` | 界面只显示 digest |
| 拒绝码 | `trade.history` / `trade.status` 的返回 | agent 可能自己「解释」成成功 |
| 面板没开时发现仍然成功 | `list_actions` 返回 `ok:true` + `result.reminder`（不是 `失败(...)`） | 一次「侧栏打不开」不该被读成「不能交易」 |
| 策略被占时说清下一步 | `失败(strategy-in-use)` 的 message 里有 `ask_user_question` 与 `detach`/`resume` | 光有码，模型仍可能去新建一条策略绕开 |
| 推送的判定 | `ack.delivery/effectiveRoute/reason` + 日志页签 | 「agent 应该被叫醒」是意图，ack 才是事实 |
| 对话措辞 | **不断言** | 模型可能换问法、合并问题、多问一轮；只断言事前状态 → 事后状态 |

**两个必须有的变体**（写在同一文件里，用 `test.describe` 分组，别塞进主用例）：

1. **漏问白名单**：策略 `riskRuleConfig.limits` 不带 `symbolAllowlist` → 第一笔单必须被
   `symbol-not-allowed` 拒；然后 `account.update` 把白名单补上，**同一个账户、同一个
   Executor Session** 再下一单必须成功。这条变体顺带证明「风控是账户属性、不是策略属性」，也顺带
   覆盖了 `account.update`。
2. **human-approval**：策略 `riskRuleId: 'human-approval'` → `trade.place` 停在等人；
   agent 回合里出现 `ask_user_question` 的「批准 / 拒绝」面板，人批准后才成交
   （US-3 已覆盖 UI 队列那一侧，这里只补「agent 自己下、人只批」的那一侧）。
   agent 侧没有 `approval.decide`；取消面板或拒绝都不下单。

## 5. 实现进度（2026-10-21 核对）

| 轮 | 能力 | 状态 | 证据 |
|---|---|---|---|
| R1 | 一句话 → 自己开面板 | ✅ | `list_actions` 无条件走 `broker.ensurePage`（页面壳 `ui.ensure`：展开右侧栏 → 打开/切到 tab → 等 ready）；`auto_open_path` 只用来指定停在哪个 tab（`strategy` = 投资策略 tab）；`skill.ts` §0 就是这条起手式 |
| R2 | 一次读完现状 | ✅ | `account.list` / `strategy.list` / `settings.get` / `source.list` |
| R3 | 一步一步问 | ✅（遵守仍靠模型） | playbook §2 已明确：缺配置用 `ask_user_question`、**一次一条**、只问用户才知道的选择；**审批**走同一套 `ctx.userQuestions` 面板，但由订单门发起（见 R8） |
| R4 | 配数据源 | ✅ | `source.configure` / `settings.get` / `settings.set`（`host/actions/settings.ts`） |
| R5 | 建策略 + 正文 + 挂载 | ✅ | `strategy.create` 收 `document` / `attach` / `riskRuleId` / `sourceIds` / `riskRuleConfig`；`strategy.document.get/set`、`attach/detach` |
| R6 | 建 paper 账户（默认） | ✅ | `account.create` 只需 `label` + `mode`；`balance` / `credentials` 可选；`account.update/remove/test` |
| R7 | 建 Executor Session 并启动 | ✅ | `session.create` **自动挂载策略**（`actions.ts:262` 起）；`session.start`；`riskRuleId` 单选 |
| R8 | paper 下单 | ✅ | `trade.place`；规则配置的 limits 由规则执行；业务拒绝渲染成 `未完成(code)`（`tool.ts:202-208`） |
| R1b | 面板没开起来 → 清单照常 + `reminder` | ✅ | `broker.ensurePage`（冷启动等 `OPEN_NOTICE_MS` 5 s）+ `tool.ts` 的 `autoOpenReminder`；先建议重试、再说手动打开；`reminder` 排在 `actions` 前，避免被 4000 字符截断 |
| R3b | 先问「新建还是接着用」，已有 Executor Session 先报事实再问「新开 or 恢复」 | ✅（遵守仍靠模型） | playbook §2（`skill.ts`）+ §7 的恢复分支 |
| R7b | `strategy-in-use` 给码并带接管指引 | ✅ | `StrategyInUseError`（`runtime.ts`）+ `guideStrategyInUse`（`actions.ts`）；`sessionAlive` 由 `index.ts` 接到 `ctx.sessions` |
| R9 | 数据源 → 叫醒 agent | ✅ | 宿主盯盘：`market-watch.ts` 每 5 秒重建订阅集合；行情走 `feed/live.ts`（WebSocket 优先 → 失败回退 HTTP 轮询 → 后台重连）；每根收盘 bar 跑策略的 `signal.pine`（`signal-script.ts`），状态切换进准入门。`strategy.signal.get/set/remove` 是 agent 写脚本的入口 |
| — | e2e spec | ✅ | [`16-agent-led-trading.spec.ts`](./16-agent-led-trading.spec.ts)：断言「面板开了 + 文件真的落盘」。脚本化模型（`DSH_E2E_SCRIPTED_MODEL=1`）已连跑两次通过（~5s）；真实模型那次被本机凭据拒（AUTH），待在有效凭据上补一遍 |

**还差什么**（按重要性）：

1. **一次有凭据的真实运行**：脚本化模型已经证明「链路通」（agent loop → `invest_action`
   → 订单门 → paper 成交，5 秒跑完）；它证明不了「模型会不会照着 playbook 做」。那条要
   换一台有有效凭据的机器跑 `DSH_E2E_REAL_MODEL=1` —— 本机那次跑到「API key is invalid」
   就停了，是环境凭据问题，不是用例问题。
2. **R3 的遵守程度**：playbook 已写明用 `ask_user_question` 一次一条、只问用户才知道的
   选择；脚本化模型会跳过这一层，所以「模型真的照做吗」只能由真实模型那次运行回答。
3. **R9 的交易所覆盖**：订阅/重连/回退循环已经成立，但 WebSocket 目前只覆盖
   Binance（现货/测试网/永续）与 Hyperliquid。Coinbase 与插件源仍走轮询；要给它们
   推送能力，在 `feed/streams.ts` 加一个描述即可，不必改连接层。
4. ~~`strategy-in-use` 以 `script-error` 到达~~：已改成带码的 `失败(strategy-in-use)`，
   消息里给出「问人 → detach → attach → resume」的指引，并按宿主 `ctx.sessions`
   区分「死会话 / 还开着 / 无法判断」。playbook 里那句「不要抢」也一起改了。

## 6. spec 已落地：它的约定

文件是 [`16-agent-led-trading.spec.ts`](./16-agent-led-trading.spec.ts)。四条约定：

- **一条消息说完需求**：标的白名单、上限、paper、`full-access`、参考价都写在第一条消息里，
  这样模型没有「必须问」的缺口，用例不会因为一句措辞差异变红。
- **提问是被动接的**：等待期间只要出现 `[data-question-key]` 就按问题关键词作答
  （数据源/模式/资金/上限/标的/风控），答完继续等；它不假设模型一定会问，也不要求它别问。
- **断言只看两件事**：`.dsh-invest-page-root[data-page="strategy"]` 证明面板真的开了；
  `accounts.json` / `strategies.json` / `strategies/<slug>/sessions/**` 证明三样东西真的落盘
  （`execution.kind === 'paper'`、`strategy.md` 里有 `BTC/USDT`、intent/fill 成对）。
- **回合失败要先报出来**：模型鉴权/上游错误会在页面留一条 `Failed`，先检测它，
  否则一次 AUTH 会伪装成「agent 没打开面板」，白等两分钟。

**脚本化模型**（[`../scripted-model.mjs`](../scripted-model.mjs)，`scripts/e2e.mjs` 在
`DSH_E2E_SCRIPTED_MODEL=1` 时启动）：本地起一个 Messages SSE 服务，`DEEPSEEK_BASE_URL`
指过去，按**上一条工具结果**决定下一步（`list_actions` → 建账户 → 建策略 → 建 Executor Session →
启动 → 下单）。换掉的是模型那一层，会话、工具、风控、订单门、paper 执行器都是真的；
它不适合验证「模型是否遵守 playbook」，适合证明这条链路与文件形状没有断。

写新故事时沿用同样的顺序：先给足参数让主链路稳定，再把不确定的交互做成「被动接」，
最后把状态落在文件断言上。

## 7. 诚实边界

- **真实模型是非确定的**：问法、轮数、是否一次问完都不保证。断言只落在事后状态与
  文件上，不落在句子与轮数上；R3 的「一条一条问」是验收口径，不是可断言的承诺。
- **干净起点是测试造出来的**：`scripts/e2e.mjs` 默认写一份含 binance/hyperliquid 的
  settings；本故事要主动改空。产品里新用户第一次打开时到底有没有数据源，是另一个问题。
- **paper 的成交价来自 intent 里的 `referencePrice` / `limitPrice`，不是市场价**：
  断言不能拿它与行情比，只能断言「按给定的参考价成交了」。
- **推送有覆盖边界**：只有 `feed/streams.ts` 描述过的 venue 建 WebSocket；没有描述的
  源走 HTTP 轮询（WebSocket 失败时同一订阅也会回退轮询）。WebSocket 与行情 HTTP 走
  同一份代理设置（`http://` CONNECT 隧道）；SOCKS / https 代理仍不支持，填了会回退
  直连并告警。
- **「agent 直连」的准确含义是「没有引擎在后台跑策略」**：`session.start` 不启动任何循环，
  策略逻辑在策略文档里、由 agent 读；这既是本故事的形状，也是它比回测弱的地方 ——
  没有确定性重放，同一份输入重跑结果可以不同。
- **本故事不做 live**：live 的启动与 `full-access` 下单都要人在回合里确认一次
  （`ask_user_question` 面板；没有 live agent/UI 时回退 `ctx.approval`，再没有就
  `approval-unavailable`）。agent 侧没有 `approval.decide`。那条留给「人批一次、
  agent 执行」的后续故事，不要用 paper 的方式混过去。
