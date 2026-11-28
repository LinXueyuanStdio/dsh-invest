# 2026-11-28 · 「按完整 id 反解」审计

只读审计：哪些地方在拆复合 id、是否必须、有没有更好的写法。行号对应审计时的 `main`
（`71a2607e` 之后）。**本文不改代码**，只给判定与改法。

## 0 · 结论

**反解本身不是反模式；把「字符串是唯一可用表示」的局部事实当成全局约定才是。**

全仓至少 60 处真反解（拆已有 id 拿字段），可以干净地分三类：

| 判定 | 判据 | 量级 | 结论 |
|---|---|---|---|
| **必须** | 字符串是唯一表示：跨了磁盘 / HTTP / WS / 用户输入，且对端没有结构化通道 | 少 | 留着，但要满足四条（唯一实现、有校验、编码单射、失败可降级） |
| **不必须** | 生产者与消费者在同一进程同一调用链，或对端**已经在发**显式字段 | **最多** | 该删。这是本次审计的绝大部分 |
| **存疑** | 缺失结构化字段是**契约缺口**（不是边界），补字段比补解析小 | 少 | 先补字段（`ExecutorFactory.marketType`、`TradingAccount.venue`、`WatchlistColumnContribution.category`），解析降级为兼容层 |

只有 6 类真缺陷，其余是重复与冗余。最严重的一条不是性能也不是风格，而是**会打开错标的**：
`BINANCE:linear-usdt:BTC/USDT:USDT` 在自选点击与图表同步两处被 `split(':')` 截成
`BINANCE:linear-usdt`（§2 · D1）。

同时要说清：仓里已经有 4 个**写得对**的样板（§4），缺的不是能力，是把它们立成规矩。

## 1 · 判据

仓库现有两句话都在讲这件事，但只管住了一半：

- `packages/dsh-invest/src/shared/market/ids.ts:30-35`：「刻意不可读……一旦它长得像代码，
  调用方就会开始解析它」—— 管的是 `InstrumentId` 这一类**不透明** id。
- `packages/dsh-invest/src/host/lake/paths.ts:5-6`：「身份由 `SeriesKey` 的显式字段给出，
  `instrumentId` 只写不反解」—— 管的是湖。

但线上真正在用的身份是**结构化复合键**（`venue:ticker`、`mode:venue:market`、
`venue:marketType:symbol:kind:tf`），它们**必须**能从字符串读回来。所以判据不能是
「不许解析」，得是下面四条：

1. **必要性**：字符串是不是唯一表示？（跨边界 = 是；同进程刚拼的 = 不是）
2. **单射**：编码是否可逆？段里是否可能含分隔符？（`settle` 含 `-` 会让
   `marketKey`/`marketOfKey` 往返断掉 —— `identity.ts:138-145` 正是为此抛错）
3. **唯一实现**：同一格式是不是只有一处解析、一处校验？（不是就迟早给出两种身份）
4. **失败语义**：解析不了时是 400、降级，还是静默产出一个 `'unknown'`？

第 2 条最容易被忽略，也是本仓两处真实事故的根因（`marketType` 允许含 `:`、
`instrumentId` 允许 3~4 段却按 2 段拆）。

## 2 · 六个真缺陷（按严重度）

### D1 · 三/四段 instrumentId 被按两段拆 → 打开错标的（高）

```ts
// packages/dsh-invest-watchlist/src/client/index.tsx:514-518
onSelectInstrument: (instrumentId) => {
  const [venue, ticker] = instrumentId.split(':');
  if (ticker === undefined || ticker === '') return;
  api.onSelectSymbol(`${(venue ?? '').toUpperCase()}:${ticker.toUpperCase()}`);
},
```

```ts
// packages/dsh-invest/src/client/components/chart-page.tsx:592-594
const [venue = '', ticker = ''] = String(active).split(':');
if (ticker === '') return;
const symbol = `${venue}:${ticker}`;
```

这两处的注释都还写着「两边都用 `venue:ticker`」（`chart-page.tsx:582`），但线上格式已经是：

| 来源 | 真实 id |
|---|---|
| 图表默认标的 / 迁移脚本 | `BINANCE:spot:BTC/USDT` |
| Binance 日线变体执行器所在市场 | `BINANCE:linear-usdt:BTC/USDT:USDT` |
| ccxt 目录 → 自选 | `ccxt.bybit:BTC/USDT:USDT` |

拆出来的结果：

| 真实 id | 这两处得到 | 应得 |
|---|---|---|
| `BINANCE:spot:BTC/USDT` | `BINANCE:spot` | `BINANCE:spot:BTC/USDT` |
| `ccxt.bybit:BTC/USDT:USDT` | `CCXT.BYBIT:BTC/USDT`（永续**静默变现货**） | 原串 |
| `BINANCE:linear-usdt:BTC/USDT:USDT` | `BINANCE:LINEAR-USDT` | 原串 |

失败形态不是报错，是**画了另一只标的**。这是本次唯一「错误结果而不是可重试失败」的路径。

改法：`onSelectInstrument` 改收 `(target: { instrumentId: string; provider?: string; market?: string })`，
或直接把 `item.instrumentId` 原串交给 `controller.setSymbol`（它本来就是合法的 Vela symbol）。
`chart-page` 同理 —— 它手里 `activeInstrumentId` 就是拼好的 symbol，不需要再拆重组。

### D2 · executor id 没有单一权威：格式只活在注释里（高）

- 声明的构造器 **零调用**：`packages/dsh-invest/src/host/trading/executors.ts:23` 的
  `executorIdOf(mode, venue, marketType)` 自 2026-11-07 引入起，全仓（含测试、文档）无调用方。
