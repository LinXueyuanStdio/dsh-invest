# 04 · 详情 / 批量报价 / 快照 / 推送

适用：任何 catalog/history 之外的**读**面与推送面。执行面见 [`05-execution.md`](./05-execution.md)。

先读 [`../05-detail-quote-stream.md`](../05-detail-quote-stream.md)。
核实于 2026-11-27；行号以当日 main 为准。没写前缀的 `shared/…` / `host/…` / `client/…`
都在 `packages/dsh-invest/src/` 下，`integrations/…` 是仓库根相对路径。

---

## 1 · detail（资讯 / 公告 / 简况）

- [ ] **P0** `caps.sections` 与实现的方法**一一对应**（声明了没实现、实现了没声明都拒）。
  三个 section：`news` / `announcements` / `profile`（`packages/dsh-invest/src/shared/detail.ts:21`）。
- [ ] **P0** `accepts(ref)` 是纯函数；入参是 **`DetailTarget{ venue, symbol }`** —— 字段是
  `symbol`，不是 `ticker`（`shared/invest/manifest.ts:271-274`）；抛错按 false。
- [ ] **P0** 方法收到的 `DetailQuery` 字段是 **`ticker`**（`shared/detail.ts:42-58`）。
  两个对象别混：桥在 `packages/dsh-invest/src/host/invest/detail.ts:60-68` 里把
  `symbol` 改名成 `ticker`。
- [ ] **P0** 方法返回 **`DetailResult`**（`{ ok:true, data, asOf }` / `{ ok:false, code, … }`），
  **不抛**（`shared/detail.ts:137-152`）。它也不是行情那边的 `DataResult`。
- [ ] **P0** **盘口不在 detail**：没有 depth section、没有 `DetailProvider.depth`；要盘口就写
  `stream` 的 `orderbook` 通道（`shared/detail.ts:6`、`host/mux/kinds/market.ts:44`）。
- [ ] **P0** 没有数据给 `not-covered`，不要把「没有简况」做成 error；空 `items` 是合法结果
  （`host/detail/selection.ts:38-49`）。
- [ ] **P0** 出站只走 `ports.fetchJson`；`ports.credentials` 与 `q.credentials` 同值**但默认不填**
  （注入口已废弃，要 Key 自己 `credentials.resolve`，见 [`../08-config-credentials.md`](../08-config-credentials.md) §3.5）；
  自己建 WS 才读 `ports.proxyUrl`（`shared/detail.ts:98-114`）。
- [ ] **P0** ⚠️ **核心缺口**：manifest 的 `announcements` 目前不会被投影到 provider 上
  （`host/invest/detail.ts:69-71` 只桥 news/profile/live），section 会永远 `not-covered`。
  交付公告源之前先在核心补这一行；别在 provider 里绕。
- [ ] **P1** 同一 section 多个 provider 时按 `priority` 升序**回退**（首个成功胜出，
  `host/detail/merged.ts:71-74`）；**只有 `profile` 会合并**（`host/detail/service.ts:114,133-153`）。
  想在一条流里聚合就在 provider 内部自己聚合。
- [ ] **P1** 一个 section 失败不拖垮别的：`ProfileDocument.warnings` 承载部分失败
  （`shared/detail.ts:241-243`），整体仍 `ok:true`。
- [ ] **P1** 不要自己缓存：TTL 归核心（news 60s / announcements 300s / profile 600s，
  `host/detail/service.ts:41-46`），订阅面的节奏是 mux 的 5 分钟轮询
  （`host/mux/kinds/detail.ts:19-23`）。
- [ ] **P1** `live` 返回的 `DetailLive` 只有 **`close()`**（`shared/detail.ts:117-121`）；
  `close()` 之后不许再回调 `onResult`。现在生产里没有调用点，实现前先确认谁调。
- [ ] **P1** 没有行情牌的详情源用 `markets: []` manifest，不造假 venue
  （`shared/invest/validation.ts:116-126`）。
- [ ] **P1** 资讯源通常认领**别人的 venue**（`accepts` 比对的是被认领的 venue，不是自己的 id；
  巨潮的例子见 `integrations/dsh-invest-provider-cninfo/src/host/detail.ts:58`）。

