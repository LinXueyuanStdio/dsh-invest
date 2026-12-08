# 27 · 前端订阅平面（D-51…D-58）

> 结论：dsh-invest 的前端只维护**一条** WebSocket（`/dsh-invest/mux`），所有实时数据都是这条连接上的逻辑订阅；
> 应用插件只声明「我要什么」，provider 只声明「我提供什么、什么形状」，连接、引用计数、背压始终在核心。
>
> 落地规格：[`docs/superpowers/specs/2026-11-24-frontend-subscription-plane-design.md`](../superpowers/specs/2026-11-24-frontend-subscription-plane-design.md)；
> 设计与论证（图表、harness 对照、证据清单）：[`docs/websocket/next.html`](../websocket/next.html)。
>
> **2026-11-27 状态**：W7 已落地，`/dsh-invest/mux` 是唯一 WS，旧 `/ws`、`/stream`、`/detail/ws` 已删（见 [29](./29-realtime-topology.md)）。
> 本文保留下的是**决策与当时的证据**；文中指向 `host/invest/hub/stream-channel.ts`、`shared/detail-stream.ts`、`client/data-stream.ts` 的链接是旧实现的引用，那些文件已随退场删除，阅读时按“当时的实现”理解。

## 1. 背景

- 下游已经收口：`host/invest/hub/` 的 slot 表按 `(workspace, connKey)` 引用计数，
  topic 账本按身份去重后扇出（[slots.ts](../../packages/dsh-invest/src/host/invest/hub/slots.ts)、
  [topics.ts](../../packages/dsh-invest/src/host/invest/hub/topics.ts)）。
