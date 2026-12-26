---
title: 数据链路
description: 从 provider 的切面到界面上的数据：一次读取、持续订阅与数据集分别经过哪些层，缓存在哪里，失败由谁重试。
---

界面、插件和 agent 用到的数据都从核心的取数层来。入口只有两种：读一次（HTTP 或宿主服务），以及持续订阅（一条 `/dsh-invest/mux` WebSocket）。provider 只声明自己供什么、按要求回答一次；选源、缓存、重试、合并与扇出都由宿主完成。

```mermaid
flowchart TB
  subgraph CLIENT["消费方"]
    UI["界面组件 · 插件 · agent 动作"]
  end

  subgraph CORE["核心（每部署一份）"]
    REG["ctx.invest 注册表"]
    ROUTER["Router"]
    SHARED["共享行情面"]
    HOST["HostFeed"]
    MUX["mux/server → broker"]
    KIND["kind 规划器"]
    DSHUB["DatasetHub / DatasetReader"]
    DETAIL["DetailService"]
    HUB["InvestHub"]
    LAKE["行情湖"]
  end

  subgraph PROV["provider 插件"]
    FACET["VenueManifest 切面"]
    DATASET["DatasetProvider"]
    SCENE["SceneBinding"]
  end

  API["上游接口<br/>HTTP · WebSocket · 本地文件"]

  UI -->|"HTTP"| ROUTER
  UI -->|"WebSocket"| MUX
  ROUTER --> SHARED --> HOST --> FACET
  SHARED -->|"热读"| LAKE
  LAKE -->|"回填"| FACET
  MUX --> KIND
  KIND -->|"行情 / 私有"| HUB --> FACET
  KIND -->|"dataset"| DSHUB --> DATASET
  KIND -->|"detail"| DETAIL --> FACET
  FACET --> API
  DATASET --> API
  SCENE --> DATASET
  PROV -->|"provideVenue(s) · provideDataset(s) · provideSceneBinding"| REG
  REG --> ROUTER
  REG --> DSHUB
  REG --> DETAIL
```

## 注册

一个 venue 通过 `provideVenue(manifest)`（或批量的 `provideVenues`）登记；它带着一组可选的**切面**：`catalog`、`history`、`snapshot`、`quote`、`detail`、`stream`、`lake`、`execution`。一个命名数据集用 `provideDataset(provider)` 登记；一个语义槽位用 `provideScene(declaration)` 声明，provider 再用 `provideSceneBinding(binding)` 自荐为候选。完整的入口与事务边界见[接入一个 provider](/provider-manifest)。

注册时字段不合法或挂载失败，核心会把这一批已经挂上的湖驱动、执行器与适配器全部撤掉，表里不留半条。注册返回的 disposer 挂在 `ctx.effect` 上；卸载 venue 时，它在 Hub 里的订阅、湖与执行器也一起消失。

`plugin` 字段用于 `/dsh-invest/provider-status` 的归属表：manifest、dataset provider 与 provider 配置后端各带自己的 `plugin`。漏写不影响取数，但这个包不会出现在 provider 状态表里。

provider 能把数据带进接口的扩展点包括：manifest 的切面、dataset provider，以及场景候选。`/dsh-invest/mux` 的 kind 清单由核心固定，provider 不能注册新的传输 kind；完整的 kind 清单以 `/dsh-invest/health` 的 `mux.kindIds` 为准。

契约对象之间的关系：

```mermaid
classDiagram
  direction LR
  class VenueManifest {
    <<contract>>
    id
    display
    markets
    facets
  }
  class DatasetProvider {
    <<contract>>
    id
    plugin
    delivery
    read(ctx)
    subscribe(ctx)
  }
  class SceneDeclaration {
    <<contract>>
    id
    version
    validate(data)
  }
  class SceneBinding {
    <<contract>>
    scene
    sceneVersion
    source
    available()
  }
  class HistoryFacet {
    caps
    fetch(query, port)
  }
  class StreamFacet {
    caps
    connect(init)
  }
  class LakeFacet {
    caps
    create(port)
  }
  SceneDeclaration "1" o-- "*" SceneBinding : 候选
  SceneBinding --> "1" DatasetProvider : source
  SceneBinding ..> SceneDeclaration : sceneVersion = version
  VenueManifest "1" *-- "0..1" HistoryFacet
  VenueManifest "1" *-- "0..1" StreamFacet
  VenueManifest "1" *-- "0..1" LakeFacet
  note for VenueManifest "八种可选切面：<br/>catalog · history · snapshot · quote<br/>detail · stream · lake · execution"
```

