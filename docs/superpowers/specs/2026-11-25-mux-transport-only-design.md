# mux 重构：订阅平面收回传输层

Status: ready-for-agent（approved 2026-11-25；实施中：Phase A）
Decision: **D-66…D-72**（落地时写入 [docs/architecture/27-frontend-subscription-plane.md](../../architecture/27-frontend-subscription-plane.md)）
依据：[next.html](../../websocket/next.html)、[订阅平面 spec](2026-11-24-frontend-subscription-plane-design.md)、
[算法文档](../../algorithm/index.html) §3.6/§4.1、host/client 两轮重构审计（本文 §2、§3）。

## 1 问题（用户侧）

mux 落地时**没有复用既有基础设施**，自己长了一套平行实现，并且已经造成了真实缺陷：

- **两层池**：`hub/topics.ts` 的 BroadcastPool 与 `DatasetHub` 已经按身份去重、宽限、留 last、单飞；
  `host/mux/broker.ts`（261 行）又做了一遍。结果一条 bars 订阅要过**四层计数**，
  两套 30s 宽限叠成"上游最长 60s 才真的停"。
- **两套 dataset 供应**：`kinds/dataset.ts` 自己查 provider 表、做版本协商/投影/每帧校验；
  既有 `DatasetHub` 才是唯一认识"先场景、后 provider"的地方。结果 mux 上的场景订阅直接
  `not-covered`（对真宿主实测）。
- **三套投递语义**：kind 目录声明 `bars/trades` 是 journal，但落到 Hub 后实际是 latest；
  传输层按目录判定，**背压一次就把一条 latest 订阅以 `subscription-overflow` 停掉**。
- **Hub 信封泄漏到 wire**：Hub 发布的是 `{payload, closed?}`，旧通道会摊平，mux 的
  market/private kind 原样 `sink.push` ⇒ 客户端拿到 `{payload, closed}` 而不是 OHLCV。
- **校验位置错**：dataset 的 current 载荷校验在 **per-sink** 的 `push` 里，N 个订阅者 = N 次 zod；
  它应该在"一份上游一次"的 publish 点。
- **两份客户端账本**：`client/mux/client.ts`（344 行）是 `data-stream.ts` 订阅表的更弱副本。
- **三份错误折码 / 五种 connected**：mux 端口把 `no-provider`、`unconfigured`、`not-implemented`
  折成 `upstream-error`，于是它们**变成可重试**，界面给出永远点不好的「重试」。
- **"装上端口 = 能力可用"**：transport `down` 后端口不卸、`mux:'off'` 客户端不认，
  `sharedMarketStream()` 永远解析到 mux，**不会再回退旧通道**；`e2e/mux/03-degrade` 的标题
  写着「回退到轮询」，注释与断言却承认没有回退。
- **协议里有 5 个只写不读的字段**：`ready.kinds[].title`、`ready.datasets`（整份 JSON Schema）、
  `ready.limits`、`hello.wants`、`ack.{mode,version,intervalMs,resumedFrom}`。

目标：**mux 只做传输；每个数据面只有一个上游中心；场景走既有 DatasetHub 自然可达；
协议只留真的有人在读的东西。**

## 2 事实（审计结论，带证据）

### 2.1 已经存在的共享原语与上游中心

| 原语 / 中心 | 已有能力 | 证据 |
|---|---|---|
| `hub/topics.ts` BroadcastPool | 通用 `subscribe/peek/publish/publishError/status/drop/stats`，per-sink 投递、宽限、last | `topics.ts:160,171-187,346-373` |
| `InvestHub` | topic 账本、slot 表、连接复用、退避重连、市场前缀归一 | `hub/index.ts:49-55,111-145,226-246` |
| `DatasetHub` | keyed source、sink 扇出、宽限、last、单飞、场景模式（先场景后 provider） | `datasets/hub.ts:142-148,714-799`、`scenes/port.ts` |
| `detail/stream.ts` | 按 key 去重、单飞、`live` 优先否则轮询、失败即帧 | `detail/stream.ts:89-212` |
| `detail/service.ts` | section 级 TTL 缓存 | `detail/service.ts:41-48,232-246` |
| executor `eventStream/journal` | 自循环 live 生成器（自己 catch/continue） | `packages/api/.../api.ts:301-400` |
| `watchlist.getQuotes` | 一次读一批；HTTP 路由也用它 | `host/watchlist/service.ts:347-392` |

