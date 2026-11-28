# 盘口 tab 与 header 报价：tab 只订 orderbook，header 订 ticker

> **2026-11-27 起局部被取代**：盘口 tab 已改成「五档 + 逐笔」双栏，见
> [2026-11-27-orderbook-tab-trades-design.md](./2026-11-27-orderbook-tab-trades-design.md)。
> 本文的 header `ticker` 迁移、depth 分支删除、`core:depth` id 不变仍然有效；
> 「不做逐笔」那条非目标作废。

Status: draft（等确认）
日期：2026-11-26
范围：核心的「标的详情」链路（`packages/dsh-invest`）+ 腾讯/东财的 ticker 通道。

## 1. 结论

盘口 tab 只展示 orderbook（档位），不再重复 header 已经展示的报价摘要。
header 的报价改订 **`ticker`**（单标的市场通道），不再用 `quotes` 批量视图。

由此拆成两条订阅：

- **盘口 tab → `orderbook`**：只在 tab 激活且实例可见时订阅；只取 `bids/asks/asOf`
  与可选的 `marketClosed/stale`。
- **header → `ticker`**：实例可见时订阅；价格、涨跌、今开/最高/最低/昨收/成交量/
  成交额都由它供。

A 股目前**没有** ticker 通道（腾讯/东财只声明了 orderbook）。要让 header 真正走
ticker，必须给腾讯与东财各加一个 ticker 通道；这是本方案的主要新增工作。

同时删掉 detail 的 depth 分支：`deps.stream.subscribe(section:'depth')`、
`GET /dsh-invest/detail/:venue/:ticker/depth`、`DetailApi.depth`、`loadSection('depth')`
以及 `DETAIL_SECTIONS` 里的 `depth`。`quotes` / `QuoteRow` 完全不动。

## 2. 问题与意图

现在盘口 tab 的九宫格和 header 的 facts 是同一份数据：controller 把
`market.book()` 的 `DepthSnapshot` 塞进 `sections.depth`，header 和 tab 各画一遍
（`instrument/builtin/layout.tsx:29-45`、`detail-section-body.tsx:537-603`）。
结果是：

- 盘口 tab 变成「第二块报价面板」；
- 非 A 股源的 orderbook 只有档位，九宫格只能显示 `—`；
- 只要实例可见就订 orderbook（哪怕在看资讯），A 股按 3s 轮询；
- 没有盘口时，用户看到的是 HTTP depth 的「已退场」文案。

意图：header 负责「这只标的现在多少钱」，用单标的的 ticker；盘口 tab 负责
「买卖盘长什么样」，用 orderbook。

为什么不继续用 `quotes`：

- `quotes` 是**批量视图**：5s 地板、按批缓存，单只标的也走批量的节奏；
- Binance 的 `QuoteFacet` 背后是**全市场** `ticker/24hr` 快照，为一只标的每 5s
  拉全量；
- `QuoteRow` 的字段是给自选表设计的，没有今开/最高/最低，补它要改报价契约；
- 这些都不是 header 需要的语义：header 要的是一只标的的实时报价。

## 3. 目标 / 非目标

目标：

1. 盘口 tab 只画档位，不再出现 header 已有的报价摘要。
2. 盘口 tab 的订阅只在激活时存在，切走即退订。
3. header 的价格与 facts 来自 `ticker`，不再依赖 orderbook 载荷。
4. A 股（腾讯/东财）具备 ticker 通道；能拿到价的标的 header 不再只靠 `quoteHint`。
5. detail 的 depth 分支（流、HTTP、section）全部移除。
6. 缺数据时不出现永久转圈：每个状态都有可断言的文案与重试。

非目标：

- 不改 `quotes` 的契约与实现；自选/首页不受影响。
- 不收敛 orderbook 的 wire 类型（`DepthSnapshot` 仍是 provider 载荷）。
- 不做逐笔、分时、十档、下单联动。
- 不改执行会话盘口（`executor-session-page` 继续用 `market.book`）。
- 不给没有 ticker 的源伪造 ticker（Polymarket、Infoway 等）。
- 不把腾讯 ETF（5/1 开头）纳入 ticker/orderbook（见 §5.7）。

## 4. 现状

### 4.1 ticker 覆盖