`VenueManifest` 的切面由 provider 提供；`DatasetProvider` 供命名数据集，`SceneBinding` 通过 `source` 指向供数的 dataset，并用 `sceneVersion` 对齐场景声明的 `version`。完整的字段在 [VenueManifest 字段](/provider-manifest-fields)。

## 读一次

K 线是一条完整的读路径：

```mermaid
sequenceDiagram
  autonumber
  participant C as 调用方
  participant R as Router
  participant S as 行情面
  participant F as HostFeed
  participant P as provider.history
  C->>R: GET /data/:venue/bars
  R->>R: 身份解析 · 候选过滤 · 场景排序
  R->>S: feed.bars(query)
  Note over S: 5 秒内存窗口 · 实时尾巴 · 湖热读
  alt 命中
    S-->>R: bars · asOf
  else 未命中
    S->>F: 同窗口单飞 · LRU
    F->>P: fetch(query, port)
    Note over P: 出站经 EgressPort
    P-->>F: bars
    F-->>S: bars · sources
    S-->>R: bars · asOf / stale
  end
  R-->>C: DataResult
```

出站请求都经过 `EgressPort`：代理、超时、并发闸与计量在那一层。

`/data/:venue/*` 与 `/router/*` 共用同一个 Router 与同一份参数校验、选源、错误码；路由层只把结果折成 HTTP 状态。完整路径见 [HTTP 路由](/http-routes)。

**选源**在 Router 里完成。候选先按覆盖关系（市场、周期、`accepts`）过滤。K 线再按 `bars:history:<plane>` 的样本重新排序：可靠度 × 速度 × 新鲜度，可靠度取最近 40 条、14 天内的样本，连续失败会熔断一段时间。同一个 `plane` 里是同一份数据的可互换供应商；`history.caps.planes` 缺省为市场键。一个候选在上游失败后，预算还够就再试下一个；`sceneSelection: declared` 只按声明的先验顺序取第一个，不探测、不熔断、不回退（见[配置](/config)）。

其它读口各有自己的编排层：

| 读什么 | 谁编排 | 落到哪个切面 |
| --- | --- | --- |
| K 线、目录、快照、报价 | Router → 共享行情面 → HostFeed | `history` / `catalog` / `snapshot` / `quote` |
| 标的详情 | DetailService | `detail`；`news` / `announcements` 按候选回退，`profile` 合并 |
| 数据集与场景 | DatasetReader + DatasetHub | `provideDataset` 的 `read` / `subscribe` |
| 插件、定时任务的只读取数 | `ctx.investReads.dataset` / `.detail` | 上面同一份 DatasetReader 与 DetailService |

`ctx.investReads` 只把结构化参数折成同一种结果（`{ ok, data, asOf?, stale? }` 或 `{ ok: false, code, message, retryable? }`），不另起缓存。它和 HTTP 读路径共用后面的选源与缓存。浏览器插件的 dataset 面 `ctx.invest.data` 只有推送（`subscribe` / `refresh` / `peek`），没有 dataset 的一次性读取。

`asOf` 始终是这份数据的时刻。上游这次没成功、拿旧值作答时会带 `stale: true`；界面凭它显示延迟状态，旧值不会被当成新值。

## 持续订阅

页面只建一条 WebSocket：`/dsh-invest/mux`。实时数据都是这条连接上的逻辑订阅，由一个 `kind` 分派：

```mermaid
sequenceDiagram
  autonumber
  participant U as 页面<br/>插件
  participant M as mux/server
  participant B as mux/broker
  participant K as kind<br/>规划器
  participant H as Hub<br/>DatasetHub
  participant P as provider
  U->>M: sub {kind, key}
  M->>B: subscribe(req)
  B->>K: plan(req)
  K-->>B: identity · open
  alt 同身份已有上游
    B->>B: refs + 1（复用）
  else 首次，或旧上游已死
    B->>H: open(sink)
    H->>P: read / subscribe / connect
  end
  P-->>H: 数据
  H-->>B: frame
  B-->>M: frame · status
  M-->>U: frame · status
  U->>M: 退订
  M->>B: refs - 1
  Note over B: 最后引用离开后等 30 秒；期间回来拿 replay
  Note over M,B: 一条订阅的 err 只影响它自己
```