**没有中心**：自选报价的宿主侧合并轮询（旧路径每页一次 HTTP）——这是 D-58 的新能力，必须留。

### 2.2 mux 自己又做了一遍

| 文件 | 行数 | 重复的事 |
|---|---|---|
| `host/mux/broker.ts` | 261 | BroadcastPool 的第二份实现（头注释自承「这是 Hub 的镜像」） |
| `host/mux/kinds/private.ts` | 191 | **零浏览器消费者**；鉴权在 `/stream` 已有 |
| `host/mux/kinds/detail.ts` | 139 | `detail/stream.ts` 的第二份轮询器；且**丢了 `live`** |
| `host/mux/kinds/market.ts` | 217 | 身份串 = `streamTopicKey`；family/contract 校验将成第三份；4 个无消费者 kind 只有目录 |
| `host/mux/kinds/dataset.ts` | 145 | key 校验、地板规则、per-sink 校验重复；版本协商/投影是**唯一**实现 |
| `host/mux/kinds/executor.ts` | 344 | `follow()` 退避机在覆盖"无限 live 生成器"上不存在的失败模式 |
| `host/mux/shared.ts` | 87 | `channel/shared.ts` 的逐字复制 |
| `host/mux/kinds/index.ts` | 54 | 一张 Map 能表达的事 |
| `shared/mux/wire.ts` | 627 | 自带 `DatasetInfo`/`DataColumn`/`KindInfo.title`，与 `shared/invest/dataset.ts` 漂移 |
| `client/mux/client.ts` | 344 | `data-stream.ts` 订阅表的更弱副本 |
| `client/mux/port.ts` | 719 | market/private/detail 的 query→key 与 `data-stream.ts:457-539`、`detail-stream.ts:26-31` 重合 |

### 2.3 零使用 / 投机性协议面

- 没有 provider 声明 `versions`/`project`（`grep integrations/*/src` 无命中）；没有客户端发 `schemaVersion`。
- `provider.project` 的唯一消费者是 `kinds/dataset.ts`；`validatePayload` 的唯一消费者也是 mux。
- `ready.kinds/datasets/limits`、`hello.wants`：客户端 `onReady` **零注册**，`onAck` **零使用**。
- 客户端死面：`onConnError/onConnStatus`、`MuxClient.ready`、`Sub.sentGeneration/generation`。
- 宿主死面：`MuxServer.request()/notify()`（生产零调用）、`health.mux.kinds/kindIds/datasets`
  （与 `/health.hub`、`/health.datasets` 重复）、`hasMux()`。
- `scripts/verify.mjs` 对 mux 的锁定**只有配置字段名**（假 webServer 没有 `registerUpgrade`，
  mux 从未在 verify 里被构造）——宿主侧产物验证是空洞。

### 2.4 审计发现的 5 个真实缺陷（读代码所得，未执行验证）

| # | 缺陷 | 位置 | 影响 |
|---|---|---|---|
| B1 | 投递语义三份真源：目录说 journal、Hub 实际 latest、传输层按目录判溢出 | `kinds/market.ts:43,46`；`hub/index.ts:231`；`server.ts:575-577,380-386` | 背压一次就把 latest 订阅以 `subscription-overflow` 停掉 |
| B2 | Hub 信封 `{payload, closed}` 漏到 wire（market/private 未摊平） | `pump.ts:29-32`；`stream-channel.ts:329` vs `market.ts:212`、`private.ts:186` | 客户端拿到 `{payload, closed}` 而非 OHLCV；假 Hub 测试把它掩盖了 |
| B3 | dataset current 校验在 per-sink | `kinds/dataset.ts:121` | N 订阅者 = N 次 zod；坏载荷错误归因错层 |
| B4 | 同一个域错误两套码：HTTP `quote-source-missing` 503 vs mux `not-implemented` | `watchlist/routes.ts:224-229` vs `quotes.ts:135` | 子插件按码分支时看到两种"没配行情源" |
| B5 | 5 个只写不读的协议字段 | 见 §2.3 | 协议面与实现漂移，未来误以为有消费者 |

## 3 目标结构