| venue | ticker | 上游 | 可用字段 |
|---|---|---|---|
| `binance` / `binance-testnet` | ✅ | WS `@ticker` | last/bid/ask/changePct/baseVolume/quoteVolume |
| `ccxt.*`（`hasWatchTicker`） | ✅ | ccxt Pro `watchTicker` | last/bid/ask/changePct/baseVolume/quoteVolume |
| `longbridge` | ✅ | SDK `setOnQuote` | last/open/high/low/volume/turnover |
| `sina.futures` | ✅ | WS | last/changePct（部分服务有开高低） |
| `tencent`（0/3/6） | ❌ | 只有 orderbook 轮询 | — |
| `eastmoney.*` | ❌ | 只有 orderbook 轮询（且只给 ETF） | — |
| `infoway.*` | ❌ | 只有 orderbook 轮询 | — |
| `polymarket` | ❌ | 只有 orderbook/trades | — |
| `fmp` / `sse` / `szse` / 指数等 | ❌ | 无 stream | — |

腾讯/东财的 stream 切面目前是 `channels: ['orderbook']`
（`tencent-finance/src/host/orderbook-stream.ts:53`、
`eastmoney/src/host/orderbook-stream.ts:52`）。

### 4.2 header 现在的来源

- 价格/涨跌：`instance.tsx:236-240` 读 `depthOf(state.sections.depth)`；
- facts：`layout.tsx:29-45` 读同一份 depth；
- 名称：`applySuccess` 从 depth 载荷取 `name`（`controller.ts:229-234`）。

### 4.3 盘口覆盖

| venue / 标的 | orderbook | 载荷摘要 |
|---|---|---|
| `tencent:*`（0/3/6） | 3s 轮询，5 档 | 完整 `DepthSnapshot` |
| `tencent:*`（5/1 ETF） | `not-covered` | — |
| `eastmoney.*.etf` | 3s 轮询，5 档 | 完整（无 `marketClosed`） |
| `eastmoney.*.stock` | `not-covered`（只给 ETF） | — |
| `binance` / `ccxt.*` / `longbridge` / `polymarket` | 推送 | 只有档位 + `asOf` |
| `infoway.*` | 3s 轮询，5 档 | 档位 + `timezone` |

### 4.4 NeedBus 没有 ticker need

`client/mux/needs.ts:18-80` 的 `Need` 只有 `price` / `quote-batch` / `bars` /
`orderbook` / `trades` / detail 三类 / session 两类 / dataset。要按语义组合 ticker，
得补一个 `kind: 'ticker'`。

## 5. 方案

### 5.1 盘口 tab：`orderbook`，激活时订阅

`core:depth` 的 id 与标题保持不变（持久化 tab、插件的 tab filter 都不动），
正文换成新的 `BookBody`：

- 用 `useDataNeed<DepthSnapshot>({ kind:'orderbook', venue, symbol, family?, contract? },
  { active: ctx.visible })`。
- `venue/symbol/family/contract` 复用 `instrument/market.ts` 的 `marketOfTicker`
  解析：永续身份在 **ticker 前缀**里（`binance:linear-usdt:BTCUSDT`），不是
  `target.market`；`target.market` 只作为无前缀时的补充，都没有才落 `spot`。
  订阅时 `symbol` 用去掉市场前缀的 ticker。
- 不传 `depth`，各源按默认 5 档。
- 组件卸载即退订；隐藏实例 `active:false`。

内容：

```
卖5  10.05  1,200  ███
…
卖1  10.01    300  █
──── 买一 9.99 / 卖一 10.01 / 价差 0.02 (0.20%) ────
买1   9.99    800  ████
…
买5   9.95    200  █
更新 14:32:05   [休市] [非实时]
```

- 中间条只放**买一/卖一/价差**（orderbook 派生），不放最新价（header 有）。
- 底部只放数据时间与 `stale`/`marketClosed` 标记。
- `bids` 买一→买五，`asks` 卖五→卖一；数据条宽度按本侧最大量归一。

### 5.2 header：`ticker`