- 真正的生产者是 `host/invest/execution.ts:33,40` 的模板串，外加 **10 个 provider 手拼**：
  `binance/src/shared/descriptor.ts:52`、`binance/src/index.ts:198`、`ccxt/src/host/exchange.ts:57`、
  `ccxt/src/shared/manifest.ts:616,675`、`eastmoney/src/host/execution.ts:35`、
  `sse|szse/src/host/execution.ts:37`、`polymarket/src/shared/manifest.ts:196`、
  `fmp/src/host/execution.ts:35`、`tencent-finance/src/shared/manifest.ts:108`、
  `longbridge/src/host/exchange.ts:171`。
- 结果是 **13 份「executor 的 venue」解析**，规则各不相同：`routes.ts:520`、
  `executor-host.ts:21`、`execution-kind.ts:48`、`index.ts:4105`、`:4109`、
  `order-panel.ts:105-111`、`executor-match.ts:107`、`executor-ticket.tsx:51,59,106`、
  `session-launcher.tsx:353,379`、`session-workspace.tsx:794`、`executor-action-ui/describe.ts:58`。
  其中 `order-panel.ts:94-109` 会先看首段是不是 `paper/testnet/live`（兼容旧两段 id），
  `session-workspace.tsx:794` 又多认一个 `ccxt`，`execution-kind.ts:14` 则靠「跳过形如 `1d`
  的段」猜市场。
- 根因是**编码不单射**：`marketType` 允许含 `:`（真实值 `paper:binance:spot:1d`、
  `paper:fmp:us-stock:1d`），于是 `<mode>:<venue>:<marketType>` 无法一般地读回来，
  只能猜。`executors.ts:64-73` 已经把这条写进契约：「执行器应当自带它；只有旧插件
  （id 恰好三段）才允许 `/executors` 回退到 id 推导。四段以上的 id 不推导」——
  **规则是对的，但没有一个消费者完整遵守它**。

改法（按顺序）：

1. `shared/trading/executor-id.ts` 放唯一一对构造/解析（双半可 import），
   `parseExecutorId` 返回 `{ mode?, venue?, marketType?, rest }` 并**只**处理三段；
   host 的 `modeOfExecutorId`（`executors.ts:30`，已存在）并进去。
2. 删客户端 8 处等价复本（`executor-match.ts:105,107`、`executor-ticket.tsx:51,59,106`、
   `session-launcher.tsx:148,197,353`、`strategy-manage.tsx:76`）—— 它们读的都是
   `/executors` 已经发出的 `venue`/`mode`/`modes`，`??` 右侧永远取不到。
3. 补两个结构化字段，让剩下两处解析也失去理由：`ExecutorFactory.marketType`
   （`executors.ts:290-298` 现在没有，`execution.ts:26-36` 手里的 `market` 白丢）、
   `TradingAccount.venue`（`shared/trading/types.ts:185-218` 现在没有，
   `order-panel.ts:105` 与 `session-launcher.tsx:372` 因此只能拆串）。
4. `kindOfExecutorId` 改为收结构化参数（`venue` + `marketType`）；`kind` 目前是
   **写进持久化 header 的**（`index.ts:4108`），算错的代价是永久的。

### D3 · instrumentId 有三套「这是什么」的语义（中高）

「取第一个冒号之前是 venue」全仓一致且**正确**（`VENUE_ID` 禁冒号，`identity.ts:30`）。
问题全在剩下的那段：

| 规则 | 实现 | 对 `BINANCE:spot:BTC/USDT` |
|---|---|---|
| R1 只切 venue，余下都当 ticker | `identity.ts:175`、`detail-model.ts:37`、`quotes/service.ts:78`、`ticker-aggregator.ts:54`、`charts/actions.ts:233`、`trading/runtime.ts:594`、`triggers.ts:34` | ticker = `spot:BTC/USDT` |
| R2 已声明市场键才剥 | `invest/router.ts:385`、`invest/directory.ts:103`、`catalog/routes.ts:93` | ticker = `BTC/USDT`，market = `spot` ✅ |
| 最后一段 | `eastmoney/trends.ts:58`、`eastmoney-paper.ts:160` | ticker = `BTC/USDT`（碰巧对） |
| 朴素前两段 | `watchlist/index.tsx:515`、`chart-page.tsx:593` | **`spot`**（D1） |

- R1 有 **11 份**（核心 8 + watchlist 3），其中 `bar-quotes.ts:133` 还额外把 ticker 大写，
  `identity.ts` 则保留大小写 —— 同一个 id 在两个 host 模块里得到不同的 ticker。
- R2 有 **3 份**，且三处认定的「已声明市场」来源表不一样（router 多 `caps.stream`，
  catalog 少 `caps.snapshot`/`caps.catalog`）—— 同一个 id 在「列目录」与「取 K 线」
  两条路上可能被解释成两种身份。
- 客户端完全不知道 R2 存在（`detail-model.parseDetailSymbol` 只有 R1），所以详情页
  拿 `linear-usdt:BTC/USDT:USDT` 去查 news/profile，能不能出数据取决于各 provider 的容错。
- 更根本的一层：`InstrumentId` 的契约说它是 ULID/UUID 式的**不透明** id
  （`docs/architecture/05-data.md:64`），而线上身份是 `marketKey()` 拼的结构化键
  （同篇 `:80-83` 自己承认了这一点）。同一个标的还存在**两种不等价拼写**
  （`binance:BTCUSDT` 与 `BINANCE:spot:BTC/USDT`），所以「id 只做相等比较」在现实中不成立。

