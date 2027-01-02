/**
 * 随插件发布的交易、上手和插件开发指引（DSH 运行时技能）。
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
 * 写成「顺序 + 判据 + 不要做什么」：动作清单（`list_actions`）会给；模型缺的是「先做哪一步、什么算完成、哪里必须停下来等人」。
 */
export const SKILL_CONTENT = `# 用 invest_action 走完一次交易

所有能力都在这一个工具里：\`invest_action({name, args})\`。
先用 list_actions 发现动作，等 view_action 返回定义再按 schema 调用，不要在同一步猜参。

## 金融研究与账户查询

- 公开研究无需交易会话或面板。先 data.search({query}) 找标的、场景、数据集和动作。
  选定资源后用 data.search_scene、data.view_scene、data.read_scene，指定来源时用对应的
  data.search_dataset、data.view_dataset、data.read_dataset。按定义传 sceneId 或 datasetId 和 params。
- 用 data.search_instrument({query,venue,market}) 找代码。股票永续可按 venue、underlyingType 筛选。
  用 data.list_catalogs 查覆盖，data.screen_instruments 用 sql 结构化筛选。将 rows[].instrument 原样传给 data.view_instrument 或将多项组为 instruments 传给 data.read_quotes。
  data.view_instrument 的 sections 可选 profile、reports、news、announcements、themes、underlying、
  alternatives（跨市场候选）、outcomes（同一事件选项）、specification、leverage、funding、margin 等。比较合约时给 instruments 和 notional 看适用档位。
  区分参考费率与结算时间、公开档与账户档。模拟强平价只反映模拟规则。
  查不到公司与主题关联时说明缺口，不凭代码猜身份，不额外走 HTTP 或读源码补金融数据。
- 查账户用 executor.list_accounts，实盘使用常驻 live。复制 executorSessionId 和 accountId
  到 executor.read_account、executor.list_positions、executor.list_orders、executor.list_fills
  或 executor.list_ledger_entries。不要为查询新建实盘或挑选无关的模拟会话。
- 执行跟踪优先 executor.subscribe。公开研究用 data.subscribe 绑定当前 Agent。
  先看 executor.list_accounts 返回的 items[].reads，只有 ledger 为 true 才查资金流水。
  账户资产用 executor.read_account({executorSessionId,accountId,sections})，默认 summary，可选 exposure、performance、reconciliation。
  持仓与权重用 executor.list_positions，标的取 items[].instrument。positionsComplete 为 false 时不得按全部仓位汇总。
  策略归因先 strategy.list({query})，取 items[].strategyId 调 strategy.status({strategyId,sections})。
  默认 definition，positions、exposure、performance 只统计该策略执行会话自身的成交和模拟期初仓。净值序列用 strategy.nav。
  结果有 nextCursor 就按 cursor 续读，工具给出 next 时按指引续读。限速后等待，缺失值不可当成零。

## 用户要求执行交易时

标准顺序：**开面板 → 读现状 → 先定「新建还是接着用」（策略 / 执行会话）→ 只问缺的 →
建账户（带上限）→ 建策略（写正文）→ 建执行会话或恢复执行会话 → 下单 → 收尾**。
paper 是默认；live 只有用户明确要求时才碰。
首次名义金额与持续交易权限上限分别确认。写入策略前区分用户指定值、系统默认值与建议的风控值。

## 0a. 上下文速查（动作面没写、但下单一定会用到的）

- **paper 账户不是 \`account.create\` 建的**：\`mode:"paper"\` 会回
  \`paper-account-removed\`。paper 账户属于每条执行会话，\`executor.create\` 的
  \`initialCash\` 就是它的钱；只有 testnet/live 才走 \`account.create\`。
- **\`executor.create\` 的 \`accounts[]\` 是执行体，不是账户列表**：每项至少
  \`executorId/accountId/accountRef/pluginId/venue/kind/mode\`，其中 \`accountId\` 与
  \`accountRef\` 必须是 1–200 字符的非空串（不会替你生成）；paper 再给 \`initialCash\`。
- **标的三种写法别混**：下单 \`instrument = { venue, ticker, market }\`（binance 永续
  ticker 是 \`BTC/USDT\`，market 是 \`linear-usdt\`）；账户的 \`instruments\` 也是这个形状；
  持仓/订单/成交行里的 \`instrument\` 也是这个结构，不是拼好的串；要显示就自己取 \`ticker\`。
- **venue 有最小名义与步长**：binance 永续当前 BTC/USDT 50 USDT、ETH/USDT 20、
  SOL/USDT 5，步长 0.001 / 0.001 / 0.01。低于最小名义回 \`order-too-small\`（不是数量
  或价格写错）。paper 的市价/条件单还需要 \`referencePrice\`（或已收盘 K 线），否则会回
  \`binance-paper-price-required\`。
- **执行会话的动作面不是全局动作面**：\`executor.list_actions\` 才列这条会话能提交的
  \`subscribe / unsubscribe / trigger.* / order.place / order.cancel / order.sync /
  account.setMarginMode / account.setPositionMode\`。不要到全局 \`list_actions\` 里找
  \`order.place\`。
- **\`executor.submit\` 的返回只是排队回执**（\`ok:true, status:"queued"\`），不是成交/拒单
  结果。真实结果读 \`executor.list_inbox\`（默认 pending 尾页 20；settled 行要 \`status:"settled"\`，
  带 \`result\` 与 \`reason\`）或
  \`executor.read_snapshot\` 的 orders/positions；不要因为 \`ok:true\` 就宣布成交。
- **现价/合约规格用 \`executor.read_market\`（只读，不入队）**：给 \`executorSessionId\` +
  instrument，返回价格和合约规格。paper 走线上 bar，规格来自线上目录和湖。不要为了读价去下试探单。
- 账户环境的行情用 executor.read_market，传 executorSessionId、accountId 和 kind；
  bars 还需 instrument、timeframe，funding 还需 instrument。范围用 from、to、limit。
  交易跟踪按 executor.subscribe 定义订阅收线帧。
  用 \`executor.list_inbox\` 确认 accepted，再从 \`executor.list_events\` 读取每组的 \`data.frames\`。
  追到日志末尾后，传 \`fromSeq: asOfSeq + 1\` 和 \`waitMs: 1000\` 可等新事件唤醒。超时或过滤后可能返回空页。
  收线帧的 \`meta.sourceAt\`、\`receivedAt\`、\`routedAt\` 分别是可选的源事件、Provider 收到和会话接入时间（毫秒），
  只用于延迟诊断。按事件序号读取，按 K 线时间对齐。

## 0. 先把面板打开（第一步就要做）

\`\`\`
invest_action { "name": "list_actions", "args": { "autoOpenPath": "strategy" } }
\`\`\`

\`list_actions\` 只有在**显式给了 \`autoOpenPath\`** 时才动窗口：先展开右侧栏，再打开/切到
目标 tab（\`strategy\` = 「投资策略」tab），然后才返回 \`groups\` / \`client.paths\` /
\`scriptEngines\`。**不带它只读清单，不会打开面板**。**每次开始新的交易任务都先带
\`autoOpenPath\` 调它**：清单是运行期事实，用户可能刚装/禁了子插件。

- 返回里**带 \`reminder\`** = 这一次没开成（页面还在加载、用户关了那一页、或部署里
  没有右侧栏）。先按提醒里的建议**重试一次 list_actions**；只有连续失败，才把
  「请手动打开右侧栏」转告用户。
- 照常往下做：账户、策略、执行会话、图表文档与脚本、下单、设置都**不需要**面板，也不需要
  本会话在前台（状态会落盘，用户打开界面就能看到）。只有截图 \`chart.screenshot\` 这类
  必须在页面里渲染的动作需要一张画着本会话的页面，否则回 \`client-unavailable\`。
  **不要**因此停下、更不要说「这台机器不能交易」，也**不要**为了能调动作让用户切窗口。
- 没有 \`reminder\` 就是开好了，不必再查 \`client.path\`。
- 裸调用只回**索引**：动作名按前缀分组，不带参数 schema。
- 要看某一组时给 \`"args": { "query": "detail" }\`：query 是**不区分大小写的正则**，
  匹配动作名与标题（中文标题也能搜，如 \`"下单|订单"\`），命中项才带完整参数 schema。
  **不要凭记忆猜参数**。
- 单条完整定义用 \`view_action\`（元操作）：
  \`{"name": "view_action", "args": { "actionName": "<动作名>" }}\`。

## 1. 摸清现状（一次读完；能读的别问，偏好留到下一步）

\`\`\`
invest_action { "name": "executor.list_accounts" }
invest_action { "name": "strategy.list" }
invest_action { "name": "executor.list_sessions" }
invest_action { "name": "settings.get" }
invest_action { "name": "settings.list_sources" }
\`\`\`

判据：

- **有没有 paper 账户 / 策略**：没有就建（第 4、5 步）。
- **有没有未结束的执行会话**：\`executor.list_sessions\` 里 \`created\` / \`running\` / \`paused\` /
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

- 这条策略下有 \`created\` / \`running\` 的执行会话 →
  说清 id、状态、成交笔数、什么时候建的，然后问「新开一个执行会话，还是先停掉旧的？」：
  - 执行会话没有 pause / resume：已经 \`running\` 的会话用 \`executor.read_snapshot\` 继续。
  - **新开** = 第 7 步的 \`executor.create\`；同一个账户上还有未结束的执行会话时，
    先 \`executor.list_sessions\` 找到旧的并 \`executor.stop\`，再建新的。
- 只有 \`stopped\` 的 → 直接新开，不用问：那是历史记录，不是正在跑的东西。
- 有两条以上未结束的 → 列出 id + 状态让用户挑一条，不要自己选。
- 策略挂不到你的会话（\`strategy-in-use\`）→ 按第 7 步那样**先问人要授权**，
  不要新建一条同名策略绕开；同意接管时先 \`strategy.detach\` → \`strategy.attach\`，再新建执行会话。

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
  "id": "instruments", "header": "标的",
  "question": "这条策略允许交易哪些标的？（留空 = 不限制标的）",
  "options": [{ "label": "BTC/USDT" }, { "label": "ETH/USDT" }]
}] }
\`\`\`

## 4. 缺账户就建（paper 不是建账户；testnet/live 才建）

⚠️ 账户不再携带硬上限。上限与白名单是**策略选中的 risk rule 的配置**
（\`riskRuleConfig.limits\`）；\`instrumentAllowlist\` 为空 = 不限制标的（其余上限照常生效）。
每一项是结构化标的 \`{ "venue": "binance", "ticker": "BTC/USDT", "market": "spot" }\`
（\`market\` 可选，单市场场馆可省略）；**不要拼** \`VENUE:TICKER\` 这类串。
\`full-access\` 只表示「不额外问人」，不是「没有上限」——它的规则实现仍然执行
\`riskRuleConfig.limits\`。

**paper 默认，但不要调 \`account.create\`**：paper 账户属于每一条执行会话，
\`account.create { mode: "paper" }\` 会直接回 \`paper-account-removed\`。paper 的钱
在下一步 \`executor.create\` 的 \`initialCash\` 里给。

testnet/live 才建账户：

\`\`\`
invest_action { "name": "account.create", "args": {
  "label": "主账户", "mode": "live", "executorId": "live:binance:linear-usdt",
  "balance": 10000, "credentials": { "apiKey": "…", "apiSecret": "…" } } }
\`\`\`

- 上限/白名单给少了会被规则拒（\`symbol-not-allowed\` / \`max-order-notional\`）——
  **之后用 \`strategy.update\` 补 \`riskRuleConfig\`，不要重建账户或执行会话**。
- testnet/live 需要 \`executorId\`（用 \`executor.list { "executorId": "live:binance:spot" }\` 查完整字段，
  它一并告诉你该执行器要哪几个凭据字段；不带 id 的列表默认只有摘要）+ \`credentials\`。建 live 账户前先 \`network.egress_ip\` 拿到出口 IP，
  让用户把它填进交易所的 API Key 白名单 —— 不填那一步，密钥第一次用就会被拒。
  ⚠️ 凭据会留在会话记录里 —— 先告诉用户这件事，再问要不要继续。
- 如果 provider 已经注册了**全局配置**（\`settings.list_providers\` 能列出来，例如 CCXT 的
  \`ccxt-binance\`），优先用 \`settings.configure_provider\` 把 API Key 写进 DSH 官方凭据域，
  而不是在会话里贴明文：\`{"providerId":"ccxt-binance","values":{"apiKey":"…","apiSecret":"…"}}\`。
  这些卡片声明的 \`env\` 是默认值，保存值会覆盖启动环境；secret 不会被 \`settings.list_providers\` 回读。
  \`settings.list_providers { "detail": "full" }\` 的 \`fields[].env\` 可直接对照用户的 \`.env\`，
  \`query\` 也搜 env 名；\`secrets[].source\` 说明值来自工作区 \`.env\`、启动环境还是凭据域。
  写完用 \`data.read_quotes\` 取一次该源验证。
- 衍生品账户（永续/合约）有三项执行设置，建账户时给全、之后用 \`account.update\` 改：
  \`leverage\`（1–125）、\`marginMode\`（\`cross\`/\`isolated\`）、
  positionMode（one-way 或 hedge）。先查标的档位，账户 leverage 只是期望值。
  \`positionMode\` 决定下单带不带 \`positionSide\` —— 交易所是双向持仓时必须写
  \`hedge\`，不写就会每张单被 \`-4061\` 拒（那个报错长得像下单参数错，其实是账户模式）。
- 建完把 \`accountId\` 记下来：下一步的执行会话要用它。
- 读账户状态时：只有 \`connected\` / \`read-only\` / \`unauthorized\` / \`unreachable\`，
  **没有「降级」这一档** —— 一把还能提现的 Key 交易照常可用，提现权限不参与判定。
  真正不能下单的是 \`read-only\`（交易权限被关）。

## 5. 建策略（顺便写交易逻辑）

\`\`\`
invest_action { "name": "strategy.create",
  "args": {
    "name": "BTC 突破",
    "slug": "btc-breakout",
    "markdown": "# 规则\\n- 只做 BTC/USDT\\n- 跌破 5 日线平仓\\n",
    "riskRuleId": "full-access",
    "riskRuleConfig": { "limits": { "maxOrderNotional": 1000,
      "instrumentAllowlist": [{ "venue": "binance", "ticker": "BTC/USDT" }] } }
  } }
\`\`\`

- \`slug\` 是目录名（\`strategies/<slug>/\`）：**中文名必须显式给 slug**，规则是
  3-48 位小写字母/数字/短横线。省略时按 name 生成，生成不出会报错并告诉你补。
- \`markdown\` 写进 \`strategies/<slug>/strategy.md\`，那是**这份策略的交易依据**；
  以后 \`strategy.document.get\` 返回 markdown 正文和路径；写回用
  \`strategy.document.set\`。
- 用户只说了「帮我交易」时，正文至少写清 **标的 / 入场 / 出场 / 仓位 / 风控**；
  写不出来就回第 3 步问，不要留一份空模板当策略。
- **它会自动挂到当前会话**（\`attach\` 默认 true）。挂载 = 这个会话有权操作它的执行会话；
  不挂载的话订单会被 \`strategy-unattached\` 拒掉。
- 逐标的杠杆写 \`instrumentLeverage\`：\`{ "BTC/USDT": { "leverage": 20, "maxLeverage": 50 } }\`。
  账户上的 \`leverage\` 只是**建议值** —— 策略没写的标的才用它；\`maxLeverage\` 是策略
  自己设的硬上限。按计划名义金额用 data.view_instrument 查 leverage 分区。
- \`riskRuleConfig\` 是**整份替换**：\`strategy.update\` 只写你给的那份，不会和旧值深合并；
  要保留 \`approval\` 之类的字段就一起带上。已经启动的执行会话用创建时冻结的快照，
  改配置只影响**下一个执行会话**。
- \`riskRuleId\` 单选一个风控规则（\`executor.list_risk_rules\` 看当前注册表）：
  - \`full-access\`：硬上限内你直接下单。
  - \`human-approval\`：每张单都要人在对话里点一次。**这是下单链路上唯一需要人介入的
    地方**，你没法自己批（没有 \`approval.decide\` 这个动作），也不该反复重试。
  - 插件规则（例如应用层的自动审查）各有自己的判定；\`executor.list_risk_rules\` 会给出 label/description。
  - 规则缺失时 \`executor.create\` 会拒绝；只有人明确同意后才能带 \`riskMode: "human-approval"\` 启动，不要自己决定。
- 用 \`executor.list_reconcile_policies\` 查看对账差异处理策略，将选中的 \`reconcilePolicyId\` 传给 \`strategy.create\` 或 \`strategy.update\`。

## 5b. 可选：写 Pine，把行情变成自己的信号

策略里的 \`signal.pine\` 只是**新建执行会话时的初始脚本**：\`executor.create\` 带 \`strategyId\`
时会把它复制成会话内 \`scriptId:"strategy-signal"\` 的一段脚本，之后改策略文件不影响已建会话。

运行中的会话里要自己写脚本、自己定信号，走 \`script.write\` + \`market.pine\` 触发器：

\`\`\`
invest_action { "name": "executor.submit", "args": {
  "executorSessionId": "es_…", "actionName": "script.write",
  "target": { "kind": "compose" },
  "actionArgs": {
    "scriptId": "btc-breakout",
    "source": "//@version=6\\nindicator('Breakout')\\nplot(close > ta.sma(close, 20) ? 1 : -1, title='signal')",
    "timeframe": "1h", "plot": "signal"
  } } }
\`\`\`

1. 写脚本：\`script.write\`（可多段；同 id 覆盖会 revision+1）。
2. 订信号通道：
   executor.subscribe({executorSessionId,datasetId:"dsh-invest:session-signals"})。
   已经 open 的就复用，不要重复订。
3. 绑定触发器并 arm：

\`\`\`
invest_action { "name": "executor.submit", "args": {
  "executorSessionId": "es_…", "actionName": "trigger.define",
  "target": { "kind": "compose" },
  "actionArgs": { "kind": "market.pine", "params": {
    "scriptId": "btc-breakout", "venue": "binance", "ticker": "BTC/USDT",
    "market": "linear-usdt", "timeframe": "1h",
    "binding": { "kind": "plot", "name": "signal", "interpretation": "position" }
  } } } }
\`\`\`

再 \`trigger.arm { triggerId }\`。

- 每根收盘 bar 更新一次。binding 必填，输出名必须唯一，缺少绑定或输出就停止求值并报告原因。
  plot 的 interpretation 可选 position（正多负空零平，只在切换时触发）、boolean（真值触发）或 cross（穿越零轴）。
  也能绑定 {kind:"shape", name:"Buy", event:"buy"}（event 也可 sell）、{kind:"alert", name:"Up"}（省略 name 取所有告警），
  或 {kind:"strategy", event:"entry"}（也可 exit、position-change）。触发器只投递事件，不自动下单。
  支持 inputs 和 props 覆盖。启动预热最近 300 根，运行中持续累计。跨周期行情缺失时不产生信号。
- \`timeframe\` 接受契约周期（N+单位，如 1m / 5m / 1h / 1d / 1w / 1M / 1y）；必须由所选 venue 覆盖；多市场 venue
  必须给 \`market\`。
- 同一 \`(venue,ticker,market,timeframe)\` 的多个脚本共用一条 feed；一个触发器只绑一个脚本与一个标的。
- 重启/重新 arm/换脚本后从最新 bar 起算；补历史只用于 warmup，不补发历史信号。
- 没装 Pine 引擎（\`dsh-invest-pine\`）时脚本照存但不执行；\`executor.list_events\` 里会有
  \`market/watch-degraded\`。脚本报错也只记 degraded，不会反复刷屏。
- 读回/删除：\`script.list\` / \`script.get\` / \`script.remove\`；删脚本前先 \`trigger.disarm\`
  （被 armed 触发器引用会拒 \`script-in-use\`）。
- 会话内改 \`strategy-signal\` 不会回写策略文件；要改模板用 \`strategy.signal.set\`，
  只影响之后新建的会话。

## 6. 数据源（只在真的取不到行情时）

判据：\`settings.get\` 的 \`builtins\` / \`custom\` / \`exchangeSources\` 里一个启用的源
都没有，**且** \`settings.list_sources\` 里也没有可用插件源 → 需要配。没有「当前源」这种
全局选择：取数端点由标的（\`VENUE:TICKER\`）自己带，执行会话的行情源
来自账户执行器或它绑定的数据源。
\`settings.list_sources\` 列出已注册的插件源和内置源。自定义源查 \`settings.get\` 的 \`custom\`。插件配置查 \`settings.list_providers\`。
「列表里没有」时先问用户要装哪个插件，不要自己编一个 id。
单点开关只对**内置/自定义**源有意义，用 \`settings.configure_source\`，不要手拼整份设置：

\`\`\`
invest_action { "name": "settings.configure_source", "args": { "sourceId": "<源 id>", "enabled": true } }
\`\`\`

要改代理/通用项才用 \`settings.set\`（整份合并写，只需要给你要改的那几项）：

\`\`\`
invest_action { "name": "settings.set", "args": { "settings": { "proxy": { "enabled": true, "url": "http://127.0.0.1:7890" } } } }
\`\`\`

⚠️ **paper 下单不依赖数据源**：没有数据源时账户、策略、执行会话、下单、成交全都能跑，
缺的只是看盘与数据推送。不要把「没配数据源」说成「不能交易」。

## 7. 跑一个执行会话（默认 paper）

执行会话创建后自动 attach 并开始 loop；没有单独的 start / resume。
\`accounts[]\` 的每一项是**执行体**：\`accountId\` 与 \`accountRef\` 必须显式给非空串
（1–200 字符，不会替你生成），paper 再给 \`initialCash\`。

\`\`\`
invest_action { "name": "executor.create", "args": {
  "strategyId": "strat_btc-breakout",
  "riskMode": "full-access",
  "purpose": "strategy",
  "timezone": "Asia/Shanghai",
  "accounts": [{
    "executorId": "paper:binance:linear-usdt",
    "accountId": "paper:paper-binance-linear-usdt-20261207",
    "accountRef": "paper:paper-binance-linear-usdt-20261207",
    "pluginId": "binance",
    "kind": "perp",
    "mode": "paper",
    "venue": "binance",
    "initialCash": 10000,
    "leverage": 5,
    "marginMode": "cross",
    "positionMode": "one-way"
  }]
} }
\`\`\`

- \`executorId\` 用 \`executor.list\` 查；\`mode: paper\` 时不需要全局账户，\`initialCash\` 随会话走。
- \`testnet\` 用账户的 \`executorId\`、\`venue\` 与 \`accountId\`（以及 \`accountRef\`）。
- 实盘从资产页连接并使用已有的 \`live\` 会话。\`executor.create\` 不接收实盘账户。
- 对话自动交易或「交易详情 → 自动交易」支持现货、股票、ETF 和具备预演能力的合约。先读
  \`executor.read_snapshot\`，确认会话模式、账户、标的、单位和持仓。缺参数时先问用户，不猜杠杆、预算或数量。
  调用 \`executor.automation.preview\`，参数为 executorSessionId、automationId（新 UUID）、accountId、
  instrument（venue、market、ticker）与 plan。合约另传 budget（计价币名义上限）和
  contract（direction 为 long 或 short、leverage、reduceOnly）。减仓时 side 与开仓相反。
  plan.kind 支持 grid、condition、dca、twap、vwap。网格和定期定量自动确定开仓方向。
  VWAP 的 qty 是总量，intervalMs 为整分钟，切片由宿主按历史成交量生成。其余 qty 为每笔数量。
  展示预演的限价、数量、名义金额和预计占用。用户只要求预演时到此为止。
  用户明确要求启动且当前对话已关联时，用原参数加 reviewed（原样传回预演结果）调用
  \`executor.automation.start\`。实盘需逐单审批模式及用户本人确认启动。预演变化时重新核对。
  用 \`executor.automation.list\` 查看进度，\`executor.automation.stop\` 传 executorSessionId 和 automationId。
  价格穿越依赖宿主在线和连续 1 分钟收盘价。不要重复手动补单。停用后已有挂单需单独处理。
- 建完已经连到当前会话；要接管别人建的会话用 \`executor.link { executorSessionId }\`。
- 读事实：\`executor.list_sessions\` 列会话，\`executor.read_snapshot { executorSessionId }\` 读完整视图。
  返回里的 \`portfolio\` 是权益/敞口，\`positions\`/\`orders\`/\`fills\` 是权威成交事实，
  \`inbox\` 是动作回执（settled 行有 \`result\` 与 \`reason\`），\`policy\` 是冻结的风控快照。
- \`executor.list_actions { executorSessionId }\` 才是这条会话能提交的动作；动作的 \`target\`
  原样抄回 \`executor.submit\`（\`kind: "executor"\` 或 \`"compose"\`）。
- 停止：\`executor.stop { executorSessionId }\`。已停止的会话不能复活，重新建一条。
- 同一个账户同时只应有一条未结束会话；先 \`executor.list_sessions\` 找到旧的并 \`executor.stop\`，再建新的。
- \`strategy-in-use\` 仍然按「问人 → detach → attach」处理，不要新建同名策略绕开。

## 7b. A 股 / ETF 模拟盘

\`executor.list\` 里 \`paper:tencent:stock\` 是沪深京 A 股，\`paper:tencent:etf\` 与
\`paper:eastmoney:*\` / \`paper:sse:etf\` / \`paper:szse:etf\` 是场内基金，
\`paper:tencent.sh|sz|bj:stock\` 是单交易所变体。行情走线上最后的一根分钟线，
不需要先下载湖。

- **标的写法**：\`order.place.instrument = { venue: "tencent", ticker: "600519" }\`。
  裸 6 位代码按首位猜交易所；\`000001\` 是平安银行，不是上证指数（指数写 \`sh000001\`）。
  子 venue（\`tencent.sh\`）的 ticker 仍写裸代码或 \`sh600519\`。
- **整手**：主板/创业板/北交所 100 股整手；科创板（688/689）200 股起、超过部分是
  1 股递增，\`qty\` 是股数，不是手数。只有清仓剩余不足一手时才允许零股。价格按 0.01 取整。
- **T+1**：当日买入不可卖。\`executor.read_snapshot\` 的持仓里 \`sellableQty\` 是可卖、
  \`todayQty\` 是今日买入；当天卖会回 \`t1-not-sellable\`。ETF 里跨境/债券/黄金/商品/
  货币 ETF 是 T+0，股票 ETF 仍是 T+1；拿不准就先读持仓的 \`sellableQty\`。
- **涨跌停**：主板 10%、创业板/科创板 20%、北交所 30%、主板 ST 5%；退市整理期回到
  板块幅度；科创板/创业板新股前 5 个交易日不设涨跌幅。超出区间回
  \`price-limit-exceeded\`；一字板买/卖回 \`limit-up-locked\` / \`limit-down-locked\`。
  板块从代码判，ST/退市从目录里的名称判。
- **价格笼子**：科创/创业连续竞价的限价单超出最新价 ±2% 会回
  \`price-cage-exceeded\`；用 \`executor.read_market\` 的现价算，不要挂着旧价试。
- **停牌**：市价单在当天没有成交时回 \`no-recent-trade\`；限价单继续挂着，复牌有
  第一根新 bar 才可能成交。
- **费用**：佣金万三、单边最低 5 元；过户费 0.1bp 双边；印花税 5bp 只在卖出收；
  经手费 0.341bp + 证管费 0.2bp 双边。ETF 免印花税/过户费。
- **交易时段**：09:30–11:30、13:00–15:00（交易日）；09:15–09:25 与 14:57–15:00 是
  集合竞价。集合竞价/闭市时市价单回 \`market-closed\`（消息带下一次开盘时刻）；
  限价单可以挂，冻结资金/持仓，下一场第一根新 bar 才可能成交。下单前用
  \`executor.read_market\` 的 \`session.open\` / \`session.nextOpenAt\` 判断，不要为了试价下市价单。
- **市价单**要带 \`referencePrice\`（盘口买卖一中间价或 \`executor.read_market\` 的
  \`price.last\`）；没有参考价又读不到 bar 会回 \`history-not-installed\`。
- **策略上限**：一手就是一笔整额，\`maxOrderNotional\` 与 \`maxPositionNotional\` 至少
  覆盖目标股票的一手金额，\`maxDailyNotional\` 不低于单笔。没有策略的 paper 会话会
  按起始现金推导默认上限；A 股仍建议显式写：

\`\`\`json
"limits": {
  "maxOrderNotional": 20000,
  "maxPositionNotional": 100000,
  "maxDailyNotional": 100000,
  "maxDailyLoss": 5000,
  "instrumentAllowlist": [{ "venue": "tencent", "ticker": "600519" }]
}
\`\`\`

拿不到拒单原因时读 \`executor.list_inbox\` 的 settled 行（带 \`reason\`）；A 股常见码见
§11 的对照表。

## 7c. 复刻已有持仓（\`executor.seed_positions\`）

用户发来券商持仓截图或持仓明细，要「复刻我的持仓」时，把同一批标的、数量、成本与现金
放进一条 paper 执行会话。这里不涉及实盘，也不自己下单。顺序是
\`strategy.create\` → \`executor.create\` → \`executor.seed_positions\` → \`executor.read_snapshot\` 验收。

1. 从截图抄下每笔持仓的代码、名称、数量、成本价、现价，以及可用现金。成本价来自券商，
   不是现价。截图里的「浮动盈亏」可能和「(现价 − 成本价) × 数量」差几元到几十元（费用口径）；
   不要改成本价去凑这个差额，直接把差额说明。
2. **初始资金要问用户，或等用户给出**；它不是总资产，也不是总市值。记在
   \`executor.create\` 的 \`accounts[].initialCash\`。截图里的「可用」是
   \`executor.seed_positions\` 的 \`cash\`。多个账户时，\`initialCash\` 合计对应初始资金，
   \`cash\` 合计对应可用，拆分口径要写出来。
3. 用 \`executor.list\` 找执行器。A 股股票与场内基金属于不同执行器（如
   \`paper:tencent:stock\`、\`paper:tencent:etf\`），一笔 \`executor.create\` 可以带多个
   \`accounts\`。账户字段按调用时的 schema 写全：\`executorId\` / \`pluginId\` / \`kind\` /
   \`mode\` / \`venue\` / \`accountId\` / \`accountRef\` 必填，\`instruments\` 可省略并回落到
   策略的白名单，\`initialCash\` 是纸面起始资金。
4. 建完立刻调用一次 \`executor.seed_positions\`。它只接受还没有成交、委托或持仓的
   running paper 会话，一条会话只能调用一次；已有数据会被拒。

\`\`\`json
{
  "name": "executor.seed_positions",
  "args": {
    "executorSessionId": "es_...",
    "accounts": [{
      "accountId": "paper:es_...:paper-tencent-stock",
      "cash": 80,
      "positions": [{
        "instrument": { "venue": "tencent", "ticker": "603667", "market": "stock" },
        "qty": 2200, "avgPrice": 52.405, "sellableQty": 2200, "markPrice": 60.34
      }]
    }]
  }
}
\`\`\`

\`positions[].avgPrice\` 是成本价；\`sellableQty\` 缺省为 \`qty − todayQty\`，
\`todayQty\`、\`frozenQty\` 缺省为 0，\`markPrice\` 缺省按当前行情。\`accounts\` 必须覆盖
会话里的每个账户，每个 \`accountId\` 只出现一次。seed 会同时写出账本快照和策略切片
所需的成交基线。
5. 用 \`executor.read_snapshot\` 验收：\`positions\` 对得上数量、成本、现价；
   \`portfolio.equity\` 是现金加持仓市值，\`equity − Σaccounts[].initialCash\` 是相对初始
   资金的盈亏。不要把 \`strategy.status\` 的 \`sections.positions[].markPrice\` 当现价：没有行情报价时它会落回
   成本价，持仓页的现价由客户端报价订阅补；核对市价用 \`executor.read_snapshot\` 的持仓或
   \`data.read_quotes\`。
6. 复刻仓位只是记录；用户只想记录时不要下单。用户要继续交易时，再按 §9 走。

## 8. 数据与叫醒

先读 \`executor.list_actions { executorSessionId }\` 看这条会话暴露了哪些 action（默认摘要；某一条的完整 schema 加 \`name\`）。
它是**这条会话的技能表**，不是全局 \`list_actions\` 的一份拷贝：

| 动作 | owner | 用途 |
|---|---|---|
| \`subscribe\` / \`unsubscribe\` | compose | 把行情/信号投给 agent；返回 \`subscriptionId\`，退订要用它 |
| \`script.write\` / \`script.list\` / \`script.get\` / \`script.remove\` | compose | 会话内 Pine 脚本；与 market.pine 触发器配合 |
| \`trigger.define\` / \`trigger.arm\` / \`trigger.disarm\` | compose | 价格穿越、Pine 信号、外部 webhook 等触发器 |
| \`order.place\` / \`order.cancel\` / \`order.sync\` | executor | 下单、撤单、把已成交/已撤收口 |
| \`account.setMarginMode\` / \`account.setPositionMode\` | executor | 逐标的改全仓/逐仓、单向/双向 |

\`executor.read_market\`（现价/合约规格）、\`executor.list_events\`（原始事件）、\`executor.read_paths\`
（落盘路径）是**宿主级只读动作**，不在 \`executor.list_actions\` 的会话清单里，直接调即可。

**订阅通道与节奏**（kind 是白名单；不在表里的会被拒）：

- \`bars\`：**一根 K 线只投一条**。订阅后不会立刻刷屏：要等这一根收盘（流式源的
  \`closed\`）或下一根开始，才把上一根的最后快照投给你。1m 订阅每分钟最多一条。
  想读当下的价格/持仓，直接读 \`executor.read_snapshot\`，不要靠 bars 追。
- 公开研究用 data.subscribe({sceneId,params}) 或 data.subscribe({datasetId,params})。
- 已有关联执行会话时优先 executor.subscribe({executorSessionId,kind:"positions",accountId})。
  账户通道还有 orders、balance、myTrades。策略信号用 datasetId:"dsh-invest:session-signals"。
  未关联先核对身份再用 executor.link。不要把高频逐笔流投给 Agent。
- executor.list_subscriptions 传 executorSessionId 查看当前 Agent 在该会话中的订阅。data.list_subscriptions 无参查看当前工作区的研究订阅。
  退订按归属用 executor.unsubscribe({executorSessionId,subscriptionId}) 或 data.unsubscribe({subscriptionId})。
- **背压**：宿主对每条订阅做有界队列 + 合并（K 线按 bar，最新值 kind 只留最后一帧，
  其它 kind 队列满丢最旧）。所以 agent 看到的不是上游每 tick 一帧；不要用订阅条数
  估上游吞吐。真正的逐 tick 行情属于页面（图表/盘口），不属于 agent。

触发器：

\`\`\`
invest_action { "name": "executor.submit", "args": {
  "executorSessionId": "es_…", "actionName": "trigger.define",
  "target": { "kind": "compose" },
  "actionArgs": { "kind": "market.watch", "params": {
    "channel": "price-cross", "venue": "binance",
    "instrument": "binance:linear-usdt:BTC/USDT:USDT",
    "timeframe": "1h", "level": 47000, "direction": "above"
  } } } }
\`\`\`

- kind 只能是 \`market.watch\` / \`market.pine\` / \`financial.event\` / \`external.webhook\`；
  \`market.watch\` 的 \`price-cross\` 与 \`market.pine\` 有固定参数契约（pine 见 5b）。
- \`external.webhook\` 定义后可以用
  \`POST /dsh-invest/executor-sessions/<id>/triggers/<triggerId>/webhook\` 触发，
  body 带 \`occurrenceKey\`（或在 params 里声明 \`dedupeHeader\` 用请求头去重）。
- 触发后以一条注入消息叫醒 agent；没有 \`trigger.observe\` 这类由 agent 手喂的动作。

- 只信 \`executor.read_snapshot\` 里的权威状态；不要从界面文案推断订单或持仓。

## 8b. 大输出的读法（渐进披露）与现场诊断

\`executor.read_snapshot\` / \`executor.list_actions\` 的完整输出会把工具结果撑到截断，所以默认是摘要：

- \`executor.read_snapshot\` 默认**不带** \`actions\` / \`activity\` / \`turns\`；
  \`orders\` / \`fills\` / \`inbox\` / \`positions\` 只回尾页 20 条，并给
  \`counts\`（accounts/executors/positions/orders/fills/inbox/actions/activity）。
  要看大段：\`detail:"full"\` 或 \`include:["actions"|"activity"|"turns"|"positions"]\`；
  \`limit\` 最大 200。
- \`executor.list_actions\` 默认每行只给 \`name/owner/riskClass/target/args\`；
  看某一条的完整 \`inputSchema\` 用 \`executor.list_actions { actionName:"order.place" }\`，
  整份用 \`detail:"full"\`。
- \`executor.list_inbox\` 是动作回执，返回 \`{items,total,status}\`：默认 pending、尾页 20，
  \`status:"settled"\` 才看历史，\`detail:"full"\` 才带 target/admission。
- \`executor.list_events\` 默认尾页 20 条且 \`includeData:false\`（只回 seq/type/time）；
  要看事件体显式 \`includeData:true\`。

原始事件（诊断拒单/注入/触发器时用）：

\`\`\`
invest_action { "name": "executor.list_events", "args": {
  "executorSessionId": "es_...", "types": ["error/*", "order/*"], "limit": 30 } }
\`\`\`

- 默认只回尾页 20 条；\`fromSeq\`/\`toSeq\` 收窄，\`types\` 支持精确名与 \`order/*\` 前缀。
- \`action/call.args\` 永远不出现；其余字段按 \`apiKey/secret/token/...\` 脱敏。

其余「按需读」的动作同一套规矩：

- \`data.view_instrument\` 的资讯/公告默认 10 条、默认不带摘要（\`fields:["summary"]\` 才带）；
  简况先给段落目录，\`profileSectionIds\` 读正文。
- \`chart.get_state\` 只给标的/周期/revision 与 \`chart.json\` 绝对路径；
  要画线/指标明细用 \`include\`，整份文档用 \`detail:"full"\`。
- \`chart.read_bars\` 默认最近 30 根；更早的历史用 \`barOffset\` 翻页（\`limit\` + \`barOffset\`）。
- \`strategy.nav\` 默认降采样到 30 点；\`detail:"full"\` 最多 1000 点。
- strategy.document.get 直接读策略依据，长文按 next 续读。strategy.signal.get 回脚本路径和配置。

现场诊断：\`executor.read_paths { executorSessionId }\` 回会话目录与 \`session.sqlite\` /
\`session.lock\` 的真实绝对路径。库是**只读诊断面**：

- 表：\`session(session_id, header, state, last_seq, title)\`、
  \`event(session_id, seq, at, type, body)\`、\`checkpoint(...)\`、\`meta\`。
- \`event.body\` 是一行 JSON 事件；\`seq\` 连续。
- 常用查询：
  \`sqlite3 -readonly <sqlite> "select seq,type,body from event where type like 'error/%' order by seq desc limit 20"\`
- running 会话的 WAL 可能还没合并；读前复制 \`session.sqlite*\` 或加 \`-readonly\`，
  **不要**对活动库开写事务。

## 9. 下单

先 \`executor.read_snapshot\` 拿到账户/执行器/持仓（默认精简），动作 schema 用
\`executor.list_actions { actionName:"order.place" }\`，再用 \`executor.submit\`：

\`\`\`
invest_action { "name": "executor.submit", "args": {
  "executorSessionId": "es_7f2a",
  "actionName": "order.place",
  "target": { "kind": "executor", "executorId": "paper:binance:linear-usdt",
    "accountId": "paper:…", "pluginId": "binance", "mode": "paper", "kindLabel": "perp" },
  "actionArgs": {
    "instrument": { "venue": "binance", "ticker": "BTC/USDT", "market": "linear-usdt" },
    "side": "buy", "type": "limit", "qty": "0.002", "price": "46000",
    "timeInForce": "GTC"
  }
} }
\`\`\`

\`order.place\` 的参数（以 \`executor.list_actions\` 的 schema 为准）：

- 必填 \`instrument/side/type\`；\`qty\` 与 \`notional\` 二选一（\`notional\` 只有声明该能力的执行器支持，如 Alpaca）。\`side\` = buy/sell；\`type\` = \`limit\` / \`market\` /
  \`stop-limit\` / \`stop-market\` / \`take-profit-limit\` / \`take-profit-market\` / \`trailing-stop\` / \`notional\`。
- \`price\` 是限价；\`stopPrice\` 是条件单触发价；\`referencePrice\` 是市价单的参考价
  （paper 没给会回 \`binance-paper-price-required\`）；\`trailingStop = { percent, activationPrice }\`。
- \`reduceOnly\` 只减仓；\`timeInForce\` = GTC/IOC/FOK/DAY/GTD（按订单类型读取表单，仅 GTD 普通限价单必须传 expiresAt，值为未来的 Unix 毫秒时间戳，精确到秒）；\`postOnly\`；\`leverage\`；\`clientOrderId\`。
- 名义必须 ≥ venue 的最小名义、数量必须落在步长上，否则 \`order-too-small\` /
  \`qty-not-on-step\`。**先 \`executor.read_market\` 读这个标的的 \`minNotional\`/\`stepSize\`**，
  再用实际价格 × 数量估；别拿 0.001 BTC 当 50 USDT。
- \`ok:true, status:"queued"\` 只代表**排进队列**；没有成交记录就是**未完成**。
  成交看 \`executor.read_snapshot\` 的 \`orders\`（filled / partial）与 \`fills\`/\`positions\`，
  被拒看 \`executor.list_inbox\` 的 \`result:"rejected"\` + \`reason\`（如 \`order-too-small\` /
  \`max-order-notional\` / \`symbol-not-allowed\`）。
- 撤单：\`executor.submit\` 的 \`order.cancel\`，\`clientOrderId\` 从 snapshot 的 orders 原样取，自动交易有自己的单号。
- 条件单落地后是 \`status:"ack"\` 的挂单，出现在 snapshot.orders 与 \`openOrders\` 计数里；
  触发/成交后再变 filled。别把 ack 当已成交。
- \`human-approval\` 的订单会停在 \`executor.list_inbox\`（\`status:"pending"\`）里等人；
  你没有批准动作，也不能把 approval 塞进 args。审批卡在执行会话页的 Chat / 审批行，
  \`deadline\` 约为 2 分钟；过期后下一次 tick 会重开一张。人批准后订单才会继续走。
- \`account.setMarginMode\` / \`account.setPositionMode\` 的 args 是
  \`{ marginMode: "cross"|"isolated" }\` / \`{ positionMode: "one-way"|"hedge" }\`，
  可带 \`instrument\` 只改一个标的。
- 止损/保护：执行会话没有独立的保护单动作；用 provider 支持的止损/条件单，或在成交后立即减仓。
- 读不到拒单原因时，先查 \`executor.list_inbox\`（settled 行带 \`reason\`）；还读不到就不要猜，
  把 \`ok\` 与 snapshot 里那条 order 的 \`status\` 原样报给用户。

## 10. 停手与收尾

\`executor.stop { executorSessionId }\` 终止会话；**你比人更早看到失控，所以该停就停。**

收尾要报告事实，而不是「好了」：账户（id/mode）、策略（slug/正文位置）、执行会话（状态/成交数）、
这笔单的结果（成交价/数量/被拒码），以及还能在哪看（执行会话页、日志、\`strategies/<slug>/sessions/\`）。

## 11. 排障对照表（来自实战，按顺序查）

被拒时**先读码，再回代码/文档看它到底在比什么** —— 下面这些码的名字都比实际原因更窄。

| 码 / 现象 | 真正的原因 | 怎么修 |
|---|---|---|
| \`order-too-small\` | 名义 < 该 venue/标的的**最小名义**（binance 永续 BTC 50 / ETH 20 / SOL 5 USDT），不是数量或价格填错 | \`executor.read_market\` 读 \`minNotional\`/\`stepSize\` 后加数量，或换更便宜的标的 |
| \`binance-paper-price-required\` | paper 的市价/条件单没有 \`referencePrice\`，也没有可用的已收盘 K 线 | 市价单给 \`referencePrice\`；条件单给 \`stopPrice\` + \`referencePrice\` |
| \`paper-account-removed\` | 调了 \`account.create { mode:"paper" }\`；paper 账户属于执行会话 | 跳过 \`account.create\`，在 \`executor.create\` 的 account 项里给 \`initialCash\` |
| \`ok:true\` 但没成交也没拒单 | \`executor.submit\` 只回排队回执，动作可能还在队列里或已挂单 | 读 \`executor.list_inbox\`（settled 行）与 \`executor.read_snapshot.orders\` |
| 改了 \`riskRuleConfig\` 但下单仍按旧上限判 | **执行会话的风控快照在创建时冻结** | \`strategy.update\` 后**新建执行会话**（旧执行会话需要先 stop） |
| \`binance-order-too-small\`，可数量与名义都够 | 永续 \`exchangeInfo\` **不认** \`?symbol=\`，回整张表且首行是 BTCUSDT；执行器若取首行，所有标的都按 BTC 的 tick/步长/最小名义校验（DOGE 的 0.0775 会被 tick 0.1 取整成 0） | 检查执行器的过滤器是否**按 symbol 匹配那一行**。已修；诊断时先打 \`exchangeInfo\` 看返回是几行 |
| \`binance-error--4061\` position side 不匹配 | 账户是**双向持仓**，订单必须带 \`positionSide\`，而 \`reduceOnly\` 在双向模式下会被交易所拒 | \`account.update { positionMode: "hedge" }\`；平仓用「反向 + 同一条腿」，不要发 reduceOnly |
| 杠杆不合法 | 超过该标的适用档位 | 用 data.view_instrument 查询实际档位，账户上的杠杆只是建议值 |
| \`market-not-allowed-live\` | 实盘执行器未明确开放普通市价单，或使用了按金额市价单 | 按执行器表单选择订单类型和有效期，限价单用 \`type: "limit"\` + \`price\` |
| \`order-lot-size\` | A 股/ETF 下单数量不是整手；科创板是 200 股起、1 股递增（\`qty\` 是股数，不是手数） | 改成整手；清仓不足一手才允许零股 |
| \`t1-not-sellable\` | 当日买入的持仓 T+1 才能卖 | 读 snapshot 的 \`sellableQty\`；今天买的那部分今天不能卖 |
| \`market-closed\` | 当前不在 09:30–11:30 / 13:00–15:00 或碰上节假日 | 等 \`executor.read_market\` 的 \`session.nextOpenAt\`；限价单可以挂到下一场 |
| \`price-limit-exceeded\` | 价格超出板块涨跌停（主板 10% / 创业科创 20% / 北交所 30% / 主板 ST 5%） | 按区间重填价格；不要拿旧 bar 的昨收推 |
| \`limit-up-locked\` / \`limit-down-locked\` | 一字板没有对手盘 | 换标的或等打开；不要反复重试 |
| \`no-recent-trade\` | 当天还没有成交（停牌 / 未开盘撮合） | 市价单等复牌；限价单可以继续挂着 |
| \`price-cage-exceeded\` | 科创/创业连续竞价限价单超出最新价 ±2% 价格笼子 | 按最新价重填；不要用旧价试 |


| \`ok\` 但迟迟没有成交记录 | \`resting: true\`：单子挂着没成交 | 查 \`executor.read_snapshot\`；别把「受理」当「成交」 |
| 改了 \`riskRuleConfig\` 但下单仍按旧上限判 | **执行会话的风控快照在创建时冻结** | \`strategy.update\` 后**新建执行会话**（旧执行会话需要先 stop） |
| 通知里说成交，但 positions 是空的 | 旧版本把「受理为挂单」也发成 \`order.fill\` | 以 \`executor.list_positions\` / journal 为准；该问题已修 |
| 自建信号一直不触发 | 把**未收盘的当前 K 线**当信号：量比永远偏低、突破永不成立 | 指标一律算在已收盘序列上，最新价只用于限价与仓位 |

三条与风控口径有关的常识，别搞混：

1. **名义 ≠ 风险。** 风险 = 名义 × 止损距离%。125x 只影响占用保证金
   （名义/125），不影响亏多少。所谓「高杠杆能开任意仓位」只对保证金成立。
2. **放开上限 ≠ 应该开满。** 1250 名义在 10 USDT 权益下强平距离约 0.4%、
   往返手续费约 12.5% 权益 —— 那不是在交易，是在付费归零。
3. **止损是纪律，不是字段。** 风控规则里没有「必须挂止损」这一条，成交后
   \`止损单\` 要靠你自己做；做不了就立刻减仓平掉。

图表文档的两个实现事实（建图时会踩）：指标存在
\`workspace.charts[].indicators.natives\`（只有类型字符串、无参数），顶层
\`studies\` 里的 native 会被客户端跳过；文档顶层与每格的身份是结构化标的
（\`instrument: { venue, market?, ticker, type? }\`，文档不保存派生串），
多格布局用 \`layout: "g2x3"\` 这类预设 id。

## 不要做

- 不要自己批准订单（没有这个动作）；不要把 \`approval\` 这类字段塞进参数，它不存在。
  待审批项只读 \`executor.list_inbox\`，由人处理。
- 不要在**用户同意之前**跨会话写别人的执行会话（\`not-operator\`）或接管别人挂着的策略
  （\`strategy-in-use\`）；同意之后按第 7 步的 detach → attach 做。
- 不要把 API Key / Secret 回显在回复里；它们已经在会话记录里了，别再扩散。
- 用户没要求时不要开 live；默认 paper。
- 不要用 \`settings.set\` 手拼整份设置去开关一个源：用 \`settings.configure_source\`（它只能改已有的源；
  要新增源才动 \`settings.set\`）。
- 不要把 \`ask_user_question\` 和 \`invest_action\` 混起来：前者是宿主工具，后者才是交易动作。
- **不要把 bars 当逐 tick 行情用**：它一根只投一条；要现价读 \`executor.read_snapshot\`，
  要逐 tick 看页面。订完记得退订（\`subscriptions\` 里 \`status:"open"\` 的那些），
  不要重复订同一 kind+key。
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

先 \`invest_action { "name": "settings.list_sources" }\` 看这个部署现在有什么源，再按市场挑。
返回是 \`{total,counts,sources}\` 且默认一页 20 条：用 \`marketType\` / \`assetClass\` / \`query\`
收窄，或带 \`offset\` 翻页。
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

1. \`invest_action { "name": "watchlist.list" }\` 拿当前 revision 与分组（默认只有摘要；要看已有条目加 \`include: ["items"]\`）。
2. 没有合适分组就先 \`invest_action { "name": "watchlist.group.add", "args": { "name": "关注", "baseRevision": <rev> } }\`。
3. \`invest_action { "name": "watchlist.add", "args": { "baseRevision": <rev>, "items": [...] } }\`，一次 3–8 只。
4. 失败码：\`baseRevision\` 冲突就重新 list 再写；market 不认识就换 \`venue:ticker\` 写法；
   组不存在就先建组。**每次写完 revision 都会变**，不要拿旧值重试第二次。

把数量控制在 5–8 只：这是观察池，不是行情列表。

## 7. 落图

\`\`\`
invest_action { "name": "chart.list" }
invest_action { "name": "chart.set_instrument", "args": { "instrument": { "venue": "binance", "ticker": "BTC/USDT", "market": "spot" } } }
invest_action { "name": "chart.set_timeframe", "args": { "timeframe": "1d" } }
invest_action { "name": "list_actions", "args": { "autoOpenPath": "chart" } }
\`\`\`

周期跟画像：\`intraday\` → 60，\`swing\` → D，\`long\` → W。第一只选画像里最靠前的市场。
只教入口，不教 Pine；用户想加指标时再给一句「图表顶栏的指标菜单里可以加」。

## 7.5 目标 = 用模拟盘跑策略：把跑道摆好

如果弹窗目标是 \`paper-trade\`，**不要停在「自选 + 图表」**：加载 \`dsh-invest-trading\`，
按它第 4–7 步用 invest_action 建一个 paper 账户（余额用画像的 \`paperCapital\`，没答就 10000）、
一个最小策略（markdown 至少写清标的 / 入场 / 出场 / 仓位 / 风控），再起一个 paper 执行会话。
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

- \`invest_action { "name": "settings.list_sources" }\` / \`{ "name": "settings.get" }\` 看现状；
  \`settings.list_sources\` 默认只回一页，按 \`marketType\` / \`assetClass\` 收窄。
- 要 Key 的源：引导用户去插件设置里填，**不要把 Key 贴进对话**；\`settings.configure_provider\` 优先于会话里贴明文。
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
- 图表：当前图标的 instrument 是第一只，timeframe 与 horizon 对得上。
- 目标 = \`paper-trade\` 时：有一个 paper 账户、一个策略、一个已启动（未下单）的执行会话；
  「资产」页能看到这个账户。
- 对话：一条地图 + 一条「接下来可以直接说」。
- 全程没有下单、没有 live、没有密钥。

## 12. 不要做

- 不要下 \`executor.submit\` 这类订单动作；不要开 live。
- 不要一次抛多个问题；不要重问弹窗里的市场与目标。
- 不要把画像当投资建议，不要承诺收益。
- 不要超过大约 6 轮；用户想继续探索时，把话题交给下一步而不是继续讲课。

## 13. 交接

用户说「想跑策略 / 开始交易 / 帮我盯盘」时，加载 \`dsh-invest-trading\` 并按它的顺序走；
把 profile.get 的结果作为默认（风险规则、模拟盘资金、白名单市场）。

用户要自己写投资应用、行情源或数据集插件时，加载 \`dsh-invest-development\`，按需查找开发技能。
`;