```
页面/子插件（调用点不变）
  InvestDataApi · sharedMarketStream() · sharedDetailStream() · subscribeExecutorSession* · ctx.invest.quotes
        │
        ▼
一份订阅账本（升级 data-stream 的 subs 表：id → {kind, key, handlers, status, retryTimer}）
  · 帧路由 · per-sub 状态与退避 · 重放 · 可见性 · 连接级帧 · 统一的错误折码
        │  open / send / onFrame / onState / close
        ▼
一份连接实现：mux transport（握手、协议、退避、看门狗、ready 前排队）
        │  kind key
        ▼
既有共享原语与上游中心
  hub/topics.ts BroadcastPool（唯一共享原语；broker 并入这里）
  dataset → DatasetHub      market → InvestHub      detail → detail/stream 抽出的中心
  quotes  → 新建的报价中心   executor → 会话迭代器（view 可共享，journal 按 fromSeq 不共享）
        │
        ▼
provider / venue / HTTP 上游
```

**五条规则**

- **R1 mux 不拥有数据语义**：身份解析、池、宽限、last、目录、错误折码都不在 mux。
- **R2 一个共享原语**：BroadcastPool 是"多订阅者共用一份上游"的唯一实现；broker 并入它。
- **R3 一份契约真源**：`DatasetProvider` 契约是 dataset 的唯一真源；校验在"一份上游一次"的
  publish 点；投影在 pool 的 per-sink 投递；协商只在 dataset 适配器一处。
- **R4 能力可用才装端口**：transport `ready` 之前不装、`down`/`mux:'off'` 时卸端口并回退。
- **R5 投递语义只有一个判据**：Hub 的 `TopicSpec`；目录若保留必须从它派生，不能手写。

## 4 决策（待确认）

| 号 | 决定 | 理由 / 代价 |
|---|---|---|
| **D-66** | mux = 传输层；不拥有 identity/pool/version/catalog。`broker.ts` **并入** `hub/topics.ts` 的 BroadcastPool（`project` 下沉到 per-sink 投递、`dead` 变 entry 标记、迟到者恢复 status） | 一个共享原语；代价：pool 要补 per-sink 投影与"补发 status"两条 |
| **D-67**（已裁定：保留，搬位置） | dataset 供应唯一路径 = `DatasetProvider` + `DatasetHub`（含场景）。mux 的 dataset 只保留 wire kind 名（否则两套 socket），适配器约 85 行：key 校验交 `canonicalParams`、地板读 `registry.datasetMinIntervalMs`、协商只在这一处；current 校验下沉到 Hub publish（一次）；`project` 在 pool per-sink | 修断链、去重复校验；代价：pool 多一层投影钩子 |
| **D-68**（已裁定：private 与四个无消费者行情 kind 都删） | 上游中心归各面：dataset=`DatasetHub`、market=`InvestHub`、detail=`detail/stream` 抽出的共享中心（**顺带把 `live` 接回来**）、quotes=新建中心、executor=会话迭代器（`follow()` 退避机删掉）；`private` kind 删除（零消费者）；4 个无消费者的行情 kind 是否删待裁 | 消除第二层池；代价：detail/quotes 各一次抽取 |
| **D-69** | 客户端一份订阅账本（`data-stream` 升级）+ 一份 transport；删 `mux/client.ts` 与 `mux/port.ts` 的重复翻译；`MuxStreamStatus` 删除；状态/错误以 `shared/market/result.ts` 为真源（`dataErrorCodeOf` 唯一） | 少一套状态机；代价：wire dialect `op`→`ch` 换一次 |
| **D-70** | 端口安装 = 能力可用：`ready` 前不装、`down` 卸、`mux:'off'` 客户端也认；回退旧通道可走 | 断网/回滚可用；代价：多一条回退路径且 e2e 必须真的走到 |
| **D-71** | 删投机面：`ready.datasets`/`limits`/`kinds[].title`/`hello.wants`/`ack` 的四个字段/`replay` meta/`server.request()/notify()`/`hasMux()`/死 generation；`DatasetInfo` 复用 `shared/invest/dataset.ts`。**保留** `schemaVersion` 协商（D-67 的唯一入口） | 只留有人在读的；代价：D-53/D-55 收窄，需要文档改判 |
| **D-72** | 四条旧路由（`/dsh-invest/ws`、`/stream`、`/detail/ws`）保留一个 minor 并标记 deprecated，0.6.0 删除；`mux:'off'` 仍是回滚闸；`/health.mux.legacy` 是退场判据 | 与 D-57 对齐；代价：迁移期两条 dataset 读路径 |

## 5 文件级动作

### 5.1 host