- 上游没有：一个页面同时持有 3 条 WebSocket + 2 条 fetch 流，各自握手、各自退避、都没有心跳；
  动作通道在插件 `apply` 时就建（[index.ts:356](../../packages/dsh-invest/src/client/index.ts#L356)）。
- 子插件没有订阅面：`dsh-invest/client/service` 是 type-only barrel
  （[service.ts:1-22](../../packages/dsh-invest/src/client/service.ts#L1-L22)），运行时只有 `ctx.invest.data`（dataset）。
- dataset 已经开放（provider 调 `provideDataset`，核心不列举 id），但载荷是 `unknown`，没有形状
  （[dataset.ts:127](../../packages/dsh-invest/src/shared/invest/dataset.ts#L127)、
  [read.ts:294-300](../../packages/dsh-invest/src/host/invest/datasets/read.ts#L294-L300)）。
- 兼容事实：宿主半只有进程重启才重载，浏览器半是长活页面，DSH 在 release 变化时**冻结**模块图
  （`references/deepseek-harness/packages/client/modules/src/client/release-change.ts:28-29,71`），
  且用户可以点「暂不刷新」。所以**删路由**必须留一个 minor。

## 2. 决策

### D-51 · 自建 mux，不搬 `/api/remote.mux`

**决定**：新增 `/dsh-invest/mux` 一条 upgrade；只依赖宿主 `webServer.registerUpgrade`（`auth` 默认 `required`）
与客户端 `connection.openWebSocket(path)` 两个接缝。`U-07`（HTTP 面迁到 `/api/dsh-invest/*`）单独裁。

**为什么**：行情/详情是 3–5 秒级的推送，不是 RPC；Typert 描述符与 codegen 的版本耦合换不到能力。
仓库已有同样的拒绝（[ws-carrier.ts:15-19](../../packages/dsh-invest/src/client/ws-carrier.ts#L15-L19)）。

**否决**：把数据面做成 Remote 的一个 domain——描述符 + 生成 codec + 权限/lookup 模型，接入成本与版本耦合都高。

**后果**：线协议自持；必须自己保证心跳、有界上行、Peer 绑定、失败即帧这四条。

### D-52 · 一个信封、一个 id 空间、两条车道

**决定**：顶层只有一个判别式 `ch`；订阅 id 由客户端铸造且**必须**以 `<kind>:` 开头；控制帧（`req`/`res`/`evt`/`ack`）
与数据帧（`frame`/`status`/`err`）分两条队列，控制优先、数据每 tick 限量。`hello/ready.protocol` 单独版本化信封，
`sub.schemaVersion`/`ack.version` 是单条 dataset 的载荷版本。

**为什么**：今天的动作通道用 `ch`、行情用 `op`、详情用 `topic`（[frames.ts:35-73](../../packages/dsh-invest/src/shared/frames.ts#L35-L73)、
旧 `host/invest/hub/stream-channel.ts`、旧 `shared/detail-stream.ts`——均已在 W7 删除）。
三套语法今天**不能共处**：hub 收到动作帧会回 `bad-args`「未知 op」（旧 `stream-channel.ts` 的 `bad-args` 分支，文件已删除），
动作通道把 hub/detail 帧计进 `malformed`（[server.ts:443-455](../../packages/dsh-invest/src/host/channel/server.ts#L443-L455)）。
合并前必须先统一信封。id 前缀是因为 W2 已经踩过撞号（旧 `client/data-stream.ts` 的 id 前缀注释，文件已删除）。

**否决**：三条 socket 直接 attach 到一条上——两两互判畸形；取三套协议的并集——`doc`/`broadcast` 无生产者。

**后果**：控制/数据车道成为硬要求；单条坏帧不断连，只有两类协议违规断连。

### D-53 · `ready` 携带目录

**决定**：`ready = { protocol, epoch, kinds, datasets, limits }`；dataset 带 `current`/`versions`/`schemas`/`columns`。

**为什么**：今天 W1 的 `ready` 有 `paths`/`actions`/`epoch`，W2/W3 只有 `hello{sessionId}`；
WS 上没有任何 dataset 目录（旧 `stream-channel.ts` 的 `hello` 分支，文件已删除）。
没有目录，通用组件不敢渲染没见过的数据，插件也无法在旧宿主上降级。

**否决**：目录只走 HTTP——两个半会各自拼一份投影，漂移；把 schema 塞进每条 `ack`——重复传输。

**后果**：`/datasets`、`ready.datasets`、`catalog()` 必须由同一份 `DatasetInfo` 投影生成。

**2026-12 修订（D-71 落地）**：`ready` 不再携带 `datasets`，信封版本升到 2。浏览器侧没有消费者，
每次连接却要重新投影并传输整份目录；目录改由 `GET /datasets` 按需读，投影仍来自
`investRuntime.datasets()`。D-53 的「能力发现」只保留 `kinds`。

### D-54 · dataset 用 zod 按版本声明，旧版本由 provider 供数

**决定**：`DatasetProvider` 增加 `current`、`versions: { [n]: { schema: z.ZodType, columns? } }`、可选 `project(data, to)`。
`read()` 永远返回 `current`；宿主按订阅者要的版本调 `project` 并用该版本的 zod schema **复验**，过不了就 `err(dataset-invalid)`。
声明过的版本是长期承诺：除 `current` 外每个版本都必须有 `project`，否则拒注册；删版本只能换新 id。
线上传 `z.toJSONSchema(schema, { target: 'draft-2020-12', io: 'output' })`；客户端不打包 zod、不校验。
**传输 kind 由核心内建**，provider 不能注册新 kind。

**为什么**：dataset 开放的只是数据，形状没有契约；客户端 `frame.data as T` 硬转
（[use-dataset.ts:72-78](../../packages/dsh-invest-market/src/client/use-dataset.ts#L72-L78)）。
应用层钉旧版本时，只有 provider 知道新字段的语义（改名？删除？合成？），客户端降级只能丢字段、一旦要回填就必然猜错。
先例：scene 的 `version` + `validate`（[scene.ts:44-55](../../packages/dsh-invest/src/shared/invest/scene.ts#L44-L55)）。

**否决**：只加一个可序列化字段表（旧版仍会被坏数据打穿）；完整 JSON Schema 方言（浏览器里跑校验器、多一份会漂移的方言）；
把版本写进订阅身份（同一份上游会被多打一次；版本是投递视图，不是身份）。

**后果**：版本永久；投影发生在扇出而不是读上游；`last` 要缓存「原始帧 + 已投影的旧版本」。

### D-55 · 客户端契约 = 通用面 + 薄 facade

**决定**：`ctx.invest.subscribe(need)` 是契约真身，返回 `{ stop, refresh, status, last }`；
`ctx.invest.{data,market,detail,executor,quotes}` 是只做 key 归一与状态翻译的薄 facade；`useDataNeed` 是 React 包装。
`DataNeed = { kind, key, active?, delivery? }`，订阅面仍然**没有 `read`**。

`data` 的 dataset 与场景是两个入口：`data.subscribe` 只收 dataset id，`data.scene.subscribe` 收场景 id
（wire key 带 `scene: true`）。场景 id 允许多段，不能靠形状与 dataset id 区分，所以由入口显式声明。

**为什么**：子插件拿不到 bars/详情/执行会话的订阅面，只能看核心内部单例；
而只有 facade 会把扩展性锁死在核心的发版节奏上（新 kind 要核心加方法）。

**否决**：只做通用面（每个调用点写裸 key、重复三份状态处理）；只做 facade（插件自定义数据没有入口）。

**后果**：插件 API 冻结；facade 不许有自己的状态机。

**消费侧规则**：同义多源的槽位由应用声明 scene，客户端只订阅 scene id；候选 dataset id
只出现在 `provideSceneBinding` 里，客户端不得硬编码候选 id 或自己排来源顺序/回退。单源
dataset 仍可直订；后端已经包了选源的门面 dataset（`dsh-invest:detail-news` 等）按单源面
处理。落地门禁是 `packages/dsh-invest/tests/build/application-dataset-ids.spec.ts`。

### D-56 · 动作通道并轨、socket 进程级、`apply` 即连

**决定**：`/ws` 的 `req`/`res`/`evt` 成为 mux 的控制车道子协议；socket 归属从 `apply` 级上移到进程级
（与 [channel/shared.ts](../../packages/dsh-invest/src/host/channel/shared.ts) 同构：第一个 `apply` 建、最后一个释放）；
`apply` 时即连，不等用户打开投资界面。订阅租约带 `apply` 作用域，作用域释放只摘自己的订阅。

**为什么**：CLI 只走 HTTP（`apps/dsh-invest-cli/src/client.ts:230,238`），并轨不赶走任何非浏览器客户端；
`superseded` 的权利本来就是 per-session epoch（[server.ts:665-668](../../packages/dsh-invest/src/host/channel/server.ts#L665-L668)），
一页一条 socket 时投递目标没变；常驻换来 agent 能把 `view` 推给没打开面板的用户。

**否决**：长期双 socket（达不到一页一条）；惰性连接（牺牲 `ui.ensure`/`view` 的可达性，而省下的只是一条 idle socket）。

**后果**：生命周期重构是本次最大成本；8 个测试文件要迁移。

### D-57 · 0.5.0 只加不删，0.6.0 退场

**决定**：本次只新增 mux 与 kind，旧三条路由原样保留并标 deprecated，`/health.mux.legacy` 计数；删除动作排到 0.6.0。

**为什么**：旧页面可能还在跑旧 bundle（DSH 冻结模块图、用户可「暂不刷新」）；
删路由的失败模式是「图打不开」，而界面不会告诉用户「刷新一下就好」。

**否决**：shadow 双发一个版本——同时维护两套 fan-out，正好是这次要消灭的重复。

**后果**：0.5.x 期间有两套通道并存；`mux: 'off'` 是这一窗口内的回滚开关。

### D-58 · `refreshSec` 变成节流下限；自选/资产收编

**决定**：新增 `quotes` kind（`workspace + sorted(ids)`，宿主侧轮询合并）；`refreshSec` 语义从「轮询间隔」变成
「推送节流下限」——宿主不快于它，上游更慢时界面必须说明。页面不可见时的暂停下沉到协议层（`active:false`）。

**为什么**：自选/资产各有一条 `setTimeout` 轮询链、默认 5s（[store.ts:6,211-220](../../packages/dsh-invest-watchlist/src/client/store.ts#L6)），
请求数随页面数线性增长；把「别太频繁」解释成节流下限，既保住用户意图，又让「设置没生效」变成可显示的事实。
可见性下沉是对 [dataset-store.ts:13-15](../../packages/dsh-invest/src/client/dataset-store.ts#L13-L15)
「可见性归消费方」的**修改**：kind 从 2 种变 6 种后，每消费方一份实现必然漏一处。

**否决**：废弃该偏好（用户的设置静默消失）；保留为纯 UI 刷新（两份节奏，用户分不清新旧）。

**后果**：偏好语义变更要在发布说明里写清；后台标签页的暂停行为由核心统一。

### D-59 · 执行会话两 kind 的落地口径（T5 实现后补记）

- **上游用 typed 迭代器，不经 SSE 文本**：`ExecutorSessionApi.eventStream` / `journal` 就是旧
  `text/event-stream` 路由消费的那两个迭代器。宿主 kind 直接 `for await`，省掉
  「序列化 → 分帧 → `JSON.parse`」三段 —— 分帧器只在「必须走 `dispatch` 的字符串面」时才是必需的，
  而 T5 没走那条路，所以 `host/mux/sse.ts` 已删除（不留没有消费者的协议代码）。
- **`fromSeq` 进订阅身份**（`exec-view` 也进）：它决定首帧 `view/replace` 之后补哪些 `view/patch`。
  游标不同的两个订阅者若共用一个上游，迟到者会收到自己已有的 patch（视图倒退）。
  §4.2 的「key = sessionId」说的是 key 的字段，这里明确该字段影响载荷，因此进身份。
- **断流自愈在宿主 kind 里**：`err`（可重试）+ `status(retrying)` + 1s/2s/4s…10s 重开上游；
  客户端不重建订阅，所以是 0 次额外请求。`not-found` / `bad-args` / `bad-from-seq` / `internal`
  是终结错误：一条 `err` + `status(down)`，不排重连。
- **`refresh` = 「要一份快照」**：宿主用 `fromSeq: 0` 重开上游（先给 `view/replace`，随后无补丁）。
  客户端按 `seq` 发现跳号时发它，而不是拿 patch 硬拼。
- **死上游不复用**：`MuxHandle.dead` —— kind 在终结错误后自报已死，broker 在宽限期内遇到它就
  退役并重开。没有这个标记时，终结错误之后的 30 秒里同身份的新订阅会拿到一个永远不动的句柄
  （「执行会话被删掉后重进页面」）。
- **客户端 `onDown` 与 `onError` 分工**：`onError` 保留旧 fetch 路径「可以自己重连」的语义；
  mux 上断流归连接层，页面只在新增的 `onDown`（连接层放弃 / 宿主终结错误）时切 15s 降级轮询。

### D-60 · 页面就绪（W1 的 `ready`）怎么过 mux（T6 动工前补记）

W1 的 `ready` 与 mux 的 `ready` **方向相反、内容不同**，合并不了：

| 帧 | 方向 | 内容 |
|---|---|---|
| mux `ready`（`wire.ts` 已有） | 宿主 → 浏览器 | `protocol`、`epoch`、`kinds`、`limits` —— 能力发现（原含 `datasets`，2026-12 按 D-71 删除） |
| W1 `ready`（`host/channel/server.ts` 的 `Entry.ready`） | 浏览器 → 宿主 | 当前 `path`、可选 `paths`、`actions`、`indicatorEngines`、`epoch` —— **这一页现在是什么** |

所以 T6 要补三处信封（都在 `shared/mux/wire.ts`，客户端帧）：

1. **客户端帧新增 `page`**：`{ ch:'page'; path; paths?; actions; indicatorEngines; epoch }`。
   `sessionId` 不重复放 —— 它已经在 `hello` 里，宿主按连接记。这就是 W1 `ready` 的原样搬移，
   连「畸形 ready 只警告一次」的限流也一并搬（否则一条坏页面能刷爆日志）。
2. **`evt.topic` 增加 `superseded`**：`{ ch:'evt'; topic:'superseded'; sessionId }`。§4.1 写的
   「evt 只保留 navigate/display/view」漏了它，而 `superseded` **必须**有个家：
   它是 per-session epoch 的判决（新页面接管 → 旧页面转只读），既不是 `err`（订阅没坏），
   也不是断连（旧页面仍要继续收行情）。
3. **`req` 带 `deadlineMs`**：默认 20s 的判定留在宿主（与今天一致），帧里只是让宿主能提前告知
   页面「这次别拖」。迟到回执仍只计数不认领。

另一条口径：**`doc` 不进 mux**（D-52 已定，无生产者）；`display`/`navigate` 的会话过滤原样保留，
`view` 仍带 `sessionId` 供页面壳过滤。

### D-61 · 动作通道怎么挂在 mux 上（T6 落地口径）

并轨的落点**不是改协议翻译层**，而是换一个 socket 实现：`client/channel/client.ts` 只认
`WebSocketLike`（`addEventListener`/`send`/`close`），所以给它一条「假 socket」，其余 354 行
（重连、`ready`、回执、`superseded` 只读）一行不改。宿主侧对称：`host/mux/server.ts` 给每条
连接造一条 lane，交给进程级共享的 `Channel`（`host/channel/server.ts` 833 行同样一行不改）。

四条落地口径：

1. **页面就绪走 `page` 帧**（D-60），并带 `sessionId`/`workspace`。它们与 `hello.sessionId`
   分工不同：hello 说「这条 socket 属于哪个会话」，page 说「这一页画的是哪个会话」。
   **路由用后者**：`readyOfPage` 取 `page.sessionId ?? hello.sessionId`。
2. **`doc` 被丢掉**：新信封没有它的位置（D-52），而通道会发它。丢掉比换一副面孔安全。
3. **lane 的 `close()` 只摘自己，不关连接**：socket 是所有数据订阅共用的；`Channel.dispose()`
   关 socket 时只该把这条 Entry 摘掉。反过来，连接关掉时 lane 收到 `deliverClose`，
   通道把 Entry 清掉 —— 重连后页面会重新自报（lane 在传输层 `open` 时向通道假报 `open`）。
4. **`hello` 之前到的 `page` 先缓存**：握手顺序不该由客户端保证；握手完成时补投。

配套的装配改动：`client/index.ts` 里「宿主 Connection 的 WS 载体」那段**移到了 `mountShell`
之前**——lane 必须在页面壳建通道之前装好，否则页面会先开一条 `/dsh-invest/ws`（E1 的判据正是
这条）。壳取 socket 实现时按需查 lane，查不到就退旧 `/dsh-invest/ws`：旧宿主行为不变。

### D-62 · quotes 收编的三个口径（T7）

- **`refreshSec` 与 `global` 进订阅身份**：前者决定上游节奏、后者决定作用域。两个页面偏好不同
  却共用一个上游，等于让其中一个的设置变成谎话。`ids` 去重并排序（顺序不进身份）。
- **宿主不快于 `refreshSec`**：上游比设置慢时**跳过这一拍**，不并发补发 —— 「如实更慢」比
  「补上错过的拍」更接近用户对「刷新间隔」的理解。
- **`ctx.invest.quotes.subscribe()` 无能力时返回 `undefined`**，而不是一个永远没有帧的退订函数。
  把「这个部署不支持」和「订阅了但上游没数据」分开，子插件才能选对回退路径（继续自己轮询）。
- **资产页当时不在范围内**：它读的是 `/asset` 组合，从来没有查过 `/watchlist/quotes`。现价后来
  由 D-76 的 `quotes` 订阅补上，资产页不再有自己的轮询间隔。

### D-63 · 客户端链路存活判定

**已落地（2026-11-24，方案 2）**：`client/mux/transport.ts` 的看门狗 —— 一个心跳周期没有入站帧
就发一次 `refresh` 探针（宿主对 `refresh` 会重开上游并吐帧，所以它是天然的 ping），
**连续三次**没换来任何入站帧就按一次物理失败处理（关 socket → 走同一条退避链）。
无订阅时不探（那种页面也没有数据可丢）。两条单测钉住「探针节奏 / 来帧即归零」。

方案 1（协议加 `ping`/`pong`）没有采用：`refresh` 已经是宿主的活跃操作、无需改 `wire.ts` 的 7 帧清单；
如果将来有「纯空闲也想探」的需求，再升级成独立的 ping 帧。

**仍未闭合**：真页面 E8 里 `logical` 还是回不到 ≥1（90s），下一轮要把 transport 的状态变迁
挂到 window 上打日志，区分「没探到」与「探到并重连了、但订阅没重放」。

### D-63（原始记录）

**事实**：宿主每 15s 发 WS ping、连续 2 次无活动就回收连接并清掉订阅；**客户端没有任何
watchdog**（`client/mux/transport.ts` 里既没有 `ping` 也没有"多久没收到帧就重连"的判定）。
浏览器不暴露 pong 事件，所以拿不到"对面还活着"的证据。

**后果**（e2e 实测，`e2e/packages/core/mux/07-journal-gap.spec.ts`）：掐网 8s 再恢复，
`/health.mux.logical` 在 90s 内一直回不到 ≥1 —— 宿主把订阅清掉了，客户端还以为 socket 开着，
于是不重连。用户看到的是**页面永久停在旧数据**（比"报错"更糟：没有任何提示）。

**两条候选修复**（都需要一次裁定）：

1. **协议加 `ping`/`pong`**：客户端发一个空 `ping`，宿主回 `pong`；客户端 2 个周期收不到就重连。
   干净、与信封一致，但要动 `wire.ts` 的 7 帧清单（§4.1），并让旧宿主忽略未知帧（旧宿主会丢弃未知 `ch`，安全）。
2. **用 `refresh` 当探针**：客户端每隔 N 秒对一条 `latest` 订阅发 `refresh`，宿主的读响应就是活着的证据；
   没有订阅时退回方案 1。改动小但语义别扭（"刷新"被当成心跳用）。

在裁定之前，这条缺陷**不修**；E8 因此 `fixme`，E2 的"恢复后自动重连"也只能证明"没有开第二条连接"。

### D-64 · 行情端口的 key 必须按契约层归一（T3 的两个真 bug）

真页面 e2e（`e2e/packages/core/mux/08-live-diagnose.spec.ts`）抓到：图表**一条 bars 订阅都建不起来**，
`/health.mux.logical` 恒为 0，图不刷新、也不报错。两个原因叠在一起，都在客户端端口：

1. **字段名**：页面查询用 `ticker`（`SeriesQuery`），契约层身份用 `symbol`（`SeriesKey`）。
   端口把查询原样当 key 送到宿主 → `err(bad-args: symbol 必须是非空字符串)`。
   旧数据面在发帧前做过 `symbol: query.ticker` 的映射（旧 `client/data-stream.ts:413`，文件已删除），端口漏了。
2. **周期**：Vela 的周期键是 `60`，契约层 resolution 是 `60m`。旧数据面用
   `timeframeOfVela()` 换过一次（旧 `client/data-stream.ts:433`，文件已删除），端口也漏了 →
   `err(not-covered: venue binance 的 stream 不覆盖周期 60)`。

修法：`client/mux/port.ts` 的 `marketKeyOf()` 一处完成两件事（字段名 + 周期），
非 bars 通道固定 `1m`（Hub 会把它们折成同一档）。
**教训**：端口是「页面查询 → 契约身份」的边界，不是透传层；旧实现里做过的归一必须逐条搬过来，
否则失败是"一条 err 帧"——而客户端在 `onError` 里只会回退轮询，界面上看起来只是"图不怎么动"。

### D-65 · 页面可见性进协议（`sub.active`）

**改动的是既有分工**：以前"页面隐藏就暂停"由每个消费方自己做（`dataset-store` 的注释逐字写着
"store 自己没有暂停开关 —— 那个开关从来没有生产调用方"）。kind 从两种变成十七种之后，这就不再是
一个开关，而是每个消费方一份实现，漏一处就漏一条上游。

**做法**：`sub` 帧加可选 `active`；**同一个 id 再发一次 `sub`（kind 相同）表示只更新可见性**，
不是重复订阅（kind 不同仍按 id 空间违规断连）。宿主侧：

- `active:false` 时**不投递**，只留缓冲：`latest` 只保留最后一帧（它本来就只有"最新值"有意义），
  `journal` 按序留到 `maxQueue`（64），超了记一次丢弃；
- `active:true` 时补发：`latest` 补一帧并标 `replay`（补发不是"上游故障"，与 `stale` 分开）；
  `journal` 按序补，若期间丢过帧，先发 `err(subscription-overflow, retryable)`。
- 客户端只在**一处**判定（`client/mux/client.ts` 的 `pushVisibility()`，由 `visibilitychange` 驱动）：
  订阅时按当前可见性带 `active`，之后每次变化把它们全推一遍。

单测：`tests/host/mux/server.spec.ts`（隐藏不投递 / 恢复只补一帧 `replay`）、
`tests/client/mux/client.spec.ts`（隐藏发 `active:false`、恢复发 `true`）、`tests/shared/mux/wire.spec.ts`（解析）。

### D-66 · 复用审计（broker 与 hub 账本重复；transport 退避是已知偏离）

复盘三条：

1. **broker 的 topic 账本与 `host/invest/hub/topics.ts` 重复**：hub 已有 `entries`（引用计数）、
   `last` + `lastTtlMs`、`graceMs` 延迟清理、`peek()`（迟到者取当前值，带拷贝防污染）。
   mux 的 kind 本来就走 hub，所以 broker 那层是叠上去的第二份。**待合流**（票据 09）。
2. **transport 自己开退避定时器**：设计稿 §04 说「mux 只做一次物理尝试，不自己开定时器」。
   但本仓库的载体接缝（`ws-carrier.carrierSocketImpl`）只负责开 socket，没有暴露重连调度，
   旧数据面的退避又是页面单例私有的 —— **没有可复用的入口**，所以这是偏离而非遗漏，
   等载体面加 `openWithRetry` 或抽出 `client/reconnect.ts` 再回头改。
3. `muxSocketImpl` 只是 `carrierSocketImpl(MUX_PATH)` 的包一层，**已删**。

### D-67 · quotes 是批量视图，行情源仍是 ticker 与 QuoteFacet

**决定**：`quotes` kind 保留，但它不再有自己的行情源。host 新增通用 `QuoteService`
（`host/quotes/`）按 venue 选择批量 `QuoteFacet`；没有批量的 id 交给
`TickerAggregator`，ticker 不可用时在 aggregator 内走 bars 兜底。`quotes` key 去掉
`global`，自选作用域留在文档层。删除 `feed-quotes.ts` 与 watchlist 的 quote source
注册表。

**为什么**：quotes 与 ticker 语义不同（批量视图 vs 单标的通道），但不应成为第二套
取数链路；有批量接口的 provider 应一次读，没有批量的品类才聚合。

**否决**：只保留 ticker（N 条订阅、A 股无 ticker、字段不足）；把 quotes 塞进 detail
（它不是详情）；复用 `SnapshotFacet` 当批量报价（字段/语义不够）；客户端聚合（把 N 条
订阅压力带进浏览器）。

**后果**：`quotes` wire key 不兼容旧客户端；`registerQuoteSource` 扩展面删除；
`QuoteFacet` 成为 provider 长期契约。设计记录见
[2026-11-26-quote-plane-batch-and-ticker-design.md](../superpowers/specs/2026-11-26-quote-plane-batch-and-ticker-design.md)。

### D-73 · agent 的订单/成交提示走 core-owned dataset，不复用私有 kind

**决定**：新增 core-owned dataset `dsh-invest:session-execution-events`（`kind:'dataset'`），
`params = {sessionId, accountId?}`。写侧 append 成功后通知 dataset；同一 `clientOrderId`
在 100ms 窗口内合并成一条**最小提示**（`seq/eventType/at` + 归属/身份/状态，不含量价费）；
不补历史。只推 `order/partial|filled|canceled|rejected|unknown|adopted` 与 `fill/fill`。
`fill/fill` 补 `clientOrderId/instrument`，对账 `order/adopted` 补 `executorId/accountId/instrument?`。

**为什么**：mux 的 `orders`/`positions` 是交易所私有 user-data 流（`credentialRef` 身份、
没有 `accountId/executorSessionId`、paper 直接 `forbidden`），与「本会话的订单」不是一个东西；
agent 需要的是会话日志上的过滤视图，而不是 venue 原始流。dataset 是明确的扩展点，
复用 `dataset` kind 不需要新增传输 kind；提示只唤醒、snapshot 仍是权威，符合「投影是读侧唯一权威」。
即时推由 append 监听提供，`delivery:'journal'` 不经过 dataset 的 5 秒地板。

**否决**：复用私有 `orders`/`positions`（paper 不可用、无账户轴）；新增第 18 个 kind
（核心注册、wire 目录与身份的硬承诺）；给 `session-journal` 加过滤（全量日志与提示流混一个
schema/id）；默认推给所有 linked agent（违反不订阅不推送）；只靠 agent 轮询 snapshot（没有唤醒）。

**后果**：agent 契约多一个 dataset id 与 v1 字段表；`fill/fill`、`order/adopted` 的日志字段
扩展；`orders`/`positions` 私有 kind 的去留仍按 D-68 草案单独处理。设计记录见
[2026-11-27-session-execution-events-design.md](../superpowers/specs/2026-11-27-session-execution-events-design.md)。

### D-74 · 自选按「可见行 × 可见列字段」订阅

**决定**：`quotes` kind 的 key 从 `ids` 扩成 `rows`（带 market 提示）+ `fields`；新形式并上
行契约四字段（`price`/`prev-close`/`pct`/`chg`），旧 `ids` 仍为基础六字段。payload 仍是
`{ quotes }`，`WatchlistQuote` 加稀疏 `cells`。provider 用 `QuoteFacet.caps.fields` 声明额外
字段，`quote(ids, port, { fields, markets })` 只返回被要求的字段；`QuoteService.readRows`
按 `(workspace, venue, market, fields)` 缓存并派生 `turnover`/`vr`/`funding`。planner 拆出
`host/quotes/subscription.ts`：只有 `StreamCaps.push === true` 的分组持 ticker
（帧按字段合并），其余按 `refreshSec` 轮询，合并后按 `refreshSec` 节流成**全量快照**。列贡献加 `data`，注入列默认隐藏。
接口**不读自选文档**：可见窗口与列字段都是客户端算好的事实。

**为什么**：quote/ticker 的固定字段不够自定义列；让列声明字段、provider 声明能力，订阅体
保持 O(行 + 列)。读文档复现不了客户端的过滤/排序/虚拟化，也会让行情身份随文档版本抖动。

**否决**：新 dataset（2 KB 参数上限 + 5 s 地板）；服务端读文档（同上）；每列一条订阅。

**后果**：`QuoteFacet` 第三参成为长期契约；字段 id 统一小写 kebab，`prevClose` 的 wire id
是 `prev-close`，类型属性名不变；S3 的 provider 铺开另立。设计记录见
[2026-11-27-watchlist-row-fields-subscription-design.md](../superpowers/specs/2026-11-27-watchlist-row-fields-subscription-design.md)。

### D-75 · 资产页订阅组合视图

**决定**：新增核心自有 kind `portfolios`（structured key：可选 `workspace`，delivery latest，v1）。
宿主侧一条订阅：首帧读一次 `runtime.portfolioViews()`，之后由执行会话 `fill/fill` append 与账户/策略
写入触发重算。资产页删掉页面侧 `setTimeout` 链，手动刷新走 `refresh` 帧。

**为什么**：组合是核心从成交与账户快照派生的视图；私有 kind 给的是交易所原始流（没有账户/策略轴、
paper 不可用、长桥的 balance/positions 是 30s 快照），在浏览器里拼装会把成交重放与对账复制一份。
页面轮询的请求数随页面数线性增长，后台标签页也照发。

**后果**：`KIND_IDS` 增加一项 —— 新客户端对旧宿主会因 `hello.wants` 的严格校验被整帧丢弃，
升级需要先起宿主再刷新页面。`workspace` 进 key：页面声明的工作区优先于会话解析，切会话不会看到
上一个工作区的资产。私有流留作后续增量来源，本期不接。

编号说明：D-68…D-72 目前只写在 `2026-11-25-mux-transport-only-design.md` 的草案里，尚未写入本篇；
本条跳过这些号以免重号。

## 3. 否决过的替代方案（汇总）

| 方案 | 为什么不 |
|---|---|
| 数据面做成 Typert Remote 的 domain | 5 秒级推送伪装成 RPC；描述符与 codegen 的版本耦合换不到能力 |
| 三套 socket 直接 attach 到一条上 | 三套语法互判畸形（hub 回 `bad-args`、动作通道计 `malformed`、详情静默丢） |
| shadow 双发过渡 | 两套 fan-out 同时维护，正是要消灭的重复 |
| provider 自带 socket / 协议 | 绕开 broker 的引用计数与背压；限速无处可放 |
| 版本写进订阅身份 | 「升级一个消费者」会变成「多打一次上游」 |
| 客户端做 schema 降级 | 客户端不知道新字段语义，只能丢字段、不能回填 |
| 惰性连接 | 省一条 idle socket，换来 agent 推不到用户眼前 |
| 把 bars 并入 dataset | OHLCV/时间轴/周期/缺口语义会被摊平成字段表 |

## 4. 影响面

- **核心 host**：新增 `src/host/mux/**`；`src/index.ts` 只注册一条 upgrade；dataset 契约扩展；`/health` 加 `mux` 段。
- **核心 client**：新增 `src/client/mux/**` 与 `use-data-need`；动作通道、dataset、详情、执行会话改走 mux。
- **子插件**：**零改动**（`ctx.invest.data` 门面不变）；新增能力通过 `ctx.invest.market/detail/executor/quotes` 暴露。
- **provider**：新增声明 `current`/`versions`/`project`（可选）；`packages/dsh-invest` 与声明 schema 的 provider 包引入 `zod`（4.x）。
- **兼容**：0.5.x 两套通道并存；客户端 `mux: 'off'` 可回滚；0.6.0 删旧路由。

## 5. 不做

见规格 §11。要点：不开放传输 kind、不做 WS 一元读、不做跨标签页共享 socket、不把 provider 浏览器直连收进来、
不把 bars 并入 dataset、不做客户端校验、本次不写 0.6.0 的删除代码。

## 6. 关联

- 落地规格：[`2026-11-24-frontend-subscription-plane-design.md`](../superpowers/specs/2026-11-24-frontend-subscription-plane-design.md)
- 设计与证据：[`docs/websocket/next.html`](../websocket/next.html)
- 上游广播池（前一篇）：[`docs/websocket/index.html`](../websocket/index.html)
- 数据源插件契约：[17-data-source-plugins.md](./17-data-source-plugins.md)
- 存储与架构裁定：[15-cache-and-architecture.md](./15-cache-and-architecture.md)

### D-76 · 组合结构走变更推送，现价走 quotes 订阅

**决定**：`portfolios` 只推组合结构（持仓、现金、已实现盈亏），没有刷新周期；现价由资产页用
`ctx.invest.quotes` 按持仓标的单独订阅，把标记价合进组合视图。`refreshSec` 从资产偏好与
`portfolios` key 中删除。

**为什么**：标记价随行情变化，不产生写入事件；账户快照重读既慢又会把现价钉在最近一次读的时刻。
行情面已经有推送通道（`quotes`），组合结构只在成交/账户写入时变，两条订阅各自回答自己的问题。

**后果**：资产页同时持有 `portfolios` 与 `quotes` 两条订阅；页面隐藏或面板收起时两条都退订，
恢复时重新订阅。权重、敞口与权益按新标记价在浏览器侧重算，现金与已实现盈亏仍以账本为准。

### D-77 · agent 订阅的唤醒面只投事实，不投投递/工作痕迹

**决定**：agent 订阅（mux 的 `exec-journal`、dataset `session-journal` 等）只把
`WAKEABLE_GROUPS` 里的事件折成注入；`inject` / `agent` / `action` / `venue` /
`checkpoint` / `log` 六组一律不唤醒。`exec-view` 与 dataset `session-view` 在
`session-subscriptions.open` 阶段直接拒绝。分类集中在
`src/host/trading/wake-policy.ts`，并由 `tests/host/trading/wake-policy.spec.ts`
逐个比对 `EXECUTOR_EVENT_GROUPS`：新增一组不表态就红。

**为什么**：2026-12-06 的执行会话 `es_6927109aaa1e`（workspace template）里，agent
在 seq 104 用 actor=agent 订阅了自己的 `exec-journal`（`sub_1`, `fromSeq:103`）；投递写下的
`inject/prepared` 又作为新帧回到订阅，一次投递写 3 条、每条再各投一次，4 分钟里写了
29,073 条注入、87,500 条事件，agent 会话被刷死。只要「订阅上游 = 投递自己写的日志」，
这个结构就会复现；只挡 `inject/*` 不够，`action/*`、`agent/turn`、`venue/*` 同样是
agent 自己的工作痕迹，回灌后仍可能形成「做事 → 看见自己的痕迹 → 再做」的环。

**否决**：按频率静默丢帧（会丢掉成交/对账这些交易事实）；只挡 `inject/*`（同类工作
痕迹还有 action/venue/agent）；把过滤放在页面路径（页面需要完整日志）；允许
`exec-view`（每次 append 都会变，投给 agent 必然自激）。

**后果**：agent 的 journal 订阅不再看到自己的 action/venue/turn 轨迹；需要这些轨迹时
读 `executor.snapshot` / 页面。页面仍走 mux 连接，不受影响。新增事件组、kind 或
dataset 时必须先在 `wake-policy.ts` 表态，并想清楚它是不是「投递自己写下的」。

### D-78 · agent 不订高频行情：盘口 / 逐笔 / 报价一律拒绝

**决定**：`wake-policy.ts` 的 `agentDenyOf` 拒绝 `orderbook` / `ticker` / `trades` /
`markPrice` / `fundingRate` / `liquidations` / `bidsAsks` / `quotes`；`subscribe` 动作的
`kind` 枚举同步过滤，被拒的通道连选项都不出现。行情只留 `bars`（按根推送）。

**为什么**：订阅是「持续叫醒」：每帧一条 inject 加一次 `followup`，等于一帧一轮模型调用。
上游每秒多次，agent 一轮要几十秒到几分钟，频率差两个数量级。2026-12-07 桌面版就崩在一条
订阅了 binance NVDAUSDT 盘口的 agent 会话上：agent 追不上，两万多条消息排在内存里，
host 的 JS heap 到 3.9GB 后 OOM，renderer 随后也崩。投递端再怎么合并，都改变不了
「agent 订了一个它消费不了的东西」这个前提。

**否决**：投递端合并 / 限速（agent 仍会被行情持续叫醒，只是每次看到的是合并后的帧）；
连 `bars` 一起禁（按根推送正是 agent 能消费的粒度，信号脚本也靠它）。

**后果**：agent 只能订 `bars` 与事件/状态面（dataset、alerts、positions 等）；盘口与逐笔
由页面/图表消费。旧日志里已经存在的高频订阅在恢复时会被拒，不会再重开。新增行情 kind
必须先在 `AGENT_DENIED_MARKET_KINDS` 表态——`tests/host/trading/wake-policy.spec.ts` 逐个比对。

### D-79 · 自选 AI 列：定义随文档、值走 SQLite + IndexedDB、计算直调模型

**决定**：自选 AI 列的定义（列名、1–2 个指标、提示词、模式、类型、模型）进
`watchlist.json` 的 `group.aiColumns`；刷新出来的值进每个作用域一份的
`watchlist-ai.sqlite`，前端 IndexedDB 只做首屏缓存；计算由宿主直调
`ctx.llm.stream`，不创建 agent 会话。

**为什么**：定义是用户意图，要跟着分组走——导出/导入、删组、改名、多窗口同步都复用
现有文档帧；值是可重算的快照，写进文档会让每次刷新都撞 CAS 与 revision，也越过
「自选文档只存用户意图、不存行情」的边界。按标的建一次性 agent 会话会让一次刷新
产生几十个会话（会话列表、工具面收敛、成本与超时都不可控）；表格单元格需要的是一次
受控的模型调用。

**否决**：定义也进数据库（导出丢 AI 列，客户端还要多一次请求才能画出列）；
值写进 `watchlist.json`（revision 抖动、导入导出变成数据文件搬运）；每个指标起一个
`ctx.agents.create` 会话（会话列表污染、工具面无法收敛、成本与超时上限都随标的数放大）。

**后果**：AI 值有了自己的存储与清理路径——删分组/删列后按当前文档懒清理，DB 坏掉
直接重建（值可重算）；`definition_hash` 区分「值来自旧定义」，导入同名 id 的列不会
把旧值当成新值；IndexedDB 缺席或配额满只影响首屏速度。新增列/值 kind 时必须同步
`ai_values` 的列、动作面与前端归一化三处，缺一处就会「界面上有、动作里没有」。
