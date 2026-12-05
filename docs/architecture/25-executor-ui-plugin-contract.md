# 25 · Executor UI 插件契约

> **裁定（2026-11）**：下单 ticket、持仓卡、挂单卡不再由核心按 `kind` 写死
> 四种形态；executor provider 的 **client 半**可以按 `(pluginId, kind)` 注册
> 自己的组件，核心保留通用回退。组件的唯一写权限是 **action intent**：提交、
> 风控、审批、幂等、错误处理仍由 session-ui / core 一条路负责。
>
> 这是一次**刻意反转**：此前 §05 的「UI 不直接读 executor 插件」在只有四个通用
> 品种时成立；预测市场、期权、券商算法单的字段与操作已经不是同一张表单能覆盖
> 的。UI 仍不读 provider 的 host 实现，只读 provider client 半注册的 React 组件。

## 1. 为什么是“注册组件”，不是“注册 schema”

schema 只能表达字段，不能表达：

- 币安永续的 reduceOnly / 杠杆 / 强平；
- 预测市场的 outcome 选择与赔付曲线；
- 券商的整手、T+1、涨跌停与算法单；
- 同一个 executor 在 paper / live 下不同的可用性提示。

所以契约给的是**组件**，由 provider 自己决定布局、字段与交互。核心只规定
入参、出口 intent、解析键与回退。

## 1.1 与 ui-chat 的关系

设计取其 **keyed renderer + seat + fallback**，不取其 Cordis slot 的持有方式：

- ui-chat 把每种节点注册成 `conversation.chat.node` 的一个 key
  (`register-node-renderers.ts`)，seat 在 `ChatView` 里按 node kind 选；
  我们按 `(pluginId, kind)` 选，`kind` 缺席是通配，最后回退通用组件。
- ui-chat 的 slot 组件通过 `renderSlot` props 拿到子席位；我们的 session-ui
  是页面栈里的普通 React 组件，没有 slot props。因此把「按 key 解析 + 回退」
  收进一个纯客户端注册表，而不是伪造一个 slot seat。
- ui-chat 的组件能拿到宿主 stores；我们的贡献组件只拿只读 view + 明确列出的
  回调/intent，写权限不外溢。

参考位置（`references/deepseek-harness`，只读）：
`packages/client/ui-chat/src/client/chat/register-node-renderers.ts`、
`packages/client/ui-chat/src/client/contract/slots.ts`、
`packages/client/ui-chat/src/client/chat/ChatView.tsx`；
`ui-conversation` 的 `conversation.view` 是对「keyed 注册 + seat」的另一处使用。

## 2. 包与解析键

新包 `dsh-invest-executor-ui` 是**契约 + 进程内注册表 + 共享卡片骨架**（订单卡 / 持仓卡 / 成交回单卡）：

- `registerExecutorUi({ pluginId, kind?, Ticket?, PositionCard?, OrderCard? })`
- `resolveExecutorUi(pluginId, kind)`：精确 `kind` → 该 plugin 的通配 →
  **provider 前缀**（`ccxt.*` / `eastmoney.*` / `infoway.*`，最长前缀优先）→
  全局 `*` → 调用方回退通用组件。长尾 CCXT 交易所不必逐个登记。
- 同一个键可以分多次注册不同切面；同一个切面重复注册抛
  `duplicate-executor-ui`。
- 注册表挂在 `globalThis[Symbol.for('dsh-invest.executor-ui/v1')]`：provider
  client bundle 与核心 client bundle 各自打包本包，模块级 Map 会是两份，只有
  共享一个全局表注册才能传过去。
- 成交历史用 `FillCardFrame`（只展示、不发动作、没有 provider 注册切面）：
  成交字段与场馆无关，也不需要撤单/平仓这类意图，session-ui 直接传入
  `FillView` 与场馆的字母标记/品牌色即可。没有注册 `OrderCard` 的 executor
  仍回退记录的通用紧凑行。