- `View` 里 `useDataNeed<StreamTicker>({ kind:'ticker', venue, symbol, family?, contract? },
  { active: state.visible })`，把结果投影成新的 `DetailQuote` 放进
  `DetailContext.quote`：

  ```ts
  interface DetailQuote {
    price?: number; changePct?: number; change?: number;
    prevClose?: number; open?: number; high?: number; low?: number;
    volume?: number; amount?: number; asOf?: number;
  }
  ```

- `venue/symbol` 必须**规范化**：`parseDetailSymbol` 会把 venue 小写，但
  `target.instrumentId` 本身不会（Vela 给的是 `BINANCE:BTCUSDT`）；直接拿原 id
  订阅会在 Hub 的 venue 表里 miss。永续的市场前缀保留在 ticker 里，经
  `marketOfTicker` 拆成 family/contract。
- `parts.price()` 与 `StandardLayout` 的 facts 读 `ctx.quote`；没有时退回
  `ctx.quoteHint`（首屏价格），再没有就 `—`。
- facts 仍是六项：今开/最高/最低/昨收/成交量/成交额。字段缺席显示 `—`，不补 0；
  不从涨跌幅反推昨收（「昨收」与「24h 前价」不是一回事）。
- 名字不来自报价：保留调用方给的名字与 `profile.title`；agent 直接打开的实例
  退到代码。这是接受的降级，不扩 ticker 载荷。
- 没有 ticker 的 venue（Polymarket/Infoway/部分 ETF）header 只显示 `quoteHint`，
  不画错误条。

### 5.3 A 股 ticker：给腾讯/东财补通道

**腾讯（2026-11-26 落地时改）**：两条通道**各一条按标的的连接**
（`tencent#ticker#<symbol>` / `tencent#orderbook#<symbol>`），不共用。盘口那条要拿
名称与五档、还会在失败时回退，ticker 只读报价；分开后一条出问题不连累另一条。
代价是两个都在订时是两次上游请求 —— 接受。

- `caps.channels = ['ticker','orderbook']`；connKey 带通道；
- ticker 读 `qt.gtimg.cn` 的全量报价，只解析报价字段；`q=s_<code>` 简版没有开高低 /
  昨收，不用它；
- 间隔按通道：ticker 5s、盘口 3s；`subscribe/unsubscribe` 维护各自的主题；
- `unwatch: true`；行情时间不再前进（休市 / 午休 / 停牌）时降到 60s，不清空最后一帧。

**东财**：ticker 与 orderbook 用**不同 connKey**（`#ticker#` / `#orderbook#`），
由同一个切面按 `spec.channel` 分支：

- ticker 读 `push2/stock/get` 的报价字段，允许 stock 与 ETF；
- orderbook 保持现状（只 ETF，五档）；
- 分开的原因：东财的 orderbook 对股票是 `not-covered`，共用一个连接会让一条
  orderbook 订阅把 ticker 一起拖垮。

**覆盖**：

- 腾讯：0/3/6 开头的 A 股；5/1 开头的场内基金仍不提供（与现状一致）；
- 东财：5 个 A 股 venue（sh/sz/bj × stock/etf）都提供 ticker；orderbook 仍只 ETF。

### 5.4 `StreamTicker` 补字段

`shared/invest/stream.ts` 的 `StreamTicker` 加四个可选字段：

```ts
readonly open?: number;
readonly high?: number;
readonly low?: number;
readonly prevClose?: number;
```

provider 填充：

- 腾讯 ticker：`last/prevClose/open/high/low/changePct`，`baseVolume`=成交量（股，
  按现有 `totalVolumeOf` 折，科创板 688/689 已是股，其余 ×100），`quoteVolume`=
  成交额；
- 东财 ticker：`f43/f60/f46/f44/f45/f170`，`f47`（手）×100 → 股，`f48` → 成交额；
- Binance `tickerPayload`：`@ticker` 的 `o/h/l`；
- CCXT `tickerPayload`：`open/high/low`；
- 长桥：payload 已有 open/high/low，只补类型；
- 新浪期货：按三套列序补 open/high/low/prevClose（已有 prevClose，只补类型与字段）。

`baseVolume` 仍是「基础资产量」：A 股是股，币是币。界面按「股/份」或币种展示。

### 5.5 删除 depth 分支

- `shared/detail.ts`：`DETAIL_SECTIONS` 去掉 `depth`；`DetailSection` 只剩
  `news/announcements/profile`。`DepthSnapshot`/`DepthLevel` 留在原处
  （orderbook 载荷继续用）。