/** 只向模型提供开发流程。注册和加载这份技能均不执行安装命令。 */
const DEVELOPMENT_SKILL = {
  name: 'dsh-invest-development',
  description: '用户要为 dsh-invest 开发、扩展或调试应用、行情源或数据集插件时，先查找并加载对应的开发技能，缺失时用 npx 安装。',
  whenToUse: '仅用于编写插件代码。查询行情、配置现有数据源、使用工作台或运行策略时不安装开发技能。',
  source: 'runtime',
  invocation: { modelInvocable: true, userInvocable: true },
  content: `# 开发 dsh-invest 插件

1. 按任务选技能。工作台页面、导航、看板和已有数据的场景订阅用 \`writing-dsh-invest-app\`。
   新增行情源、K 线、报价、外部接口或数据集用 \`writing-dsh-invest-provider\`。两种任务都涉及时分别检查。
2. 先查当前会话的技能目录。已列出的用 \`skill({name})\` 按完整名称加载。目录里没有时，
   再检查项目和用户技能目录中的 \`.agents/skills/<name>/SKILL.md\`。能读取就直接使用，不重复安装或覆盖本地改动。
3. 仅当所需技能缺失，且允许联网和执行命令时，在用户项目根目录尝试对应的一条命令。只安装缺少的技能。

\`\`\`sh
npx --yes skills add LinXueyuanStdio/dsh-invest-skills --skill writing-dsh-invest-app --agent universal --copy -y
npx --yes skills add LinXueyuanStdio/dsh-invest-skills --skill writing-dsh-invest-provider --agent universal --copy -y
\`\`\`

4. 安装后核对文件，先读对应的 SKILL.md 再开发。会话目录未刷新时直接读项目里的文件。
   如果安装失败或没有执行权限，说明具体原因和对应命令，可从 https://github.com/LinXueyuanStdio/dsh-invest-skills 读取同名技能。
   不要假定安装成功，不运行缺失的脚本。
5. 新项目按技能说明选择 app、provider 或 dataset 模板。以 SKILL.md 所在目录为基准定位脚本，
   在用户项目中创建插件，无需克隆工作台。已有插件直接修改，保留用户代码。运行相关测试，说明本地加载方法和未验证项。
`,
} as const;

/**
 * 逐份注册运行时技能。
 * @param service - `ctx.skills` 的值。
 * @param log - 诊断出口。
 * @returns 幂等 disposer；单份注册失败不影响其他技能。
 */
export function registerInvestSkills(service: unknown, log?: InvestLogger): () => void {
  const out = log ?? createLogger(undefined, 'dsh-invest');
  const skills = typeof service === 'object' && service !== null ? service as Partial<SkillsLike> : {};
  if (typeof skills.register !== 'function') {
    out.info('skills 服务不可用，运行时技能未注册（动作面不受影响）。');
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
  register(DEVELOPMENT_SKILL);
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
