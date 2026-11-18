# 13 · 分诊

先取证据，再猜原因。四条命令能回答大部分问题。

## 0 · 先取证据

| 证据 | 怎么拿 | 它能说什么 |
|---|---|---|
| 装上了吗 | `GET /dsh-invest/health` | `invest.venues` / `invest.facets` / `details` / `datasets` / `router` / `hub` |
| 源出现在图表里吗 | `GET /dsh-invest/sources` | source 行与 venue 行（字段含义见 [`00-map.md`](./00-map.md) §6） |
| 数据面通吗 | `GET /dsh-invest/data/<venue>/symbols`、`/router/history?instrument=VENUE:TICKER&timeframe=1d&limit=100` | 目录条数、bars 条数、错误码 |
| 出站怎么了 | `GET /dsh-invest/telemetry?limit=200`；`$DSH_HOME/invest/logs/host-<pid>.jsonl` | 请求数、状态码、耗时、被抹掉的秘密 |

浏览器侧的 `warn/error` 落到 `<workspace>/.dsh-invest/client.log`。

## 1 · 装了没反应

| 症状 | 先查 |
|---|---|
| `/health` 里 venue 数是 0 | ① `cordis.patch.yml` 的 `id`/`name` 是否等于包名；② `dsh.bundle.patch` 是否指向它；③ `apply` 里是否真的注册了（`ctx.effect` 的 label 出现在日志里） |
| `/sources` 有它，图表选择器里没有 | `assetClass` 缺省被当 `crypto`（股票源必须写 `equity`/`etf`…），或 `catalog` 缺失且没有 `dynamicScreen` |
| `provideVenue` 抛了 | 校验错误码会点名字段（`invalid` / `conflict` / `duplicate-venue` / `unsupported-feature`）；照着 [`03-venue.md`](./03-venue.md) §5 对 |
| 注册两次 | 注册没包在 `ctx.effect` 里，或 HMR 后没走 disposer |
| 换 caps 不生效 | manifest 是快照；用 `handle.replace(m)`（[`03`](./03-venue.md) §9） |
| 有 venue 但详情面板空 | 这次是 detail-only 源：`/health` 的 `details` 里看它在不在、`sections` 是不是空 |

## 2 · 图表

| 症状 | 先查 |
|---|---|
| **只有一根 K 线** | [`04-bars.md`](./04-bars.md) §4：上市前/空窗口返回 `[]` 被当成 502 抛了。第二查 §3：是否只返回了窗口头部 |
| **往左拖没历史 / 只有一页** | §3 第 4 条：没取尾。判据：`limit=100` 的响应里第一根的时间应**严格变小**下一页 |
| **日期差一天** | §5：日线用了市场本地零点 |
| **OHLC/成交量全错** | §5 末 + [`checklists/01`](./checklists/01-data-source.md) §3：列序、单位、缺失补 0 |
| 最后一根冻住 | 没有 `stream` 时图表轮询 `limit: 2`；你只返回了已收盘 bar（§8） |
| 图能画但一换周期就空 | `history.caps.timeframes` 声明了但没实现；或该周期没有 Vela 映射 |
| 开市/休市状态不对 | `clock`（时区、sessions、holidays）；`clock.extended` 只有真有盘前后才声明 |

## 3 · 搜索 / 目录

| 症状 | 先查 |
|---|---|
| 搜不到标的 | `catalog` 没注册；或目录只拉了一页（要翻完）；`names: true` 没开导致只有代码 |
| 目录有但点了画不出 | 目录里的 `ticker` 与 `accepts`／向上游请求的写法不一致（路由只 `trim()`，不 uppercase） |
| 选择器里同一 ticker 多行 | 多个源共用同一批代码（东财/上交所/深交所的 ETF）；用 e2e 的 `acceptBarsFrom` 钉住 |
| `enumerate` 是 false | 没有 `catalog.list` |
| 图标不显示 | `symbolIcon` 模板（`{ticker}`/`{base}`）；`icon` 是 **source 级**的插件图标，不是标的图标 |

## 4 · 详情 / 快照 / 推送

