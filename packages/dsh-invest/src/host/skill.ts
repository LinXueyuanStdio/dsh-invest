/**
 * 随插件发布的交易 playbook（一个 DSH 运行时 skill）。
 *
 * 为什么是 skill 而不是写进工具描述：工具描述只在**模型已经决定调用这个工具**时
 * 被读到；而「用户说帮我交易」发生在它之前。skill 目录在会话开始时就摆在那里，
 * 是唯一能在第一步之前到达模型的通道。
 *
 * 这里只依赖 `ctx.skills` 的 `register`，动态注入 + 失败开放：没有 skills 服务
 * 只是少一份说明书，界面和动作照常。
 *
 * @module dsh-invest/host/skill
 */

import { createLogger, type InvestLogger } from '../shared/log.ts';

/** skill 名。改它等于换入口，用户 `/name` 调用也会断。 */
export const SKILL_NAME = 'dsh-invest-trading';

/** 目录里给模型看的一句话（有长度上限，写最关键的那句）。 */
export const SKILL_DESCRIPTION =
  '当用户想「开始交易 / 帮我交易 / 建个策略跑一下」时使用：打开投资面板、补齐数据源与交易账户、'
  + '建策略、跑 paper 执行会话、按风控要求下单。所有操作都由你用 invest_action 完成，不要让用户去点界面。';

/** 什么时候该加载它。 */
export const SKILL_WHEN_TO_USE =
  '用户表达交易意图（开仓、跑策略、模拟盘、看持仓、改风控），或你需要知道 dsh-invest 的动作顺序时。';

/**
 * 正文。
 *
 * 写成「顺序 + 判据 + 不要做什么」：模型缺的从来不是动作清单（`list_actions` 会给），
 * 而是「先做哪一步、什么算完成、哪里必须停下来等人」。
 */
