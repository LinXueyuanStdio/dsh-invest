# venue manifest：一个身份 + 零到八个切面

> 引用都是仓库根相对路径 + 行号。行号会随代码漂移，它只回答「去哪找」。

切面的数据路径各自成篇：行情 [`bars.md`](./bars.md)、详情/报价/快照/流
[`detail-quote-stream.md`](./detail-quote-stream.md)、执行 [`execution.md`](./execution.md)、
湖在 [`bars.md`](./bars.md) 末节。**scene 与 dataset 不是切面**：它们是另两张注册表
（[`datasets.md`](./datasets.md) / [`scenes.md`](./scenes.md)，注册面在
`packages/dsh-invest/src/host/invest/runtime.ts:184-192`）。

## 1 · 最小形状

```ts
import type { VenueManifest } from 'dsh-invest';
import { marketKey } from 'dsh-invest/identity';   // 值导入，合法

export const acme: VenueManifest = {
  id: 'acme',
  display: { zh: 'Acme 行情', en: 'Acme quotes' },
  assetClass: 'equity',
  marketType: 'stock',
  markets: [{
    family: 'stock',
    display: { zh: '美股', en: 'US equities' },
    symbols: { matches: (s) => /^[A-Z]{1,5}$/.test(s) },
    clock: { timezone: 'America/New_York', sessions: [{ open: '09:30', close: '16:00' }] },
  }],
  facets: {
    history: {
      caps: { timeframes: ['1d'], pageSize: 5000, adjust: ['none'] },
      async fetch(q, port) { /* 见 bars.md */ return { bars: [] }; },
    },
  },
};
```

## 2 · 顶层字段

| 字段 | 必填 | 作用 | 出处 |
|---|---|---|---|
| `id` | ✅ | `/^[a-z][a-z0-9_.-]{0,31}$/`（`venueId` 只 trim，绝不改大小写；`' sse '` 与 `'sse'` 是同一个身份）；图表可见时只用 `[a-z0-9_.]` | `packages/dsh-invest/src/shared/invest/identity.ts:30,104-110`；`packages/dsh-invest/src/shared/invest/validation.ts:98-109` |
| `display` | ✅ | 双语，两条都非空 | `packages/dsh-invest/src/shared/invest/validation.ts:52-59` |
| `description` | | 双语（`describeVenue` 也查） | `packages/dsh-invest/src/shared/invest/manifest.ts:422` |
| `icon` / `links` | | **manifest 顶层字段**，投影到 `/sources` 的**源行**；icon 会 sanitize（8 KB、几何标签白名单），失败开放 | `packages/dsh-invest/src/shared/invest/manifest.ts:423-424`；`packages/dsh-invest/src/host/sources/project.ts:77-85`；`packages/dsh-invest/src/shared/sources.ts:166-182` |
| `assetClass` | | `crypto\|equity\|etf\|fund\|index\|bond\|convertible\|future\|option\|fx\|macro\|prediction`；**缺省会被客户端当 crypto**，于是不进图表选择器（除非 `dynamicScreen`）；且还要有 `catalog` 切面才进得去 | `packages/dsh-invest/src/shared/invest/manifest.ts:428-429`；`packages/dsh-invest/src/client/components/chart-page.tsx:316-326` |
| `marketType` | | `spot\|perp\|future\|option\|stock\|fx`；发现阶段的**粗声明**（进 `/sources` 的 venue 行）。市场身份由 `markets`/`marketKey` 推导，**它不参与** | `packages/dsh-invest/src/shared/invest/manifest.ts:430`；`packages/dsh-invest/src/client/chart/venue-market.ts:8-9` |
| `order` | | 排序权重，进 `/sources` 的源行 | `packages/dsh-invest/src/shared/invest/manifest.ts:431`；`packages/dsh-invest/src/host/sources/project.ts:89` |
| `dynamicScreen` | | 允许「动态选股」入口；也是加密源进图表选择器的**唯一**放行条件 | `packages/dsh-invest/src/shared/invest/manifest.ts:432`；`packages/dsh-invest/src/client/components/chart-page.tsx:316-317` |
| `defaultInstrument` | | 打开图表时的默认标的（`VENUE:TICKER`） | `packages/dsh-invest/src/shared/invest/manifest.ts:558` |
| `aliases` | | 旧 id 的兼容别名；**也参与选择器的 provider 段匹配**，不只是迁移用（`packages/dsh-invest/src/client/components/chart-page.tsx:357-359`） | `packages/dsh-invest/src/shared/invest/manifest.ts:463` |
| `defaultMarket` | | 多市场时 `VENUE:TICKER` 落到哪个市场；缺省 = 「唯一匹配，多个则报错」 | `packages/dsh-invest/src/shared/invest/manifest.ts:435-436`；`packages/dsh-invest/src/host/invest/project.ts:269-277` |
| `markets` | ✅ | 允许为空（**仅** detail-only 源） | `packages/dsh-invest/src/shared/invest/manifest.ts:563-570`；`packages/dsh-invest/src/shared/invest/validation.ts:136-150` |
| `facets` | ✅ | 至少一个 | `packages/dsh-invest/src/shared/invest/validation.ts:179-181` |
| `requiresApiKey` | | 只影响两件事：Vela 的「需要 Key」提示、同 ticker 换源时把要 Key 的源排最后。**它不是凭据注入承诺** —— `q.credentials` 默认不填（`@deprecated`），要 Key 在 facet 里自己 `credentials.resolve`（见 [`05-config-credentials.md`](../05-config-credentials.md) §3.5） | `packages/dsh-invest/src/shared/invest/manifest.ts:455`；`packages/dsh-invest/src/host/catalog/routes.ts:270-275` |
| `plugin` | | 提供它的 npm 包名（`dsh-invest-provider-acme`），非空才算；插件页的行页与 `/provider-status` 按它把 venue/dataset/config 归到包；**不带就没有归属**（不报错，但状态表与「被几张图使用」看不到这个源） | `packages/dsh-invest/src/shared/invest/manifest.ts:445-449`；`packages/dsh-invest/src/shared/invest/validation.ts:59-65`；`packages/dsh-invest/src/host/invest/provider-status.ts:68-79,102-107` |

