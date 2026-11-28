# 06 · dataset / 场景 / 配置 / 凭据

适用：榜单、资金流、任意 JSON 数据面；给行情页/首页卡片供数（场景自荐）；
要用户填 API Key；要出配置卡片。

先读 [`../02-provide-data/datasets.md`](../02-provide-data/datasets.md) 与 [`../05-config-credentials.md`](../05-config-credentials.md)。

核实于 2026-11-27；行号以当日 main 为准。

---

## 1 · dataset

- [ ] **P0** `id` 匹配 `<plugin>:<local>`（两段都小写）；同 id 不重复注册
      （`host/invest/datasets/registry.ts:138-140,166-171`）。
- [ ] **P0** `read(ctx)` 返回**一份完整载荷**（JSON 可序列化）；`asOf` 由核心盖，不用自己塞
      （`shared/invest/dataset.ts:174-175`）。
- [ ] **P0** 形状自己验：核心**不**跑你把 `versions[n].schema` 声明的 zod，
      读路径只查 JSON 可序列化 + 字节上限（`host/invest/datasets/read.ts:378-381`）。
- [ ] **P0** 被限流给 `rate-limited`，不是 `upstream-error`（`shared/invest/dataset.ts:118`）。
- [ ] **P0** 与 venue **分开注册**（独立的 `ctx.effect`），一块坏了另一块还在。
- [ ] **P0** 用 `provideDatasets` 时整批可撤：它先全校验再提交，整批撤按身份检查
      （`packages/dsh-invest/src/host/invest/datasets/registry.ts:160-187`）。
- [ ] **P0** `control: true` 必须实现 `subscribe`，否则订阅当场 `not-covered`
      （`host/invest/datasets/hub.ts:499-503`）；`control` 写 `false` 会被拒注册
      （`packages/dsh-invest/src/host/invest/datasets/registry.ts:144-147`）。