- 客户端：删 `DetailApi.depth`、`loadSection('depth')`、`TTL.depth`、
  `sections.depth`、`depthOf`、controller 的 `bookOff/bookAvailable/bookUnsupported/
  depthClosed`、`desiredSections` 里的 depth、`createMuxDetailPort` 的 depth 映射与
  `detailFrameOf`。
- 宿主：删 `routes.ts` 的 depth 分支（未知 section 走既有 404）、`host/detail/service.ts`
  的 depth TTL/live 分支、`host/mux/kinds/detail.ts` 的 depth 拒绝分支、`actions.ts`
  的 depth 拒绝（section 已不在闭集，按未知参数处理）。
- `detail.read` 动作的 section 参数收窄为三个；`depth` 报 `bad-args`。
- `NeedBus` 的 detail need 不再有 depth 回退。

### 5.6 状态与失败

- 盘口 loading：「正在读取盘口…」；10s 内没有首帧转「暂未收到盘口，可重试」。
- 盘口 empty：「暂无盘口数据。」error 按 `code` 给可读文案，全部带重试。
- `marketClosed`：由 provider 降频到 60s，tab 保留最后一帧并显示「休市」；不做
  客户端退订（否则收盘后会错过下一个交易日）。
- `stale`：payload 的 `stale` 优先，其次 `meta.stale`。
- 没有 mux transport：NeedBus 暴露连接状态，盘口 tab 显示「行情未连接」+ 重试。
- header：ticker 未就绪/不可用时静默退回 `quoteHint`，不显示错误条（它是展示面，
  不是可操作的读取面）。

### 5.7 覆盖缺口（明确不做）

- 腾讯 5/1 开头 ETF：没有 ticker/orderbook（上游 quote 是否支持场内基金未验证，
  不猜）；ETF 详情 header 只显示 `quoteHint`。
- Infoway：只有 orderbook，没有 ticker；这些市场的 header 只显示 `quoteHint`。
- Polymarket：只有 orderbook/trades；header 只显示 `quoteHint`。
- 指数/FMP/SSE/SZSE 等无 stream：同上。
- **family 不是 spot、ticker 又不带市场前缀的 venue（长桥港美股）**：客户端目前的
  默认 family 是 `spot`，长桥的 stream 声明 `markets: ['stock']`，订阅会在 Hub
  的能力检查处得到 `not-covered`。这不是本次引入的（现有 orderbook 同样过不去），
  但意味着长桥的 header 只有 `quoteHint`。修它需要一个「按 venue 声明解 family」
  的客户端步骤，单独排期。

## 6. 备选方案（已排除）

- **A. 只改渲染**：删九宫格，header 继续吃 `sections.depth`。改动最小，但盘口 tab
  仍会被 header 拖着在非激活时轮询，非 A 股 header 仍空。
- **B1. 只用 ticker，不给 A 股加通道**：改动小，但 A 股（本仓库的主场景）header
  会从「A 股盘口摘要」退化成只有 `quoteHint`，facts 全空。不采用。
- **C. header 用 quotes**：批量视图的 5s 地板、Binance 全市场快照、`QuoteRow`
  缺字段，语义与成本都不合适；且用户已明确 header 用 ticker。
- **B2（采用）**：tab 只订 orderbook；header 订 ticker；给 A 股补 ticker 通道。
  多了一层 provider 工作，但换来统一语义与 A 股不退化。

## 7. 影响面

核心：

- `shared/invest/stream.ts`、`shared/detail.ts`
- `client/mux/needs.ts`（新增 ticker need）
- `client/instrument/{types,controller,market,instance}.tsx`
- `client/instrument/builtin/{layout,tabs}.tsx`
- `client/detail-{api,stream,model}.ts`、`client/detail-section-body.tsx`
- `host/detail/{routes,service,actions,selection}.ts`、`host/mux/kinds/detail.ts`

provider：

- 腾讯：`host/orderbook-stream.ts` 扩成 quote 轮询（ticker/orderbook 各一条连接），
  复用 `detail.ts` 的快照；
- 东财：`host/orderbook-stream.ts` 加 ticker 分支 + ticker reader（stock+ETF），
  connKey 分通道；
