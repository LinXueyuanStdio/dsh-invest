# 04 · detail / snapshot / stream / execution 检查清单

适用：给一个 provider 加资讯、简况、盘口、24h 快照、WebSocket 推送或交易执行。
这四类都不是“画 K 线”的必需项；没有它们，图表仍应能工作（轮询/无面板）。

先读 [`../protocol.md`](../protocol.md) §7，以及 `docs/architecture/11-layering.md`
（执行器的 unknown/reconciliation 要求）。

---

## 1 · detail（news / profile / depth）

- [ ] **P0** `caps.sections` 与实现的方法**一一对应**；验证期双向检查。
- [ ] **P0** `accepts(ref)` 是纯函数（不联网、不抛错）；它决定这个 provider 覆盖哪些标的。
- [ ] **P0** `news` / `profile` / `depth` 返回 `DataResult`（`{ok:true,...}` / `{ok:false,code,message}`），
  **不要 throw**；抛错会被当成 provider bug。
- [ ] **P0** `live`（可选）返回 `DetailLive`（带 stop）；只在面板可见时轮询/订阅，
  关闭即停；不要留定时器。
- [ ] **P0** 凭据：用 provider 自己的 auth 解析；不要把 key 放进 manifest、错误信息、日志。
- [ ] **P1** `priority` 小的先；同一 section 多个 provider 时由核心合并。
- [ ] **P1** `depth` 的档位/量/价要真实；缺档不要补 0；`asOf` 要能说“这份多旧”。
- [ ] **P1** 没有目录的 venue 也能用 `accepts` + `/symbol` 的 clock 回答；不要假设 catalog 存在。

**回归测试**：section 1:1；`accepts` 覆盖/不覆盖；news/profile/depth 的 ok/error；
`live` 的 stop 只调用一次、停止后不再回调；凭据不出现在错误字符串里。

---

## 2 · snapshot（24h tickers）

- [ ] **P0** `read(port)` 返回 `{ tickers, asOf }`；`asOf` 是宿主拿到快照的时刻。
- [ ] **P0** `price` 是有限数；`changePct` 是**百分数**（`1.5` = +1.5%，不是 0.015）；
  `quoteVolume` 是计价货币成交额。
- [ ] **P0** 全市场快照不要按 symbol 逐个请求；一次拉全量，宿主 60 s 缓存 + 单飞。
- [ ] **P1** 快照失败只让这一列/筛选缺失，不拖垮 bars 和图表。
- [ ] **P1** 不返回未声明的字段给 UI；`/tickers` 是紧凑输出。

**回归测试**：字段单位；空/缺行；429/5xx 分类；`asOf` 单调。

---

## 3 · stream（WebSocket / 长连接）

- [ ] **P0** `caps.channels` 非空；每个 channel 对每个 market 的 `connKey(spec)` 返回非空字符串。
  不能合并就返回 `${venue}#${symbol}`，不要返回空。
- [ ] **P0** `unwatch` 说实话：不能发退订帧就 `false`；Hub 只能靠重连退订。
- [ ] **P0** `connect(init)` 返回 `ConnectionDriver`；重连/退避/订阅生命周期归 Hub，
  不要在 driver 里再写一套重连循环。
- [ ] **P0** 帧必须带回核心分配的 `spec.key`；不要自己生成 key。
- [ ] **P0** 清理：`dispose`/`close` 后不再回调；页面隐藏/窗口关闭时 Hub 会退订。
- [ ] **P1** `maxSymbolsPerConn` 诚实；超过会让 Hub 拆连接。
- [ ] **P1** `timeframes` 只列推送真的支持的周期；没声明时 Hub 认为全部。
- [ ] **P1** 没有 stream 也能用：图表自动回退 3 s 轮询（不要为了让“看起来实时”而假声明）。

**回归测试**：`connKey` 非空/可合并；帧 key 回传；close 后无回调；无 stream 时客户端轮询。

---

## 4 · execution（交易执行器 / 交易所适配器）

- [ ] **P0** `caps.modes` 只列真正支持的（`paper`/`testnet`/`live`）；`methods` 与实现一一对应。
- [ ] **P0** `credential` 是**字段描述**（label/kind/required…），不是值；值由宿主凭据面持有。
- [ ] **P0** `perMarket: true` 用 `createIn(mode, market, scope)`；否则用 `create(mode, scope)`。
- [ ] **P0** `executorId` 只在旧 id 语法不同且必须兼容时给；不要用它隐藏市场。
- [ ] **P0** 订单路径必须处理“结果未知”（`Submitted`/timeout 不是失败）；不要伪造 `filled`。
- [ ] **P0** 实盘要有对账：启动/运行中把本地状态对齐交易所；外部订单与对账差异要能表达。
- [ ] **P0** 先持久化意图再发单（或明确记录“没有屏障”的限制）；崩溃后不能既不知道发过什么、
  也无法对账。
- [ ] **P0** 幂等：clientOrderId/重试；`cancel`/`modify` 的失败不能当成“没发生”。
- [ ] **P0** 永远不要在测试/示例里下真单；用 fake adapter/executor。
- [ ] **P0** 凭据/账户号/签名不出现在错误、日志、UI。
- [ ] **P1** 账户卡/探针（adapter）与执行器一起构成交易 venue；没有 adapter 时 UI 仍要能列账户。
- [ ] **P1** 费率/最小下单量/精度来自交易所，不要硬编码；`mintick`/`stepSize` 与下单一致。
- [ ] **P1** `paper`/`testnet` 与 `live` 用同一套订单形状；策略不应知道自己在哪种执行里。

**回归测试**：methods/caps 1:1；credential 不含值；create/createIn 的 market 路由；
unknown 状态不被判成 rejected；对账差异可表达；fake 下单路径无网络。

---

## 5 · 与其它切面的关系

- [ ] **P0** 加 detail/snapshot/stream/execution 不改变 history 的 caps 语义；
  一个切面失败只少一个功能。
- [ ] **P1** 同一 venue 的 lake/history/detail 用同一套 symbol 写法与时钟。
- [ ] **P1** 新增切面后更新 `tests/index.spec.ts` 与 `manifest.spec.ts`，并在 `/health`/日志里
  能看到数量（`InvestStats`）。