- [ ] **P1** 载荷 ≤ 512 KB（`maxBytes` 可调，`shared/invest/dataset.ts:23`）；参数规范化后
      ≤ 2 KB、≤ 8 层、**根必须是普通对象**（`packages/dsh-invest/src/shared/invest/dataset.ts:20`,26,202`）。
- [ ] **P1** 轮询地板 5000 ms（`control: true` 才是 0）；`minIntervalOf` 只在建 source 时
      生效（`packages/dsh-invest/src/host/invest/datasets/registry.ts:70-80`、`hub.ts:775-779`）。
- [ ] **P1** 实现了 `subscribe` 就用 `ctx.minIntervalMs`（已取过地板），并响应 `ctx.signal`
      （`packages/dsh-invest/src/shared/invest/dataset.ts:61-69`）。
- [ ] **P1** 声明了 `versions` 就必须：含 `current`、每个非 `current` 版本有 `project`
      （`host/invest/datasets/schema.ts:93-115`）。
- [ ] **P1** 别抢 `dsh-invest:*`：核心占了 `detail-news/-announcements/-profile` 与
      `session-view/-journal` 五个 id（`shared/detail.ts:24-28`、`shared/invest/session.ts:2-3`）。
- [ ] **P1** 带上 `plugin`：`/provider-status` 按它把 dataset 归到包
      （`host/invest/provider-status.ts:72-74`）。
- [ ] **P1** 页面只走 `data.subscribe`（没有 `read`）；探测用 `features.includes('datasets')`
      （`client/data-api.ts:39-62`、`client/invest/service.ts:124`）。
- [ ] **P1** 帧上的 `stale` 要说真话：旧数据不许显示成新数据（`packages/dsh-invest/src/shared/invest/dataset.ts:176-177`）。

**回归**：一条「同 id 二次注册抛错」+ 一条「批内重复 id 抛错」；一条「超限载荷失败而不是
截断」；一条「429 → `rate-limited`」；一条「`control: false` 被拒注册」。
镜像位置：`tests/host/invest/datasets/{registry,read,contract}.spec.ts`。

## 2 · 场景自荐（给行情页 / 首页卡片供数）

- [ ] **P0** 只在**别人已经声明**的场景上自荐：`sceneVersion` 必须等于该场景的 `version`，
      否则你的绑定不进候选（`host/invest/scenes/registry.ts:118-120`）。
- [ ] **P0** `source` 必须是**你自己的** dataset id，且那个 dataset 真的注册了
      （`shared/invest/scene.ts:76-104`）。
- [ ] **P0** 载荷必须过场景的 `validate`（返回 `true`）；失败记 `malformed`，等于一次失败
      （`host/invest/scenes/runtime.ts:237-245,257-259`）。
- [ ] **P0** `available()` 只查配置不发请求（`scene.ts:85-92`）；`supports({params})` 管参数
      覆盖（如只认 A 股 6 位指数，`scene.ts:93-104`）。
- [ ] **P0** 「不归我」用中性码：`not-covered` / `bad-args` / `unavailable` 记一次尝试但不进
      打分、不熔断（`scene.ts:106-116`）。别用 `upstream-error` 烧掉一个只是不覆盖的候选。
- [ ] **P1** `available`/`supports` 别抛：抛了按 false 处理并只 warn 一次；挂住超时 2s 也按
      不可用（`host/invest/scenes/runtime.ts:129-145,147-204`）。
- [ ] **P1** 旧核心探测：`typeof ctx.invest.provideSceneBinding === 'function'`，
      没有就只少一个候选（`integrations/dsh-invest-provider-sina/src/index.ts:38-45`）。
- [ ] **P1** 也看 `features.includes('scenes')`（host 的 features 表，
      `host/invest/runtime.ts:422-435`）。

**回归**：一条「scene 版本不匹配 → 候选为空 → `not-covered`」；一条「所有候选
`available()` 都 false → `unconfigured`」；一条「首选失败且预算够 → 换第二个候选并带
`degraded`」（`packages/dsh-invest/src/host/invest/scenes/runtime.ts:426-452`）。镜像位置：`tests/host/scenes/*.spec.ts`、
`tests/host/invest/datasets/hub-scene.spec.ts`。

## 3 · 配置

### 3.1 DSH 插件配置（`src/config.ts`）

- [ ] **P0** 每个字段 `.volatile().loose()`（在线改不重挂、过期值降级为默认）。
- [ ] **P0** 读 volatile 字段要 `get()`（直接读会得到 `{}`，`loose()` 又把它降级成默认）。
- [ ] **P1** 密钥用 `Schema.string().role('secret')`。

### 3.2 providerConfig（投资设置页的卡片）

- [ ] **P0** `kind` 只有 `text/secret/boolean/number/select` 五种。
- [ ] **P0** secret 字段不进 `values`（投影会自动移除，不用你自己脱敏，也别指望界面能看到值）。
- [ ] **P0** `read()`/`write()` 是**你自己的**存储；别去读别人。
- [ ] **P1** 注册包在 try/catch 里：没有配置注册表的宿主上 `provideProviderConfig` **会抛**。
- [ ] **P1** 没有「只读卡片」这条路：投影的 `writable` 恒为 `true`，不想被写就在 `write` 里抛错。

**回归**：一条「write 之后 read 回来是新值」；一条「secret 不出现在投影的 values 里」。

## 4 · 凭据

- [ ] **P0** 选对路：自己管账户/连接 → `credentialStore`；只读写官方引用 → `ctx.invest.credentials`。
  **别依赖 `q.credentials`**：默认装配不填（`@deprecated`），要 Key 自己 `credentials.resolve`（[`../05-config-credentials.md`](../05-config-credentials.md) §3.5）。
- [ ] **P0** 三层读取顺序（工作区 `.env` > 启动环境 > 全局凭据域）写成**一个** `resolveKey(q)`
  纯函数，不要散在三个切面里；facet 里没有 `workspaceRoot`，要根就自己从调用方拿。
- [ ] **P0** 写永远落全局凭据域；工作区 `.env` 只读。
- [ ] **P0** 值不进 manifest / 日志 / 错误消息 / 界面 / 测试夹具。
- [ ] **P1** 错误消息里回显上游报错体之前先抹掉可能包含的 Key。
- [ ] **P1** 测试夹具用 `test-key-not-real`。

**回归**：一条「引用解得到就用它、解不到落 `env`」；一条「全都没有时给出可读失败说明」；
一条「日志里不出现 Key」（拿注入了 `warn` 端口的假 logger 收一遍）。

## 5 · 症状速查

| 症状 | 先查 |
|---|---|
| 榜单卡片不刷新 | `/health.datasets` 的 `topics` / `pollers` / `floorHolds`；`minIntervalMs` 被抬到 5000 |
| `provideDatasets` 抛 | id 形状 / 同 id 已注册 / 批内重复 / `control` 写成 `false` / 版本声明不自洽（`packages/dsh-invest/src/host/invest/datasets/registry.ts:134-153`） |
| 页面没数据但 HTTP 能读 | 页面只走 WS 订阅；`features.includes('datasets')` |
| 卡片显示「未配置」 | 场景所有候选的 `available()` 都 false（`packages/dsh-invest/src/host/invest/scenes/runtime.ts:345-375`） |
| 卡片一直 `not-covered` | 场景没有候选：绑定版本不匹配 / 被 `accept` 过滤 / `source` 没注册 |
| 有第二个源但从不换 | 场景只有一个候选；或部署是 `sceneSelection: declared` |
| 新装的 dataset 不在页面上 | `ready` 只在握手时发一次（`host/mux/server.ts:779-790`），刷新页面 |
| 配置卡片不出来 | 没注册表时 `provideProviderConfig` 抛错（要 try/catch） |
| 填了 Key 还是 401 | 三层来源的优先级与 `workspaceRoot` 有没有传对（[`../05-config-credentials.md`](../05-config-credentials.md) §3.2） |
| 保存后值没了 | 空字符串 = 保留原值；清空要用 `remove` |