页面内先按 need 合并，再由 `kind` 规划器分派：`dataset` 到 `DatasetHub`，行情与私有通道到 `InvestHub`，`detail` 到 `DetailService`，执行会话到 `ExecutorSessionApi`。闭集里还有 `quotes`、`portfolios`、`watchlist`、`catalog`、`alerts`、`outbox`。页面收到的帧带 `asOf` / `stale` / `source` / `degraded`，状态与失败分别是 `status` 与 `err` 帧。

- **同身份只开一份上游。** 页面内先合并 need；宿主 broker 再按身份跨页面、跨标签页共享。最后一个引用离开后有 30 秒宽限；宽限内回来的订阅者拿到 `replay` 的最后一帧。
- **两种投递。** `latest` 只留最后一帧，`journal` 按序投递每一帧；每个 `kind` 的投递语义在目录里声明。
- **失败是一条帧。** 某条订阅的 `err` 或 `status` 不会打断同一连接上的其它订阅。连接的心跳、重连与退避在 mux 的传输层。页面隐藏时客户端把订阅标成 `active: false`，宿主停止投递。
- **provider 只管连接。** `stream` 切面交出 `connect` 驱动；连接复用、断线重连、退订与宽限由 Hub 负责（见[实时流](/provider-streams)）。没有 `stream` 切面的源，图表按 3 秒间隔轮询 HTTP 的 `getBars`。

broker 对同一订阅身份的引用计数与宽限：

```mermaid
stateDiagram-v2
  direction LR
  [*] --> Active: 首个 sub，open 上游
  Active --> Active: 同身份 sub，refs + 1
  Active --> Grace: 最后一个 ref 离开
  Grace --> Active: 30 秒内回来，复用 last
  Grace --> [*]: 30 秒到期，停上游
```

## 数据集与场景

dataset 的 `read` 返回 JSON，`subscribe` 可选。宿主侧的读取由两层组成：

```text
DatasetHub：同 key 一条上游、5 秒地板、1→0 宽限 5 秒、last 保留 30 秒
DatasetReader：TTL 缓存（默认 5 秒）、5 秒负缓存、8 秒超时、单飞、载荷上限
```

同一个 `(workspace, dataset, params)` 只有一条上游。新订阅先拿到内存里的 `last`（或盘上的快照，那一份标 `stale`），之后按 `minIntervalMs` 与 5 秒下限刷新。provider 没有 `subscribe` 时，由 hub 按这个节奏调用 `read`；页面收到的仍是一条 WebSocket 帧。一份载荷超过 512 KiB、不是 JSON，或有 schema 时校验不过，都会成为显式失败，不会被截断或当成成功。

场景是虚拟 dataset，客户端订阅场景 id，不订阅候选的 dataset id：

- 应用插件用 `provideScene` 声明 `id` / `version` / `validate`，provider 用 `provideSceneBinding` 把 dataset 自荐为候选；`sceneVersion` 与场景的 `version` 相等才进候选。
- 宿主按候选的样本选源、失败回退；帧上的 `source` 是这次实际供数的 dataset id，`degraded` 表示发生了现场回退。
- 用户按工作区做的 pin / exclude 与选择样本一起影响下一次选源；`sceneSelection: declared` 时只按声明的顺序取第一个。

## 缓存在哪里

| 层 | 载体 | 作用 |
| --- | --- | --- |
| 共享行情面 | 进程内存窗口 | 同一窗口 5 秒内复用；实时尾巴优先于 REST；已收盘窗口先读湖 |
| HostFeed | 内存 LRU | 已收盘窗口永久命中；含形成中 K 线的窗口只新鲜 1 秒；同一窗口并发单飞 |
| 内存负缓存 | HostFeed、DatasetReader、共享行情面 | 暂时失败 5 秒内不重复打上游 |
| `bars.sqlite` | `$DSH_HOME/invest/cache/` | 每序列最近 20 000 根；只有实时录制器写入；上游 `upstream-error` / `rate-limited` 时回退读并标 `stale` |
| 行情湖 | `$DSH_HOME/invest/lake/` | 已收盘 K 线的共享本地数据；读路径只读，读一次就订阅；回填与压实由湖调度器 |
| DatasetReader | 进程内存 | 默认 5 秒 TTL；128 条 / 512 KiB；失败后保留 last-good，回退结果带 `stale` |
| DatasetHub | 进程内存 | 同 key 共享；首个订阅者可回放快照；最多 64 个 topic、32 个轮询源 |
| `datasets.sqlite` | `$DSH_HOME/invest/cache/` | 每个 topic 最后一次成功投递的帧；最多 256 条、每条 512 KiB、总计 24 MiB、最长 7 天；回放带 `stale` |
| DetailService | 进程内存 | `news` 60 秒、`announcements` 5 分钟、`profile` 10 分钟，最多 96 条 |
| 浏览器 IndexedDB | 页面的 IndexedDB | 已收盘 K 线的历史库与 dataset / scene 的最近一份；页面重开先画，可随时删 |