| 文件 | 动作 | 行数估算 |
|---|---|---|
| `host/mux/broker.ts` | **merge** 进 `hub/topics.ts`（per-sink project、dead、status 补齐） | −261 / +60 |
| `host/mux/kinds/private.ts` | **delete**（零浏览器消费者） | −191 |
| `host/mux/kinds/market.ts` | **rewrite** 薄（`streamTopicKey` + `StreamRequest` + **信封解包**；删本地 helpers 与 4 个无消费者目录，待裁） | 217 → ~110 |
| `host/mux/kinds/dataset.ts` | **rewrite**（协商唯一入口；删 key/地板/per-sink 校验） | 145 → ~85 |
| `host/mux/kinds/detail.ts` | **rewrite** 薄（订阅抽出的 detail 中心；恢复 `live`） | 139 → ~40 |
| `host/mux/kinds/executor.ts` | **edit**（删 `follow()` 退避机，保留终结码/`dead`/refresh/游标夹取） | 344 → ~230 |
| `host/mux/kinds/quotes.ts` | **keep** 轮询（D-58 新能力）；删与路由重复的 id 校验；错误码统一 | 162 → ~140 |
| `host/mux/kinds/index.ts` | **merge** 成一张 Map | 54 → ~5 |
| `host/mux/server.ts` | **edit**：删 `request()/notify()`、`wants`、`limits` 下发；`open` 不再带投影 | 917 → ~890 |
| `host/mux/health.ts` | **edit**：删 `kinds/kindIds/datasets` 三个重复计数 | 84 → ~72 |
| `host/mux/shared.ts` | **merge** 进 `channel/shared.ts` 的通用 lease（删 `hasMux`） | −65 / +40 |
| `shared/mux/wire.ts` | **edit**：删 `DatasetInfo`/`DataColumn`/`KindInfo.title`/`limits`/`wants`；`DatasetInfo` 复用既有类型 | 627 → ~510 |
| `shared/mux/limits.ts` | keep | 89 |
| `host/detail/stream.ts` | **edit**：抽出共享轮询中心（旧 WS 与 mux 共用，接回 `live`） | 272 → ~300 |
| `host/watchlist/quotes-centre.ts` | **new**：per-identity 轮询 + 扇出（mux 与 HTTP 共用） | +80 |
| `src/index.ts` | 接线：`buildMux` 142 行 → ≈40 行；8 个 planner 闭包合成一张 map | −110 |
| 小计 | | **≈ −1000 行（3317 → ≈2300）** |

### 5.2 client

| 文件 | 动作 | 行数估算 |
|---|---|---|
| `mux/transport.ts` | **move** 到 `data/transport.ts`（唯一连接）；`liveSubs` 改账本 probe | 491（搬） |
| `data/ledger.ts` | **new**：id/kind/key、帧路由、per-sub 状态与退避、重放、可见性、连接级帧、错误折码 | +420 |
| `data/kinds.ts` | **new**：六类 key 构造（复用既有归一） | +140 |
| `data/facades.ts` | **new**：五个 facade + 一个安装点 | +150 |
| `data/legacy-transport.ts` | **new**（迁移期）：旧三条路由适配同一接缝 | +150 |
| `mux/client.ts` | **delete** | −344 |
| `mux/port.ts` | **delete**（拆进 `data/kinds` + facades） | −719 |
| `mux/lane.ts` | **edit**：只做翻译，不再伪造 close/重连 | 226 → ~150 |
| `data-stream.ts` | **edit**：降为账本 + 旧 query 薄包装（或迁入 `data/ledger` 后删） | 935 → ~250 |
| `detail-stream.ts` | **edit**：删 socket 半，保留接口 | 190 → ~70 |
| `chart/market-stream.ts` | **edit**：`facadeOf` 合并进账本 profile | 280 → ~120 |
| `channel/client.ts` | **edit**：有 transport 时不自建重连 | 354 → ~320 |
| `client/index.ts` | **edit**：一个安装点、一个 teardown | −60 |
| 小计 | | **≈ −750 ~ −900 行** |

## 6 兼容与迁移

- **wire**：删 §D-71 列出的字段；保留 `schemaVersion` 协商（唯一入口在 dataset 适配器）。
  我们自己唯一的消费者（五个端口）在同一提交里改；mux 未发布，不存在旧客户端。
