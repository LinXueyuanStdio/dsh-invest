# 04 · 详情 / 快照 / 推送

适用：任何 catalog/history 之外的**读**面。执行面见 [`05-execution.md`](./05-execution.md)。

先读 [`../05-detail-snapshot-stream.md`](../05-detail-snapshot-stream.md)。

---

## 1 · detail（资讯 / 公告 / 简况 / 盘口）

- [ ] **P0** `caps.sections` 与实现的方法**一一对应**（声明了没实现、实现了没声明都拒）。
  四个 section：`news` / `announcements` / `profile` / `depth`。
- [ ] **P0** `accepts(ref)` 是纯函数；入参字段是 **`symbol`**（不是 `ticker`）；抛错按 false。
- [ ] **P0** 四个方法返回 **`DetailResult`**（`{ ok:true, data, asOf }` / `{ ok:false, code, … }`），
  **不抛**。它不是行情那边的 `DataResult`（`packages/dsh-invest/src/shared/detail.ts:123-138`）。
- [ ] **P0** `live` 返回的 `DetailLive` 只有 **`close()`**，没有 `stop()`
  （`shared/detail.ts:102-107`）；`close()` 之后不许再回调。
- [ ] **P0** 没有数据给 `not-covered`，不要用 K 线编五档，也不要把「没有简况」做成 error。
- [ ] **P0** 出站只走 `ports.fetchJson`；`ports.credentials` 与 `q.credentials` 同值。
- [ ] **P1** 同一 section 多个 provider 时按 `priority` 升序**回退**（首个成功胜出）；
  **只有 `profile` 会合并**（`packages/dsh-invest/src/host/detail/service.ts:102,287-290`）。
  想在一条流里聚合就在 provider 内部自己聚合。
- [ ] **P1** 一个 section 失败不拖垮另外两个：`ProfileDocument.warnings` 承载部分失败。
- [ ] **P1** 盘口：缺档时数组短，**不补 0**；`asOf` 说明这份数据多旧。
- [ ] **P1** 没有行情牌的详情源用 `markets: []` manifest，不造假 venue。
- [ ] **P1** 资讯源通常认领**别人的 venue**（`accepts` 比对的是被认领的 venue，不是自己的 id）。

**回归**：`describeVenue` 的 section 检查；每个 section 一条 `ok:false` 的用例（证明回退链能吃到
下一个 provider）；`live` 一条「close 后不再回调」。

## 2 · snapshot（24h 行情）

- [ ] **P0** `read(port)` 一次拿**全市场**，返回 `{ tickers, asOf }`；不要按 symbol 逐个查。
- [ ] **P0** `price` 是数字；**`changePct` 是百分数**（`1.5` = +1.5%）；`quoteVolume` 是**计价**
  货币成交额。
- [ ] **P0** `asOf` 是拿到这份快照的时刻（epoch ms）。
- [ ] **P1** 失败分类同 [`01-data-source.md`](./01-data-source.md) §4；宿主缓存 60 s，失败不缓存。
- [ ] **P1** 快照失败只该让那一列/那个筛选失去数据，不能拖垮 K 线。

**回归**：一条「20 只标的」的用例（证明没有按 symbol 循环）；一条 429 的分类用例。

## 3 · stream（推送）

- [ ] **P0** `caps.channels` 非空且是已知通道；`unwatch` 是布尔。
- [ ] **P0** `connKey(spec)` 对**每个** channel × market 返回非空字符串（注册期会抽样调用，
  抛错也拒注册）。不能合并的源返回 `${venue}#${symbol}`。
- [ ] **P0** `connect(init)` 只负责连；重连/退避/多路复用归 Hub。
- [ ] **P0** 每一帧带核心分配的 **`spec.key`**（否则路由不回去）。
- [ ] **P0** `close()`/`dispose` 之后不再回调；页面隐藏/窗口关闭要停。
- [ ] **P1** `maxSymbolsPerConn` 诚实（说大了会被上游踢）。
- [ ] **P1** `timeframes` 只列**会推送**的周期；缺省 = 声明市场支持的全部。
- [ ] **P1** 没有 stream 也能用（图表自动 3 s 轮询）；不要为了“看起来实时”假装有。

**回归**：一条「两帧的 key 正确路由」的用例；一条「close 后不再 emit」的用例；
一条 `connKey` 对非合并源返回不同值的用例。

## 4 · 三个面的分工

| 需求 | 面 |
|---|---|
| 某只标的的资讯/公告/简况/盘口 | `detail` |
| 自选表的一列 24h 涨跌 | `snapshot` |
| 图表最后一根实时跳动 | `stream`（没有就轮询） |
| 全市场热度榜 | **dataset**（[`06`](./06-dataset-and-config.md)） |
