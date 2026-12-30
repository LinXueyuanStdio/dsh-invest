# Dataset 全链路接入规范

新增或改动接口前，先填一行接入记录。相同上游配额下的其他接口也要列出，避免各自限速后合计超额。
交付时逐项完成 [强制验收清单](../10-checklists/06-dataset-and-config.md) §1–2。

| 上游与配额范围 | dataset / 规范化参数 | scene / 版本 / 模式 | 消费方 | 更新周期 / 可接受旧值 | 责任与验证位置 |
|---|---|---|---|---|---|
| 示例，同一主机的榜单和搜索共享额度 | `acme:hot-list` / `{market, limit}` | `acme:hot-stocks` / 1 / 轮询 | 首页热榜 | 60s / 显示上次时间 | provider 限流测试、宿主恢复测试、首页截图 |

## 1 · 谁负责什么

| 环节 | 核心自动提供 | Provider 负责 | 应用 host / 前端负责 |
|---|---|---|---|
| 上游与出站 | `EgressPort`、读超时、取消信号 | 准入、鉴权、配额、排队、重试边界、协议解析 | 合并页面需求，隐藏或卸载时退订 |
| [Dataset](datasets.md) | 注册校验、参数规范化、单飞、读缓存、失败回退 | 语义参数、单位与时区、载荷校验、错误码、刷新和版本声明 | 传稳定参数，区分空数据与失败 |
| [Scene](scenes.md) | 匹配候选、轮询仲裁、熔断、限预算回退、mux 复用 | 注册绑定，声明支持版本、可用性、覆盖范围和必要的适配 | 应用声明或复用槽位，定义校验、候选限制、顺序、预算及推送模式 |
| 宿主快照 | Hub 把合格帧写入 SQLite，冷订阅回放 | 核算载荷大小、数据敏感性、更新频率和投递语义 | 场景形状变化时更新版本，保留回放时间和旧值标记 |
| 浏览器与界面 | 内存最近帧、IndexedDB、`data.ready` 和 `data.scene` | 供数方不另建缓存或选源器 | 消费组件负责快照首屏、实时覆盖、断线恢复、空态和重试。首页默认容器代办订阅 |

同一个包兼任多个角色时，逐列落实。只供已有场景时复用现有声明和页面，仍要验证新源真的被选中。
仅供诊断、确无页面消费者的 dataset，要说明调用方和范围，不为验收虚构页面。
控制订阅和逐帧事件的例外见下文。

## 2 · 先管住出站总量

宿主的 HTTP 生产路径经过 `createFetchJson`。同进程的主机闸门按 host（含端口）共享，
缺省令牌桶允许突发 10 次、每秒补 5 次，最多 24 个排队，等候上限 2 秒。
工作区另有 6 个拨号并发名额。轮询读取的取消信号会传给宿主 HTTP 端口，工作区并发队列也限制
24 个等待、最多 2 秒。收到 429 或 5xx 响应头即退避，参考 Retry-After，默认冷却上限 10 分钟。
重拨也消耗额度。它无法识别跨主机配额、套餐、账户或 HTTP 200 内的业务限流。

复测要分开统计 **provider 调用端口次数** 和 **底层实际拨号次数**。第一层给 `ctx.port` 替身，
第二层在真实闸门之后替换网络传输。用未设闸的替身测得再次调用端口，不能推断生产环境已拨号。
反过来，主机闸门阻止拨号也不能证明 provider 的特定配额、等待取消和业务码处理正确。

1. 查上游规则，记录发布频率、按主机 / 账户 / 接口组计算的额度、请求权重、突发和并发限制。
   没有公布数值时写明依据，设置保守、可调整的上限。配额键不得暴露凭据。
2. 在 provider 的共享出站入口按实际额度域统筹所有调用者，包括不同 dataset、参数、分页、
   重试和共用配额的 venue 切面。已有调度器就复用。每次真正发请求前获取额度，再走 `ctx.port`。
   多进程共用额度时要说明协调方式或分配的子额度。
3. 按上游选择令牌桶、滑动窗口或最小间隔，并限制并发、队长和等待时间。排队占用读预算。
   等待可取消，出队前再查 `ctx.signal`，结束后释放并发名额。`fetchJson` 支持 `timeoutMs`，
   不假定它支持传入 `signal`。取消后停止后续分页和重试。
4. 拒绝入队、配额等待超时、429 和上游明确的频控响应返回 `rate-limited`。按可获得的
   Retry-After 或有上限的退避进入共享冷却，期间不发请求，到期受控恢复。按协议区分鉴权失败、
   限流和上游故障。不要假设核心会透传自定义错误的 `retryAfterMs`。