## 3 · markets[]

| 字段 | 说明 |
|---|---|
| `family` | `MARKET_FAMILIES` 的成员：`spot`/`margin`/`perp`/`future`/`option`/`stock`/`etf`/`fund`/`fx`/`prediction`（`packages/dsh-invest/src/shared/invest/identity.ts:51-56`）。**没有 `linear`/`inverse`** —— 那是 `contract.margin` |
| `contract` | **只有** `perp`/`future`/`option` 允许带；其余家族带上就错（`packages/dsh-invest/src/shared/invest/identity.ts:33,69-80`） |
| `display` | 双语（注册期**不查**这条，`describeVenue` 才查：`packages/dsh-invest/src/testing.ts:138-146`） |
| `symbols` | 显式数组，或 `{ matches(s) }` 纯谓词。**注册期不采样**（`packages/dsh-invest/src/shared/invest/validation.ts` 全篇只采样 `connKey`）；它在每次路由判定时被调用（`packages/dsh-invest/src/host/invest/project.ts:44-49,241-243`），所以仍必须是纯函数、不得联网 |
| `clock` | `{ timezone, sessions[], extended?, holidays? }`；缺省 = 连续市场（`packages/dsh-invest/src/shared/invest/manifest.ts:74`）；`sessions` 必须是数组，否则注册期拒（`packages/dsh-invest/src/shared/invest/validation.ts:142-153`） |
| `tick` | `{ price, amount }` 两个**有限正数**；作目录行 `mintick` 的兜底（`packages/dsh-invest/src/shared/invest/validation.ts:162-167`） |
| `clocks` | 按 ticker 后缀分派的时钟（长桥 `.HK`/`.US`/`.SG`），投影成 `Venue.clockOf`（`packages/dsh-invest/src/shared/invest/manifest.ts:77-83`；`integrations/dsh-invest-provider-longbridge/src/shared/manifest.ts:123`）；每个后缀的时钟形状注册期都查（`packages/dsh-invest/src/shared/invest/validation.ts:156-161`） |

