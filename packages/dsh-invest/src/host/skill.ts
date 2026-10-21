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

/** skill 名。改它等于换入口，用户 `/name` 调用也会断。 */
export const SKILL_NAME = 'dsh-invest-trading';

/** 目录里给模型看的一句话（有长度上限，写最关键的那句）。 */
export const SKILL_DESCRIPTION =
  '当用户想「开始交易 / 帮我交易 / 建个策略跑一下」时使用：打开投资面板、补齐数据源与交易账户、'
  + '建策略、跑 paper Run、按风控要求下单。所有操作都由你用 invest_action 完成，不要让用户去点界面。';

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

标准顺序：**开面板 → 读现状 → 只问缺的 → 建账户（带上限）→ 建策略（写正文）→ 建 Run →
下单 → 收尾**。paper 是默认；live 只有用户明确要求时才碰。

## 0. 先把面板打开（第一步就要做）

\`\`\`
invest_action { "name": "list_actions", "args": { "auto_open_path": "strategy" } }
\`\`\`

这会打开右侧栏的 dsh-invest 面板（path \`strategy\` = 投资/交易工作区），同时返回
\`actions\` / \`client.paths\` / \`engines\`。**每次开始新的交易任务都先调它**：
清单是运行期事实，用户可能刚装/禁了子插件。

## 1. 摸清现状（一次读完；能读的别问，偏好留到下一步）

\`\`\`
invest_action { "name": "account.list" }
invest_action { "name": "strategy.list" }
invest_action { "name": "settings.get" }
invest_action { "name": "source.list" }
\`\`\`

判据：

- **有没有 paper 账户 / 策略**：没有就建（第 3、4 步）。
- **数据源配没配**：只在真的取不到行情时才处理（第 5 步）。
- 读完把结论用一句话告诉用户（「现在没有账户，也没有策略；数据源是 binance」），
  不要让他替你去查。

## 2. 缺什么问什么（\`ask_user_question\`，一次一条）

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
  发起它，也不能替人回答（见第 8 步）。

\`\`\`
ask_user_question { "questions": [{
  "id": "symbols", "header": "标的",
  "question": "这台账户允许交易哪些标的？（白名单为空时任何订单都会被拒）",
  "options": [{ "label": "BTC/USDT" }, { "label": "ETH/USDT" }]
}] }
\`\`\`

## 3. 缺账户就建（paper 默认；上限属于策略规则配置）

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
  **之后用 \`strategy.update\` 补 \`riskRuleConfig\`，不要重建账户或 Run**。
- testnet/live 需要 \`executorId\`（用 \`executor.list\` 查，它会一并告诉你该执行器要哪几个
  凭据字段）+ \`credentials\`。建 live 账户前先 \`network.egress_ip\` 拿到出口 IP，
  让用户把它填进交易所的 API Key 白名单 —— 不填那一步，密钥第一次用就会被拒。
  ⚠️ 凭据会留在会话记录里 —— 先告诉用户这件事，再问要不要继续。
- 建完把 \`id\` 记下来：下一步的 Run 要用它。

## 4. 建策略（顺便写交易逻辑）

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
  写不出来就回第 2 步问，不要留一份空模板当策略。
- **它会自动挂到当前会话**（\`attach\` 默认 true）。挂载 = 这个会话有权操作它的 Run；
  不挂载的话订单会被 \`strategy-unattached\` 拒掉。
- \`riskRuleId\` 单选一个风控规则（\`risk.list\` 看当前注册表）：
  - \`full-access\`：硬上限内你直接下单。
  - \`human-approval\`：每张单都要人在对话里点一次。**这是下单链路上唯一需要人介入的
    地方**，你没法自己批（没有 \`approval.decide\` 这个动作），也不该反复重试。
  - 插件规则（例如应用层的自动审查）各有自己的判定；\`risk.list\` 会给出 label/description。
  - 规则缺失时 \`run.start\` 返回 \`risk-rule-missing\`；只有人明确同意后才能带
    \`riskRuleId: "human-approval"\` 降级启动，不要自己决定。

## 5. 数据源（只在真的取不到行情时）

判据：\`settings.get\` 里 \`activeProvider\` 为空，或当前启用的源里没有它 → 需要配。
\`source.list\` 看有哪些 venue 可选；它列的是**已注册**的源，所以「列表里没有」时先问
用户要装哪个插件，不要自己编一个 id。
单点开关用 \`source.configure\`，不要手拼整份设置：

\`\`\`
invest_action { "name": "source.configure", "args": { "id": "binance", "enabled": true } }
\`\`\`

要改代理/通用项才用 \`settings.set\`（整份合并写，只需要给你要改的那几项）：

\`\`\`
invest_action { "name": "settings.set", "args": { "settings": { "proxy": { "enabled": true, "url": "http://127.0.0.1:7890" } } } }
\`\`\`

⚠️ **paper 下单不依赖数据源**：没有数据源时账户、策略、Run、下单、成交全都能跑，
缺的只是看盘与数据推送。不要把「没配数据源」说成「不能交易」。

## 6. 跑一个 Run（默认 paper）

\`\`\`
invest_action { "name": "run.create",
  "args": { "strategyId": "strat_btc-breakout", "accountId": "acct_main", "name": "BTC 突破 · 今天" } }
invest_action { "name": "run.start", "args": { "runId": "run_7f2a" } }
\`\`\`

- 给 \`accountId\` = 在账户上跑（模式取账户的）；不给 = 回测（要 \`initialCash\`）。
- \`run.create\` 会把策略挂到你的会话。报告 \`not-operator\` 说明这个 Run 属于另一个会话，
  不要抢，换一个或先 \`run.list\` 看清楚；报 \`strategy-in-use\` 同理（别的会话挂着这条策略）。
- 一个账户同一时刻只能有一个未结束的 Run；\`run-active\` 时先问用户旧的那个怎么处理。
- 启动后：\`run.status\` / \`run.logs\` / \`run.journal\` / \`run.files\` 都能读。

## 7. 数据与叫醒

没有实时推送时，价格来自：

- 你自己喂：\`trigger.observe { instrumentId, price }\`（会触发已挂的 \`trigger.add\`）。
- 或 \`run.journal\` 里已有的成交。

被叫醒时消息形如
\`[dsh-invest signal] price.cross BTC/USDT ... run=run_7f2a: ...\`。
处理顺序固定：**先看事实**（\`run.status\` / \`run.journal\`）→ 再决定 → 才 \`trade.place\`。

## 8. 下单

\`\`\`
invest_action { "name": "trade.place", "args": {
  "runId": "run_7f2a", "instrumentId": "BTC/USDT", "side": "buy",
  "type": "limit", "qty": 0.01, "limitPrice": 60000, "basis": "price.cross"
} }
\`\`\`

- limit 必须给 \`limitPrice\`；market 必须给 \`referencePrice\`。
- 大单/参数没把握时先 \`dryRun: true\`：它只跑前置与风控链，不落盘、不消耗 clientOrderId。
- \`human-approval\` 的 Run：\`trade.place\` 会**停在等人** —— 会话里出现一张「批准 / 拒绝」
  问题卡（和 \`ask_user_question\` 同一套面板，但**由订单门发起，不是你问的**）。
  人在卡上点「批准」才会成交。结果回来之前不要重发；\`approval-unavailable\` 表示这个
  会话没有人机通道，告诉用户打开会话再下，不要换个参数绕过。**不要自己用
  \`ask_user_question\` 去「征求同意」再下单**：那张卡不会替你批单。
- 幂等靠 \`clientOrderId\`：同一张单只会有一次生命，重试请复用同一个 id。
- 工具结果有两种写法，别混：
  - \`失败(码)\`：这次调用没跑成（参数错、没有会话、超时）。
  - \`未完成(码)\`：调用跑成了，但订单没过门。常见码：
    \`symbol-not-allowed\`（白名单）、\`max-order-notional\` / \`max-daily-*\`（上限）、
    \`not-operator\`（换了会话）、\`strategy-unattached\`（策略没挂）、
    \`stale-market-data\`（数据不新鲜，只允许减仓）、\`kill-switch\`（总闸）。
  被拒时读码、按码修，**不要原样重试**。

## 9. 停手与收尾

\`run.kill_switch { runId, latched: true }\` 拉总闸（新开仓会被拒），
\`run.pause\` 暂停，\`run.stop\` 终止。**你比人更早看到失控，所以该拉就拉。**

收尾要报告事实，而不是「好了」：账户（id/mode）、策略（slug/正文位置）、Run（状态/成交数）、
这笔单的结果（成交价/数量/被拒码），以及还能在哪看（Run 页、日志、\`strategies/<slug>/runs/\`）。

## 不要做

- 不要自己批准订单（没有这个动作）；不要把 \`approval\` 这类字段塞进参数，它不存在。
  想做的是**撤回**就用 \`approval.cancel\` —— 撤只会让单不发生，不会替人给出同意。
  live + \`full-access\` 的 \`run.start\` / \`run.resume\` 同样要人在回合里确认一次
  （也是一张「批准 / 拒绝」问题卡）。
- 不要跨会话写别人的 Run（\`not-operator\`）或抢别人挂着的策略（\`strategy-in-use\`）。
- 不要把 API Key / Secret 回显在回复里；它们已经在会话记录里了，别再扩散。
- 用户没要求时不要开 live；默认 paper。
- 不要用 \`settings.set\` 手拼整份设置去开关一个源：用 \`source.configure\`（它只能改已有的源；
  要新增源才动 \`settings.set\`）。
- 不要把 \`ask_user_question\` 和 \`invest_action\` 混起来：前者是宿主工具，后者才是交易动作。
`;

/** skills 服务的最小面（结构类型：不依赖宿主的 dsh-skill 包）。 */
export interface SkillsLike {
  register(skill: {
    readonly name: string;
    readonly description: string;
    readonly whenToUse?: string;
    readonly content: string;
  }): () => void;
}

/**
 * 把 playbook 注册进会话 skill 目录。
 * @param service - `ctx.skills` 的值。
 * @returns 幂等 disposer；服务形状不符时返回空操作。
 */
export function registerInvestSkill(service: unknown): () => void {
  const skills = typeof service === 'object' && service !== null ? service as Partial<SkillsLike> : {};
  if (typeof skills.register !== 'function') {
    console.info('[dsh-invest] skills 服务不可用,交易 playbook 未注册(动作面不受影响)。');
    return () => {};
  }
  try {
    return skills.register({
      name: SKILL_NAME,
      description: SKILL_DESCRIPTION,
      whenToUse: SKILL_WHEN_TO_USE,
      content: SKILL_CONTENT,
    });
  } catch (error) {
    // 同名 skill 被别的来源占住时宿主会抛:少一份说明书不该影响插件。
    console.warn(`[dsh-invest] 交易 playbook 注册被拒:${error instanceof Error ? error.message : String(error)}`);
    return () => {};
  }
}