5. `cacheTtlMs` 决定读缓存新鲜期，`minIntervalMs` 约束单个订阅的节奏。参数和场景不同仍可能
   同时出站。用假时钟和计数端口验证合计请求量。仓库内可参考
   `integrations/dsh-invest-provider-eastmoney/src/host/pacing.ts` 和同包 `tests/pacing.spec.ts`，
   额度数值按各自上游确定。

## 3 · 从注册到选源

- Provider 独立注册 dataset 与绑定，卸载时分别撤销。应用先查现有语义，能复用就复用。
  新建场景须定义 `validate`、版本和消费页面。绑定可早于声明到达，按实现支持的版本自荐。
- 轮询场景由宿主按版本和 `accept` 匹配，`available({ workspace })` 查本地配置，`supports({ params, workspace })` 判参数，必要时用纯函数
  `adapt` 转成场景载荷。自动模式下检查 `order`、指定源、排除源及失败预算。
  首源有可用的 last-good 时可能先返回 `stale`，测试换源要另造没有旧值的失败。
- 原生推送用 `push: true` 和唯一的 `accept` 来源。该绑定不带 `available`、`supports` 或 `adapt`，
  dataset 实现 `subscribe`，每帧符合场景契约。逐条不可合并的事件用 `delivery: 'journal'`。
  不对推送套轮询选源、定时刷新或单帧续读假设。
- 业务组件只用 `data.scene`。`source` 表示实际供数的 dataset，不参与前端身份。
  仅首页布局、榜单目录控制数据直订（画布插件不在本次迁移范围）。动态首页卡片还需[注册元数据和组件](../03-provide-ui/home.md)。

## 4 · 分清三处缓存

| 位置 | 身份与范围 | 恢复与失效 |
|---|---|---|
| 宿主 DatasetReader | 工作区 + dataset id + 规范化参数。同键并发共享读取 | 正缓存过期再读，短时负缓存抑制失败重试，有 last-good 时保留旧 `asOf` 并标 `stale`。进程重启后内存消失 |
| 宿主 DatasetHub | 工作区 + `via` + dataset 或 scene id + 规范化参数。`$DSH_HOME/invest/cache/datasets.sqlite` | 非 control、非 journal 帧异步批写。内存无最近帧时，冷订阅可先收到同版本的旧帧，再等上游。诊断 GET 不经过 Hub |
| 浏览器 DatasetStore | `via` + id + 规范化参数。业务使用 scene id。IndexedDB 库 `dsh-invest:datasets` | `peek` 优先返回有效内存帧（默认 30s），再读已加载的持久化镜像。两端盘上回放均标 `stale`，保留原 `asOf` |

- Reader 单条 6 MiB、合计 8 MiB。两端快照与 mux 的 dataset 下行单条上限为 6 MiB + 16 KiB（包含元数据），快照最长 7 天。SQLite 最多 256 条、24 MiB，IndexedDB 最多
  512 条、32 MiB。按实际序列化记录留余量。提高 `maxBytes` 不会扩大快照容量。超限、损坏或
  存储不可用时仍须能靠新帧工作。缓存保留期不代表业务数据仍然新鲜。
- SQLite 按订阅对象核对版本，scene 用声明版本，dataset 用 `current`。浏览器在新旧帧均带版本且
  不同时移除旧记录。新帧到达前，页面须防御旧形状，不能假定 `peek` 已核对最新契约。
  不把敏感参数、密钥或不可持久化的私有数据放入共享快照，不能假定浏览器键含工作区或账号。
- [页面取数](../03-provide-ui/data-in-ui.md)先 `data.scene.peek(id, params)`，同时订阅。
  首次未命中可在 `data.ready?.()` 完成后重查。只为仍活跃的同一身份补首帧，禁止晚到旧值覆盖新帧。
  参考[首页 tab 样例](../../templates/provider/src/client/home-tab.tsx)。`cached` 是页面标记，`stale` 表示旧数据，`degraded` 表示发生换源，三者分开处理。

## 5 · 验证时隔离变量

先用替身上游验证额度、错误与选源，再用真实页面确认来源和数据。分别用空浏览器缓存验证宿主重启、
用没有宿主新帧的浏览器验证 IndexedDB 回放。使用隔离的测试目录或临时 profile，勿删除用户缓存。
仓库内可定位 `packages/dsh-invest/tests/` 下的 `host/invest/datasets/hub-snapshot.spec.ts`、
`host/scenes/runtime.spec.ts`、`client/dataset-store.spec.ts` 和 `build/application-dataset-ids.spec.ts`。
这些是核心行为的参考，接入证据还要覆盖本次的 id、参数和页面。