市场键由 `marketKey(family, contract)` 生成（`dsh-invest/identity`，`packages/dsh-invest/src/shared/invest/identity.ts:130-162`），**不要自己拼**：
`stock`、`linear-usdt`、`future-linear-usdt-20261231`、`option-linear-usdt-20261231-100000-C`。重复会被拒（`packages/dsh-invest/src/shared/invest/validation.ts:134-138`）。

**两条时钟口径别混**：

- feed 的时钟**默认周末休市**，`holidays` 只列额外休市日（`packages/dsh-invest/src/shared/venue-clock.ts:26-29`）；
- 湖的 `MarketCalendar` **要求周末也显式列进 `holidays`**（`packages/dsh-invest/src/shared/lake/driver.ts:143-147`）。

## 4 · 八个切面

| 切面 | 点亮什么 | caps | P0 |
|---|---|---|---|
| `catalog` | 选择器可搜、`/data/:venue/symbols`、`/router/catalog` | `markets?`、`names?` | `names: true` 表示目录行带展示名；有湖的源会先读湖，湖里只有代码时才回头问你（`packages/dsh-invest/src/host/feed/index.ts:1274-1281`） |
| `history` | 图表 K 线、回测 | `timeframes`、`pageSize`、`adjust`、`markets?`、`notCoveredStatus?` | `pageSize` 是**上游单页真实上限**；投影的默认复权是「**含 `none` 就用 `none`，否则用第一档**」（`packages/dsh-invest/src/host/invest/project.ts:168-174`） |
| `snapshot` | 24h 涨跌与成交额（`/data/:venue/tickers`） | `markets?` | 一次拿全市场；宿主缓存 60 s（`packages/dsh-invest/src/host/feed/index.ts:1163`） |
| `quote` | 自选/报价面（批量报价，替代逐只打点） | `markets?`、`batch?` | 入参是 **`<venue>:<ticker>`** 的 id 数组，返回行的 `instrumentId` 必须原样回填（按它逐条配对）；未覆盖的 id 放 `missing`、**不要抛整批**。整批失败或没配上的 id 由宿主回落 ticker 聚合（`packages/dsh-invest/src/host/quotes/service.ts:210-288`）；`batch` 是上游单次真实上限，但**核心不按它分片**（整组一次传，`packages/dsh-invest/src/host/quotes/service.ts:224-240`），超了要自己分或自己拒（`packages/dsh-invest/src/shared/invest/manifest.ts:416-425`、`packages/dsh-invest/src/shared/invest/quote.ts:48-101`） |
| `stream` | 推送代替 3 s 轮询（`packages/dsh-invest/src/client/chart/host-provider.ts:117`） | `channels`、`unwatch`、`connKey()`、`markets?`、`timeframes?`、`channelMarkets?` | `connKey` 会被**抽样调用**，抛错/空串当场拒注册；`channelMarkets` 把「这个通道不支持这个市场」提前成 `not-covered`（`packages/dsh-invest/src/host/invest/hub/index.ts:222-225`） |
| `detail` | 详情页三个 section（`news`/`announcements`/`profile`） | `sections` | `sections` 与实现方法**一一对应**，双向都查；`priority` 在**切面上**，不在 caps。盘口不走这里 —— 那个 tab 读 `orderbook`（`packages/dsh-invest/src/client/instrument/builtin/tabs.tsx:41-48`；`packages/dsh-invest/src/client/instrument/book-body.tsx:68`） |
| `lake` | 历史回填、读通 | `markets`、`kinds`、`weightPerMinute`、`calendars?`、`backfillOnly?`、`backfillOnlyMarkets?` | V7：能回填的市场必须能读，除非显式 `backfillOnly` / `backfillOnlyMarkets`（`packages/dsh-invest/src/shared/invest/validation.ts:251-259`） |
| `execution` | 账户、下单、持仓 | `modes`、`markets`、`methods`（+ 切面上的 `credential`/`adapter`/`perMarket`/`modesFor`/`instrumentIdOf`） | `adapter` **必填**，唯一豁免是投影出的执行器**全是 paper**（`packages/dsh-invest/src/shared/invest/validation.ts:307-317`），见 [`execution.md`](./execution.md) |

