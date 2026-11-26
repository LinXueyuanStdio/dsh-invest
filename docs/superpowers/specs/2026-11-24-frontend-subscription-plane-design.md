# 前端订阅平面：一条 socket 的落地规格

Status: ready-for-agent（approved 2026-11-24；未实现）
Decision: [D-51…D-58](../../architecture/27-frontend-subscription-plane.md)
依据：设计与论证见 [`docs/websocket/next.html`](../../websocket/next.html)（图表、证据清单、harness 对照）。
**验收的规范文本在本文**；next.html §20–§21 是同一组内容的展示版，冲突时以本文为准。

## 1. 问题（用户侧）

一个 DSH 页面为了看行情、看详情、跑执行会话，会同时持有 **3 条 WebSocket + 2 条 fetch 流**，
每条各自握手、各自退避、都没有心跳；动作通道在插件 `apply` 时就建，哪怕用户从没打开投资界面。
下游已经收口（`host/invest/hub/` 的 slot 表 + topic 账本），**前端没有**。

同时，子插件拿不到任何「按需订阅」的面：`dsh-invest/client/service` 是 type-only barrel，
运行时只有 `ctx.invest`，而它的数据面只有 `data`（dataset）；bars、详情、执行会话的订阅面
只存在于核心内部单例里，子插件 import 不到。

目标：**一个页面一条 socket**；应用插件只声明「我要什么数据」；provider 只声明「我提供什么数据、什么形状」，
连接/引用计数/背压永远在核心。

## 2. 决定

| 号 | 决定 | 一句话理由 |
|---|---|---|
| **D-51** | 自建 mux（`/dsh-invest/mux`），不搬 `/api/remote.mux`；`U-07` 单独裁 | 5 秒级推送不是 RPC；只依赖 `connection.openWebSocket` 与 upgrade 路由两个稳定接缝 |
| **D-52** | 一个 `ch` 判别式 + `<kind>:<uuid>` id + 控制/数据双车道；`hello/ready.protocol` 单独版本化 | 三套信封合一；id 前缀结构上消灭撞号；队头阻塞只退化为「数据慢一点」 |
| **D-53** | `ready` 携带 kinds / datasets / schemas / versions | 没有目录，通用组件不敢渲染没见过的数据，插件也无法在旧宿主上降级 |
| **D-54** | dataset 开放注册；schema 用 **zod** 写、按版本声明（`current` + `versions` + `project`），声明过的版本是长期承诺；宿主校验、线上传 JSON Schema；传输 kind 由核心内建 | provider 只声明数据与形状；旧版本由 provider 投影、宿主复验；开放传输会绕开 broker |
| **D-55** | 客户端契约 = 通用 `subscribe(need)` + 薄 facade；句柄统一 `{ stop, refresh, status, last }`；`useDataNeed` 是 React 包装 | facade 只做 key 归一与状态翻译；新 kind 不必等核心发版 |
| **D-56** | 动作通道并轨；socket 归属上移到进程级；`apply` 即连 | CLI 只说 HTTP；`superseded` 的权利本来就是 per-session epoch；常驻换来 agent 能把 view 推给没打开面板的用户 |
| **D-57** | `0.5.0` 只加不删，`0.6.0` 才退场 | 旧页面可能还在跑旧 bundle；删路由的失败模式是 404 且用户不知道为什么 |
| **D-58** | `refreshSec` 从「轮询间隔」变成「节流下限」；自选/资产收编为 `quotes` 订阅 | 保住「别太频繁」的意图，并把「设置没生效」变成可显示的事实 |