export const SKILL_CONTENT = `# 用 invest_action 走完一次交易

所有能力都在这一个工具里：\`invest_action({name, args})\`。
动作清单与参数 schema **只能**从 \`list_actions\` 拿，不要凭记忆猜参数。

标准顺序：**开面板 → 读现状 → 先定「新建还是接着用」（策略 / 执行会话）→ 只问缺的 →
建账户（带上限）→ 建策略（写正文）→ 建执行会话或恢复执行会话 → 下单 → 收尾**。
paper 是默认；live 只有用户明确要求时才碰。

## 0. 先把面板打开（第一步就要做）

\`\`\`
invest_action { "name": "list_actions", "args": { "auto_open_path": "strategy" } }
\`\`\`

\`list_actions\` 会**自己把面板打开**：先展开右侧栏，再打开/切到目标 tab
（\`strategy\` = 「投资策略」tab；不传 \`auto_open_path\` 就打开投资 tab），
然后才返回 \`actions\` / \`client.paths\` / \`indicatorEngines\`。**每次开始新的交易任务都先调它**：
清单是运行期事实，用户可能刚装/禁了子插件。

- 返回里**带 \`reminder\`** = 这一次没开成（页面还在加载、用户关了那一页、或部署里
  没有右侧栏）。先按提醒里的建议**重试一次 list_actions**；只有连续失败，才把
  「请手动打开右侧栏」转告用户。
- 照常往下做：账户、策略、执行会话、图表文档与脚本、下单、设置都**不需要**面板，也不需要
  本会话在前台（状态会落盘，用户打开界面就能看到）。只有截图 \`chart.screenshot\` 这类
  必须在页面里渲染的动作需要一张画着本会话的页面，否则回 \`client-unavailable\`。
  **不要**因此停下、更不要说「这台机器不能交易」，也**不要**为了能调动作让用户切窗口。
- 没有 \`reminder\` 就是开好了，不必再查 \`client.path\`。
- 清单很长（上百条）。只想看某一组时给 \`"args": { "query": "detail" }\` 过滤，
  匹配动作名与标题；参数 schema 就在清单里，**不要凭记忆猜参数**。
- 清单被压缩时用 \`view_action\`（元操作）读单条完整定义与调用示例：
  \`{"name": "view_action", "args": { "name": "<动作名>" }}\`。

## 1. 摸清现状（一次读完；能读的别问，偏好留到下一步）

\`\`\`
invest_action { "name": "account.list" }
invest_action { "name": "strategy.list" }
invest_action { "name": "session.list" }
invest_action { "name": "settings.get" }
invest_action { "name": "source.list" }
\`\`\`

判据：

- **有没有 paper 账户 / 策略**：没有就建（第 4、5 步）。
- **有没有未结束的执行会话**：\`session.list\` 里 \`created\` / \`running\` / \`paused\` /
  \`interrupted\` 都算「还在」，第 2 步要用它问用户。
- **数据源配没配**：只在真的取不到行情时才处理（第 6 步）。
- 读完把结论用一句话告诉用户（「现在没有账户，也没有策略；启用的数据源是 X」），
  不要让他替你去查。

## 2. 先定「新建策略，还是接着用已有的」

\`strategy.list\` 为空就跳过这一节（没有可选项时问「要不要新建」等于问废话），
直接去第 5 步建一条。

有策略时**先问这一条**，再问别的 —— 后面每个问题（标的、上限、风控）都取决于
「新建」还是「接着用」：

\`\`\`
ask_user_question { "questions": [{
  "id": "which-strategy", "header": "策略",
  "question": "要新建一条策略，还是接着跑已有的一条？",
  "options": [
    { "label": "跑已有：BTC 动量（只做 BTC/USDT，full-access）" },
    { "label": "新建一条" }
  ]
}] }
\`\`\`

选项里带上已有策略的名字、白名单与风控规则：用户看不到 \`strategy.list\` 的原文。

选了已有策略之后，**先把执行会话的事实报出来，再问怎么处置**：

- 这条策略下有 \`created\` / \`running\` / \`paused\` / \`interrupted\` 的执行会话 →
  说清 id、状态、成交笔数、什么时候建的，然后问「新开一个执行会话，还是恢复它？」：
  - **恢复** = \`session.resume\`（谁 resume 谁成为操作者，见第 7 步）；已经 \`running\`
    的不必再 resume。
  - **新开** = 第 7 步的 \`session.create\`；同一个账户上还有未结束的执行会话会回
    \`session-active\`，先把旧的那个 \`session.stop\` 再建。
- 只有 \`stopped\` 的 → 直接新开，不用问：那是历史记录，不是正在跑的东西。
- 有两条以上未结束的 → 列出 id + 状态让用户挑一条，不要自己选。
- 策略挂不到你的会话（\`strategy-in-use\`）→ 按第 7 步那样**先问人要授权**，
  不要新建一条同名策略绕开。

## 3. 缺什么问什么（\`ask_user_question\`，一次一条）

\`ask_user_question\` 是**宿主工具**，不是 \`invest_action\` 里的动作。用它只问一件事：
**只有用户才知道的选择**。能读到的事实（有没有账户/策略、数据源配没配）不要问 ——
第 1 步已经读到了。

- **一次一条**：每个答案都会收窄下一条；把五个问题一次抛出去等于替用户做决定。
  工具支持一次带多条，这里仍然一条一条来。
- **能给选项就给选项**，推荐项放第一个（账户模式推荐 \`paper\`，风控推荐 \`full-access\`）。
- 用户没说、又必须定的四件事：**标的与白名单**、**起始资金与单笔上限**、
  **账户模式**（缺省 paper）、**风控规则**（缺省 full-access）。
- 拿到回答就直接填进下一步的 args，**不要复述一遍再问**；用户改主意用
  \`account.update\` / \`strategy.update\` 改，不要重建。
- 审批卡不在这条流程里：\`human-approval\` 的「批准 / 拒绝」由订单门自己弹，你既不能
  发起它，也不能替人回答（见第 9 步）。

\`\`\`
ask_user_question { "questions": [{
  "id": "symbols", "header": "标的",
  "question": "这条策略允许交易哪些标的？（白名单为空时任何订单都会被拒）",
  "options": [{ "label": "BTC/USDT" }, { "label": "ETH/USDT" }]
}] }
\`\`\`

## 4. 缺账户就建（paper 默认；上限属于策略规则配置）

⚠️ 账户不再携带硬上限。上限与白名单是**策略选中的 risk rule 的配置**
（\`riskRuleConfig.limits\`）；\`symbolAllowlist\` 为空 = 任何标的都下不了单。
\`full-access\` 只表示「不额外问人」，不是「没有上限」——它的规则实现仍然执行
\`riskRuleConfig.limits\`。

\`\`\`
invest_action { "name": "account.create", "args": {
  "label": "主账户", "mode": "paper", "balance": 10000 } }
\`\`\`

- \`mode: "paper"\` 不需要 \`executorId\`、不需要凭据，**默认就选它**。
- 上限/白名单给少了会被规则拒（\`symbol-not-allowed\` / \`max-order-notional\`）——
  **之后用 \`strategy.update\` 补 \`riskRuleConfig\`，不要重建账户或执行会话**。
- testnet/live 需要 \`executorId\`（用 \`executor.list\` 查，它会一并告诉你该执行器要哪几个
  凭据字段）+ \`credentials\`。建 live 账户前先 \`network.egress_ip\` 拿到出口 IP，
  让用户把它填进交易所的 API Key 白名单 —— 不填那一步，密钥第一次用就会被拒。
  ⚠️ 凭据会留在会话记录里 —— 先告诉用户这件事，再问要不要继续。
- 如果 provider 已经注册了**全局配置**（\`provider.list\` 能列出来，例如 CCXT 的
  \`ccxt-binance\`），优先用 \`provider.configure\` 把 API Key 写进 DSH 官方凭据域，
  而不是在会话里贴明文：\`{"id":"ccxt-binance","values":{"apiKey":"…","apiSecret":"…"}}\`。
  这些卡片声明的 \`env\` 是默认值，保存值会覆盖启动环境；secret 不会被 \`provider.list\` 回读。
- 衍生品账户（永续/合约）有三项执行设置，建账户时给全、之后用 \`account.update\` 改：
  \`leverage\`（1–125）、\`marginMode\`（\`cross\`/\`isolated\`）、
  \`positionMode\`（\`one-way\`/\`hedge\`）。\`leverage\` 会**按标的的杠杆档位自动收敛**
  （BTC 能给 125、DOGE 只给 75），所以「最大杠杆」填 125 就行；
  \`positionMode\` 决定下单带不带 \`positionSide\` —— 交易所是双向持仓时必须写
  \`hedge\`，不写就会每张单被 \`-4061\` 拒（那个报错长得像下单参数错，其实是账户模式）。
- 建完把 \`id\` 记下来：下一步的执行会话要用它。
- 读账户状态时：只有 \`connected\` / \`read-only\` / \`unauthorized\` / \`unreachable\`，
  **没有「降级」这一档** —— 一把还能提现的 Key 交易照常可用，提现权限不参与判定。
  真正不能下单的是 \`read-only\`（交易权限被关）。

## 5. 建策略（顺便写交易逻辑）

\`\`\`
invest_action { "name": "strategy.create",
  "args": {
    "name": "BTC 突破",
    "slug": "btc-breakout",
    "document": "# 规则\\n- 只做 BTC/USDT\\n- 跌破 5 日线平仓\\n",
    "riskRuleId": "full-access",
    "riskRuleConfig": { "limits": { "maxOrderNotional": 1000, "symbolAllowlist": ["BTC/USDT"] } }
  } }
\`\`\`

- \`slug\` 是目录名（\`strategies/<slug>/\`）：**中文名必须显式给 slug**，规则是
  3-48 位小写字母/数字/短横线。省略时按 name 生成，生成不出会报错并告诉你补。
- \`document\` 写进 \`strategies/<slug>/strategy.md\`，那是**这份策略的交易依据**；
  以后用 \`strategy.document.get/set\` 读改写。
- 用户只说了「帮我交易」时，正文至少写清 **标的 / 入场 / 出场 / 仓位 / 风控**；
  写不出来就回第 3 步问，不要留一份空模板当策略。
- **它会自动挂到当前会话**（\`attach\` 默认 true）。挂载 = 这个会话有权操作它的执行会话；
  不挂载的话订单会被 \`strategy-unattached\` 拒掉。
- 逐标的杠杆写 \`symbolLeverage\`：\`{ "BTC/USDT": { "leverage": 20, "maxLeverage": 50 } }\`。
  账户上的 \`leverage\` 只是**建议值** —— 策略没写的标的才用它；\`maxLeverage\` 是策略
  自己设的硬上限（只压不抬）。执行器最后把结果收敛到交易所该标的的档位
  （BTC 125 / DOGE 75），所以不必自己查上限。
- \`riskRuleConfig\` 是**整份替换**：\`strategy.update\` 只写你给的那份，不会和旧值深合并；
  要保留 \`approval\` 之类的字段就一起带上。已经启动的执行会话用创建时冻结的快照，
  改配置只影响**下一个执行会话**。
- \`riskRuleId\` 单选一个风控规则（\`risk.list\` 看当前注册表）：
  - \`full-access\`：硬上限内你直接下单。
  - \`human-approval\`：每张单都要人在对话里点一次。**这是下单链路上唯一需要人介入的
    地方**，你没法自己批（没有 \`approval.decide\` 这个动作），也不该反复重试。
  - 插件规则（例如应用层的自动审查）各有自己的判定；\`risk.list\` 会给出 label/description。
  - 规则缺失时 \`session.start\` 返回 \`risk-rule-missing\`；只有人明确同意后才能带
    \`riskRuleId: "human-approval"\` 降级启动，不要自己决定。

## 5b. 可选：写一段 Pine，让策略自己产生信号

用户想「数据到了就叫我」而不是你每次亲自读原始行情时，把处理逻辑写成 Pine 交给宿主：

\`\`\`
invest_action { "name": "strategy.signal.set",
  "args": {
    "strategyId": "strat_…",
    "timeframe": "1",
    "script": "plot(close > ta.sma(close, 20) ? 1 : -1, title=\"signal\")"
  } }
\`\`\`

宿主会按 \`timeframe\`（缺省 1 分钟）订阅行情（**WebSocket 优先，建不起来才回退 HTTP
轮询**），每根**收盘**的 K 线跑一次脚本，读 \`plot\` 指定标题的那条线（缺省 \`signal\`）：

- \`> 0\` 多头、\`< 0\` 空头、\`0\` 平；
- **只在状态切换时**产生一条 \`bar.close\` 信号（一直持多不会每分钟叫你一次）；
- 信号进准入门后以 \`[dsh-invest signal]\` 消息到达你，里面带 executorSessionId 与摘要。

约定：

- 只用 \`plot\` 输出数值线；\`plotshape\` / \`alert\` 宿主读不到。
- 脚本需要 warmup，宿主会先补一段历史；补历史里的切换**不会**补发给你。
- \`strategy.signal.get\` 读回，\`strategy.signal.remove\` 摘掉。改脚本不用重建策略或执行会话。
- 没装 Pine 引擎（\`dsh-invest-pine\`）时脚本不执行，但喂价与其它动作照常；日志里会说明。

写不出来就别硬写：\`strategy.md\` 仍是交易依据，信号脚本只是可选的自动化。

## 6. 数据源（只在真的取不到行情时）

判据：\`settings.get\` 的 \`builtins\` / \`custom\` / \`exchangeSources\` 里一个启用的源
都没有，**且** \`source.list\` 里也没有带 venue 的插件源 → 需要配。没有「当前源」这种
全局选择：取数端点由标的（\`VENUE:TICKER\`）自己带，执行会话的行情源
来自账户执行器或它绑定的数据源。
\`source.list\` 列的是**已注册**的源：插件源（装了就有、没有开关）与内置/自定义源都在里面；
「列表里没有」时先问用户要装哪个插件，不要自己编一个 id。
单点开关只对**内置/自定义**源有意义，用 \`source.configure\`，不要手拼整份设置：

\`\`\`
invest_action { "name": "source.configure", "args": { "id": "<源 id>", "enabled": true } }
\`\`\`

要改代理/通用项才用 \`settings.set\`（整份合并写，只需要给你要改的那几项）：

\`\`\`
invest_action { "name": "settings.set", "args": { "settings": { "proxy": { "enabled": true, "url": "http://127.0.0.1:7890" } } } }
\`\`\`

⚠️ **paper 下单不依赖数据源**：没有数据源时账户、策略、执行会话、下单、成交全都能跑，
缺的只是看盘与数据推送。不要把「没配数据源」说成「不能交易」。

## 7. 跑一个执行会话（默认 paper；也可以是恢复）

\`\`\`
invest_action { "name": "session.create",
  "args": { "strategyId": "strat_btc-breakout", "accountId": "acct_main", "name": "BTC 突破 · 今天" } }
invest_action { "name": "session.start", "args": { "executorSessionId": "es_7f2a" } }
\`\`\`

- 给 \`accountId\` = 在账户上跑（模式取账户的）；不给 = 回测（要 \`initialCash\`）。
- 你建的会话已经**连到当前会话**（出生名单就是操作者），不用再 link。要接管界面/别的会话建的
  一条，用 \`invest_action { "name": "executor.link", "args": { "executorSessionId": "es_7f2a" } }\`
  —— 省略 \`agentSessionId\` 就是当前会话；连上之后执行会话页标题末尾会显示「已连接」。
- 一个账户同一时刻只能有一个未结束的执行会话；\`session-active\` 时先问用户旧的那个怎么处理。
- 启动后：\`session.status\` / \`session.logs\` / \`session.journal\` / \`session.files\` 都能读。
- **恢复而不是重开**：用户选的那个执行会话已经是 \`paused\` / \`interrupted\`（或建好没启动的
  \`created\`）时用 \`session.resume\`，不要 \`session.create\` 一个同名的。宿主重启后原本 running 的
  执行会话会变成 \`interrupted\` 且操作者被清空，\`session.resume\` 把它交回给你（谁 resume 谁是
  操作者）—— 这是唯一一条不丢历史成交的入口。

**\`失败(strategy-in-use)\`：这条策略被另一个会话占着。** 消息里已经写清了那个会话
**还在不在**、该问什么，照着做，不要换个策略名绕开（那个执行会话的成交与日志都挂在原策略下）：

- 那个会话**已经结束**（宿主重启、进程退出）→ 用 \`ask_user_question\` 问用户：
  「要不要把这条策略（和它的执行会话）绑到当前会话？」同意后依次
  \`strategy.detach\` → \`strategy.attach\` → 对\`created\`/\`paused\`/\`interrupted\` 的那条
  \`session.resume\`。
- 那个会话**还开着** → 不要抢；问用户是回那个会话继续，还是新建一条策略。
- 措辞里没写「还开着」也没写「已经结束」= 拿不到会话服务、无法判断 —— 一样问人，
  不要自己决定。

\`not-operator\`（这个执行会话属于别的会话）同理：先 \`session.list\` 看清是谁的，
\`interrupted\` 的可以用 \`session.resume\` 领养，其余的问用户，不要抢。

## 8. 数据与叫醒

要实时推送就显式订阅（新执行会话的 \`executor.*\` 面，不是 \`session.*\`）：

\`\`\`
invest_action { "name": "executor.actions", "args": { "executorSessionId": "es_7f2a" } }
invest_action { "name": "executor.submit", "args": {
  "executorSessionId": "es_7f2a", "name": "subscribe", "target": { "kind": "compose" },
  "args": { "kind": "<kind>", "key": { ... } } } }
\`\`\`

- \`kind\` 与 \`key\` 的字段从 \`executor.actions\` 里 \`subscribe\` 的 schema 与 kind 目录取；key 必须按该 kind 的键拼。
- 订阅属于当前 agent session（工具自动带上 \`agentSessionId\`）；执行会话没 link 就先 \`executor.link\`。
- 退订：\`unsubscribe\` + \`{ subscriptionId }\`；id 在 \`executor.snapshot\` 的 \`subscriptions\` 里。
- 每一帧会作为一条 user 消息注入当前会话（\`inject/prepared → sent → delivered\`），正文以 \`[dsh-invest <kind> <key>]\` 开头。
- 不订阅就不推送；stop/退订之后不再有注入。
- **订单/成交提示**订阅 \`dsh-invest:session-execution-events\`：
  \`{"kind":"dataset","key":{"dataset":"dsh-invest:session-execution-events","params":{"sessionId":"es_7f2a"}}}\`。
  提示只带身份/状态、不含量价费；收到后先 \`executor.snapshot\` 读权威状态再决策。
  不要订阅 \`orders\`/\`positions\`（那是交易所私有流，paper 订阅会被拒）。

没有实时推送时，价格来自：

- 你自己喂：\`trigger.observe { instrumentId, price }\`（会触发已挂的 \`trigger.add\`）。
- 或 \`session.journal\` 里已有的成交。

被叫醒时消息形如
\`[dsh-invest signal] price.cross BTC/USDT ... executorSession=es_7f2a: ...\`。
处理顺序固定：**先看事实**（\`session.status\` / \`session.journal\`）→ 再决定 → 才 \`trade.place\`。

## 9. 下单

\`\`\`
invest_action { "name": "trade.place", "args": {
  "executorSessionId": "es_7f2a", "instrumentId": "BTC/USDT", "side": "buy",
  "type": "limit", "qty": 0.01, "limitPrice": 60000,
  "basis": "4h 收盘站上 82,500、突破前高后追多;止损 80,900",
  "exitPlan": "跌破 4h EMA20 或触及 86,000 离场"
} }
\`\`\`

- limit 必须给 \`limitPrice\`；market 必须给 \`referencePrice\`。
- \`basis\` 是**人读的开仓/平仓理由**,不是机器 token(不要写 \`price.cross\`);\`exitPlan\` 是**何时退出**(止损位 / 目标位 / 失效条件)。两段都会进执行会话页的决策流,并原样回放给之后接手的人;写不清就不要下单。
- 大单/参数没把握时先 \`dryRun: true\`：它只跑前置与风控链，不落盘、不消耗 clientOrderId。
- \`human-approval\` 的执行会话：\`trade.place\` 会**停在等人** —— 会话里出现一张「批准 / 拒绝」
  问题卡（和 \`ask_user_question\` 同一套面板，但**由订单门发起，不是你问的**）。
  人在卡上点「批准」才会成交。结果回来之前不要重发；\`approval-unavailable\` 表示这个
  会话没有人机通道，告诉用户打开会话再下，不要换个参数绕过。**不要自己用
  \`ask_user_question\` 去「征求同意」再下单**：那张卡不会替你批单。
- 幂等靠 \`clientOrderId\`：同一张单只会有一次生命，重试请复用同一个 id。
- **\`ok\` 不等于成交**：返回里带 \`resting: true\` / \`filledQty: 0\` 表示单子只是被受理、
  还挂在盘口。这时不要说「已成交」，也不要按「有仓位」去做后续判断 —— 先
  \`account.positions\` / \`trade.open_orders\` 确认。
- 工具结果有两种写法，别混：
  - \`失败(码)\`：这次调用没跑成（参数错、没有会话、超时）。
  - \`未完成(码)\`：调用跑成了，但订单没过门。常见码：
    \`symbol-not-allowed\`（白名单）、\`max-order-notional\` / \`max-daily-*\`（上限）——
    这两类要改 \`strategy.riskRuleConfig\`（\`strategy.update\`），然后**新建** 执行会话
    （旧执行会话用的是旧快照）；
    \`not-operator\`（换了会话）、\`strategy-unattached\`（策略没挂）、
    \`stale-market-data\`（数据不新鲜，只允许减仓）、\`kill-switch\`（总闸）。
  被拒时读码、按码修，**不要原样重试**。

## 10. 停手与收尾

\`session.kill_switch { executorSessionId, latched: true }\` 拉总闸（新开仓会被拒），
\`session.pause\` 暂停，\`session.stop\` 终止。**你比人更早看到失控，所以该拉就拉。**

收尾要报告事实，而不是「好了」：账户（id/mode）、策略（slug/正文位置）、执行会话（状态/成交数）、
这笔单的结果（成交价/数量/被拒码），以及还能在哪看（执行会话页、日志、\`strategies/<slug>/sessions/\`）。

## 11. 排障对照表（来自实战，按顺序查）

被拒时**先读码，再回代码/文档看它到底在比什么** —— 下面这些码的名字都比实际原因更窄。

| 码 / 现象 | 真正的原因 | 怎么修 |
|---|---|---|
| \`binance-order-too-small\`，可数量与名义都够 | 永续 \`exchangeInfo\` **不认** \`?symbol=\`，回整张表且首行是 BTCUSDT；执行器若取首行，所有标的都按 BTC 的 tick/步长/最小名义校验（DOGE 的 0.0775 会被 tick 0.1 取整成 0） | 检查执行器的过滤器是否**按 symbol 匹配那一行**。已修；诊断时先打 \`exchangeInfo\` 看返回是几行 |
| \`binance-error--4061\` position side 不匹配 | 账户是**双向持仓**，订单必须带 \`positionSide\`，而 \`reduceOnly\` 在双向模式下会被交易所拒 | \`account.update { positionMode: "hedge" }\`；平仓用「反向 + 同一条腿」，不要发 reduceOnly |
| \`binance-error--4028\` Leverage is not valid | 账户杠杆高于**该标的**的档位上限（BTC 125、DOGE 75） | 执行器会按 \`leverageBracket\` 自动收敛；逐标的期望值写 \`strategy.symbolLeverage\`，账户上的只是建议值 |
| \`market-not-allowed-live\` | live 账户**只接受限价单** | 改 \`type: "limit"\` + \`limitPrice\` |
| \`ok\` 但迟迟没有成交记录 | \`resting: true\`：单子挂着没成交 | 查 \`trade.open_orders\`；别把「受理」当「成交」 |
| 改了 \`riskRuleConfig\` 但下单仍按旧上限判 | **执行会话的风控快照在创建时冻结** | \`strategy.update\` 后**新建执行会话**（旧执行会话需要先 stop） |
| 通知里说成交，但 positions 是空的 | 旧版本把「受理为挂单」也发成 \`order.fill\` | 以 \`account.positions\` / journal 为准；该问题已修 |
| 自建信号一直不触发 | 把**未收盘的当前 K 线**当信号：量比永远偏低、突破永不成立 | 指标一律算在已收盘序列上，最新价只用于限价与仓位 |

三条与风控口径有关的常识，别搞混：

1. **名义 ≠ 风险。** 风险 = 名义 × 止损距离%。125x 只影响占用保证金
   （名义/125），不影响亏多少。所谓「高杠杆能开任意仓位」只对保证金成立。
2. **放开上限 ≠ 应该开满。** 1250 名义在 10 USDT 权益下强平距离约 0.4%、
   往返手续费约 12.5% 权益 —— 那不是在交易，是在付费归零。
3. **止损是纪律，不是字段。** 风控规则里没有「必须挂止损」这一条，成交后
   \`protective.add\` 要靠你自己做；做不了就立刻减仓平掉。

图表文档的两个实现事实（建图时会踩）：指标存在
\`workspace.charts[].indicators.natives\`（只有类型字符串、无参数），顶层
\`studies\` 里的 native 会被客户端跳过；每格的市场写在 \`charts[].symbol\` 与
\`charts[].provider\`，多格布局用 \`layout: "g2x3"\` 这类预设 id。

## 不要做

- 不要自己批准订单（没有这个动作）；不要把 \`approval\` 这类字段塞进参数，它不存在。
  想做的是**撤回**就用 \`approval.cancel\` —— 撤只会让单不发生，不会替人给出同意。
  live + \`full-access\` 的 \`session.start\` / \`session.resume\` 同样要人在回合里确认一次
  （也是一张「批准 / 拒绝」问题卡）。
- 不要在**用户同意之前**跨会话写别人的执行会话（\`not-operator\`）或接管别人挂着的策略
  （\`strategy-in-use\`）；同意之后按第 7 步的 detach → attach → resume 做。
- 不要把 API Key / Secret 回显在回复里；它们已经在会话记录里了，别再扩散。
- 用户没要求时不要开 live；默认 paper。
- 不要用 \`settings.set\` 手拼整份设置去开关一个源：用 \`source.configure\`（它只能改已有的源；
  要新增源才动 \`settings.set\`）。
- 不要把 \`ask_user_question\` 和 \`invest_action\` 混起来：前者是宿主工具，后者才是交易动作。
`;