caps 的通用规则：

- **`caps.markets` 省略 = 全部声明市场**，写了就必须是子集（`packages/dsh-invest/src/shared/invest/validation.ts:80-91,182-184`）。
- **caps 是注册期数据**：不能闭包设置、不能看探测结果。多市场里模式不同用
  `execution.modesFor(market)`，不要改 `caps.modes`（`packages/dsh-invest/src/shared/invest/manifest.ts:360-367`）。
- **caps 必须是纯数据**：这条由一致性套件 `describeVenue` 查，**不由注册期校验查**
  （`packages/dsh-invest/src/testing.ts:290-304`）；函数混进 caps 不会被 `provideVenue` 拒绝。
- **别声明「以后可能用」的切面**：未实现的 caps 是撒谎，界面会照着画入口。
- 通道是 **12 个的闭集**（8 公开 + 4 私有，`packages/dsh-invest/src/shared/invest/stream.ts:16-26`）；私有通道
  （`balance`/`orders`/`positions`/`myTrades`）的订阅必须带 `credentialRef`，
  否则 Hub 直接 `bad-args`（`packages/dsh-invest/src/shared/invest/stream.ts:24-26`；`packages/dsh-invest/src/host/invest/hub/index.ts:205-207`）。

## 5 · 注册期会拒什么

`validateManifest` 在提交前跑（`packages/dsh-invest/src/shared/invest/validation.ts:117-121`，
由 `packages/dsh-invest/src/host/invest/runtime.ts:495-503` 的 `prepare` 调用），失败的 `InvestError.code`
只有五个（`packages/dsh-invest/src/shared/invest/errors.ts:12-18`）：`invalid-manifest` / `duplicate-venue` /
`capability-conflict` / `unsupported-feature` / `registration-disposed`。
按组（表里的 `:NNN` 都指 `validation.ts` 的行号；V 编号是设计文档的标签，
`docs/mvp3/index.html:884-891`；代码注释只标了 V5/V6/V7）：

| 组 | 拒绝条件（码） |
|---|---|
| 身份 | 坏 `id`、`plugin` 给了空串、`display` 非双语/空 → `invalid-manifest`（`:59-65,98-110`）；**同 id 已注册** → `duplicate-venue`（`:170-172`） |
| markets | 有市场轴切面却零市场（`:116-126`）；`marketKey` 生成失败或重复（`:128-138`）；`clock`/`clocks` 形态不对、`sessions` 不是数组（`:142-161`）；`tick` 不是两个有限正数（`:162-167`）；`defaultMarket` 未声明 → `capability-conflict`（`:174-176`）。**不查** `markets[].display`、**不采样** `symbols.matches` |
| facets | 不认识的名字 → `unsupported-feature`（`:68-77`）；一个都没有 → `invalid-manifest`（`:179-181`） |
| caps.markets | 不在声明市场里 → `capability-conflict`，七个带市场轴的切面各查一遍（`:182-184,187,237,300,356`） |
| history | `timeframes` 空 / 任一周期没有 Vela 写法 / `adjust` 空 → `capability-conflict`；`pageSize` 不是正整数 → `invalid-manifest`（`:186-201`） |
| detail | `sections` 空或含未知值、`accepts` 不是函数 → `invalid-manifest`；声明了没实现、实现了没声明 → `capability-conflict`（`:203-226`） |
| quote | 缺 `quote()`、`batch` 不是正整数 → `invalid-manifest`（`:227-234`） |
| lake | `kinds` 空、`calendars` 的 key 不在 `caps.markets` 里、`map` 与 `maps` 同时给、`maps` 空对象 / 含未声明市场、V7 → `capability-conflict`；`weightPerMinute` 非正、缺 `create`、`map` 字段空或 `ticker` 非函数、`map`/`maps` 的条目不是对象 → `invalid-manifest`（`:235-297`）。**`caps.markets` 为空不拒** |
| stream | `channels` 空、`connKey` 对任一 **caps 覆盖的** channel × market 抛错或空串、`timeframes` 无 Vela 写法 → `capability-conflict`；`channels` 含未知值、`unwatch` 非布尔 → `invalid-manifest`（`:354-407`） |
| execution | `caps.markets` 空、市场 > 1 却 `perMarket !== true`、`modes`/`methods` 空、V6 → `capability-conflict`；缺 `adapter`（paper-only 除外）、`credential` 非数组、`perMarket` 缺 `createIn` 否则缺 `create`、`executorId` 非函数 → `invalid-manifest`（`:298-353`） |