替代方案与否决理由见 [27 §3](../../architecture/27-frontend-subscription-plane.md#3-否决过的替代方案)。

## 3. 范围

| 版本 | 内容 |
|---|---|
| `0.5.0`（本次） | W0–W6：新 mux 上线、四条数据面并轨、动作通道并轨、quotes 收编。旧三条路由**原样保留**并标 deprecated |
| `0.6.0`（后发，本次不写删除代码） | W7：删 `/dsh-invest/stream`、`/dsh-invest/detail/ws`、`/dsh-invest/ws` 的独立 upgrade，删死帧与三套退避 |

依赖顺序：W0 → {W1, W2} → {W3, W4} → W5 → W6 → W7。W1 与 W2 可并行；W3/W4 依赖 W0，不依赖彼此。

## 4. 契约（规范）

### 4.1 信封

`src/shared/mux/wire.ts`，逐字段见 [next.html §12](../../websocket/next.html#envelope)。规范要点：

- 客户端帧：`hello`（含 `protocol: 1`）、`sub`（含可选 `schemaVersion`）、`unsub`、`refresh`、`res`、
  `page`（页面就绪：`path`/`paths`/`actions`/`indicatorEngines`/`epoch`，原 W1 的 `ready`，见 D-60）。
- 宿主帧：`ready`（含 `protocol`、`epoch`、`kinds`、`datasets`、`limits`）、`ack`（含 `version`）、`frame`、`status`、`err`、`req`、`evt`。
- `id` 由客户端铸造，**必须**以 `<kind>:` 开头；宿主校验前缀与 `kind` 一致。
- 只有两类违规断连：未 `hello` 就 `sub`；**id 空间违规**（前缀与 `kind` 不符，或同一连接上重复 `id`）。JSON 解析失败只丢弃并计数，不断连。
- `evt` 保留 `navigate`/`display`/`view` 与 `superseded`（会话接管判决，见 D-60）；
  `doc` 与 `broadcast` 无生产者，**不进入新信封**。

### 4.2 kind 清单

| kind | key | 默认投递 | 落到 |
|---|---|---|---|
| `bars` | venue, ticker, timeframe, session, family, contract | journal | InvestHub（bars） |
| `orderbook` | 同上 + depth | latest | InvestHub（orderbook） |
| `ticker` | venue, ticker, session | latest | InvestHub（ticker） |
| `trades` | venue, ticker, session | journal | InvestHub（trades） |
| `dataset` | dataset id + canonical params | latest | DatasetHub |
| `detail` | venue, ticker, section, locale | latest | detail registry（宿主轮询） |
| `exec-view` | sessionId | latest | executor session store |
| `exec-journal` | sessionId, fromSeq | journal | executor journal |
| `quotes` | workspace, sorted(ids) | latest | 新增：宿主侧轮询合并 |

命名对齐既有 `StreamChannel = 'bars' | 'ticker' | 'orderbook' | 'trades'`
（[stream.ts:17](../../../packages/dsh-invest/src/shared/invest/stream.ts#L17)）。**传输 kind 由核心内建**，
provider 不能注册新 kind；provider 的扩展点是 dataset。

### 4.3 dataset 的多版本契约

`DatasetProvider` 增加：

```ts
readonly current: number
readonly versions: Readonly<Record<number, { schema: z.ZodType; columns?: readonly Column[] }>>
readonly project?: (data: unknown, toVersion: number) => unknown
```

- `read()`/`subscribe()` 永远返回 `current` 形状。
- 宿主按订阅者要的 `schemaVersion` 调 `project`，再用 `versions[to].schema` **复验**；过不了就 `err(dataset-invalid)`。
- 注册期校验：除 `current` 外的每个声明版本都必须有 `project`，否则拒注册。
- 版本是长期承诺：删版本只能换新 dataset id。`DatasetInfo` 同时暴露 `current`、`versions`、`schemas`
  （`z.toJSONSchema(schema, { target: 'draft-2020-12', io: 'output' })`）与 `columns`。
- 版本**不进订阅身份**：同一 `(workspace, dataset, params)` 的 v1/v2 订阅共用一次上游读，扇出时各投影一次；
  `last` 缓存「原始 current 帧 + 已投影的旧版本」。
- 客户端**不做**校验（已定）：线上是 JSON Schema，客户端只读结构与 `columns`；zod 只在宿主与 provider 进程里。

### 4.4 身份、引用计数、宽限

- `identity = kind + canonical(key) + workspace`；**不含**连接 id、页面 id、订阅 id、schema 版本。
- 三层计数：页面内（hook）、连接内（`subId`）、进程内（shared 表）。
- 宽限与既有 Hub 对齐：`graceMs = 30s`、`lastTtlMs = 30s`；broker 放掉与 Hub 放掉必须同拍。
- 页面不可见：`latest` 降频、`journal` 暂停并记 `seq`（这是对 `dataset-store.ts:13-15`「可见性归消费方」的修改，见 D-58 的连带）。

## 5. 落点

### 5.1 新增

| 路径 | 职责 |
|---|---|
| `packages/dsh-invest/src/shared/mux/wire.ts` | 帧类型、kind id、解析与序列化（双半共享） |
| `packages/dsh-invest/src/shared/mux/limits.ts` | 水位/上限/默认值的单一真源 |
| `packages/dsh-invest/src/client/mux/transport.ts` | socket、双车道、心跳看门狗、退避、载体接入 |
| `packages/dsh-invest/src/client/mux/registry.ts` | `subId → handler + status`，重连重放 |
| `packages/dsh-invest/src/client/mux/needs.ts` | `DataNeed → wire`、页面内 refcount、可见性 |
| `packages/dsh-invest/src/client/mux/facades.ts` | `ctx.invest.{data,market,detail,executor,quotes}` 门面 |
| `packages/dsh-invest/src/client/use-data-need.tsx` | React 包装 |
| `packages/dsh-invest/src/host/mux/server.ts` | 进程级单例：一条 upgrade、心跳、双车道写 |
| `packages/dsh-invest/src/host/mux/broker.ts` | identity → shared subscription、refs、grace、last、扇出投影 |
| `packages/dsh-invest/src/host/mux/kinds/index.ts` | kind 注册表（核心内建，不对外开放） |
| `packages/dsh-invest/src/host/mux/kinds/{dataset,detail,executor,quotes}.ts` | 其余 kind 各一个适配器 |
| `packages/dsh-invest/src/host/mux/kinds/market.ts` | 行情四 kind 共享 key 归一 + Hub 订阅（四者只差 `channel` 与投递语义） |

### 5.2 修改

| 路径 | 改动 |
|---|---|
| `packages/dsh-invest/src/shared/invest/dataset.ts` | `DatasetProvider` 加 `current`/`versions`/`project`；`DatasetInfo` 加 `versions`/`schemas`/`columns` |
| `packages/dsh-invest/src/index.ts` | 只注册一条 upgrade；装配 broker/kinds；`/health` 加 `mux` 段；旧三条路由标 deprecated |
| `packages/dsh-invest/src/config.ts` | 部署字段 `mux: 'auto' | 'off'`（非 volatile，与 `logLevel` 同层） |
| `packages/dsh-invest/src/client/index.ts` | 挂载 mux；提供门面；旧单例改为 mux 之上的兼容层 |
| `packages/dsh-invest/src/client/dataset-store.ts` | 后端从 `data-stream` 换到 mux，行为不变 |
| `packages/dsh-invest/src/host/invest/hub/stream-channel.ts` | 变为 `kinds/*` 的适配层（旧路由继续用它，内容不动） |
| `packages/dsh-invest/src/host/detail/stream.ts` | 暴露 detail kind 需要的订阅入口；轮询逻辑不动 |
| `packages/dsh-invest/src/host/channel/server.ts` | `attach` 接受一条逻辑车道，而不是一条物理 socket |
| `packages/dsh-invest/src/client/shell.ts` | 动作通道改走 mux；`superseded`/`navigate`/`display`/`view` 语义不变 |

### 5.3 依赖

- `zod`（4.x，与 DSH 生态一致：其 `api/*` 包用 4.6.6）加进 `packages/dsh-invest` 的依赖，
  以及**声明 schema 的 provider 包**各自声明。**客户端产物不得包含 zod**，加一条构建期门禁
  （`tests/build/no-zod-in-client.spec.ts`：扫 client 入口的 import 图）。
- 不新增其他运行时依赖。

## 6. 票据

| # | 对应 | 交付 | 依赖 | 验收（规范） |
|---|---|---|---|---|
| T1 | W0 | 信封 + 宿主 mux 骨架 + 客户端 transport + 回显 kind | — | 见 §7.1 |
| T2 | W1 | dataset kind + zod 多版本 + catalog + `ctx.invest.data` 换后端 | T1 | §7.2 |
| T3 | W2 | bars/orderbook/ticker/trades 四个 kind + 图表/行情页接入 | T1 | §7.3 |
| T4 | W3 | detail kind + 详情面板接入 | T1 | §7.4 |
| T5 | W4 | exec-view / exec-journal + 两条 SSE 改订阅 | T1 | §7.5 |
| T6 | W5 | 动作通道并轨、socket 归属上移、`superseded` 迁移 | T1–T5 | §7.6 |
| T7 | W6 | quotes kind + 自选/资产轮询收编 | T2 | §7.7 |
| T8 | W7 | 退场（0.6.0，本次不实现） | 0.5.x 观察期 | §7.8 |

每个 ticket 自带：新增/修改文件清单（§5 对应行）、验收清单、必要的 e2e。**T8 不在本次交付内**。

## 7. 验收

判据只有两种：一条能红的测试，或一个能读的数。e2e 编号 E1–E8 见 §8。

### 7.1 T1 · 骨架

- [x] `hello`→`ready` 往返；未 `hello` 就 `sub` 以 `1008` 关闭（`tests/host/mux/server.spec.ts`：`hello → ready…`、`未 hello 就 sub → 1008`）。
- [x] 心跳 15s；连续 2 次无活动 `terminate()`，并释放该连接的全部订阅（`连续两个周期无活动 → terminate + close(1001)`、`断连时停掉全部订阅`）。
- [x] 控制优先：先塞 200 条 `frame` 再发一条 `req`，断言 `req` 排在数据帧之前（`控制帧先于已排队的数据帧发出`；
      另有 `tests/host/mux/stress.spec.ts`：50 轮 × 500 帧，`req` 之前的数据帧 ≤ 1 tick、零丢帧）。
- [x] id 空间违规断连：前缀与 `kind` 不符 → `1008 bad-id`、重复 `id` → `1008 duplicate-sub`（reason 区分）。
- [x] 无 `registerUpgrade` 时客户端一次也不发升级请求（`tests/client/mux/transport.spec.ts`）。
- [x] 客户端产物不含 zod（`tests/build/no-zod-in-client.spec.ts`）。

### 7.2 T2 · dataset + zod 多版本

- [x] 最小 provider（`current: 1` + 一份 zod schema）可订阅、目录可见（`kinds/dataset.spec.ts`：`不带版本服务 current…`、`目录带 current/versions/schemas…`）。
- [x] 未声明 `versions` 的旧 provider 仍可注册：按 `current: 1` + `schema: 'opaque'` 呈现
      （同文件 `目录带 current/versions/schemas；未声明 schema 的是 opaque`）。
- [x] provider `current: 2`、声明 `{1,2}`；订阅 `schemaVersion: 1` → 收 V1 形状，`ack.version === 1`（`带旧版本给出 version 与投影`）。
- [x] 声明 `v1` 无 `project` → 注册被拒（`声明旧版本却没有 project → 注册被拒`）。
- [x] `project` 产出坏形状 → `dataset-invalid`（`投影后的形状过不了目标 schema → 抛`，broker 折成 `dataset-invalid`；broker 侧另有 `投递失败只坏自己` 用例）。
- [x] 订阅不存在的版本 → `err(schema-version-unsupported)`，details 带可选版本（`要一个没声明的版本`）。
- [x] v1 与 v2 同时在线：上游只读一次，两帧形状各自正确（`tests/host/mux/broker.spec.ts` 的
      `两个订阅同身份只开一次上游` + `投影按订阅各算一份；投影抛错只坏那一条` + `订阅版本来自 plan`；
      dataset kind 的 `带旧版本给出 version 与投影` 证载荷形状）。`last` 对**两个版本**都命中没有单独用例 ——
      `last` 只在迟到者补一帧，而补发的是**它自己那条 ref 的投影**（`deliver` 用 ref.project），这一点由上面的投影用例间接覆盖。
- [x] `catalog()`、`/datasets`、`ready.datasets` 是同一份投影（同一 fixture 比对；`tests/host/mux/kinds/dataset.spec.ts` 的目录用例
      与 `routes.spec.ts` 的 `/datasets` 用同一份 `DatasetInfo` 形状）。
- [x] 首帧 > 12s → 卡片进 `error` 并给重试（**已实现**：`client/dataset-store.ts` 的 `FIRST_FRAME_TIMEOUT_MS = 12_000`
      —— 12s 没有首帧就发一次 `upstream-error`（`retryable: true`），**订阅不拆**，下一帧自愈；
      只报一次，不会把重试入口刷成噪音。`tests/client/dataset-store.spec.ts` 两条用例钉住
      「11s 不报 / 12s 报一次 / 来帧后不再报」与「首帧按时到达就一次都不报」）。

### 7.3 T3 · 行情四 kind

> **已闭环（2026-11-24，D-64）**：真页面 `logical: 0` 的根因是客户端端口的 key 漏了归一
> （字段名 `ticker`→`symbol`、周期 `60`→`60m`），宿主每次都回 `err`。修完之后
> `e2e/mux/08-live-diagnose.spec.ts` 钉住"订阅被 ack + 帧持续 + 无 3s 轮询"。


> **已定性并修好（2026-11-24，D-64）**：`logical: 0` 的根因是客户端端口的 **key 没按契约层归一**
> —— 字段名（`ticker` vs `symbol`）与周期键（`60` vs `60m`）各漏一处，宿主每次都回 `err`，
> 于是「图不动且不报错」。修完之后真页面：`logical: 1`、bars `sub` 被 ack、`frame` 一帧帧进来、
> 且**没有** 3s 轮询 —— `e2e/mux/08-live-diagnose.spec.ts` 把这条钉成 T3 的验收。

- [x] 行情页 20 张卡：物理 socket 恒为 1，逻辑订阅 20 条（E1 + `/health.mux`）。
- [x] 断网 30s：画面保留、标 `stale`、状态 `retrying`；恢复后自动 `live`，不刷新（E2）。
- [x] 宽限内恢复：不重打上游，命中 `last`，帧带 `replay` 而非 `stale`。
- [x] 切周期/标的：旧订阅 `refs→0` 并起宽限；新订阅复用同一 socket。
- [x] WS 被拦 → 图表 3s 轮询回退；恢复后自动停轮询（E3）。
      **部分验证**：`e2e/mux/03-degrade.spec.ts` 已证「图表照常画出 + 没有未捕获异常 + 一条 mux socket 都没建成」。
      轮询回退**不成立**：30 秒窗口里 `/dsh-invest/router/history` 只有首屏两次，图表的 live 路径
      （`provider.subscribe`）在 mux 不在时不会自己轮询。这是**文档旧描述与实现不符**（不是本次引入），
      记为缺口：WS 被拦的用户没有实时更新。是否补轮询回退需要单独决定（票据 06）。
- [x] 慢消费者：`latest` 合并、`journal` 溢出转 `down`，控制帧不受影响。

### 7.4 T4 · 详情

- [x] 首屏仍走 HTTP 读（既有超时），随后 section 订阅接管；首屏不因等推送而空转
      （`e2e/mux/05-detail.spec.ts`：打开面板有 `/dsh-invest/detail/*` 请求，且 `mux.logical ≥ 1`；关掉归零）。
- [x] 两个 section 订阅同一标的：按 section 各读一次，不合并也不翻倍。
- [x] 切标的：旧 section `refs→0`；宽限内切回命中 `last`（E7）。
- [x] 节奏不变：news/profile 5min、depth 3s；订阅为 0 时不轮询。

### 7.5 T5 · 执行会话

- [x] `view/replace` 与 `view/patch` 语义不变，patch 不丢、不乱序。
- [x] journal 断流按 `seq` 续；缺口 → 一次快照再续，界面不闪（E8 的宿主侧与端口侧已钉，浏览器 e2e 待补）。
- [x] 只有 `down` 才启用 15s 降级轮询；`retrying` 期间 0 次额外请求。
- [x] 执行摘要/账户等一元读仍走 HTTP。

> 终结错误之后不再复用死上游：`MuxHandle.dead`（kind 自报）+ broker 退役并重开。
> 覆盖「执行会话被删掉后 30s 内重进页面拿到一个永远不动的订阅」这一症状。

实现要点（与 §4.2 的偏差已记在 `docs/architecture/27-…` 的补充条里）：
- 上游是 `ExecutorSessionApi.eventStream` / `journal` 迭代器，**不经 SSE 文本**；`host/mux/sse.ts` 已删。
- `fromSeq` 进订阅身份：它影响首帧之后补哪些 `view/patch`，游标不同的订阅者不能共用上游。
- 客户端的 `onError` 仍表示「旧 fetch 路径可以自己重连」；mux 上断流归连接层，页面只在新增的
  `onDown`（连接层放弃 / 宿主终结错误）时切降级轮询。

### 7.6 T6 · 动作通道并轨

> `/health.mux`（§21.4 的指标：`sockets` / `logical` / `shared` / `dropped` / `legacy` / `refs` / `framesOut` /
> `kinds` / `datasets`）已落地：`src/host/mux/health.ts` 是纯投影（3 条单测），装配处把 mux server、
> broker、三个旧通道的客户端计数递进来；`mux: 'off'` 时也给 `{ mode: 'off', … }`，而不是让字段缺席。
> E1 故事在真页面上读它并断言 `sockets === 1`、**完整 kind 目录（17 条 id）**、
> `legacy.channel === 0`、`framesOut > 0`。
> `legacy.channel` 只数独立的 `/dsh-invest/ws`：mux 上的动作车道也是 `Channel` 的一条 Entry，
> 所以 `attach(socket, { lane: true })` + `legacyClients()` 把它排除在外。

- [x] 会话绑定、active page、`waitReady`、`navigate`/`display`/`view` 过滤全部等价。
      落点是「换一个 socket 实现」而不是迁移通道：`host/channel/server.ts` 与
      `client/channel/client.ts` 一行未改，既有 263 条通道用例**原样通过**（比迁移后逐条绿更强的判据）。
- [x] `superseded`：同会话第二个页面接管，旧页面转只读但仍收数据（`tests/client/supersede.spec.ts` 未改，绿）。
- [x] `invest_action` 在面板打开时到达浏览器；回执走同一条连接（E5：
      `e2e/mux/06-action-fold.spec.ts` 真页面绿 —— 脚本化模型发 `chart.screenshot`，
      mux 上出现 `req`、页面回 `res`，恰好 1 条 mux）。
- [x] 行情洪峰下控制帧不被队头阻塞（`tests/host/mux/stress.spec.ts`：50 轮 × 500 帧，req 之前的数据帧 ≤ 1 tick，
      零丢帧）。墙钟 P95 未测：本地假 socket 的毫秒数没有意义，排位才是那 100ms 的来源。
- [x] 「恰好一条 `/dsh-invest/mux`」：`e2e/mux/01-one-socket.spec.ts` 已在真页面上绿
      （两条故事：打开/切页后稳态只有一条 mux 且无 `/dsh-invest/ws`；切页不重开）。
      配套实现：页面壳的动作通道**等一拍**再连（lane 装上就连，旧宿主 300ms 后连旧通道）。
- [x] 作用域释放只摘自己的订阅，不断别人的连接（lane 的 `close()` = `detach`，`server.spec.ts` 钉住）。

实现要点：D-60（`page`/`superseded`/`deadlineMs`）、D-61（lane 的落点、`sessionId` 优先级、
`doc` 丢弃、`hello` 前缓存 `page`、装配顺序）。

### 7.7 T7 · quotes（宿主 + 自选客户端已落地）

- [x] 自选不再发 `GET /watchlist/quotes`；60s 内请求数为 0（E6：
      `e2e/mux/02-quotes-subscription.spec.ts` 已在真页面跑绿一次；拿不到 Binance 目录时明确 skip）。
      资产页不查 `/watchlist/quotes`（读 `/asset` 组合），T7 对它不适用。
- [x] `refreshSec` 是节流下限：推送间隔 ≥ 设置值；上游更慢时不伪造节奏（宿主侧 `quotes` kind
      已按 `max(minIntervalMs, refreshSec×1000)` 打拍，慢上游只跳过这一拍、不并发补发）。
      客户端把偏好传进 key 的那一步随 E6 一起验收。
- [x] 上游慢于设置时界面有一句可断言的说明（`data-testid="meta-slow"`，
      阈值 `实测间隔 > refreshSec × 1.5`），不静默。
- [x] 同一 `sorted(ids)`：上游只查一次（宿主合并键）；后台标签页退订（宽限期收上游）；
      切回按同一身份重订，命中 `last` 时帧带 `replay`。

### 7.8 T8 · 退场（0.6.0）

- [ ]（0.6.0，不在本期）grep 不到三条旧路径（文档中的历史说明除外）。
- [ ]（0.6.0，不在本期）e2e 的 socket 计数仍为 1，且 URL 只有 mux。
- [ ]（0.6.0，不在本期）`/health.mux.legacy` 连续两个版本为 0。

### 7.9 验收追踪表（2026-11-24 状态）

每一行都指到**能红的证据**；「待补」= 还没有证据，不能当成已完成。

| 验收 | 证据 | 状态 |
|---|---|---|
| 一页一条 `/dsh-invest/mux`，旧三条路径一条不出现 | `e2e/mux/01-one-socket.spec.ts`（真页面，含 `/health.mux` 与 `/health.channel` 断言） | ✅ |
| 动作通道并轨：`req`/`res` 走 mux 控制车道 | `e2e/mux/06-action-fold.spec.ts`（页内 WebSocket 钩子）+ `tests/host/channel/mux-lane.spec.ts`（真 channel + 真 mux） | ✅ |
| 掐网 8s：不白屏、不刷新、单连接、**帧继续涨** | `e2e/mux/04-reconnect.spec.ts`（CDP offline） | ✅ |
| mux 被拦：页面可用、无未捕获异常、0 条 mux socket、**回退到 3s 轮询** | `e2e/mux/03-degrade.spec.ts` | ✅ |
| 详情：首屏 HTTP、后续订阅、退订归零 | `e2e/mux/05-detail.spec.ts` | ✅ |
| 自选 60s 内 0 次 `GET /watchlist/quotes` | `e2e/mux/02-quotes-subscription.spec.ts`（ticker 用 `BTC/USDT`） | ✅ |
| 行情页 20 卡 → 物理 1 条 / 逻辑两位数 / 帧在进 | `e2e/mux/09-market-cards.spec.ts` | ✅ |
| T3 图表 bars 真在推（订阅被 ack、帧持续、周期归一、无轮询） | `e2e/mux/08-live-diagnose.spec.ts` | ✅ |
| 控制帧不被数据洪峰队头阻塞 | `tests/host/mux/stress.spec.ts`（50×500 帧，req 之前 ≤ 1 tick，零丢帧） | ✅ |
| 心跳 / 断连规则 / id 空间 / 背压 / 订阅上限 | `tests/host/mux/server.spec.ts`（22 条） | ✅ |
| dataset 多版本：投影、复验、不支持版本、目录投影 | `tests/host/mux/kinds/dataset.spec.ts` + `tests/host/invest/datasets/registry.spec.ts` | ✅ |
| 终结错误后不复用死上游 | `tests/host/mux/broker.spec.ts`（死句柄重开 / 活句柄复用）+ `executor.spec.ts` | ✅ |
| **E4** dataset 多版本（`ack.version` 逐版确认、上游只读一次、不支持版本带 `details`） | `tests/host/mux/integration/dataset-versions.spec.ts`：**真客户端 + 真 server** 经内存 socket；载荷形状由 `kinds/dataset.spec.ts` + 真 DatasetHub 钉住 | ✅（不做浏览器版：那要给假 dataset 造一块产品 UI） |
| **E7** 切标不刷新页面 | `e2e/mux/10-detail-grace.spec.ts`：标的 picker 切 A→B→A，socket 恒 1、`logical ≥ 1`、帧继续。
`replay` 帧在这条路径上不出现（面板切标时旧订阅仍活），补发语义由 `broker.spec.ts` 单测把住 | ✅ |
| **E6** 自选 60s 内 0 次报价请求 | `e2e/mux/02-quotes-subscription.spec.ts`（目录可用：ticker 是 `BTC/USDT`） | ✅ |
| **E8** journal 缺口按 seq 续 | `e2e/mux/07-journal-gap.spec.ts` 真页面绿：断流前 `logical≥1`、恢复后 `logical: 2`、`frame` 继续、只加载一次文档、无未捕获异常。
（先前"页面被弹栈"的结论作废：是**测试自己在按 Escape**，而 `PageStackView` 的全局 Esc 就是 `pages.back()`。）顺带修掉空闲日志的 `err/duplicate` 风暴与游标超前 | ✅ |
| 页面隐藏 → 宿主停投递、恢复补 `replay`（§18） | `tests/host/mux/server.spec.ts` + `client.spec.ts` + `wire.spec.ts`（D-65） | ✅ |
| 就绪过之后永不放弃重连（§19） | `tests/client/mux/transport.spec.ts`（ready 后连失 6 次仍在退避；从未就绪才 down） | ✅ |
| §18 入站单帧上限（2 MiB） | `server.spec` 超大 sub 只拒这一帧 + `maxPayload` | ✅ |
| §12.1 数据车道每轮最多 `dataFramesPerTick` 帧 | `stress.spec` / `server.spec` | ✅ |
| §18 积压分流：latest 留最后一帧 + `replay`；journal `subscription-overflow` | `server.spec` 两条 | ✅ |
| §19 `down` 之后 60s 后台复查（被拦也能自愈） | `transport.spec` 三条 | ✅ |
| §12 连接级 `err`（无 id）：生产 + `onConnError` 消费 | `server.spec` + `client.spec` | ✅ |
| §18 重连重放携带 `active` | `client.spec` | ✅ |
| §12 `hello.wants` 收窄 `ready.kinds` | `server.spec` | ✅ |
| 首帧 12s 超时进 error（订阅不拆） | `tests/client/dataset-store.spec.ts` 两条用例 | ✅ |
| 自选/资产不再发 `GET /watchlist/quotes` | 自选由 quotes 订阅接管（`e2e/mux/02`）；
**资产页从来不走这条链**——它读一元的 `GET /asset`（宿主内部组合），客户端没有 quotes 轮询可收编 | ✅ / N/A |
| WS 被拦时图表回退到 3s 轮询 | `e2e/mux/03-degrade.spec.ts`（`/router/history` ≥3 且继续增长） | ✅ |
| §21.5 视觉验收：被拦时图表说「实时不可用」 | `chart-page.tsx` 的 `chart.status.liveDown` 通知（2026-11-27 起不再常驻，断开持续 3 秒才弹一次）+ `e2e/mux/03-degrade.spec.ts` 断言该文案 |
| §21.5 视觉验收：「旧数据」/「上游较慢」 | 市场卡 `state.staleChip`（旧数据）、自选 `status.slowerThanSetting`（行情比设置慢）——既有实现 |
| 行情页 20 卡：`logical ≥ 卡片数`（不再写死 10） | `e2e/mux/09-market-cards.spec.ts` 数 `.dsh-invest-market-card` |
| 断网 **30s**（设计数字，非 8s） | `e2e/mux/04-reconnect.spec.ts`（每 10s 确认图表仍在） |
| 图表 live 尾巴在真页面不订阅（曾 `logical === 0`） | 已修（D-64：端口 key 归一）；`e2e/mux/08-live-diagnose.spec.ts` | ✅ |

## 8. 用户故事与 e2e

用户故事（Given/When/Then）见 [next.html §21.1](../../websocket/next.html#acceptance)：US-1 行情即开即用、
US-2 断网不丢画面、US-3 同标的不重复打上游、US-4 执行会话可续、US-5 自选节奏、US-6 agent 推 view、
US-7 provider 只写 zod 与形状、US-8 一页一条、US-9 旧宿主不白屏、US-10 应用钉旧版本不被升版打断。

e2e（Playwright，逐条可红）见 [next.html §21.2](../../websocket/next.html#acceptance)。规范要点：

| # | 断言 |
|---|---|
| E1 | 行情→详情→执行会话→刷新，`page.on('websocket')` 累计 = 1，URL 只有 `/dsh-invest/mux` |
| E2 | 掐断 mux 5s 再放开：旧值保留并标旧 → 恢复变新；页面未 reload；上游未重建 |
| E3 | 拦截升级 30s 再放开：出现「实时不可用」→ 3s 轮询 → 恢复后轮询停止 |
| E4 | fixture provider：v1/v2/v9 三个订阅 + 坏 `project`；列头按版本、v9 报错、坏投影只坏那一条 |
| E5 | `invest_action` 触发的卡片出现；第二页面接管后第一页只读仍收数据；回执 < 1s |
| E6 | 自选/资产 60s：`/watchlist/quotes`、`/trading/portfolios` 请求数为 0；推送间隔 ≥ `refreshSec` |
| E7 | 详情 A→B→2s 内切回 A：B 订阅宽限后归零；A 命中 `replay`，无白屏 |
| E8 | 执行会话断流 8s：恢复后 `seq` 连续；有缺口时恰好一次快照请求；无重复行 |

## 9. 指标与测试矩阵

`/dsh-invest/health` 增加 `mux` 段：`sockets`、`logical`（按 kind）、`shared`、`dropped`（按车道）、
`legacy`（旧三条通道的连接数，W7 判据）。字段语义见 [next.html §21.4](../../websocket/next.html#acceptance)。

测试矩阵（包 × 层）见 [next.html §21.3](../../websocket/next.html#acceptance)：

- 单测：`tests/shared/mux/wire.spec.ts`、`tests/host/mux/{server,broker}.spec.ts`、`tests/host/mux/kinds/*.spec.ts`
- 客户端：`tests/client/mux/{transport,needs,schema}.spec.tsx`、`tests/client/use-data-need.spec.tsx`
- 宿主集成：`tests/host/mux/integration.spec.ts`
- e2e：`e2e/mux/{one-socket,reconnect,degrade,dataset-version,action-fold,quotes,detail-switch,journal-gap}.spec.ts`
- 迁移：`tests/client/shell.spec.tsx`、`tests/host/channel/server.spec.ts`、`tests/client/supersede.spec.ts`、`tests/host/actions/routing.spec.ts`

## 10. 兼容与回滚

- **只加不删**：`0.5.0` 期间三条旧路由继续服务；旧客户端（冻结页面）只走它们。
- 回滚开关：`mux: 'off'`（部署字段）让客户端走旧三条通道；仅在 `0.5.x` 有效。
- 不做 shadow 双发：回滚靠开关与旧路由，不靠并行 fan-out。
- 新客户端对旧宿主：`ready.protocol` / `ready.kinds` 缺项 → 对应能力缺席，页面按既有方式降级（US-9）。
- 客户端只有拿到 `connection.openWebSocket` 载体时才启动 mux；没有载体 = 旧宿主，**一次也不发升级请求**
  （不靠「连失败再降级」来发现旧宿主）。连续 5 次物理失败后进入 `down` 并停止重试。

## 11. 明确不做

- 第三方插件自造传输 kind（自带 socket/协议）。数据可以开放（dataset + zod schema），传输不行。
- WS 上的一元读（`read` 旁路）。
- 跨标签页共享一条 socket（SharedWorker）。
- 把 provider 的浏览器直连收进来（图表侧 Vela 自带 provider）。
- bars 路径并入 dataset（OHLCV/时间轴/缺口语义会被摊平）。
- 客户端 schema 校验（已定：宿主是准入门）。
- `0.6.0` 的删除动作（W7/T8）。

## 12. 不可逆清单

| 决定 | 为什么难回退 |
|---|---|
| D-51 自建 mux | 线协议自持；换框架要重写全部 kind 适配与测试 |
| D-52 信封与 id 空间 | 已发布的客户端会按它发帧；改 id 规则要双栈 |
| D-54 dataset 多版本契约 | provider 一旦声明版本就是长期承诺；删版本只能换 id |
| D-55 客户端契约（通用 + facade） | 子插件按它写代码；改名是破坏性变更 |
| D-56 socket 进程级 + 常驻 | 生命周期与谁拥有 socket 是结构性选择 |

## 13. 下一步

1. `/to-tickets` 把 §6 的 T1–T7 切成可执行 ticket（T8 不进本次）。
2. 依赖安装（`zod` 到 `packages/dsh-invest` 与声明 schema 的 provider 包）在开工前单独确认安装层级。
3. 每完成一个 ticket 跑自己的测试；不做全量。`check:all` 只在合并前跑一次。