解析顺序（ticket 为例）：

```
resolveExecutorUi(pluginId, kind).Ticket
  ?? resolveTicketVariant(pluginId, kind)   // 旧 variants.ts，兼容期保留
  ?? Ticket                                 // 通用回退
```

## 3. 接口

```ts
interface TicketUiProps {
  executor: ExecutorView; account: AccountView;
  action: ActionView;                        // 原始动作 + capabilities
  instruments: readonly { symbol; label? }[];
  seed?: TicketSeed;                          // 来自持仓的预填
  position?: { instrument: string; qty: string };
  book?: OrderBookLevel[];
  // `market` 是 `executor.marketType`（spot / linear-usdt / stock / prediction…）：
  // 盘口的市场身份不完全由 ticker 决定（长桥只认 stock、Polymarket 只认 prediction），
  // 缺了它宿主判 not-covered；它缺席（执行器已不在注册表）时票据不订盘口。
  loadBook?: (venue, instrument, market) => Promise<OrderBookLevel[]>;
  subscribeBook?: (venue, instrument, market, onLevels) => () => void;
  subscribeTicker?: (venue, instrument, market, onTick) => () => void;
  subscribeMarkPrice?: (venue, instrument, market, onPrice) => () => void;
  subscribeFundingRate?: (venue, instrument, market, onRate) => () => void;
  disabled?: boolean;
  onPickSymbol?: (current: string) => Promise<string | undefined>;
  submit(intent: TicketIntent): void;        // 只给动作名 + 参数
}

interface PositionCardUiProps {
  executor; account; position;
  onAction?(intent: { kind: 'close' | 'protect'; position }): void;
}

interface OrderCardUiProps {
  executor; account; order;
  onAction?(intent: { kind: 'cancel'; order; actionName?; args? }): void;
}
```

- provider **自己拥有 model 与表单状态**：可以像 Binance 一样用通用 `createTicketModel`，
  也可以像 Longbridge 的 `stock` 一样完全不使用通用模型。核心不再先 `createTicketModel`，
  否则未知 kind 会在插件拿到 action 之前就被降级成 no-ticket。
- `TicketIntent = { actionName, args }`；session-ui 补 `actionId/actor/admission/
  target` 后交给现有的提交路径。
- 持仓卡的 close/protect 只把请求交回 session-ui（现有 `onPositionAction`
  会切换执行器、切到下单 tab、写入 `ticketSeed`）；卡片自己不下单。
- 挂单卡的 cancel 由 session-ui 找可用的 `order.cancel`（或 provider 指定的
  `actionName`）并提交；卡片自己不发请求。
- 卡片必须保留通用卡片的 `data-*` 钩子（`data-pos-row`、`data-pos-action`、
  `data-dock-order-row`、`data-order-status`），e2e 与宿主菜单靠它们定位。

## 4. provider 怎么接

以 Binance、Longbridge、CCXT、Eastmoney、Infoway 为参考实现：

```ts
// integrations/dsh-invest-provider-binance/src/client/index.tsx
export function apply(ctx) {
  const register = () => {
    const dispose = ['perp', 'spot'].map(kind => registerExecutorUi({
      pluginId: 'binance', kind,
      Ticket: BinanceTicket,
      PositionCard: BinancePositionCard,
      OrderCard: BinanceOrderCard,
    }));
    return () => dispose.forEach(fn => fn());
  };
  ctx.effect(register, 'binance:executor-ui');
}
```

- provider 的 `package.json` 增加 `"exports": { "./client": "./lib/client.js" }`
  与 `"dsh": { "client": { "platform": "web" } }`，构建产出一个 CJS factory
  `lib/client.js`；host 半不变。
- provider 直接 import `dsh-invest-executor-ui`（用户裁定的注册面），不通过
  `ctx.invest`；本包只包含类型 + 注册表，不把 session-ui 拖进 provider。