**回归**：`describeVenue` 的 section 检查；每个 section 一条 `ok:false` 的用例（证明回退链能吃到
下一个 provider）；`live` 一条「close 后不再回调」。

## 2 · quote（批量报价）

- [ ] **P0** `quote(ids, port)` 的 id 是 `<venue>:<ticker>`，回填的 `instrumentId` 必须**原样**
  （`shared/invest/quote.ts:13-15`）。
- [ ] **P0** 覆盖不到的 id 放 **`missing`**，不为它抛整批（`packages/dsh-invest/src/shared/invest/quote.ts:32-37`；
  `shared/invest/manifest.ts:385-396`）；核心会把它们交给 ticker 聚合兜底
  （`host/quotes/service.ts:102,110-121`）。
- [ ] **P0** 整批失败才 reject；抛了会让**整组** id 转兜底（`host/quotes/service.ts:103-105`）。
- [ ] **P0** `caps.batch` 是上游单次真实上限（正整数，`validation.ts:230-233`），但**核心不按
  它分片**（`host/quotes/service.ts:99` 整组一次传）—— 超了要自己分或自己拒。
- [ ] **P0** 出站只走 `port.fetchJson`；不要自己缓存（核心按 `(workspace, venue, market)` 缓存，
  TTL = `max(5s, refreshSec)`，`host/quotes/service.ts:78,84,92-96`）。
- [ ] **P1** `price` 数字、`pct` 百分数、`timestamp` 是数据点时间（不是取数时间，
  `packages/dsh-invest/src/shared/invest/quote.ts:13-29`）；缺 `prevClose`/`pct` 时核心能反推。
- [ ] **P1** 「这只没覆盖」用 `missing` 表达，不要靠 `classifyError`：`quote.classifyError` 目前
  **没有调用点**（`host/quotes/service.ts:103-107` 整组 catch 后直接回落 ticker 聚合），写了不生效。
- [ ] **P1** `caps.markets` 只声明真的支持的市场；注册期会查它是声明市场的子集
  （`validation.ts:184`）。`describeVenue` 没有 quote 专属检查条目。

**回归**：20 只标的一次 `fetchJson`（证明没有按 symbol 循环）；一只 `missing` 的用例（证明
ticker 兜底被走到，`host/quotes/service.ts:110-121`）。

## 3 · snapshot（24h 行情）

- [ ] **P0** `read(port)` 一次拿**全市场**，返回 `{ tickers, asOf }`（`packages/dsh-invest/src/shared/invest/manifest.ts:227-256`）；
  不要按 symbol 逐个查。
- [ ] **P0** `price` 是数字；**`changePct` 是 24 小时百分数**（`1.5` = +1.5%）；`quoteVolume` 是
  **计价**货币成交额（`packages/dsh-invest/src/shared/invest/manifest.ts:227-235`）。
- [ ] **P0** `asOf` 是拿到这份快照的时刻（epoch ms），不是数据点时间。
- [ ] **P1** 失败分类同 [`01-data-source.md`](./01-data-source.md) §4；宿主缓存 60 s、**进程内**、
  单飞、不落盘（`host/feed/index.ts:1160,1308-1310,1325`），失败不缓存。
- [ ] **P1** 快照失败只该让那一列/那个筛选失去数据，不能拖垮 K 线
  （`host/invest/router.ts:837-847`）。
- [ ] **P1** **不要拿 snapshot 做自选批量报价**：自选走 `quote`；快照只服务加标的候选表
  （`packages/dsh-invest-watchlist/src/client/candidates.ts:63`）与 `/router/quote` 单只
  （`packages/dsh-invest/src/host/invest/router.ts:956-980`），且口径是 24h 而不是昨收。

**回归**：一条「20 只标的」的用例（证明没有按 symbol 循环）；一条 429 的分类用例。

## 4 · stream（推送）

- [ ] **P0** `caps.channels` 非空且只用 12 个已知通道
  （`shared/invest/stream.ts:16-19`；空表与闭集校验 `validation.ts:357-359,376-379`）。
- [ ] **P0** `connKey(spec)` 对**每个** channel × `caps.markets` 覆盖的每个市场返回非空字符串
  （注册期抽样调用，抛错也拒注册，`validation.ts:372-406`）。不能合并的源返回
  `${venue}#${channel}#${symbol}`（腾讯，`integrations/dsh-invest-provider-tencent-finance/src/host/orderbook-stream.ts:70`）。