**它不检查你 `fetch` 的语义**，也不检查 `catalog.list` / `history.fetch` / `snapshot.read` /
`stream.connect` 是不是函数 —— 那靠 [`08-testing.md`](../08-testing.md) 的一致性套件与单测。
`describeVenue()` 把上面这些纯数据规则包成了 **12 条**可跑的检查（`packages/dsh-invest/src/testing.ts:107-323`，
第一条就叫「注册期校验（V1–V7）」），新包先接它。

## 6 · 无行情的详情源（`markets: []`）

RSS / 公告 / 币种资料这类源**不要造一个假 venue**：把 `markets` 设成空数组，`facets` 里只放
`detail`。放行条件是**两条同时成立**：有 `detail` 切面，且
`catalog`/`history`/`snapshot`/`stream`/`quote`/`lake`/`execution` 一个都没声明
（`packages/dsh-invest/src/shared/invest/validation.ts:136-150`）。detail 的 caps **没有市场轴**（`packages/dsh-invest/src/shared/invest/manifest.ts:290-305`）。

```ts
export const coindesk: VenueManifest = {
  id: 'coindesk',
  display: { zh: 'CoinDesk 资讯', en: 'CoinDesk news' },
  markets: [],
  facets: {
    detail: {
      caps: { sections: ['news'] },
      // 入参是 DetailTarget{ venue, symbol }；注意查询对象 DetailQuery 用的是 ticker。
      accepts: ({ venue, symbol }) => CRYPTO_VENUES.has(venue) && symbol !== '',
      async news(q, ports) { /* 见 05 */ },
    },
  },
};
```

`accepts` 的入参是 `DetailTarget{ venue, symbol }`（`packages/dsh-invest/src/shared/invest/manifest.ts:302-305`）——
**字段名是 `symbol`**，不是 `ticker`（`docs/architecture/06-plugin-contract.md` §6.6 里的
`{ venue, ticker }`）。真实的资讯源通常认领**别人的 venue**（coindesk 认领各加密所），
所以 `accepts` 里比对的是 `venue` 而不是自己的 id。
section 只有三个：`news`/`announcements`/`profile`（`packages/dsh-invest/src/shared/detail.ts:21`）。

## 7 · 一市场一 venue，还是多市场？

多市场**能**写在一份 manifest 里（`Venue.markets` + `caps.markets`，`packages/dsh-invest/src/host/feed/venues.ts:128-130`），
但只在 ticker 能唯一确定市场时好用：

- 每个 market 的 `symbols.matches` 最好互斥；若有重叠，**必须**给 `defaultMarket`，
  否则 `bars` 会 `bad-args`（`packages/dsh-invest/src/host/invest/project.ts:269-277`）；
- 不同市场模式不同时，用 `execution.modesFor(market)` 而不是拆包。
- **今天的 binance 是三个身份、一份多市场 manifest**：`binance`（spot + USDⓈ-M + COIN-M，
  `integrations/dsh-invest-provider-binance/src/shared/manifest.ts:493-511`）、
  `binance-testnet`（独立上游）、`binance-1d`（只声明执行面）。所以「多市场必须拆」已经不成立。