- 组件可以用内联样式或自己的 CSS；宿主 token 通过
  `var(--dsw-alias-*, fallback)` 读取。盈亏的涨跌色统一读
  `var(--dsh-invest-up|down, fallback)`（用户选的「红涨绿跌 / 绿涨红跌」），
  状态色仍走 `--dsw-alias-state-success|error-*`。
- 订单卡与持仓卡现在都走共享骨架：`OrderCardFrame` / `PositionCardFrame` / `FillCardFrame`
  自带 `ensure*Styles(document)` 的按 document 注入（与 session-ui 的 `styles.ts` 无关），
  provider 的 wrapper 只传 `venue`（字母 mark / accent / 展示名）。这样五个 provider
  不再各写一套字段顺序；差异只剩场馆身份。成交历史没有 provider wrapper：
  session-ui 用 `venue.ts` 的字母标记与品牌色直接渲染 `FillCardFrame`。
- 成交回单卡与订单历史的紧凑卡共用一套密度与色义：13px ticker、11.5px
  数量@价格、9–9.5px 标签；方向色只出现在方向文字，完成印章保持中性，
  外部/对账来源用独立小签，不与印章抢色。

## 5. 回退与渐进迁移

- 没有注册的 executor 仍走通用 Ticket、通用持仓卡、通用挂单卡。
- 已注册：Binance（USDT 本位永续用专属表单：开仓/平仓、杠杆、可用保证金、
  最优价、仓位比例、开多/开空、TP/SL 与 GTC；盘口带资金费率/倒计时与最新/标记价。
  资金费率/标记价走 provider 自己的 `binance:premium-index` dataset（宿主 2s 轮询
  REST），因为部分网络下期货 WS 的 markPrice/ticker 频道没有帧、只有 depth 有帧。
  现货与币本位反向永续用通用 model + 账户条）、Longbridge
  （hk，自建港股表单）、CCXT（`ccxt.*` 前缀；perp/spot 用通用 model，其他市场用最小表单）、
  Eastmoney（`eastmoney.*`，A 股/ETF 整手与 T+1）、Infoway（`infoway.*`，
  九市场最小表单）。
- 旧 `dsh-invest-executor-ticket` 的 `registerTicketVariant` 保留为兼容层；
  新代码只用 `dsh-invest-executor-ui`。
- 所有 provider 都只注册组件，核心不 import 任何 provider。

## 6. 验证

- `dsh-invest-executor-ui`：精确 kind、通配回退、分切面注册、重复注册、disposer；
  `OrderCardFrame` / `PositionCardFrame` / `FillCardFrame` 的字段、空值、动作与主题方向色。
- `dsh-invest-executor-session-ui`：注册组件覆盖通用组件；ticket intent 被包成
  带 target 的 ActionCall；持仓卡 close 只回调、不直接提交；成交历史画共享回单卡，
  执行器/账户缺席时回退通用紧凑行。
- Binance：client 半注册 perp/spot 三件套，disposer 后解析为空。
- Longbridge：client 半注册 stock/hk 三件套；重复 apply 幂等，disposer 后解析为空。
- CCXT / Eastmoney / Infoway：前缀注册，任意 `ccxt.*` / `eastmoney.*` / `infoway.*`
  venue 都能解析；disposer 后解析为空。
- e2e：`31-executor-session-dock` 在真实 DSH 里验证 Binance 持仓卡的
  `data-pos-action` 与 ticket 种子；截图 `us-dock-order.png`、
  `us-dock-positions.png`。

## 7. 未决

- 每个 provider 的 CSS 由谁注入？订单卡/持仓卡已由共享骨架自己注入；provider
  自定义卡片仍可用内联样式，核心不接 CSS。
- 契约版本号：`Symbol.for(.../v1)`；破坏性字段变更要升 v2，不能静默改形状。
- 旧 `variants.ts` 何时删除：等所有注册方迁到 `dsh-invest-executor-ui` 后。