- [ ] **P0** 私有通道（`balance`/`orders`/`positions`/`myTrades`）的 `connKey` 必须含
  `credentialRef`，两个账户不能共用一条连接（CCXT，`integrations/dsh-invest-provider-ccxt/src/shared/manifest.ts:330-333`）。
- [ ] **P0** `channelMarkets` 说真话（单通道只在部分市场存在时用它，`packages/dsh-invest/src/shared/invest/manifest.ts:202-209`；
  它**没有注册期校验**，写错只在订阅时被 `host/invest/hub/index.ts:222-225` 拒）。
- [ ] **P0** `connect(init)` 只负责连；重连/退避/宽限/引用计数/扇出归 Hub
  （`packages/dsh-invest/src/shared/invest/stream.ts:1-9`、`host/invest/hub/index.ts:117-151`）。自己开定时器重连就是绕过账本。
- [ ] **P0** 每一帧带核心分配的 **`spec.key`**（`packages/dsh-invest/src/shared/invest/stream.ts:173-177`），否则路由不回去；
  `status` 帧只影响这条连接。
- [ ] **P0** `ready` 的语义：解析 = 连上且首批订阅被上游确认；生产有 15 s 上限，超时按本次
  订阅失败（`packages/dsh-invest/src/index.ts:3009`、`host/invest/hub/slots.ts:126-147`）。
- [ ] **P0** `close()`/`dispose` 之后不再回调；`frames` 结束或抛错 = 交给 Hub 决定重连还是放弃
  （`packages/dsh-invest/src/shared/invest/stream.ts:275-281`）。页面隐藏/窗口关闭要停是客户端责任。
- [ ] **P0** 不要自己校验私有流归属：Hub 挡空 `credentialRef`（`hub/index.ts:205-207`），mux 的
  私有 kind **fail closed**（`host/mux/kinds/private.ts:143-150`），生产实现还会查账户登记
  （`packages/dsh-invest/src/index.ts:4676-4684`）。`credentialRef` 是不透明连接 id，不是密钥，不要进日志。
- [ ] **P1** 退订能力靠**驱动实现 `unsubscribe`**，不是 `caps.unwatch`：`unwatch` 与
  `maxSymbolsPerConn` 目前只被校验和投影进 caps，核心没有消费者（`validation.ts:360-365`、
  `projection.ts:144,150`；Hub 调的是 `driver.unsubscribe?.()`，`hub/slots.ts:323,345`）。
- [ ] **P1** `timeframes` 只列**会推送**的周期；缺省 = 声明市场支持的全部。
- [ ] **P1** 轮询式 provider 也走同一通道：`connect()` 里用 `init.port.fetchJson` 定时读，退订
  就停表（腾讯，`integrations/dsh-invest-provider-tencent-finance/src/host/orderbook-stream.ts:47-53,118-170,214-224`）。
- [ ] **P1** 没有 stream 也能用（图表自动 3 s 轮询，`client/chart/host-provider.ts:116-117`）；
  不要为了「看起来实时」假装有。

**回归**：一条「两帧的 key 正确路由」的用例；一条「close 后不再 emit」的用例；
一条 `connKey` 对非合并源返回不同值的用例；一条「两个 `credentialRef` 不共用连接」的用例；
轮询式驱动一条「unsubscribe 之后不再有帧」。

## 5 · 四块分工

| 需求 | 面 |
|---|---|
| 某只标的的资讯/公告/简况 | `detail` |
| 自选表的现价与涨跌幅 | `quote` |
| 图表最后一根实时跳动 / 详情头报价 / 五档盘口 | `stream`（`bars` / `ticker` / `orderbook`；没有就轮询） |
| 加标的候选表里一列 24h 涨跌 | `snapshot` |
| 全市场热度榜 | **dataset**（[`06`](./06-dataset-and-config.md)） |

浏览器侧只连一条 `/dsh-invest/mux`（`shared/mux/wire.ts:19`），17 个 kind 是闭集
（`shared/mux/wire.ts:22-41`）；provider 不能加 kind，扩展点是 dataset
（`host/mux/kinds/index.ts:1-9`）。