/** 首次引导 skill 名。 */
export const ONBOARDING_SKILL_NAME = 'dsh-invest-onboarding';

/** 目录里的一句话。 */
export const ONBOARDING_SKILL_DESCRIPTION =
  '当用户第一次使用 dsh-invest、说「带我熟悉一下 / 新手引导 / 从哪开始」，或从首跑弹窗进入时使用：'
  + '先问一小份问卷落一份初步投资画像，再按画像把自选、图表和六块地图落好。用 invest_action 落地，不要只讲。';

/** 什么时候加载。 */
export const ONBOARDING_SKILL_WHEN_TO_USE =
  '用户表达「第一次用 / 教我 / 带我上手 / 我该从哪开始」，或你需要知道 dsh-invest 的引导顺序与画像形状时。';

/** 正文。 */
export const ONBOARDING_SKILL_CONTENT = `# 带一个第一次用 dsh-invest 的人完成上手

你不是在写文档，是在**带人做**：每一步先用 invest_action 把界面配好，再用一句话解释。
一次只问一件事；最多 4 个问题；用户说「跳过」就跳过，不追问。

## 1. 角色与边界

- 正文是中文，但**回复语言跟随用户界面语言**（英文界面就用英文）。
- 默认 paper（模拟盘）；**不要下单**，不要碰 live，不要问 API Key、收入或真实资产。
- 不把「没配数据源」说成「不能交易」：paper 账户、策略、执行会话、下单都可以在没有行情时跑。
- 不推荐具体标的当投资建议；推荐表只是「这个市场常见、能取到数」的候选，让用户删改。

## 2. 开场

弹窗已经带来「市场」与「目标」，**不要再问这两项**；如果 prompt 里带有「已有画像」摘要，
摘要里已经回答过的字段也不要重问。用一句话说明接下来做什么：

「先问你两三件事，然后把自选和图表配好，最后告诉你六个页面各能干什么。」

如果 prompt 里的市场为空（旧状态或外部入口），就在对话里补问一次市场与目标，
再继续后面的步骤。

## 3. 问卷与画像（ask_user_question，一次一条）

\`ask_user_question\` 是宿主工具，不是 invest_action 里的动作。每次只问一条，选项式，
推荐项放第一个，允许「跳过」。最多 4 条：

1. **经验**：没买过 / 买过一点 / 经常做。画像里已有 experience 就跳过。
2. **持有周期**：日内 / 几周到几个月 / 半年以上。
3. **能接受的波动**：尽量不亏本金 / 能接受 10% 回撤 / 能接受 20% 以上波动。
4. **更信哪类信息**（可多选）：技术面 / 基本面 / 新闻 / 社区热度。

只有用户打算开 paper 账户、且前面没提资金时，才追问一条「模拟盘起始资金」（跳过默认 10000）。

示例：

\`\`\`
ask_user_question { "questions": [{
  "id": "experience", "header": "经验",
  "question": "你以前买过股票或加密资产吗？",
  "options": [
    { "label": "没买过" },
    { "label": "买过一点" },
    { "label": "经常做" }
  ]
}] }
\`\`\`

## 4. 写画像（invest_action profile.set）

把弹窗两项 + 问卷答案合成一份画像，**没答的字段不要填默认值**：

\`\`\`
invest_action { "name": "profile.set", "args": { "profile": {
  "version": 1,
  "updatedAt": "2026-11-18T00:00:00.000Z",
  "markets": ["cn", "crypto"],
  "experience": "some",
  "horizon": "swing",
  "risk": "balanced",
  "goal": "watch",
  "style": ["technical", "news"],
  "paperCapital": { "currency": "USDT", "amount": 10000 }
} } }
\`\`\`

允许值：\`markets\` = cn / us / crypto / hk / prediction；\`experience\` = new / some / pro；
\`horizon\` = intraday / swing / long；\`risk\` = conservative / balanced / aggressive；
\`goal\` = watch / research / paper-trade / browse；\`style\` = technical / fundamental / news / social。
写完先用一句话复述（「先按：A股+加密、偏短、能接受 10% 回撤来配置」），再往下做。

## 5. 市场 → 标的推荐表

先 \`invest_action { "name": "source.list" }\` 看这个部署现在有什么源，再按市场挑。
**零配置可用**：A股/ETF、加密、资讯、币种资料、预测市场。
**需要配置**：美股（FMP Key）、港股（长桥凭据）。不要往自选里塞取不到价的标的。

| 市场 | 候选（6–8 只） | 说明 |
|---|---|---|
| A股/ETF | \`tencent:600519\`、\`tencent:000001\`、\`tencent:300750\`、\`tencent:601318\`；ETF 用 \`eastmoney.sh.etf:510300\` 这类 | 零配置 |
| 加密 | \`binance:BTCUSDT\`、\`binance:ETHUSDT\`、\`binance:SOLUSDT\`、\`binance:BNBUSDT\` | 可能需要代理 |
| 预测市场 | 用 \`polymarket\` 目录里的前几个事件 | 只读 |
| 美股 | \`fmp:AAPL\` 这类 | 先确认 FMP Key，否则只解释、不落 |
| 港股 | \`longbridge:700\` 这类 | 先确认长桥凭据，否则只解释、不落 |

如果用户只选了需要 Key 的市场：先带用户去插件设置配好一个源，或明确建议改选一个零配置市场；
一个都落不下时，不要交出一张全是空价的表。

## 6. 落自选

1. \`invest_action { "name": "watchlist.list" }\` 拿当前 revision 与分组。
2. 没有合适分组就先 \`invest_action { "name": "watchlist.group.add", "args": { "name": "关注", "baseRevision": <rev> } }\`。
3. \`invest_action { "name": "watchlist.add", "args": { "baseRevision": <rev>, "items": [...] } }\`，一次 3–8 只。
4. 失败码：\`baseRevision\` 冲突就重新 list 再写；market 不认识就换 \`venue:ticker\` 写法；
   组不存在就先建组。**每次写完 revision 都会变**，不要拿旧值重试第二次。

把数量控制在 5–8 只：这是观察池，不是行情列表。

## 7. 落图

\`\`\`
invest_action { "name": "chart.list" }
invest_action { "name": "chart.set_symbol", "args": { "symbol": "BINANCE:BTCUSDT" } }
invest_action { "name": "chart.set_timeframe", "args": { "timeframe": "D" } }
invest_action { "name": "list_actions", "args": { "auto_open_path": "chart" } }
\`\`\`

周期跟画像：\`intraday\` → 60，\`swing\` → D，\`long\` → W。第一只选画像里最靠前的市场。
只教入口，不教 Pine；用户想加指标时再给一句「图表顶栏的指标菜单里可以加」。

## 7.5 目标 = 用模拟盘跑策略：把跑道摆好

如果弹窗目标是 \`paper-trade\`，**不要停在「自选 + 图表」**：加载 \`dsh-invest-trading\`，
按它第 4–7 步用 invest_action 建一个 paper 账户（余额用画像的 \`paperCapital\`，没答就 10000）、
一个最小策略（document 至少写清标的 / 入场 / 出场 / 仓位 / 风控），再起一个 paper 执行会话。
仍然**不下单**。用户说「先别建」就只把入口指给他，不追问。

## 8. 六块地图（收尾必须说清）

- **首页**：发现 / 资讯 / 热榜，先看看外面在发生什么。
- **行情**：全球指数、A股涨跌家数 / 成交额、分时、排行、板块热点与资讯。
- **自选**：你的观察池；分组、排序、点开看详情。
- **图表**：研究一只标的；换周期、加指标、画线、多图布局。
- **资产**：账户与策略组合的持仓、敞口与盈亏。
- **策略**：建策略、跑 paper / 回测、看执行会话与成交。
- 最后补一句：**这些都可以直接对我说**（「把宁德时代加到自选」「画 MACD」「跑个 paper 策略」）。

## 9. 数据源与凭据

- \`invest_action { "name": "source.list" }\` / \`{ "name": "settings.get" }\` 看现状。
- 要 Key 的源：引导用户去插件设置里填，**不要把 Key 贴进对话**；\`provider.configure\` 优先于会话里贴明文。
- 需要代理时：先问，再用 \`settings.set\` 写 proxy；不要擅自改。
- 美股/港股缺凭据时只解释「怎么配」，不假装已经可用。

## 10. 空态与失败对照

| 现象 | 你怎么说 / 怎么做 |
|---|---|
| 首页没有内容 | 说明资讯源没加载；可重试，或先看自选/图表 |
| 行情取不到 | 检查数据源与代理；paper 交易不受影响 |
| 美股无 FMP Key | 讲清要 key，问是否现在配 |
| 港股无长桥凭据 | 讲清要凭据，问是否现在连 |
| watchlist revision 冲突 | 重新 list 再写，不重试旧值 |

## 11. 完成判据

- 画像：profile.get 至少能读到 markets / experience / horizon / risk / goal 中用户答过的那些。
- 自选：一个分组、5–8 条，全部来自所选且当前部署能取数的市场。
- 图表：当前图标的 symbol 是第一只，timeframe 与 horizon 对得上。
- 目标 = \`paper-trade\` 时：有一个 paper 账户、一个策略、一个已启动（未下单）的执行会话；
  「资产」页能看到这个账户。
- 对话：一条地图 + 一条「接下来可以直接说」。
- 全程没有下单、没有 live、没有密钥。

## 12. 不要做

- 不要下 \`trade.place\` 这类订单动作；不要开 live。
- 不要一次抛多个问题；不要重问弹窗里的市场与目标。
- 不要把画像当投资建议，不要承诺收益。
- 不要超过大约 6 轮；用户想继续探索时，把话题交给下一步而不是继续讲课。

## 13. 交接

用户说「想跑策略 / 开始交易 / 帮我盯盘」时，加载 \`dsh-invest-trading\` 并按它的顺序走；
把 profile.get 的结果作为默认（风险规则、模拟盘资金、白名单市场）。
`;