- Binance / CCXT / 长桥 / 新浪：ticker payload 字段与类型。

测试与文案：

- `tests/client/instrument-*.spec.*`、`tests/client/mux/needs.spec.ts`
- provider 的 `orderbook-stream.spec` / `index.spec` / `stream.spec`
- i18n 字典（盘口空态/错误/休市/未连接）
- e2e `stock-detail/13-binance`（去掉 `stock-detail-last` 断言）、`14-ccxt`；
  「切到资讯后退订」用 `tests/client` 的 fake transport 断言 `sub.stop()`，
  不改 `/health.mux`（全局 logical 计数会随 header 的 ticker 一起变，做断言必 flake）
- 文档：`docs/architecture/29-realtime-topology.md`、`30-market-channel-coverage.md`、
  `06-plugin-contract.md`、`23-stock-market-migration.md`；CHANGELOG

## 8. 兼容与迁移

- `core:depth` tab id 不变；持久化的 tab 继续命中。
- `DETAIL_SECTIONS` 少一个值是**公开类型变更**：插件若读 `ctx.sections.depth`
  会编译失败（仓库内没有）。写进 CHANGELOG 的 Breaking。
- 旧客户端请求 `/detail/.../depth` 仍得到 404（之前也是 404），只是文案变成
  「未知的 section」。
- 腾讯/东财新增 ticker 是**能力新增**：`/sources` 的 `channels` 会多一项；旧客户端
  不读它，旧宿主不提供它（新客户端 + 旧宿主时 header 静默退回 `quoteHint`）。
- `StreamTicker` 只增字段；旧 provider 不填就是缺席。

## 9. 落地顺序

1. **ticker 契约与 need**：`StreamTicker` 加 open/high/low/prevClose；
   `NeedBus` 加 `kind:'ticker'`；现有 ticker provider 补字段。
2. **A 股 ticker 通道**：腾讯/东财都按通道分开连接；provider 测试先绿。
3. **header 切 ticker**：`DetailContext.quote`、`useDataNeed` ticker、
   layout/header 改用；此时 depth 仍在，作为回退（ticker → depth → hint）。
4. **盘口 tab 换 orderbook**：`BookBody` + `useDataNeed`，controller 停订 orderbook。
5. **删 depth**：契约、端口、HTTP 路由、controller/model/TTL/actions。
6. 文档、e2e、CHANGELOG。

每一步都能单独跑通；第 3/4 步先于第 5 步，避免 header 空窗。

## 10. 依赖与风险

- **A 股 ticker 的上游行为**：腾讯的 qtf 快照与东财的 `stock/get` 都已经在盘口
  reader 里用过；ticker 复用同一份解析，不引入新端点。东财的 ETF 成交量单位是手
  （×100），股票同样是手，换算只留一份。
- **分开连接的代价**：腾讯与东财的 ticker/orderbook 各一条连接；盘口 tab 打开时
  一个标的有两条轮询。换来的是盘口失败（含股票 `not-covered`）不连累 ticker。
- **休市**：A 股收盘后仍需要能拿到「最后一帧」；轮询降频而不是停表，否则页面
  常开会错过下一个交易日。
- **24h 口径**：Binance/CCXT 的 open/high/low/volume 是 24h 统计，header 的
  「今开/最高/最低/成交量」在加密下是近似语义；不提供 prevClose 就不画「昨收」。
- **字段缩水**：Polymarket/Infoway/腾讯 ETF 等没有 ticker，header 只剩
  `quoteHint`；这是诚实降级，不补 0。
- **无 mux**：需要给 NeedBus 一个可读的连接状态，否则盘口 tab 会永久 loading。
- **公开契约**：`DetailSection` 收敛是 breaking；第三方插件若引用 depth 需要迁移。

## 11. 未决

- 腾讯 5/1 开头场内基金的 ticker 是否要接（需要先验证上游字段与单位）。
- 盘口 tab 中间条是否保留「买一/卖一/价差」；不保留也不影响订阅集。
- header 是否需要「休市/延迟」标记（当前 ticker 载荷没有这些字段）。
- `core:depth` 这个历史 id 将来是否重命名为 `core:book`（本次不改）。