这些缓存都是派生数据，删掉不会丢用户数据（设置、自选、策略、执行会话等见[数据源](/data-sources)）。进程重启之后，能留下的是行情湖、`bars.sqlite`、`datasets.sqlite`、`catalog.sqlite` 等落盘库与浏览器的 IndexedDB。

## 失败与重试

数据面的失败是返回值。码是闭集：`bad-args`、`not-covered`、`rate-limited`、`upstream-error`、`cancelled`。HTTP 对应 400 / 404 / 429 / 502 / 499。`stale` 是成功信封上的标记，说明这是旧值；`code` 说明为什么没拿到新值。

| 情况 | 归谁 |
| --- | --- |
| 一个候选的上游失败 | 读路径在预算内换下一个候选；`not-covered`、`bad-args`、`cancelled` 不换 |
| 上游 429 或临时失败 | 负缓存压住重复请求；下一次请求照常重试 |
| 上游一直不回 | 出站超时；DatasetReader 是 8 秒；Router 有自己的预算 |
| 实时连接断了 | mux 传输层退避重连；恢复之前图表按 3 秒轮询 HTTP |
| 上游 stream 断线 | Hub 重连并向订阅者发 `status`；页面不必自己重连 |
| 批量报价缺项 | QuoteService 先找 ticker 聚合，再走 K 线兜底；全部失败才是 `quote-failed` |
| 湖回填 | 湖调度器按配额与退避安排；provider 的驱动不自己重试到成功 |

`not-covered` 指向声明：没有源覆盖这个市场 / 周期 / 标的。`rate-limited` 与 `upstream-error` 指向上游、凭据或代理。`bad-args` 是这次请求的参数不成立。`cancelled` 是调用方收手。

## 排查

先在宿主上把这条链从下往上对一遍：

| 查什么 | 入口 |
| --- | --- |
| 注册了多少 venue、哪些切面、哪些 dataset 与场景 | `GET /dsh-invest/health` 的 `invest` / `datasets` / `scenes` 段 |
| 某个包认领了什么、配置是否就绪 | `GET /dsh-invest/provider-status` |
| 界面可选的源、周期与能力 | `GET /dsh-invest/sources` |
| 这次选了哪个候选、为什么 | `GET /dsh-invest/scenes`（候选、权重、熔断与被排除的 source） |
| dataset 目录 | `GET /dsh-invest/datasets`（不含场景；场景看 `/scenes`） |
| 读路径与订阅的计数 | `GET /dsh-invest/health` 的 `router` / `lake` / `stream` / `mux` 段 |

```bash
# 装配与计数
curl -s http://127.0.0.1:<port>/dsh-invest/health | jq '{invest, datasets, scenes, router, lake, stream, mux}'

# 每个包认领了什么、配置是否就绪
curl -s http://127.0.0.1:<port>/dsh-invest/provider-status | jq '.providers[] | {package, venues, datasets, configured}'

# 每个场景下一次会选谁、为什么
curl -s http://127.0.0.1:<port>/dsh-invest/scenes | jq '.data.scenes[] | {id, next, reason}'
```

第一条能读到 `invest` / `datasets` / `scenes` 的计数；第二条里出现自己的包名与注册的 id 才算归到你；第三条的 `next` 是下一次选择会用的候选，为 `null` 时查 binding 与 `sceneVersion`。

数据没到时，从最后一层往回查：页面的订阅（`mux` 的 `logical` / `shared`、`pushedByKind`）→ 宿主 kind → 选源（`/scenes`）→ provider 切面。`not-covered` 先查注册与能力声明，`rate-limited` / `upstream-error` 先查上游与代理。日志落点与用户侧的排查顺序见[数据源](/data-sources)。

工作区与全局文件的完整清单在[数据源](/data-sources)；Venue 的字段与全部切面在 [Venue 清单](/venues) 与 [VenueManifest 字段](/provider-manifest-fields)。
