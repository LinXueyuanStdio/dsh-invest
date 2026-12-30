# 06 · Dataset 与 scene 强制验收 / 配置 / 凭据

涉及 dataset、scene 或其消费页面，先读[全链路规范](../02-provide-data/dataset-chain.md)并填写接入记录。
§1–2 是强制清单。仅改配置或凭据，读[配置说明](../05-config-credentials.md)及对应的 §3–4。

**每个受影响的接口都要覆盖 D1–D9**。交付或评审时按下表报告，可合并共享同一证据的行。
每一项标「通过 / 未通过 / 未验证 / 不适用」。通过附测试名、实际观测值或页面证据。
不适用须写明原因和替代路径。核心自动提供的行为仍需验证。缺上游凭据、宿主或浏览器时写「未验证」
和具体缺口，不能算通过。适用的 P0 未通过或未验证，不得宣称接入完成。

| dataset → scene / 参数 | 编号 | 责任方与实现位置 | 结果 | 证据或原因 |
|---|---|---|---|---|
| 示例 `acme:hot-list` → `acme:hot-stocks` / cn | D2 | provider 共享出站入口 | 未验证 | 待用假时钟统计两个参数并发时的实际出站数 |

## 1 · 上游、dataset 与宿主缓存

- [ ] **P0 D1 上游（provider）** 核实准入、许可、凭据、发布频率、额度范围和数值依据。
  记录参数别名、单位、日期时区、空数据语义、分页与最大响应。夹具覆盖正常、合法空、畸形三种返回。
- [ ] **P0 D2 主动限流（provider）** 用假时钟和替身 `EgressPort` 并发请求不同参数和共享额度的接口。
  断言窗口发包数、最大并发和队列上限。取消后不再出队发包，等待超限和 429 分类为 `rate-limited`，
  冷却期新增出站数为零，到期能恢复。覆盖分页、重试等额外请求。分别记录裸端口和装配宿主出站闸门后的实际拨号数。
  加测并发晚到成功不解除冷却、排队后收到 429 不再拨号、Retry-After 到期恢复。只验证 429 分类不足以通过。
- [ ] **P0 D3 数据契约（provider + 核心）** 按 [dataset 契约](../02-provide-data/datasets.md)
  核对小写 `<plugin>:<local>`、`plugin` 归属、参数、`read` 完整 JSON、错误码与 `asOf`。
  用真实形状夹具证明非法参数不出站，畸形和超限载荷不被当成空榜或截断。校验版本声明、投影及卸载。
  单独注册与撤销，批量时验证重复 id 不留半批，避免占用核心命名空间。对声明多版本的接口核对
  `versions` 含 `current`、旧版有 `project`，不依赖当前版 schema 自动验证。
- [ ] **P0 D4 宿主缓存（核心 + provider 声明）** 记录 `cacheTtlMs`、`minIntervalMs` 与载荷大小。
  同键并发、键序不同只读一次，参数或工作区变化不串值。验证过期重取、失败负缓存和
  last-good 保留原 `asOf` 并标 `stale`。让 Hub 完成一次真实订阅及批写，再重建宿主、隔离浏览器缓存、
  阻断上游，验证 `datasets.sqlite` 同版本旧帧先到，恢复后被新帧替换。变更版本后不回放旧版，
  缺库或损坏时能取新帧。仅测 `GET /datasets/:id` 无法证明落盘。
  让另一个场景或诊断读取先发起相同请求。复用在飞结果、正缓存、失败回退时仍要按当前场景校验，
  拒绝时不破坏其他消费者的有效缓存。

## 2 · 场景、前端与端到端

- [ ] **P0 D5 场景（应用 host + provider）** 按[场景规范](../02-provide-data/scenes.md)核对
  声明、`sceneVersion`、`source` 对应的已注册 dataset、`accept`、`order` 和 `validate`。
  测两种加载顺序、版本不符、未配置、参数不覆盖、适配后载荷错误。
  单独把缺少容器的对象和合法空表传入实际 `adapt` 与 `validate`，防止缺失列表被映射为空榜。
  凭据预检晚于首帧或退订时不得补发过时错误。`available` / `supports` 不访问上游。
  没有候选或已配置候选都不覆盖参数时验证 `not-covered`，全部缺配置时验证 `unconfigured`。指定源也要区分两者。
  对依赖凭据的候选，用相同参数交替访问有密钥和无密钥的工作区，核对可用性、诊断与实际读取一致。
  必需凭据缺失时须零出站。用替身分别测工作区配置、环境回退及鉴权失败，不在报告中写入真实密钥。
  单列需要真实账户的权限、额度和历史深度。可匿名、可选密钥、公开访问限制和静态资源分开记录。