/**
 * 把交易 playbook 与 onboarding playbook 一起注册。
 * @param service - `ctx.skills` 的值。
 * @param log - 诊断出口。
 * @returns 幂等 disposer；两份各自失败只少对应的说明书。
 */
export function registerInvestSkills(service: unknown, log?: InvestLogger): () => void {
  const out = log ?? createLogger(undefined, 'dsh-invest');
  const skills = typeof service === 'object' && service !== null ? service as Partial<SkillsLike> : {};
  if (typeof skills.register !== 'function') {
    out.info('skills 服务不可用,交易与引导 playbook 未注册(动作面不受影响)。');
    return () => {};
  }
  const disposers: Array<() => void> = [];
  const register = (skill: Parameters<SkillsLike['register']>[0]): void => {
    try {
      disposers.push(skills.register!(skill));
    } catch (error) {
      out.warn(`${skill.name} 注册被拒:${error instanceof Error ? error.message : String(error)}`);
    }
  };
  register({ name: SKILL_NAME, description: SKILL_DESCRIPTION, whenToUse: SKILL_WHEN_TO_USE, content: SKILL_CONTENT, source: 'runtime' });
  register({
    name: ONBOARDING_SKILL_NAME,
    description: ONBOARDING_SKILL_DESCRIPTION,
    whenToUse: ONBOARDING_SKILL_WHEN_TO_USE,
    content: ONBOARDING_SKILL_CONTENT,
    source: 'runtime',
    invocation: { modelInvocable: true, userInvocable: true },
  });
  return () => {
    for (const dispose of disposers) {
      try {
        dispose();
      } catch {
        // 撤销失败不该连累另一份。
      }
    }
  };
}