- **拆分仍有两条理由**：
  1. **不同的上游 origin**（binance / binance-testnet 就是这条）；
  2. **交易所/交易场所本身是身份的一轴**，而且拆开能让上游代码变成**确定值** ——
     东财 5 个 venue 共用同一批上游 origin
     （`integrations/dsh-invest-provider-eastmoney/src/shared/descriptor.ts:39-82`：
     `eastmoney.sh.etf` / `eastmoney.sh.stock` / `eastmoney.sz.etf` /
     `eastmoney.sz.stock` / `eastmoney.bj.stock`；origin 见 `integrations/dsh-invest-provider-eastmoney/src/shared/descriptor.ts:150-166`），
     TuShare 3 个 venue 也是（`tushare.sh.stock` / `tushare.sz.stock` /
     `tushare.bj.stock`，全打 `https://api.tushare.pro`，
     `integrations/dsh-invest-provider-tushare/src/shared/descriptor.ts:42,75-112`）。
     判据不是「origin 不同才拆」，而是**拆开之后有没有买到确定的东西**：
     东财按 `fs` 板块参数分家，TuShare 靠 venue 直接拼出 `600519.SH` ——
     不拆就得靠号段猜，猜错不报错。
- 反向的判据同样成立：**同一个上游、同一个交易所、只是周期/资产类别不同的派生身份**
  不要再拆（`fmp` 与 `fmp-1d` 是执行器的需要，不是数据的需要；
  `integrations/dsh-invest-provider-fmp/src/shared/manifest.ts:252-278`）。

## 8 · 预测市场

`assetClass: 'prediction'` + 一个 `family: 'prediction'` 的市场，**不要假装成 spot**
（`integrations/dsh-invest-provider-polymarket/src/shared/manifest.ts:99,106`；`assetClass` 的值在 `integrations/dsh-invest-provider-polymarket/src/shared/descriptor.ts:47`）。
一个 outcome 就是一只标的：ticker 必须稳定、可往返、唯一 —— 核心从不解析它。
最细的一条：上游给 `(t, p)` 点时，采样要**比 bar 更细**（`fidelity*60_000 < barMs`），
否则一个桶里只有一个点 = 零振幅 K 线，Vela 画不出来（2026-11-17 的空白图事故；
polymarket 的周期→fidelity 表在
`integrations/dsh-invest-provider-polymarket/src/host/history.ts:171-176`）。

现状：仓库里有 `polymarket` 与 `kalshi` 两个预测市场实现
（`integrations/dsh-invest-provider-kalshi/src/shared/descriptor.ts:45`）；
`ccxt.prediction.*` 没有实现，`docs/architecture/21-prediction-venues.md:169,179`
把前者列为非目标 —— 别照名字写代码。

## 9 · 注册

```ts
import type { InvestHostCtx } from 'dsh-invest';

export const name = 'dsh-invest-provider-acme';
export const inject = ['invest'];            // 静态：ctx.invest 必须到位

export function apply(ctx: InvestHostCtx): void {
  ctx.effect(() => ctx.invest.provideVenues(acmeManifests()), 'acme:venues');
}
```

- **批量注册是事务**：整批校验 → 整批投影 → 挂 sink → 一次性提交；任何一步失败都把
  已挂的那几条回滚掉，坏一个不留半批；返回的 disposer 撤整批（`packages/dsh-invest/src/host/invest/runtime.ts:519-546,614-643`）。
- **单条注册**返回 `VenueHandle`：它**可调用**（撤销整条），也可 `.replace(m)`。
  `replace` 先校验再投影，**拒绝改 id**（`invalid-manifest`），撤销过的句柄再 replace 会
  `registration-disposed`；新条目挂 sink 失败时把旧条目挂回去，连旧条目都挂不回就让它
  从表里消失（宁可没有，也不要半注册）（`packages/dsh-invest/src/host/invest/runtime.ts:668-737`）—— 只在 caps 真变了时用。
- **manifest 会被快照**（`snapshotManifest`，`packages/dsh-invest/src/host/invest/runtime.ts:268-400`：display、
  markets、各切面 caps 的数组、detail.sections…），facet 函数按引用保留。
  唯一的漏网是 `stream.caps.channelMarkets` 里的数组（那里没复制），但结论不变：
  **注册后再改自己持有的那份不要指望生效**；运行时可变的 base URL / token / 开关
  **在 facet 内部读**。