- [ ] **P0 D6 选源（核心 + 绑定）** 用 `GET /dsh-invest/scenes` 查候选，再看实际帧的 `source`。
  多源自动模式下，首选无旧值且失败、预算充足时第二源成功并带 `degraded`。另测预算不足、
  指定源失败不偷换、排除某源后改选仍可用的源、解除设置恢复。单源验证命中与失败态。无旧值且预算充足时强刷失败，
  断言同一次场景读取只调用一次 `provider.read`，保留首次错误且只记一条失败样本。覆盖唯一绑定、
  配置或参数过滤、用户排除后只剩一个源。用户排除全部时仍可按默认策略换源，不能重试首源。
  两次独立请求间的冷却另按 D2 验证。
  `declared` 模式验证只取首个可用候选。推送场景改验唯一来源、逐帧校验和退订停止。
- [ ] **P0 D7 前端缓存（核心 + 消费组件）** 验证 `data.scene.peek` 内存命中，再等写回后重建 store，
  暂不放行宿主帧，等 `data.ready` 后能从 IndexedDB 取回旧值。核对原 `asOf`、`stale`、来源与新帧覆盖。
  模拟慢加载、切参数、换源、旧形状与禁用 IndexedDB，确保不串值、不倒退、仍能订阅。
- [ ] **P0 D8 界面（应用前端）** 单源和多源业务都走 `data.scene`，动态首页卡片验证 `resolved` 及两半注册。
  探测 `features.includes('datasets')` 和 `data.scene`，缺席时可恢复。覆盖 loading、ready、empty、unconfigured、error、旧值提示和重试。无首帧超时可重试，
  有旧值断线保留并标旧，恢复自动更新。切页退订，无重复订阅、直读 dataset 或自行选源。
- [ ] **P0 D9 联调（接入者）** 跑涉及包的定向测试、构建及类型检查。真实页面冷开和热开，
  核对场景、参数、实际来源、业务字段和数据时间，记录脱敏截图或观测结果。重启、断网、
  并发和换源可引用 D2、D4、D6–D8 的隔离测试证据。目录可见、HTTP 200 或页面有数字均不足以证明选中了新源。

**特殊路径**：控制数据仅首页布局与榜单目录直订，`control: true` 要实现 `subscribe`，
`control: false` 会被拒注册。控制和 journal 不写宿主快照。原生推送不走 Reader 轮询，
journal 验证事件顺序、溢出重置和恢复，不拿最后一帧当完整历史。
仅诊断接口写明实际调用方和无订阅原因，保留上游、读取和错误行为的验证。

## 3 · 配置

### 3.1 DSH 插件配置（`src/config.ts`）

- [ ] **P0** 每个字段 `.volatile().loose()`（在线改不重挂、过期值降级为默认）。
- [ ] **P0** 读 volatile 字段要 `get()`（直接读会得到 `{}`，`loose()` 又把它降级成默认）。
- [ ] **P1** 密钥用 `Schema.string().role('secret')`。

### 3.2 providerConfig（投资设置页的卡片）

- [ ] **P0** `kind` 只有 `text/secret/boolean/number/select` 五种。
- [ ] **P0** secret 字段不进 `values`（投影会自动移除，不用你自己脱敏，也别指望界面能看到
  值）。
- [ ] **P0** `read()`/`write()` 是**你自己的**存储；别去读别人。
- [ ] **P1** 注册包在 try/catch 里：没有配置注册表的宿主上 `provideProviderConfig` **会抛**。
- [ ] **P1** 没有「只读卡片」这条路：投影的 `writable` 恒为 `true`，不想被写就在 `write` 里
  抛错。

**回归**：一条「write 之后 read 回来是新值」；一条「secret 不出现在投影的 values 里」。

## 4 · 凭据

- [ ] **P0** 选对路：自己管账户/连接 → `credentialStore`；只读写官方引用 →
  `ctx.invest.credentials`。**别依赖 `q.credentials`**：默认装配不填（`@deprecated`），
  要 Key 自己 `credentials.resolve`（`<skill_dir>/references/05-config-credentials.md` §3.5）。
- [ ] **P0** 三层读取顺序（工作区 `.env` > 启动环境 > 全局凭据域）写成**一个**
  `resolveKey(q)` 纯函数，不要散在三个切面里；facet 里没有 `workspaceRoot`，要根就自己从
  调用方拿。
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
| `provideDatasets` 抛 | id 形状 / 同 id 已注册 / 批内重复 / `control` 写成 `false` / 版本声明不自洽 |
| 页面没数据但 HTTP 能读 | 检查场景声明、绑定、版本和 `data.scene` 订阅 |
| 卡片显示「未配置」 | 本工作区是否缺凭据、是否指定了未配置的源。参数不覆盖另查 `not-covered` |
| 卡片一直 `not-covered` | 场景没有候选：检查绑定、版本、`accept` 和候选 dataset 注册 |
| 有第二个源但从不换 | 检查 pin、exclude、预算、首源 stale 回退与 `sceneSelection` |
| 新装的 dataset 不在页面上 | `ready` 只在握手时发一次，刷新页面 |
| 配置卡片不出来 | 没注册表时 `provideProviderConfig` 抛错（要 try/catch） |
| 填了 Key 还是 401 | 三层来源的优先级与 `workspaceRoot` 有没有传对（`<skill_dir>/references/05-config-credentials.md` §3.2） |
| 保存后值没了 | 空字符串 = 保留原值；清空要用 `remove` |