改法：`shared/invest/identity.ts` 加第三个函数 `parseInstrumentRef(text, declared)` →
`{ venue, market?, ticker }`（内部 = `parseInstrument` + 剥已声明市场键），
R1/R2 的 14 份实现全部收敛到它；`venue` 一律走 `venueId` 校验（现在只有 `identity.ts` 校验）。
provider 内部保留自有语法（它们不知道 manifest），但「第一个冒号 = venue」这一条要写进
`01-decide` 的 provider 准入，别让第 6 套语法再长出来。

### D4 · seriesId：必须反解，但被用在了不必反解的地方（中）

`parseSeriesId`（`host/lake/paths.ts:98`）本身是全仓**最规范**的一份：唯一实现、
段数固定、`assertSegment` 禁 `:`/`/`/`\`/控制字符（`:73-81`）、编码单射、
HTTP 入口解析失败给 400（`routes.ts:1279,1796,1878`）。这部分**不该动**。

问题在 10 个「派生缓存读」调用点：它们拿 `series_state.series_id` 这一个字符串
去还原已经知道的五段（`storage.ts:117,152`、`series.ts:489`、`health.ts:189`、
`reconcile.ts:110`、`installations.ts:78`、`routes.ts:1351,1405`、`trading/routes.ts:558`、
`index.ts:3357`）。表里**没有** venue/market_type/symbol 任何一列（`cache.ts:36-43`），
于是每读一次就解析一次：

- `/executors` 每请求一次全表扫描 + 全表解析（`trading/routes.ts:556`；注释说「只对本页
  建一次索引」，实际索引的是全表）。
- `paperBarOf`（`index.ts:3353-3364`）是纸面账户取价热路径：一次取价 = 全表扫 + 解析两遍。
- `/lake/series` 同一请求把同一批行解析两遍（`routes.ts:1240` 经 `reconcile.ts:106`，
  再经 `series.ts:487`）。
- 两处**真往返**：`routes.ts:684` 刚 `seriesIdOf(...)`，`storage.ts:148` 又 parse 回来；
  `SeriesSummary`（`reconcile.ts:118`）只有 id，`index.ts:3357` 再拆一遍。
- GET 与 POST 的市场覆盖聚合是**两套实现、两套判据**（`routes.ts:1354` 用 `lastTs`，
  `routes.ts:1416` 用真实覆盖），同一个市场两个数字。

改法：能传 `SeriesKey` 的就传（`StorageDeps.knownSeries`、`SeriesSummary`）；
`series_state` 加 5 列（`ensureColumns` 加法迁移，不要 bump `LAKE_SCHEMA_VERSION`）。
`paths.ts` 值得补一句注释：**目录布局已经把 5 段各落成一级目录，文件名从不承载复合 id**
（`listSeriesDirs` 天然拿到结构化字段）—— 这是全仓最正确的设计，别被压成一层。

另有一个真 bug：`sweep.ts:104-106` 在 `catch` 里调 `seriesIdOf(key)`，而 `seriesIdOf`
会为坏目录名抛错 —— 单序列失败会升级成整轮中止，违反该文件自己的契约。

### D5 · 拼了立刻拆（低，但共 8 处）

| 站点 | 拼 | 立刻拆 |
|---|---|---|
| `host/invest/feed-facade.ts:52-57` | `FeedQuery`（已是 `{venue, ticker, market}`）→ `venue:market:ticker` | `router.history` 内 `parseInstrument`+`splitMarketPrefix` |
| `host/trading/executor-approval-broker.ts:43,101` | `${sessionId}\0${actionId}` | `startsWith(prefix)` + `slice` |
| `client/components/session-launcher.tsx:235,246` | `sources.join(',')` | `estimateKey.split(',')` |
| `client/invest/.../ChatView.tsx:249-251` | `rows.map(id).join('|')` | `split('|')` 转 Set |
| `watchlist/components/watchlist-surface.tsx:1044-1046` | `join(',')` | `split(',')` |
| `market/detail-tabs/constituent-list.tsx:358-363` | `join(',')` | `split(',')` |
| `watchlist/grid.ts:212-213` | 拼 SVG `points` | 拆最后一点 |
| `watchlist/components/dynamic-group-dialog.tsx:155` | `${provider}::${model}` | `split('::')` |

后 6 处是「用 join 当 `useEffect` 的 dep」反模式：`useMemo` 出数组本身，join 只留作 dep。

### D6 · 反解留下的死代码与半截迁移（低）

| 站点 | 事实 |
|---|---|
| `dsh-invest-home/src/shared/card-id.ts:74,81` | `ownerOfCardId` / `localOfCardId` **零调用方**。`71a2607e` 改完后已无人需要拆卡片 id（`local` 是注册项必填字段）。`./card-id` 是已发布子路径，删除算 breaking |
| `provider-eastmoney/src/client/cards/signal-lists.tsx:657` | `props.local ?? props.id.slice(props.id.indexOf(':') + 1)` —— 同一提交里 `SignalDetail`（`:666`）已改成 `props.card.local`，这里漏了；`cards.ts:209` 的字段注释正写着「不解析 id」 |
| `provider-ccxt/src/client/executor-ui.tsx:37` | `pluginId.startsWith('ccxt.') ? slice(5)` 是 `shared/descriptor.ts:56` `exchangeIdOfVenue` 的第二份，且语义分叉（不校验空 rest、解不出时返回原名而非 `undefined`） |
| `host/detail/selection.ts:61` vs `host/detail/service.ts:336` | 同一个 `detail:${section}` 两处各拼一遍，改一处会让 failover 归因静默失配 |

## 3 · 分簇判定（完整站点）

### 3.1 executor id（`<mode>:<venue>:<marketType>`）

**判定**：除 `runtime.ts:2049`（启动校验）与 `binance-rest.ts:270`（只作选端点的次要提示）
之外，其余**都不必须** —— `/executors` 已经无条件推导并发出 `venue`/`marketType`/`mode`
（`routes.ts:603-605`），`header` 也已有结构化字段（`dsh-invest-executor-session-format/src/header.ts:54-56` 的 `ACCOUNT_KEYS`）。

| 站点 | 反解 | 判定 |
|---|---|---|
| `host/invest/execution.ts:33,40` | 拼 | 必须（唯一真正的生产者，但唯一性已被 10 处 provider 复制打破） |
| `host/trading/executors.ts:23` | 拼 | 死代码（零调用） |
| `host/trading/executors.ts:30` | mode | 权威（保留，并进 shared） |
| `host/trading/execution-kind.ts:14,48` | market / plugin | 不必须（靠「跳过 1d」猜，应改用 `marketType` 字段） |
| `host/trading/executor-host.ts:17,21,26-29,37,40` | market / venue / mode | 存疑（工厂缺 `marketType` 字段）；`:37,40` 的回退会把 `paper:…:spot:1d` 匹配到 `paper:…:spot` |
| `host/trading/routes.ts:518-522,586` | venue / mode / kind | 不必须（`kind` 改为由 `marketType` 算） |
| `host/trading/runtime.ts:1352` | 账户后缀 | 存疑（`slice(2)` 丢 venue，`paper:binance:spot` 与 `paper:ccxt.okx:spot` 都成 `spot`，靠顺序去重） |
| `host/trading/runtime.ts:2049` | mode 校验 | **必须（样板）**：解析不出时放行旧插件，不一致时抛 `mode-unsupported` |
| `src/index.ts:4105,4109` | venue/pluginId → 写 header | 存疑（写 `'unknown'` 会冻进 header，失败应让创建失败） |
| `src/index.ts:5066` | mode | 不必须 |
| `client/chart/executor-match.ts:105,107` | mode / venue | 不必须（第三操作数不可达） |
| `client/chart/order-panel.ts:94,105-111` | venue（账户维度） | **必须**（`TradingAccount` 无 venue 字段），但应挪进 shared 并导出 |
| `client/chart/executor-ticket.tsx:51,59,106` | venue / pluginId | 不必须 |
| `client/components/session-launcher.tsx:148,197,352,353,372,379` | mode / venue / pluginId | 不必须（`:372,379` 背后是账户，见上一条）；`:352` 拿 `source`（npm 包名）顶 `pluginId`，命名空间混用 |
| `client/components/session-workspace.tsx:124-131,791-796` | 整条 id 当 i18n key；venue/market | 不必须（字典只有裸 venue 与 `trading.market.*`，整条 id 永不命中 → 实盘显示 `live:binance:spot`） |
| `client/components/strategy-manage.tsx:76` | mode | 不必须（`modes.includes('paper')` 更准） |
| `executor-action-ui/src/describe.ts:58` | mode/venue/market | 不必须（`InboxView` 三个字段齐全） |
| `provider-binance/src/host/binance-rest.ts:270` | market | 可保留（`?? ''` 折成默认端点，`origin.includes('dapi'/'fapi')` 是主判据） |

### 3.2 instrument id（`<venue>[:<market>]:<ticker>`）

**判定**：venue 段必须拆；ticker 段只在**没有声明表**的地方才该猜，而这种情况客户端居多 ——
正确解不是「再写一份解析」，是让 target/回调携带结构化身份。

| 站点 | 判定 |
|---|---|
| `shared/invest/identity.ts:175` `parseInstrument` | **必须且权威**（唯一带 `venueId` 校验）；缺第二刀 |
| `host/invest/router.ts:385`、`directory.ts:103`、`catalog/routes.ts:93` | 必须，但一份实现就够（三份、来源表不一致） |
| `host/quotes/bar-quotes.ts:133` | 必须（磁盘），但与 `identity` 行为不同（ticker 大写） |
| `host/quotes/service.ts:78,83`、`subscription.ts:63,68`、`ticker-aggregator.ts:54` | 必须（磁盘/WS），但下游常把含市场前缀的 ticker 当裸 ticker |
| `host/charts/actions.ts:233`、`charts/store.ts:80` | 必须（磁盘/动作入参）；市场键判定用全局集合而非该 venue 声明 |
| `host/trading/runtime.ts:594,601`、`triggers.ts:34` | 必须（持久化）；两处同一段逻辑 |
| `host/invest/feed-facade.ts:52` | **不必须**（同进程往返，见 D5） |
| `src/index.ts:4666` | 必须（读磁盘），拆法正确 |
| `client/detail-model.ts:37`（14 调用点） | 不必须（`InstrumentDetailTarget` 已有 `provider`/`market`） |
| `client/instrument/resolution.ts:46,108,189,206,209` | 不必须（且 `:209` 把带市场前缀的 ticker 当裸码查目录） |
| `client/instrument/book-body.tsx:113-134` | 不必须（表头单位应由结构化 `base/quote` 给） |
| `client/components/chart-page.tsx:212,593` | `:212` 不必须（第三份 `venueOfSymbol`）；`:593` **D1** |
| `client/detail-bars.ts:52` | 部分必须（跨 HTTP，可改传结构化） |
| `client/chart/executor-match.ts:24,30,51,66`、`order-panel.ts:48` | 必须（Vela symbol 是字符串），R1+R2 实现正确 —— 全仓最规范的客户端解析 |
| `watchlist/src/client/index.tsx:515` | **D1** |
| `watchlist/.../grouping.ts:47,83` | `:47` 有 `item.provider` 优先（对）；`:83` 3 段 id 的聚合键会变 `SPOT:BTC` |
| `watchlist/.../dynamic-group-dialog.tsx:132`、`host/dynamic.ts:413`、`query.ts:124` | 不必须（候选是本客户端自己拼的） |
| `watchlist/src/client/manual.ts:43` | 必须（用户输入），但 `VENUE` 正则不含 `.`、`TICKER` 拒第二冒号 → `ccxt.*` 与永续手输全被拒 |
| provider 侧 15+ 处（binance `market.ts:93-115`、ccxt `manifest.ts:493`、`paper.ts:103`、eastmoney `paper.ts:160`、infoway `paper.ts:131`…） | 必须（上游只认裸 symbol）；`eastmoney-paper.ts:160-185` 是样板（最后一段 + venue 白名单 + 失败返回 `undefined`），ccxt 的 `paper.ts:103` 与 `executors.ts:58` 两份写法互不一致 |

### 3.3 seriesId / 持久化

见 D4。判定：`parseSeriesId` **必须且已合格**；10 个派生缓存读点**不必须**；
2 处真往返是缺陷；`GET/POST` 覆盖聚合是两套判据。

### 3.4 其余复合 id

| 站点 | 判定 |
|---|---|
| home `card-id.ts:44,65` | **必须且合格**（单点拼、owner 拒 `:`、local 过正则、`43bd44e7` 把 owner 从插件手里收走） |
| home `card-id.ts:74,81` | 死代码（D6） |
| home `layout-db.ts:153` + `:366` | 必须（磁盘旧行）；「读时迁移 + 立即 UPDATE 写回」正确，第二次读不再迁移 |
| watchlist `table-settings.tsx:129-137,194` | **不必须**：用 `contribution.id.split(':').at(-1)` 猜分类，对 5 个在册列分错（`tencent:open`、`sina:range`、`polymarket:notional`、`dsh-invest-watchlist:field.amount`、`field.open`），且 `columns.ts:69-71` 明写「别的插件贡献的 `x:price` 不算」 |
| watchlist `columns.ts:62` `columnKind` | 必须（磁盘旧文档的短名），有 `isBuiltInColumnId` 守卫 |
| `pages.ts:144` / `invest/service.ts:362` / `client/index.ts:335` 的 `page:`/`win:`/`detail:` | **正确样板**：纯不透明 key，全仓无 `startsWith('page:')` 一类反解 |
| `market/dataset-cache.ts:159`、home `card-cache.ts:108` | **正确样板**：复合键只当内存 Map 键，磁盘是 `PRIMARY KEY (dataset, params)`，从不 split |
| `shared/mux/wire.ts:63` + `host/mux/server.ts:812` | **必须且最佳实践**：唯一实现 + 白名单 + 与显式 `kind` 字段交叉校验 |
| `host/trading/order-ledger.ts:128-138` | **有损编解码**（最糟的一处）：写侧 `instrumentId.replace('/', '')`，读侧正则猜回 —— `BTC/USD:BTC` 读回 `BTCUSD:BTC`，与写侧不是同一身份 |
| `host/trading/order-ledger.ts:140` `splitReason` | 不必须（`退出计划` 早已是独立列），且 basis 里含 `\n退出计划: ` 会被静默截断 |
| `host/lake/market-type.ts:24` + ccxt `host/lake.ts:96,101` | 语法重复实现，靠注释绑定；权威其实已有 `marketOfKey` |
| `provider-binance/src/shared/market.ts:93` `splitTicker` | 必须，且实现质量高（三个已知市场键白名单 + 注释解释为何不用 `.P` 后缀） |
| `provider-coindesk/src/host/symbol.ts:72` / `theblock:189` | 必须（外部文本），但两者对 `BTCUSDT:USDT` 判定相反（theblock 用顺序规避、coindesk 没绕） |
| `PREF_FIELDS` / i18n 字典 / config 字段 | 无反解（只 `every()` 比较、扁平查表）—— 干净 |

## 4 · 该抄的样板（已经写对的四处）

1. **`marketKey` / `marketOfKey`**（`shared/invest/identity.ts:130,201`）：严格互逆对，
   两侧都校验，**拒绝会产生不可逆键的输入**（`settle` 含 `-` 抛错、行权价只认规范十进制），
   并在注释里限定谁可以调用反解。这是「必须往返时怎么写」的标准答案。
2. **`seriesIdOf` / `parseSeriesId` + 目录分段**（`host/lake/paths.ts:91,98`）：
   编码单射（段内禁分隔符）、段数固定、失败抛错；磁盘用**每段一级目录**而不是拼接文件名。
3. **mux 订阅 id**（`shared/mux/wire.ts:63`）：id 带 kind 前缀，但**显式 `kind` 字段是权威**，
   前缀只做交叉校验，认不出就 `1008` 关连接 —— 「解析只用来证伪」。
4. **`fullCardId` / `homeCardId`**（`home/shared/card-id.ts:44,65`）：
   拼装单点、有校验、失败抛具名错误；owner 由宿主从 `ctx.fiber.name` 取，插件只声明 local，
   于是**没人需要反解**（`local` 是注册项必填字段）—— 这就是把「反解」消灭掉的正解：
   不是禁止拆，而是**让消费者手里本来就有结构**。

## 5 · 建议（按收益/成本排序）

| # | 改法 | 改动面 | 不做的代价 |
|---|---|---|---|
| P0 | 修 D1 两处 `split(':')`，回调改传结构化 target（或直接用原串） | 3 文件 | 自选点开 ccxt 永续/迁移过的 Binance 标的 → 图表画错标的（静默） |
| P0 | 修 `order-ledger` 的 `标的` 列：原样写 `instrumentId`，`expand` 只留旧文件兼容 | 1 文件 + 1 测试 | 反向永续台账读回身份被改写，FIFO 分桶与展示用另一个 id |
| P1 | `shared/trading/executor-id.ts`：一对构造/解析 + 删客户端 8 处等价复本 + `'unknown'` 改为不写 | 7 文件约 40 行 | 13 份 venue 逻辑继续漂移；换 id 格式要改 13 处 |
| P1 | `shared/invest/identity.ts` 加 `parseInstrumentRef(text, declared)`，收敛 R1/R2 的 14 份 | 8 文件 | 同一个 id 在两条路上被解释成两种身份 |
| P1 | `ExecutorFactory.marketType` + `TradingAccount.venue` 两个字段 | 4 文件（含 wire 只增不改） | `execution-kind.ts` 那条「跳过 `1d`」的启发式要长期维护 |
| P2 | `series_state` 加 5 列（`ensureColumns` 加法迁移）+ `SeriesSummary`/`knownSeries` 传 `SeriesKey` | 6 文件 | 每请求全表解析；`paperBarOf` 热路径每拍两遍；两处真往返 |
| P2 | 合并 GET/POST 市场覆盖聚合、合并三份 `splitMarketPrefix`、抽 `seriesIdOf` 的不抛版本修 `sweep.ts` | 5 文件 | 同一市场两个覆盖率数字；单序列失败能打断整轮压缩 |
| P2 | `WatchlistColumnContribution.category?`（缺省按 `data` 推断），`categoryOf` 不再读 id | 3 文件 | 5 个在册列被分错类，第三方列靠名字撞内建语义 |
| P3 | 删 `ownerOfCardId`/`localOfCardId`、`SignalCard` 的 id 回退、ccxt `exchangeOf` | 3 文件（`card-id` 删除属 breaking） | 下一个人会以为这些字段该被解析 |
| P3 | 6 处 join/split 反模式（D5 后 6 行） | 6 文件各 2-3 行 | 纯噪音，但 `useEffect` dep 误判会漏更新 |

**该保留、不要为了统一而统一**：`identity.parseInstrument`、`lake.paths.parseSeriesId`、
`mux` 的 kind 前缀、`ccxt.descriptor.exchangeIdOfVenue`、`eastmoney-paper` 的最后一段解析、
`binance/shared/market.splitTicker`、`pages`/`dataset` 的不透明键、provider 内部自有语法。

## 6 · 需要人裁的四点

1. **`kind` 是协议身份还是展示分类？** 它既进持久化 header（`index.ts:4108`）、又参与
   执行器绑定（`executor-host.ts:37-40`）、又是 UI 分派键（`registerExecutorUi`）。
   若算身份 → 必须有显式字段并进 manifest 校验；若只算展示 → 不该进 header。
   这决定 D2 的最终形态。
2. **`BINANCE:spot:BTC/USDT` 与 `binance:BTCUSDT` 要不要归一？** 两种拼写并存，
   `ids.ts` 的「不透明、只做相等比较」前提不成立。要么加 `canonicalInstrumentIdOf()` +
   一次写入侧迁移，要么把契约文档改成「结构化键允许别名」。
3. **`marketType` 里放 `:` 是有意裁定还是迁移期形态？** 现在它是 D2 不可逆的根因。
   若必须保留，`<mode>:<venue>:<marketType>` 就只能当**不透明 tag**，`kind` 必须另有来源。
4. **`order-ledger` 的 `标的` 列有损是有意的吗？** 若只为展示，`readTransactions`
   把 `expand()` 的结果当权威 `instrumentId` 用（`order-ledger.ts:304`）就是缺陷。

## 7 · 用「补契约字段」消灭反解（可执行清单）

结论：超过四分之三的解析点不需要「更聪明的解析器」，需要的是**让消费者手里本来就有字段**。
下面每一条都是「加/改一个字段 → 删掉 N 处解析」。全部是**只增不改**的可选字段，
可以按发布节奏分批落，中间态用 `x ?? 旧解析` 过渡，下一版删旧解析。

### 7.1 交易面

| # | 契约改动 | 落点 | 生产者填什么 | 消灭的反解 |
|---|---|---|---|---|
| CF-1 | `ExecutorFactory` 加 `marketType?: MarketKey`（+ `timeframe?`） | `host/trading/executors.ts:290-298`；生产端 `host/invest/execution.ts:26-36` 手里已有 `market` | 工厂派生时原样写 `market` | `executor-host.ts:17`（`marketSegmentOf(factory.id)`）、`executor-host.ts:26-29`（market+kind）、`execution-kind.ts:14` 的「跳过 `1d`」启发式 |
| CF-2 | `TradingAccount` 加 `venue?: string`、`marketType?: string` | `shared/trading/types.ts:185-218`；账户卡生成处（`binance-exchange.ts` 一带）与 `parseAccount`（`shared/trading/schema.ts:133-173`） | 执行器/工厂的 `venue`、`marketType` | `order-panel.ts:105-111`（`executorVenueOf`）、`session-launcher.tsx:372,379`、`session-workspace.tsx:791-796`、`executor-ticket.tsx:59,106` |
| CF-3 | `ExecutorInfo` 的 `venue`/`mode`/`kind` **已存在**（`client/trading-api.ts:176-226`，host 先推导（`routes.ts:518-522`）再在 `routes.ts:603-605` 发出） | 无需改，只需删客户端兜底 | — | `executor-match.ts:105,107`、`executor-ticket.tsx:51`、`session-launcher.tsx:148,197,353`、`strategy-manage.tsx:76`、`executor-host.ts:21` 的 `??` 右侧 |
| CF-4 | `TradingExecutor.mode` 改为注册期归一（或加 `kind?: string`），`kind` 只在一处从显式字段算 | `executors.ts:36-105`；`kindOfMarket`（`execution-kind.ts:19`） | 注册时校验/补齐 | `routes.ts:586`、`index.ts:4108`、`index.ts:5066`、`runtime.ts:2049` 之外的 `kindOfExecutorId(...)` |
| CF-5 | **字段已经在 wire 上，只是被解析器丢了**：浏览器建会话时每个账户都带 `venue/kind/pluginId/accountRef`（`session-launcher.tsx:352-380`），`parseExecutionInput` 只留 `{executorId, initialCash, leverage}`（`shared/trading/schema.ts:278-297`），host 于是只能从 id 再猜（`index.ts:4103-4110`），最后写进 header（`header.ts:54-56` 本来就收 `venue/pluginId/kind`） | 三步：给 `CreateExecutorSessionExecution` 的 paper 账户声明可选 `venue?/kind?/pluginId?`（`shared/trading/types.ts:49-60`）→ 解析时保留 → header 直接用；缺失才查注册表 | 浏览器已有的 `target.venue`/`kind` | `index.ts:4105,4109` 的 `executorId.split(':')[1] ?? 'unknown'`；查不到应让创建失败，而不是写 `'unknown'` |
| CF-6 | `binance-rest.ts:270` 改读 `TradingAccount.market`（字段已存在，`types.ts:214-215`） | `provider-binance/src/host/binance-rest.ts:270` | 探针账户补 `market` | 该行 `account.executorId.split(':')[2]` |
| CF-7 | `executorIdOf` 进 `shared/trading/executor-id.ts` 并从 `dsh-invest/identity` 值导出，provider 一律用它拼（现在 10 处手拼 + 构造器零调用） | `executors.ts:23`；10 个 provider 手拼处 | — | 不是删解析，是**让编码可逆**：构造器拒绝 `:` 形态的二义性（否则 CF-1 之外永远要猜） |

### 7.2 标的 / 行情面

| # | 契约改动 | 落点 | 生产者填什么 | 消灭的反解 |
|---|---|---|---|---|
| CF-8 | `InstrumentDetailTarget` 加 `venue?: string`、`ticker?: string` | `client/instrument/types.ts:21-32`（已有 `provider`/`market`，缺的正是这两段） | 每个 `openInstrument` 调用方：自选行 `item.provider`/`item.ticker`、行情卡片行、详情页切标的 | `detail-model.ts:37` 的 `parseDetailSymbol`（**14 个调用点**）、`resolution.ts:206-209`、`detail-bars.ts:57`、`book-body.tsx:113-134` 的 ticker 再解析 |
| CF-9 | `openInstrument` 改收 `string \| InstrumentTarget`（`{ instrumentId, venue?, ticker?, market?, name? }`） | `client/invest/types.ts:292`、`home/shared/cards.ts:219`、`client/invest/service.ts:399` | 生产者把行里已有的 `ticker`/`market` 一起传 | 同上：CF-8 的字段得有人填，入口就是这一个 API |
| CF-10 | `WatchlistItem` 加 `ticker?: string`（已有 `provider`/`market`） | `shared/watchlist.ts:153-172` | 加入自选时从目录行投影（`provider`/`market` 已是这么来的） | `watchlist/grouping.ts:83` 的 `tickerKeyOf`、`watchlist/index.tsx:515`（改传 `{instrumentId, provider, ticker, market}`）、`query.ts:124`、`extensions.ts:280` |
| CF-11 | `HistoryRequest` 加结构化 `venue?/ticker?/market?`（`instrument` 保留给 HTTP 串） | `host/invest/router.ts:77-93` | `feed-facade.ts:52-57` 手里就是 `FeedQuery{venue,ticker,market}` | `feed-facade.ts:52` 拼串 + router 里 `parseInstrument`/`splitMarketPrefix` 的进程内往返 |
| CF-12 | `QuoteFacet.quote` 入参从 `ids: readonly string[]` 改为 `targets: readonly { id: string; ticker: string; market?: MarketKey }[]` | `shared/invest/manifest.ts:424`；调用方 `host/quotes/service.ts:237` 已按 `{venue, market}` 分组（`groupRows`），分组里同时有 ticker | `group` 里带上 ticker | provider 的 4 处剥 venue：`ccxt/shared/manifest.ts:493`、`binance/shared/manifest.ts:323`、`polymarket/shared/manifest.ts:65`、`kalshi/host/ticker.ts:50` |
| CF-13 | `DynamicCandidate` / `DynamicCandidateInput` 加 `provider`（+`market`） | `watchlist/src/host/dynamic.ts:46-53`、`client/dynamic.ts:23` | 客户端候选构造处（`candidates.ts:141-152`）本来就知道 venue | `dynamic.ts:413`、`dynamic-group-dialog.tsx:132` |
| CF-14 | 换源候选的 wire **已经有** `venue`/`ticker`/`market`（`catalog/routes.ts:288-296`） | 无需改 | — | 消费方改用字段、别用合成出来的 `instrument`（`catalog/routes.ts:287` 那个串只留给 URL/日志） |
| CF-15 | `DetailTarget` **已经是** `{venue, symbol}`（`shared/invest/manifest.ts:303-306`） | 无需改 | 客户端按 CF-8 填 | `detail-routes` 透传 + provider `accepts` 的容错链 |

### 7.3 湖 / 持久化

| # | 契约改动 | 落点 | 生产者填什么 | 消灭的反解 |
|---|---|---|---|---|
| CF-16 | `series_state` 加 5 列（venue/market_type/symbol/kind/tf）+ `SeriesState` 加同名字段 | DDL `host/lake/cache.ts:36-43`、类型 `host/lake/types.ts:210-216`；用 `ensureColumns` 加法迁移（`:89-99`），**不要** bump `LAKE_SCHEMA_VERSION` | 写索引时 `seriesIdOf` 的入参本来就有 `SeriesKey` | `storage.ts:117`、`reconcile.ts:110`、`installations.ts:78`、`routes.ts:1351,1405`、`trading/routes.ts:558` |
| CF-17 | `SeriesSummary` 加 `venue/marketType/symbol/kind/tf` | `host/lake/types.ts:219-226`；产出端 `reconcile.ts:118` 手里有 `SeriesKey` | 原样回填 | `index.ts:3357`（纸面取价热路径）、`series.ts:489`（同请求第二次解析） |
| CF-18 | `SeriesStorageDeps.knownSeries` 从 `readonly string[]` 改为 `readonly SeriesKey[]` | `host/lake/storage.ts:28`；调用方 `routes.ts:684` 刚 `seriesIdOf(...)` 完 | 直接传 key | `storage.ts:152`（真往返） |
| CF-19 | `AttemptRecord` 加 `venue`/`marketType`（JSONL 只增字段，旧行缺就回退解析一次） | `host/lake/attempts.ts:44-54`；写端 `scheduler.ts:510` 手里有 `SeriesKey` | 写事件时带上 | `health.ts:189`（只留旧行兼容） |
| CF-20 | 台账 `标的` 列**原样写 `instrumentId`**（CSV 引号已能处理 `/`、`:`、`,`） | `host/trading/order-ledger.ts:129-138` | — | `expand()` 的猜测；`readTransactions`（`:304`）不再是另一个身份 |

### 7.4 界面契约

| # | 契约改动 | 落点 | 消灭的反解 |
|---|---|---|---|
| CF-21 | `WatchlistColumnContribution` 加 `category?: 'symbol'\|'price'\|'volume'\|'trend'\|'status'\|'other'`（缺省按 `data` 推断，**不再按 id 后缀猜**） | `client/invest/watchlist.ts:51-66` | `watchlist/table-settings.tsx:129-137,194`；顺带修 5 个在册列分错类（`tencent:open`、`sina:range`、`polymarket:notional`、`field.amount`、`field.open`） |
| CF-22 | `HomeCardProps.local` 从可选改为必填（`container.tsx:281` 本来就总传） | `home/shared/cards.ts:209` | `eastmoney/signal-lists.tsx:657` 的 `props.id.slice(indexOf(':'))` |
| CF-23 | 展示名走 `ExecutorInfo.label`/`description`（字段已存在，`trading-api.ts:213`） | 消费端 `session-workspace.tsx:124-131,791-796` | 拿整条 id 当 i18n key、`trading.provider.name.${venue}` 拼 key 再回退 `charAt(0).toUpperCase()` |
| CF-24 | 仲裁动作视图改签名收 `{ mode, kind, pluginId }`（`InboxView` 三个字段都已存在，`packages/api/.../view.ts:73-75`） | `executor-action-ui/src/describe.ts:58` | `target.executorId.split(':')` |
| CF-25 | dataset / 榜单声明 `official?: boolean`（现在靠 id 命名空间推） | `market/src/client/detail-tabs/index-constituents.tsx:104` | 用 `id.startsWith('...')` 判「官方」 |

### 7.5 补字段之后仍然要解析的四类（无法消除，但可以收敛）

1. **用户手输**：`watchlist/src/client/manual.ts:43`。只能解析，现在是全仓唯一「拒绝二义」的实现
   （`TICKER` 拒第二冒号）——应反向统一：`VENUE` 允许 `.`（现在 `eastmoney.sh.etf` 手输被拒）。
2. **旧磁盘行**：`home/layout-db.ts:153`（旧 `{id}`）、`watchlist` 旧条目无 `provider`。
   读时迁移 + 写回（现在已经这么做），迁移完成后就能删解析。
3. **HTTP 路径/查询参数**：`/detail/:venue/:ticker`、`/lake/...?seriesId=`。边界解析必须留，
   但只该出现在 handler 入口；CF-11/CF-16 之后，进程内不再需要第二遍。
4. **第三方字符串**：Vela symbol（`BINANCE:linear-usdt:BTC/USDT:USDT`）。`order-panel.ts:48-84`
   与 `executor-match.ts:24-56` 的 R1+R2 实现已经正确，保留；但它应该是 **shared 里的一份**，
   而不是每个消费点各写一遍。

### 7.6 落地顺序（按「删掉的解析数 / 改动面」排）

1. **CF-8 + CF-9**（详情目标结构化）→ 删 ~17 处，且 D1 的两个 bug 顺手消失（自选点击与
   图表同步都能拿到结构化身份）。
2. **CF-16 + CF-17 + CF-18 + CF-19**（湖的身份列）→ 删 8 处，且去掉纸面取价热路径的全表解析。
3. **CF-1 + CF-2 + CF-3 + CF-5**（执行器/账户字段）→ 删 ~14 处，且 `execution-kind` 的启发式可删。
4. **CF-12**（报价切面结构化）→ 删 4 个 provider 的剥前缀。
5. **CF-10 + CF-21 + CF-22**（自选/界面契约）→ 删 5 处，修列分类错误。
6. **CF-11 + CF-13 + CF-14**（进程内往返与候选）→ 删 4 处。
7. **CF-7**（唯一构造器 + 值导出）→ 让编码重新可逆，是前 6 步不反弹的前提。

每一批的验收标准都一样：**删掉解析之后，同名的旧测试里不许再出现「拼一个 id 再断言拆出来」的用例** ——
那类测试会把反解固化成契约。