- **四条 upgrade 路径**：`/dsh-invest/ws`、`/stream`、`/detail/ws`、`/mux`；旧三条保留一个 minor，
  语义只增不改（D-57）。
- **顺序**：① host 修复五个缺陷 + dataset 场景恢复（Phase A）→ ② 客户端一份账本 + 可卸端口
  （Phase B）→ ③ detail/quotes 中心抽取、broker 并入 pool（Phase C）→ ④ 删旧路由（下个 minor）。
- **回滚**：`mux:'off'`；Phase B 结束前旧通道必须仍可跑。
- **验收空洞**：`scripts/verify.mjs` 目前构造不到 mux（假 webServer 没有 `registerUpgrade`）。
  本轮**补一条产物级断言**，否则重做后仍无门禁。

## 7 测试矩阵

| 层 | 保留 | 改写/删除 | 新增 |
|---|---|---|---|
| client | `transport.spec` 16、`dataset-store.spec` 14、`data-api.spec` 6、`executor-port` 9、`quotes-port` 6 | `data-stream.spec`（`op`→`ch`）；`detail-stream.spec`；`dataset-port` 的"connected 只看连接"；`client.spec`/`port.spec` 的重复账本与 connected 用例删除 | 错误码保真（`unconfigured` 不可重试）；`down`/`off` 回退；一份账本只有一个重放 |
| host | `server.spec`（除 `request/notify`）、`stress.spec`、`health.spec`、`quotes.spec` | `broker.spec` 随 broker 删；`private.spec` 删；`market.spec` 改用**真信封**；`detail.spec` 迁到新中心；`executor.spec` 删退避用例、留游标/duplicate；`dataset.spec` 版本部分保留、"坏载荷"打到 hub；`integration/dataset-versions` 改用真 `DatasetHub` | **mux 上订阅场景 id → 帧**；同身份两页只打一次上游；B1（latest 订阅不被 overflow 停掉）；B2（bars payload 是 OHLCV）；B4（同一个码） |
| 门禁 | — | — | `scripts/verify.mjs` 的 mux 产物断言；`e2e/mux/03` 必改（要么实现回退，要么改标题与判据）；`07` 保持 fixme |

## 8 验收（可执行判据）

1. mux 上订阅 `market:global` 成功，帧带 `source`（场景断链修复）。
2. B1–B5 五个缺陷各有一条测试：latest 不被背压停掉、bars payload 是 OHLCV、per-sink 不再校验、
   `quote-source-missing` 两路同码、写而不读的字段删净。
3. 同身份两个页面：上游计数证明只打一次；宽限只有一层（30s）。
4. `grep -r "schemaVersion"` 只剩 dataset 适配器与 wire；`MuxStreamStatus`、`port.ts` 第二份折码删除。
5. `mux:'off'` 与 transport `down` 时端口被卸、旧通道接管（e2e 03 通过）。
6. 既有调用点零改动（`InvestDataApi`、四个 `sharedMarketStream` 调用点、`sharedDetailStream` 两处、
   executor/quotes facade）。
7. `scripts/verify.mjs` 能构造 mux 并断言路由/health；改动范围测试全绿（不跑全量，按 AGENTS）。

## 9 不做

- 不删 `/dsh-invest/mux`（一条连接的目标保留）。
- 不把场景做成 mux 的 kind（选择属于 `DatasetHub`，不泄漏到 wire）。
- 不同时保留两套 dataset 读路径超过一个 minor。
- 不在本轮重写 client `transport` 的握手/心跳/看门狗（审计判定它是唯一"新且必要"的 491 行）。

## 10 风险

- broker 并入 pool 后，`project`/`dead`/迟到者 status 三条必须补齐，否则 dataset 多版本与
  "上游已死"语义会丢。
- detail 中心抽取要同时接回 `live`（binance/ccxt 的 detail 切面声明了 `live`）；否则是功能倒退。
- 迁移期两套传输并存，回退路径必须被 e2e 真的走到，否则就是第二个空头承诺。
- 四层计数/两套宽限要在一轮里同时收敛；只删一层会让上游停得更慢。

## 11 Next steps

1. 确认 D-66…D-72（重点：D-67 保留 wire kind、D-71 删投机面、D-68 的 private/四个行情 kind 是否删）。
2. 确认后把 D 条目写入 `docs/architecture/27`，本文件改 `Status: ready-for-agent`。
3. 按 §6 的四个 Phase 实施；每步先绿改动范围的测试，再进下一步。