/** skills 服务的最小面（结构类型：不依赖宿主的 dsh-skill 包）。 */
export interface SkillsLike {
  register(skill: {
    readonly name: string;
    readonly description: string;
    readonly whenToUse?: string;
    readonly content: string;
    /*
     * 宿主的 `SkillDefinition` 要求它是个非空字符串（`skill/src/index.ts` 的
     * `validateDefinition`），运行期注册省略它的后果是：skill 出现在目录里，
     * 但 `get` 时报 `loaded skill "..." source must be a string` —— 点开就坏。
     */
    readonly source: string;
    readonly invocation?: { readonly modelInvocable: boolean; readonly userInvocable: boolean };
  }): () => void;
}

/**
 * 把 playbook 注册进会话 skill 目录。
 * @param service - `ctx.skills` 的值。
 * @returns 幂等 disposer；服务形状不符时返回空操作。
 */
export function registerInvestSkill(service: unknown, log?: InvestLogger): () => void {
  const out = log ?? createLogger(undefined, 'dsh-invest');
  const skills = typeof service === 'object' && service !== null ? service as Partial<SkillsLike> : {};
  if (typeof skills.register !== 'function') {
    out.info('skills 服务不可用,交易 playbook 未注册(动作面不受影响)。');
    return () => {};
  }
  try {
    return skills.register({
      name: SKILL_NAME,
      description: SKILL_DESCRIPTION,
      whenToUse: SKILL_WHEN_TO_USE,
      content: SKILL_CONTENT,
      source: 'runtime',
    });
  } catch (error) {
    // 同名 skill 被别的来源占住时宿主会抛:少一份说明书不该影响插件。
    out.warn(`交易 playbook 注册被拒:${error instanceof Error ? error.message : String(error)}`);
    return () => {};
  }
}