- **句柄就是 disposer**：`VenueHandle` 是「可调用对象 + `.replace`」，**没有 `.dispose` 成员**
  （`packages/dsh-invest/src/host/invest/runtime.ts:65-69`）。整张注册面的 `dispose()` 只在核心 fiber 卸载时调用，
  而且**不在** provider 能看到的 seam 里（`packages/dsh-invest/src/host/invest/runtime.ts:184-192,894-911`）—— 别想着替宿主清表。
- 注册失败只该让这个源缺席，不该炸宿主启动链；但**形状错误**应该响亮地失败在加载期。

## 10 · ticker 约定（跨 provider 同码怎么办）

**ticker 是"用户会敲的那个字符串"，不是上游的身份。** 现有 A 股源全都用裸 6 位代码：

| 源 | ticker | 出处 |
|---|---|---|
| 腾讯 | 股票去前缀（`600519`），**指数**保留前缀（`sh000001`） | `integrations/dsh-invest-provider-tencent-finance/src/host/catalog.ts:108-112` |
| 东财 / 上交所 / 深交所 | `instrument.code`（裸 6 位） | `integrations/dsh-invest-provider-eastmoney/src/host/catalog.ts:215`、`integrations/dsh-invest-provider-sse/src/host/catalog.ts:208`、`integrations/dsh-invest-provider-szse/src/host/catalog.ts:394` |
| FMP | 美股裸代码（`AAPL`） | `integrations/dsh-invest-provider-fmp/src/host/catalog.ts:81` |

四条规则：

1. **股票用裸代码；只有在本 venue 内裸码真的歧义时才加前缀**（腾讯的股票与指数共用
   `000001`，所以指数必须写 `sh000001`）。只提供股票的市场没有这个歧义 —— 不要为了
   "看起来严谨"把上游的 `ts_code` / `sh600519` 塞进 ticker。
2. **上游身份与 ticker 分开**：`600519.SH` / `sh600519` 这类只出现在**发请求**的那一层，
   由 ticker 折出来；`accepts` 可以宽容地认这些写法，但**目录只产出裸码**。
   把上游身份当 ticker 的代价是双向的：同一只票在两家出现两个 ticker，跨 provider 的功能
   （相关 ETF、成分、按代码匹配的详情）全都对不上。
3. **交易所（或其它"票属于哪个场所"的轴）进 venue id，不进 ticker**。上游代码带
   交易所后缀时（`600519.SH`、`sh600519`），拆成 `<provider>.<exchange>.<kind>` 的
   venue 能让后缀变成**确定值**：号段规则只剩「拒绝不属于这个 venue 的票」一个用途
   （`tushare.sz.stock:600519` → `not-covered`），而不是靠猜。规范写法因此是
   `tushare.sh.stock:600519` —— venue 段用**点**、venue 与 ticker 之间用**冒号**
   （`venueId` 的字符集不含冒号；`parseInstrument` 按**第一个**冒号切分，
   `packages/dsh-invest/src/shared/invest/identity.ts:175-186`）。
4. **同一只票在多家各有一行，是设计而不是冲突** —— 选择器里看不到它属于哪一家
   （`e2e/support/provider-story.ts:39-47` 逐字写了这条），点哪一行由登记顺序决定。
   要消歧只能靠 e2e 的 `acceptBarsFrom`，**不要**给 ticker 造一套自己的写法，
   也不要把 `VENUE:TICKER` 当成搜索框的使用路径：搜索框只把输入当子串去查宿主的标的索引
   （`packages/dsh-invest/src/host/catalog/store.ts:1047-1068`），`VENUE:TICKER` 只在「手动输入」
   那一格被解析成身份（`packages/dsh-invest-watchlist/src/client/manual.ts:45-61`），不进搜索匹配；
   写进 README 会让用户以为必须先学会它才能用你的源。

顺带一条：核心的搜索排序是「ticker 精确 > base 精确 > ticker 前缀 > base 前缀 > 其余子串」
（`packages/dsh-invest/src/host/catalog/store.ts:1060-1068`），所以裸码不只"更好看"，它落在**最高档**命中。