| 症状 | 先查 |
|---|---|
| 详情面板说「没有数据」 | `accepts` 返回 false（记得入参是 `symbol` 不是 `ticker`）；或 section 没声明 |
| 声明了 section 但注册被拒 | 声明与实现**双向**一一对应（[`05`](./05-detail-snapshot-stream.md) §1） |
| 两个源抢同一个 section | `priority` 升序，小的先；**只有 `profile` 合并**，其余首个成功胜出 |
| 自选没有 24h 涨跌 | 没有 `snapshot` 切面；或 `changePct` 写成了小数（要百分数） |
| 推送不来 | `connKey` 空/抛（注册期就该校验失败）；`connect` 没返回驱动；帧没带 `spec.key` |
| 断线后不重连 | 重连是 Hub 的事，你只负责一帧进一帧出；检查 `close()` 之后是否还在回调 |

## 5 · 执行

| 症状 | 先查 |
|---|---|
| 注册被拒：缺 adapter | `adapter` 必填（[`06`](./06-execution.md) §2） |
| 注册被拒：market 多但没 perMarket | 市场 > 1 必须 `perMarket: true` + `createIn` |
| 注册被拒：executor 不在闭集 | V6：manifest 会创建的每个执行器都要出现在 `adapter.executorIds` |
| 账户页看不到连接入口 | adapter 的 `probe`/`cards` 没给出账户卡，或 `credentials` 面缺失 |
| 下单成功但界面没有 | `place` 的返回值形状；`RestingOrder` 表示「已受理未成交」 |
| 改了代理不生效 | 你把 `scope.egress()` 的结果存下来了 —— 它是函数，每次请求都要重新取 |

## 6 · dataset / 配置 / 凭据

| 症状 | 先查 |
|---|---|
| 榜单卡片不刷新 | `/health` 的 `datasets`（注册了几个、hub 挂着几个 topic）；`minIntervalMs` 被地板抬到 5000 |
| `provideDataset` 抛 | id 形状（`<plugin>:<local>`）；同 id 已注册 |
| 页面拿不到数据但 HTTP 能读 | 页面只走 `data.subscribe`（WS），不读 HTTP；看 `features.includes('datasets')` |
| 配置卡片不出来 | `provideProviderConfig` 在没注册表的宿主上**抛错**（要 try/catch）；`dsh.bundle.patch` 没装好 |
| 填了 Key 但请求还是 401 | 四条来源的优先级（[`08`](./08-config-credentials.md) §5）；`catalog` 与湖驱动**拿不到** `q.credentials` |
| 保存后值没了 | secret 字段在写空字符串时是「保留原值」，清空要用 `remove` |

## 7 · 客户端半

| 症状 | 先查 |
|---|---|
| 整个 Web UI 起不来 | 静态 `inject` 里加了 `slots` 以外的服务 → 启动链被挡住 |
| 面板/列画了两遍 | 缺 `entrySeated` 去重（[`10`](./10-client.md) §1） |
| HMR 后报「已经注册过了」 | 注册没包在 `ctx.effect` 里 |
| 换标的后面板不更新 | 用了 `registerWidget` 但没读 `props.activeInstrumentId`；或该用 `registerDataView` |
| 窗口最小化还在打请求 | `props.visible === false` 时没停轮询 |
| 图表图标点了没反应 | `chart.icon` 不可点击，要用 `chart.action` |

## 8 · 引擎

| 症状 | 先查 |
|---|---|
| 指标选择器里没有它 | `language` 重复（后注册的抛）；client 半没注册（图表只看 client 表） |
| 图上与回测里数值不同 | 两个引擎都实现了同一语言 —— 一种语言只该有一个执行体 |
| 回测选不到引擎 | `info.sources` 没覆盖你要的那组数据源（`find(sources)` 要求**全覆盖**） |

## 9 · 一条经验

**空数组有两种含义**：代码不存在，或代码存在但这段区间没有交易日。把后者当错误，
会毁掉回溯分页（2026-11-14 腾讯 688836 日线只剩 1 根的真实事故）。只有能**可靠**区分时
才报错（404、元数据空、`qt` 空）；否则空页就是空页。
