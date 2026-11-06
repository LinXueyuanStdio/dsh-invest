# dsh-invest MVP 实现盘点与完整架构差距

> **对照设计**：[`docs/mvp/index.html`](./index.html)（下称“设计”，引用按 `§` 章节）。
> **代码基线**：`bc9bd24`（`feat(channel): route actions by agent session`）。
> **对照范围**：`packages/dsh-invest`（核心，双半）+ `packages/dsh-invest-pine`（Pine 引擎子插件）。
> **不在本文范围**：第二版（账户连接 + 全双工交易）见
> [`docs/mvp2/index.html`](../mvp2/index.html)。旧的 `phase2-full-duplex.md` 已删除：
> 它的 P0（session/workspace 绑定）已经落地，且它没有把「交易账户」作为一等对象。
> 本文只对照 `index.html` 的完整架构，不把第二版规划算成第一版的验收缺口。
> **证据口径**：本文的“已实现”指代码路径确实可达（从 `apply` 或页面挂载进入），并且有
> 对应测试；“部分”指主链路可用但设计承诺的字段/分支缺失；“未开始”指仓库里没有
> 该子系统的代码路径。**不把设计里明确标注“后续阶段”的东西算成 MVP 验收失败**，
> 但会如实列进“完整架构缺口”。

---

## 0. 一句话结论

**MVP 是一个“图表 + 回测”的垂直切片，而不是完整架构的缩小版。**

- **四个 MVP 场景全部落地**：打开就画（§13）、agent 加均线（§14）、人画线 agent 读（§15）、
  关掉浏览器跑回测（§16）。动作面、`chart.json` 的 CAS 落盘、Vela 画布、Pine 引擎、
  宿主行情缓存、回测、session/workspace 绑定、WebSocket 第二跳都有实现与测试。
- **完整架构的六条主脊完成了三条**：双执行侧/动作契约、图表文档/画布、脚本引擎与回测；
  第四条“宿主数据引擎”只做了**无状态 REST 缓存**；第五条“控制面（HTTP `/v1` + CLI +
  鉴权）”和第六条“策略/提示词/交易”**完全未开始**。
- **第一版范围内仍有硬缺口**：`list_actions`/`ready` 没有 `revision`；文档变更不广播；
  回测报告没有 UI、不去重；引擎 `markers`/`inputs` 没接通；`studies` 只有“加”会回写，
  人删/隐藏不同步；`view` 不落盘、文档写入没有 250ms 合批；“一工作区一个执行体”
  按 session 近似而不是按 workspace 强制。
- 设计里 **§17–§22（连接管理、RPC 第一跳、HTTP `/v1`、CLI、行情落盘、提示词路由）
  与 §12.1 观测面板、交易/订单/凭据，都是完整架构的一部分，当前没有代码路径**。
  其中多数是设计自己标注的“后续阶段”，不是本版遗漏。

---

## 1. 判定口径

| 符号 | 含义 |
|---|---|
| ✅ | 在当前 MVP 验收范围内已实现，主路径可达 |
| 🟡 | 主路径已实现，但设计承诺的字段、分支或子能力缺失 |
| ⬜ | 完整架构里有，当前仓库没有该子系统的代码路径 |
| ➖ | 文档/决策/参数类条目，不是可直接实现的代码项 |

“设计后置”不是本文替代码开脱：设计在 §8.4 的页面表、§17 开头、§20、§21、§25 中
明确写了哪些属于后续阶段。本文在“完整架构缺口”里保留它们，是为了回答
“对照完整架构还缺什么”，而不是说“MVP 应该现在就有”。

---

## 2. 覆盖矩阵（按设计章节）

| 设计 | 主题 | 状态 | 一句话 |
|---|---|---|---|
| §02 | 愿景与边界 | ✅ | 未替人做交易判断、未持凭据、UI 不算交易逻辑；三条边界未被破坏 |
| §03 | 概念与术语 | 🟡 | 动作/执行侧/文档/revision/path/引擎已落地；“代际 generation”只存在于设计 |
| §04 | 一个插件，两个执行侧 | ✅ | 同一个 `invest_action` 按 `side` 路由，浏览器是第二执行体 |
| §05 | 三条数据路径 | 🟡 | 直连、宿主缓存、工作区文件三条都通；宿主侧只有 REST 缓存，无落盘/统一源 |
| §06 | 四个注册表 | 🟡 | `investEngines` 两侧、`investActions` 两侧已提供（宿主侧由 `dsh-invest-watchlist` 首个消费）；`investSources`/`investStrategies` 不存在 |
| §07 | 生命周期：装载、接管、卸载 | 🟡 | 框架级 `effect`/disposer 已用；无策略代际、无策略窗口、无审计 |
| §08 | 动作契约 | 🟡 | 唯一工具、`side`、`autoOpen`、失败码、超时已实现；缺 `client.revision`、`hint`、结构化 `stale-revision` |
| §09 | 图表文档 `chart.json` | 🟡 | 原子写/CAS/备份/默认文档已实现；`view` 不落盘、无 250ms 合批 |
| §10 | 脚本与引擎 | 🟡 | Pine 两适配器与投影已实现；`markers`/`inputs` 没接通 |
| §11 | 页面、路径与 ready | 🟡 | `chart` 页面与 ready 协议已实现；只有 `chart` 一个路径；ready 不带 revision |
| §12 | 画布与观测面 | 🟡 | 画布与状态行已实现；§12.1 观测面板/总闸未实现 |
| §13 | 场景一：打开就看见 | ✅ | 冷启动、默认文档、重试、来源徽标、asOf 都有 |
| §14 | 场景二：agent 加均线 | ✅ | `chart.apply_script` 全链路（工具→WS→动作→文档→画布） |
| §15 | 场景三：人画线 agent 读 | ✅ | 1s 防抖 + 整块替换 + CAS；坐标归一化未做 |
| §16 | 场景四：关浏览器跑回测 | 🟡 | 回测与报告落盘已实现；无分块、无广播、无报告 UI/去重 |
| §17 | 连接管理 | ⬜ | 无 source actor、无 WS/心跳、无订阅恢复、无序号缺口、无背压 |
| §18 | RPC 与反向通道 | 🟡 | 宿主→浏览器第二跳已实现；宿主→上游第一跳、在途上限未实现 |
| §19 | HTTP API 面 | 🟡 | `/health`、`/stages`、`/chart`、`/data/*`、`/ws`；`/v1/*`、鉴权、OpenAPI 未实现 |
| §20 | CLI：独立交付物 | ⬜ | 没有独立包、没有命令面、没有契约测试 |
| §21 | 落盘与文件缓存 | 🟡 | `chart.json` + 回测文件；无 catalog/分片/journal/异步批写 |
| §22 | 提示词路由：意图与准入 | ⬜ | 无 EventBus、准入门、`followup/steer/inject`、`prompt.ack` |
| §23 | 失败模式与防护 | 🟡 | 客户端/文档/回测分支已覆盖；连接/订单/注入类不存在 |
| §24 | 参数与上线清单 | 🟡 | 20s/10×1s/1s/tail 3/500 已实现；心跳、250ms 合批、在途 64、批量写等未实现 |
| §25 | 待定决策 | ➖ | 默认值多数仍成立；D-04 因新增截图动作出现偏离 |
| §6.6 | 模块：包与依赖 | 🟡 | 只有核心 + Pine；无 backtest/source/strategy/cli 包；无子路径类型导出 |

---

## 3. 当前 MVP 已实现的部分

### 3.0 四个 MVP 场景的落地

| 场景 | 关键实现 | 主要测试 |
|---|---|---|
| §13 打开就看见 | 先画框架；文档读失败降级默认文档；0 bar → `unavailable` + 重试；直连/宿主缓存徽标 + asOf；窄屏/主题 | `tests/client/scenarios/first-paint.spec.tsx`、`tests/client/chart/page.spec.tsx`、`tests/client/chart/mount.spec.tsx` |
| §14 agent 加均线 | `chart.apply_script`：先编译 → 投影 → 带 revision 提交 → `addStudy`；失败不写文档；刷新恢复 | `tests/client/scenarios/apply-ema.spec.ts`、`tests/client/chart/actions.spec.ts` |
| §15 人画线 agent 读 | Vela drawings 变化 → 1s 防抖 → 整块替换 → CAS 提交；卸载前 `flush()`；`chart.get_state` 可读 | `tests/client/chart/drawings.spec.ts`、`tests/client/scenarios/first-paint.spec.tsx` |
| §16 关浏览器跑回测 | `backtest.run`（host）只读工作区文件；确定性 `result.json`；报告追加进 `chart.json.reports[]` | `tests/host/backtest/backtest.spec.ts`、`tests/host/actions/routing.spec.ts` |

**诚实边界**：真实交易所网络、真实 Vela 鼠标手势、真实浏览器 WebGL 仍属于手工验收项；
`acceptance.md` 已记录这些边界，本文第 4 节记录代码契约层面的缺口。

### 3.1 双执行侧与动作面（§04、§06、§08）

| 能力 | 现状与证据 |
|---|---|
| 唯一工具 `invest_action(name, args)` | `src/host/actions/tool.ts` 注册唯一工具；工具描述写死“先 `list_actions`” |
| 动作形状 | `src/shared/actions.ts` 定义 `side`/`title`/`args`/`autoOpen`/`idempotency`/`timeoutMs`/`run` |
| 两侧注册表 | 客户端 `ctx.investActions` / `ctx.investEngines` 由 `src/client/shell.ts` 提供；宿主 `ctx.investActions` / `ctx.investEngines` 由 `src/index.ts` 提供 |
| side 路由 | `src/host/actions/broker.ts`：宿主动作直接跑，客户端动作经 WebSocket 下发 |
| 有客户端 vs 页面就绪 | `client-unavailable` / `ui-not-ready` 分开；`autoOpen` 会 `navigate` 并等 ready（1s×10） |
| 动作超时 | 客户端默认 20s；`run_script`/`apply_script` 30s；到点回 `timeout`（状态未知，不自动重发） |
| 客户端动作 | 6 个 `chart.*`：`get_state`、`screenshot`、`set_symbol`、`set_timeframe`、`run_script`、`apply_script`（`src/client/chart/actions.ts`） |
| 宿主动作 | 交易/设置/图表文档/回测/下载/详情，以及插件注册的 `watchlist.*`（`src/host/**/actions.ts`） |
| 失败码 | 设计 §8.5 的 11 个码全部在封闭集合里；`retryable` 由码推导（`src/shared/actions.ts`） |
| 参数预校验 | `src/host/actions/args.ts` 的 JSON Schema 子集；未知关键字放行 |
| ready / 导航 / 接管 | 页面级 `apply` 建连接；`ready` 带路径、动作、引擎、epoch、session/workspace；`superseded` + epoch 写门（`/chart` 的 `x-dsh-invest-epoch`） |
| 按会话路由 | 同一个进程内 A/B 会话的页面互不接管；工具调用按 `exec.agent.session.id` 只发给同会话页面（`src/host/channel/server.ts`） |
| 工具结果渲染 | `render` 把成功/失败折成一行文本；截图结果改写成文件路径，不回图片块；清单走独立字符预算（`src/host/actions/tool.ts`） |

**边界**：`list_actions` 是工具层拦截的伪动作，不在动作注册表里；宿主侧 `investActions`
已 `provide` 给子插件（`provideInvestActions`），首个消费者是 `dsh-invest-watchlist`
的 `watchlist.*`。

### 3.2 `chart.json`（§09）

| 能力 | 现状与证据 |
|---|---|
| 位置 | `<workspace>/.dsh-invest/chart.json`（`src/index.ts` 的 `documentStoreFor`） |
| 形状 | `schemaVersion`/`revision`/`symbol`/`timeframe`/`view`/`studies`/`drawings`/`reports`（`src/shared/document.ts`） |
| 默认文档 | 缺失时建 `BINANCE:BTCUSDT` / `60`，revision 0；不覆盖坏文件 |
| 读降级链 | 主文件 → `.bak` → 默认文档；`source` 回报 `file`/`backup`/`default`（`src/host/document/store.ts`） |
| 原子写 | 临时文件 → fsync → rename；备份也走同一条路径（`src/host/document/store.ts`） |
| CAS | `commit(patch, baseRevision)`；撞车回 `stale-revision` + 当前 revision；不合并、不自动重放 |
| 字段级补丁 | 浅合并；数组字段整块替换；未知字段透传，旧版本不会吃掉新字段 |
| 串行化 | 同一个 store 实例内 `load`/`commit` 走同一条队列（`src/host/document/store.ts`） |
| 读写超时 | 客户端文档 GET/POST 带 `AbortSignal.timeout(10s)`；挂住按一次读失败降级，不是永久转圈 |
| 测试 | `tests/host/document/{shape,store,cas,routes}.spec.ts`；画线往返与降级见 `tests/client/scenarios/first-paint.spec.tsx` |

### 3.3 画布与冷启动（§11–§15）

| 能力 | 现状与证据 |
|---|---|
| Vela 画布 | `src/client/chart/vela-controller.ts`；Vela 在 effect 里动态 import，不阻塞插件激活 |
| 主题跟随 | 读 `document.body[data-ds-dark-theme]` 并观察变化（`readDocumentTheme` + `startThemeObserver`）；持久化的外观配置在 chart.json 读写边界摘掉主题快照（`config-theme.ts`），旧主题不会把图钉在亮色 |
| 先框架后数据 | `ChartPage` 同步画状态行/画布容器；文档到了才造控制器（`src/client/components/chart-page.tsx`） |
| 文档读失败 | 用默认文档 + 降级标记；不把整页压成空白 |
| 数据源不可用 | 0 根 bar → `unavailable` + 重试；重试真的重载 |
| 来源徽标 | 直连 → “直连”；`BINANCE.HOST:` → “宿主缓存” + asOf（`src/client/chart/host-provider.ts`） |
| 画线同步 | drawings 变化 → 1s 防抖 → 整块替换 → CAS；卸载前 `flush()`（`src/client/chart/drawings.ts`） |
| 刷新恢复 | 文档里的 studies/drawings 重新铺回画布 |
| 换市场持久化 | Vela 工具栏换市场 → 读文档比较 → 提交；stale 重试一次（`chart-page.tsx`） |
| 窄屏 | 容器查询 + 状态行换行；告警不被 CSS 隐藏 |
| 截图 | `chart.screenshot` 返回 PNG data URL，工具层落盘到 `<cwd>/.dsh-invest/screenshots` 只回路径（设计没有这个动作，属于额外能力） |

### 3.4 脚本与引擎（§10）

| 能力 | 现状与证据 |
|---|---|
| 引擎契约 | `InvestEngine`（`language`/`side`/`capabilities`/`run`/`velaEngine?`）在 `src/shared/engines.ts` |
| 两侧注册表 | `investEngines` 两侧各一份；同语言重复注册抛错；注册在 `ctx.effect` 里 |
| 图表适配器 | `dsh-invest-pine` 客户端半把 Pine 接到 Vela 的 `ScriptingEngine` 端口；`PineWorkerEngine` 优先，CSP 挡 `blob:` 时回退主线程 |
| 批量适配器 | 同一个 Pine 包的宿主半，用 pinets 跑 `run(script, bars)`；回测与图表共用 `shared/run.ts` |
| 输出投影 | `run_script`/`apply_script` 返回 `series`（last/min/max/changePct/bars/tail）、`crossings`、`warnings`；tail 默认 3、上限 500 |
| 失败语义 | 编译失败 `script-error`（保留行号）；没装 Pine → `engine-missing`；`apply_script` 先跑再提交，失败不写文档 |
| 许可证边界 | 核心 MIT 不 import Pine；Pine 独立 AGPL 包；核心通过 `investEngines` 发现它 |
| 测试 | `tests/client/chart/actions.spec.ts`；Pine 包 `tests/engine.spec.ts`、`tests/host-engine.spec.ts` 等 |

### 3.5 宿主行情缓存与回测（§05、§16）

| 能力 | 现状与证据 |
|---|---|
| 三个 venue | Binance / Coinbase / Hyperliquid（`src/host/feed/venues.ts`） |
| 宿主缓存 | 进程内 LRU + 单飞 + asOf；失败不进缓存；按周期取整窗口（`src/host/feed/index.ts`） |
| 路由 | `GET /dsh-invest/data/:venue/bars`；错误码 → 404/400/429/502（`src/host/feed/route.ts`） |
| 回测输入 | 只读 `<workspace>/backtest/<name>/{spec.json,data/*}`；CSV/JSONL；列名/时区/坏行严格校验 |
| 回测执行 | `backtest.run` 是 `side: 'host'` 动作；没有页面也能跑；`engine-missing`/`script-error`/`bad-args` 分开 |
| 回测输出 | 原子写 `result.json`（净值曲线、成交、指标、脚本哈希、数据来源/范围）；同一输入逐字节相同 |
| 报告 | 把精简报告追加进 `chart.json.reports[]`；持续 stale 时 `reportAppended:false` + warning，不把回测判失败 |
| 测试 | `tests/host/backtest/backtest.spec.ts`；`tests/host/feed/feed.spec.ts`；`tests/host/actions/routing.spec.ts` |

### 3.6 session / workspace / 安全边界（§08.4、§19）

| 能力 | 现状与证据 |
|---|---|
| 工作区解析顺序 | 工具 `session.header.cwd` → 请求头 session 的 cwd → `DSH_INVEST_WORKSPACE` → `process.cwd()`（并告警） |
| 会话头 | 客户端所有 HTTP 请求带 `x-dsh-invest-session`；宿主按会话选根 |
| 按根缓存 | `documentsByRoot` / `backtests`；不同工作区互不可见 |
| 本机门 | `/dsh-invest/*` 只允许 loopback；地址读不到时拒绝（`isLoopback`） |
| 接管 | 后连接页面接管；旧页面收 `superseded` 转只读；宿主 epoch 门拒绝旧页面写 |
| 边界 | 不持交易所凭据、不下单、不执行外部命令；网络只用于行情（客户端直连 / 宿主 REST） |

### 3.7 打包与验证链

- 核心包 `dsh-invest` 双半导出 `.` / `./client`；`dsh-invest-pine` 独立 AGPL 包。
- `pnpm run build`（esbuild + 五条预构建自检）、`verify`（替身宿主跑 `lib/**`）、
  `verify:plugin`（`pnpm pack` 清单检查）与 `test` 都在 `package.json` 的 `check:all` 里。
- 测试覆盖：host（node）+ client（jsdom）两个项目；四场景有全栈用例
  （`tests/client/scenarios/apply-ema.spec.ts` 走真工具→真 WS→真动作→真 HTTP→临时 `chart.json`）。
- 现有验收记录：[`acceptance.md`](./acceptance.md)。

### 3.8 设计 `index.html` 之外的增量

这些不是设计的缺口，反而说明当前实现比 `index.html` 多走了一步；列出来是为了避免把
“设计没写”误判成“没做”。

| 增量 | 现状 |
|---|---|
| `ctx.invest` 窗口管理器 | 窗口类型/widget/数据视图三个注册表 + 每作用域窗口状态 + 几何/层叠/联动标的（`src/client/invest/service.ts`、`window-layer.tsx`）；`ctx.invest` 服务已 provide |
| 设置卡与偏好 | `configForms` 偏好 store、`plugins.bundle.config` 设置卡、volatile 配置（`src/client/settings.ts`、`src/client/components/settings-card.tsx`） |
| 双语与阶段模型 | zh/en 字典、`LocalizableText`、`/dsh-invest/stages`；阶段模型是双半共享的领域模型 |
| 存储三态 | `storageDomain` 可选注入，`/health` 回报 `uninitialized`/`ready`/`unavailable`；用户数据不写它（文件才是权威） |
| 截图 | `chart.screenshot` + 工具层落盘（设计 §25 D-04 说 agent 不该“看屏幕”，这里只给文件路径，属于待产品确认的扩展） |
| 错误边界 | `InvestErrorBoundary` 接住渲染期异常并给重试 |

---

## 4. 第一版范围内的缺口（最该补）

这些不是“设计后置”，而是设计对第一版/当前契约已经承诺、代码里却没有或只做了一半的。

| # | 设计承诺 | 现状 | 影响 | 证据 |
|---|---|---|---|---|
| 1 | `list_actions` 的 `client` 带 `revision`；客户端 ready 报“工作区与当前 revision”（§8.3、§8.4） | `manifest.client` 只有 `connected`/`paths`/`path`/`sessionId`/`workspace`；ready 帧只有 `epoch`，没有 revision | agent 动手前不知道“我看到的是哪一版”，只能先调 `chart.get_state`；动作清单与文档版本脱节 | `src/host/actions/broker.ts:126-145`；`src/shared/frames.ts:40-57` |
| 2 | 文档提交后宿主“原子写 + revision+1 + 广播”（§15.1）；回测结束发 `evt(revision)`（§16.1） | 宿主从不发 `evt topic:"doc"`；`HostFrame` 里定义了这条帧但无人发送；客户端 `onDocument` 也没有被 `mountShell` 接上 | 另一个标签页/已打开页面看不到外部写入；报告追加后界面不会自己更新，必须重新读文档 | `src/shared/frames.ts:31-34`；`src/host/channel/server.ts` 的 `broadcast` 只用于 navigate；`src/client/shell.ts:489-495`；`src/client/channel/client.ts:202` |
| 3 | 回测报告“客户端开着就显示”（§16.1）；报告是 `chart.json.reports[]`（§16.5） | 宿主会写 `reports[]`，但客户端没有任何读取/渲染 `reports` 的代码；报告 id 用脚本哈希前 12 位，重跑会追加同 id | 用户在 UI 里看不到报告；“打开页面补看结果”实际只能靠 agent 或手读文件；重复报告会堆积 | `grep reports src/client` 无命中；`src/host/backtest/index.ts:807-813`；`acceptance.md` 已列为已知债务 |
| 4 | 引擎 `EngineOutput.markers`（§10.1）；`strategy()` 的成交标记映射到 Vela trade markers（§10.2） | 契约里有 `markers`，但没有任何消费者；Pine 批量/图表适配器都不产出 markers；`addStudy` 只调 `addIndicator` | 策略的买卖信号永远画不到图上；“图上能看到成交”这条能力缺失 | `src/shared/engines.ts:45-51`；`src/client/chart/vela-controller.ts` 的 `addStudy`；全仓 `grep markers` 只命中类型定义 |
| 5 | 引擎 `opts.inputs` / 文档 `Study.inputs`（§10.1、§14.2） | `apply_script` 把 `inputs` 固定写成 `{}`；动作不接受参数覆盖；引擎收不到 `opts.inputs`；Pine 宿主/客户端批量引擎都声明 `inputs: false` | 脚本里 `input()` 只能永远用默认值；agent 无法“把 EMA 周期改成 50” | `src/client/chart/actions.ts:492-499`；`packages/dsh-invest-pine/src/host/engine.ts:20-29`；`packages/dsh-invest-pine/src/client/engine.ts:168-173` |
| 6 | `view` 由浏览器权威（§9.2）；拖动缩放期间只更新内存，松手提交一次；文档写入 CAS + 250ms 合批（§24） | `view` 从未被客户端提交；没有 250ms 合批（只有 store 的串行队列）；画线是 1s 防抖 | 缩放/可视区间刷新后丢失；拖动时没有设计承诺的合批写入 | `src/client/chart/actions.ts` 的 patch 只有 symbol/timeframe/studies/drawings；`src/host/document/store.ts:275-280` |
| 7 | “同一时刻一个工作区最多只有一个客户端执行体”；宿主只把动作发给声明了同一工作区的页面（§8.4） | 通道按 `sessionId` 分桶；`workspace` 只是 ready 的上报字段，路由与接管都不比较它；两个会话同 cwd 可以各有一个活动页面 | 同一工作区的两个执行体同时提交 `chart.json`，只能靠 CAS 兜底；不是设计里的“单执行体”不变量 | `src/host/channel/server.ts:221-222`、`:319-353`；`src/host/actions/broker.ts` 只传 `sessionId` |
| 8 | `commit` 撞车返回 `{ code:'stale-revision', revision }`（§9.3）；动作失败是带 code 的返回值（§8.5） | 文档客户端保留了 current revision，`ChartActionError` 也带 revision，但壳把失败折叠成 `{code,message}`，`ActionResult` 没有 `revision` 字段 | agent 收到 `stale-revision` 时看不到当前版本，只能再读一次；失败码携带的信息被丢掉 | `src/shared/actions.ts:84-91`；`src/client/shell.ts:408-411`；`src/client/chart/actions.ts:265-285` |
| 9 | 失败结果可带 `hint?`（§8.1） | `ActionResult` 只有 `code`/`message`/`retryable` | 失败恢复建议只能塞进 message 或工具渲染的固定文案 | `src/shared/actions.ts:84-91` |
| 10 | 画线锚点“时间戳取整到 bar 边界，价格保留两位”（§15.4） | 直接把 Vela 的坐标写进文档；实机验收里出现 `time:1791647708108.1` 这类非 bar 边界值 | 换周期/换数据源后锚点会有亚 bar 抖动；“坐标一致”的验收标准没有规范化 | `src/client/chart/drawings.ts` 没有取整逻辑；`acceptance.md` 的实机样本 |
| 11 | 冷启动“先拉最近 300 根出图，再向后补历史”（§13.3） | 代码里没有独立的“先 300 再翻页”逻辑；初次取数交给 Vela 的 provider，宿主适配器默认 `limit=300` | 历史深度取决于 Vela 的 provider 行为；没有设计里的“补历史过程中图仍可用”的显式实现 | `src/client/chart/host-provider.ts` 的 `DEFAULT_LIMIT=300`；`ChartPage` 不传初始 `from/to` |
| 12 | 回测“按 5000 根分块喂引擎，块间保留滚动状态”（§16.3） | 对过滤后的整个区间只调一次 `engine.run` | 大文件会一次性进内存；Pine 批量引擎没有滚动状态交接 | `src/host/backtest/index.ts:756-821`（`runEngine(engine, spec.source, range)`） |
| 13 | 动作可声明 `timeoutMs`；超时是 unknown（§8.2、§8.5） | 客户端动作有默认 20s / `run_script`/`apply_script` 30s；`backtest.run` 没有 `timeoutMs`，宿主侧没有统一动作超时 | 长回测只能等宿主工具运行时；失败语义由外层决定，不是动作层 | `src/index.ts:727-745`（`backtest.run` 无 `timeoutMs`）；`src/host/actions/broker.ts:216-219` 只定义客户端默认超时 |
| 14 | 在途上限（每连接 64，超过 429）、WS 心跳（§18.1、§24） | `pending` 是无上限 `Map`；客户端只有断线重连（500ms→30s，±20% 抖动），没有 ping/pong 心跳 | 页面被系统挂起时在途请求会堆积；没有心跳无法区分“静默”与“死了” | `src/host/channel/server.ts:201`、`:416-455`；`src/client/channel/client.ts:102-104` |
| 15 | 引擎声明 `apiVersion`，引擎拒绝不认识的主版本（§6.5） | `EngineInfo` 只有 `language`/`side`/`incremental`；没有版本协商 | 未来引擎契约变更只能靠运行时炸；没有“早失败” | `src/shared/engines.ts:17-25`；`src/shared/engines/registry.ts:57-63` |
| 16 | `list_actions` 本身也是一个动作（§8.3） | 在 `invoke` 里特判拦截，未进动作注册表；无法被第三方替换/扩展 | 能力发现是一个特殊分支，不是统一动作面 | `src/host/actions/tool.ts:139-148` |
| 17 | `studies` 两侧都可改：agent 用 `apply_script` 加，人在界面上删（§9.2）；“你同时删掉了 study”要能撞出 `stale-revision`（§14.4） | 只有“加”这一条路会回写文档；Vela 里删除指标/切换 `visible` 没有订阅、没有提交；`visible` 字段保存了但恢复时没有应用；`inputs` 也没有被应用 | 人删掉的指标刷新后会回来；`visible:false` 不生效；设计里的“人删 study → agent 撞 stale”在真实 UI 上不成立 | `src/client/components/chart-page.tsx` 只 `restore`/`addStudy`；`src/client/chart/vela-controller.ts:323-327`、`:405-409`；无 `indicator:removed` 监听 |
| 18 | 查询条数上限 500 行/次（§24） | `run_script` 的 `last` 上限 500；`/data` 的 `limit` 上限 5000；回测不限；没有 CLI 的统一 `--limit` | 没有统一的查询预算；不同入口对“一次能拿多少”回答不同 | `src/client/chart/actions.ts`（`MAX_TAIL=500`）；`src/host/feed/index.ts:161-163`（`DEFAULT_LIMIT=300`、`MAX_LIMIT=5000`） |
| 19 | 单写者 + CAS：同一时刻只有一个落盘者（§9.3） | 同一个 store 实例内严格串行；但跨进程（两个宿主/外部编辑器）只在写前重读比较，check 与 rename 之间没有锁 | 跨进程并发写仍是“最后 rename 者获胜”；`acceptance.md` 也把这条列为已知边界 | `src/host/document/store.ts` 的 `checkDisk`/`commit`；`acceptance.md` 的“跨进程 CAS”条目 |

### 4.1 这些缺口的共同影响

1. **agent 的“看见”不完整**：缺 `client.revision`、缺 markers、缺 inputs、缺报告 UI、
   人删 study 不回写，导致 agent 能“动手”，但人对结果的可观察面小于设计。
2. **跨页面一致性靠重读**：缺 `evt doc` 广播，所有“另一个页面/回测写入后自动更新”的场景都不成立。
3. **多执行体只按 session 隔离**：同一 workspace 的两个 session 没有被单执行体不变量挡住。
4. **设计的“文档即共享状态”只完成了落盘半边**：共享读靠 HTTP 重读，共享写靠 CAS 兜底。

---

## 5. 完整架构中尚未开始的大块

以下都是 `docs/mvp/index.html` 的正式章节，但在当前仓库里**没有可执行路径**。多数在
设计里已标注为“后续阶段”；列在这里是为了回答“完整架构还缺什么”。

### 5.1 插件系统：四个注册表（§06）

| 设计 | 当前 |
|---|---|
| `ctx.investSources`：数据源注册表，`register`/`list`/`state` | **不存在**。宿主的 `host/providers` 有 provider 契约、注册表、CSV/user-file、覆盖判定；`host/service` 有选源 + as-of 缓存 + 单飞 + 回声校验，但两者都**没有接进 `apply`**，也没有 `ctx.provide` |
| `ctx.investStrategies`：策略注册表，`register`/`list`/`active` | **不存在**。没有策略契约、没有订阅声明、没有 `onEvent` |
| `ctx.investActions`（host） | ✅ 由 `apply` 在创建 `hostActions` 后 `provide`；`dsh-invest-watchlist` 通过动态注入注册 `watchlist.list/add/remove/move` |
| `ctx.investActions`（client） | ✅ 由 `mountShell` provide，`chart.*` 通过它注册 |
| `ctx.investEngines`（两侧） | ✅ 两侧都 provide；Pine 子插件通过动态注入注册 |
| 注册四约定：disposer/`ctx.effect`、只收元数据、重复 id 抛错、档位接管 | 前三条在 `shared/registry.ts` 已固化；**“builtin + extension 档位接管”没有实现** |
| 命名与版本：`apiVersion`、`capabilities()` 与实际一致、注册/卸载审计 | 只有包名与 id 约定；`apiVersion`、能力清单、审计都**没有** |
| 子路径类型导出（`./actions`、`./engines`、`./document`…） | 核心 `package.json` 只有 `.` / `./client` / `./locale/*.json`；子插件目前从主入口拿类型 |
| 核心对 Pine 的“可选 peer”声明（§10.2） | 核心 `package.json` 没有声明 `dsh-invest-pine` 的 optional peer；降级靠运行时 `engine-missing`，不是包管理器层面的“装不上也能装” |
| 包族：`dsh-invest-backtest`、`…-source-<id>`、`…-strategy-<id>`、`dsh-invest-cli` | 只有 `dsh-invest` + `dsh-invest-pine`；回测内置在核心里，没有独立包；没有 source/strategy/CLI 包 |

### 5.2 生命周期、代际与热重载（§07）

| 设计 | 当前 |
|---|---|
| 旧的被 dispose、新的被 apply；apply 失败回滚 | 框架负责，代码里用 `ctx.effect` + disposer 已符合 |
| I/O 与状态在引擎、插件只交纯逻辑 | 行情/文档/回测都在宿主模块；Pine 子插件只注册引擎。方向对，但还没有策略插件来验证“重载不重连” |
| 注册即 effect、插件不保留跨代际状态 | 引擎注册走 `ctx.effect`；没有策略代际可谈 |
| “无策略窗口”是正常状态 | **没有**：没有策略，也就没有暂停注入的窗口模型 |
| 代际接管与审计：`generation`、`stale_generation`、每次注册/卸载写审计 | **没有**：没有 generation 字段、没有审计流水 |
| 参数优先走 volatile 配置 | 有 volatile 配置机制（`src/config.ts` 的 `volatileField`），但目前只用于 UI 偏好，不是策略参数 |

### 5.3 连接管理：宿主数据引擎（§17）

| 设计 | 当前 |
|---|---|
| 每源一个连接 actor：`idle → dialing → handshaking → ready ⇄ degraded → reconnecting` | **没有**。`HostFeed` 是“请求到达 → fetch REST → 缓存”的无状态函数 |
| 握手/鉴权/签名/时间戳/订阅配额 | **没有** |
| 心跳、半开检测、假活检测 | **没有**；只有上游 fetch 的 10s 超时 |
| 订阅恢复：ready 后按订阅表重放 `subscribe` | **没有**；没有订阅概念 |
| 序号缺口：拉快照重建、标记窗口不可信 | **没有**；bar 没有 seq |
| 连接级/方法级令牌桶、429 冷却 | 只把上游 429 映射成 `rate-limited`；**没有**本地限速/冷却 |
| 背压与丢弃策略（快照可丢、订单不可丢、控制类优先） | **没有** |
| `capabilities()` + `GET /v1/sources` | **没有**；宿主 `Venue` 只有 URL/解析/最大条数等静态配置 |
| 推送 → 落盘 → 策略 → 注入 | **没有**；没有 EventBus、没有 journal、没有策略、没有注入门 |

### 5.4 RPC、HTTP 与 CLI（§18–§20）

| 设计 | 当前 |
|---|---|
| 宿主 → 上游交易所：`req/res/evt` 帧、关联表、deadline、超时 504、断链 unknown、在途上限 429 | **没有第一跳**。只有宿主 → 浏览器的第二跳 |
| 第二跳：`/dsh-invest/ws`、按 id 多路复用、deadline、ready 前不排队 | ✅ 已实现；但缺在途上限与心跳 |
| 幂等、对账、unknown：`order.place` 超时先查再重发，复用同一业务键 | **没有**；没有订单/写方法 |
| 每个方法声明 transport（ws/rest），`POST /v1/sources/{id}/call` 唯一入口 | **没有** |
| 控制面：HTTP 打进 WebSocket | **没有** |
| HTTP `/v1/*`：sources、plugins/reload/rollback、prompts、agent/status、market/bars、orders、health/metrics/openapi | 只有 `/dsh-invest/health`、`/stages`、`/chart`、`/data/:venue/bars`、`/ws` |
| 鉴权与凭据分层：Agent token + scope、引擎 API Key、插件 credentialsRef、运维 token | 只有 loopback 门；**没有 token/scope/凭据** |
| CLI：独立包、OpenAPI 契约、命令面、退出码、`--dry-run`、`--fields`、`--idempotency-key` | **没有** CLI 包与命令 |

### 5.5 落盘与文件缓存（§21）

| 设计 | 当前 |
|---|---|
| `data/catalog.json`、`LATEST`、`raw/`、`bars/`、`signals/`、`orders/` | **没有** |
| 批量 + 异步写（N 条或 T ms，绝不 `writeFileSync`） | 只有 `chart.json`/`result.json` 的原子写；没有行情批量写 |
| 单写者、原子替换、序号贯穿、坏尾行容忍 | `chart.json` 已做到前两条；行情侧没有 |
| 读取侧先 catalog 再分片、窗口与上限、DuckDB/python 聚合 | **没有** |

### 5.6 提示词路由、策略与交易（§22、§12.1、§23）

| 设计 | 当前 |
|---|---|
| 策略产出意图 → 引擎补幂等键/限流 → 准入门 → `followup/steer/inject` | **没有** |
| `prompt.submit` / `prompt.ack` 的 route/ttl/fallback/coalesce/budget/原因码 | **没有** |
| 界面事件走同一道准入门（反方向） | **没有**；客户端只有 `evt doc` 的类型定义，且宿主不发送 |
| 观测面板：连接/订阅、插件与代际、注入审计、订单与持仓、文件缓存、总闸 | **没有**；`ctx.invest` 窗口管理器存在，但没有内置观测窗口 |
| 订单/持仓/账本/风控/审批/审计/kill switch | **没有**；设计 §25 也把实盘/审批留到后续 |
| 连接/RPC/订单/注入类失败防护 | 不适用：这些子系统不存在 |

> §24.2 的上线清单（先引擎、再只读 HTTP、再策略、再热重载演练、最后写路径）是过程项；
> 当前没有对应的演练记录，因为连接/策略/订单/换代这些被演练的子系统还不存在。

---

## 6. 设计明确“后置” vs 本版遗漏

把两类分开，避免把“还没到阶段”误报成“做漏了”。

| 项目 | 设计里的定位 | 本文判定 |
|---|---|---|
| `backtest`/`backtest/<id>`/`paper`/`live` 页面 | §8.4 页面表标“后续” | 完整架构缺口，不是 MVP 验收失败 |
| §17 连接管理、§18 第一跳、§19 `/v1`、§20 CLI、§21 行情落盘、§22 提示词路由 | §17 开头“大部分属于后续阶段”；§21“属于后续阶段” | 完整架构缺口，不是 MVP 验收失败 |
| 策略注册表/代际 | §25 “第一版无策略” | 完整架构缺口 |
| 凭据/订单/实盘 | §19.1、§25 D-02；第二版按 paper/testnet/live 三种执行器设计，live 默认可用但逐单审批 | 完整架构缺口 |
| 观测面板 | §12.1，没有明说“第一版” | 完整架构缺口；对第一版也有用，建议提前 |
| `client.revision`、`evt doc`、报告 UI、markers、inputs、`view` 合批、单工作区执行体 | 属于 §8/§9/§10/§15/§16 的当前契约，不是“后续章节” | **本版遗漏/半成品**，见 §4 |

---

## 7. §25 待定决策的现状对照

| 决策 | 设计默认 | 当前 |
|---|---|---|
| D-01 文档 patch 粒度 | 字段级：drawings/studies 整块，其余逐字段 | ✅ 浅合并 + 数组整块 |
| D-02 人工审批 | 只对不可逆动作；图表动作永不审批 | ➖ 没有订单，不适用 |
| D-03 一个工作区一份文档 | 一份 | ✅ 一份 `chart.json` |
| D-04 agent 能不能“看屏幕” | 不能；读文档就够 | ⚠️ 新增了 `chart.screenshot`（只回文件路径，不回图片块）。这是一次**偏离设计的扩展**，需要产品确认 |
| D-05 Pine 引擎 | Worker 优先，CSP 挡 blob 时回退主线程 | ✅ `PineWorkerEngine` + `workerAvailable` 探测 + 回退 |
| D-06 旧 `docs/architecture` 处置 | 本文为唯一事实源 | ➖ 文档治理，不在代码 |
| D-07 Vela 怎么进产物 | 先直接打进 `lib/client.js` | ✅ 构建打包 Vela；`ChartPage` 动态 import |
| D-08 界面语言 | 用完整壳（英文）还是自建中文壳 | ✅ 自建中英双语壳（zh/en 字典 + 阶段表双语） |
| D-09 `chart.json` 损坏后是否自动用备份 | 提示后用，不静默 | ✅ 读 `.bak` 并在状态行说明来源 |

---

## 8. 如果要补齐，建议的顺序

这不是设计文档里的路线图，只是根据“依赖关系 + 用户可见收益”排的工程顺序。

### P0：把第一版契约补完整（不改架构）

1. `ready` / `list_actions` 带 `revision`（§8.3、§8.4）。
2. 宿主提交后发 `evt doc`；`mountShell` 接 `onDocument`，至少让状态行/报告面能刷新（§15.1、§16.1）。
3. 回测报告 UI + 报告 id 去重（§16.5）。
4. 失败结果带结构化 `revision` 与可选 `hint`（§8.1、§9.3）。
5. `studies` 的人改回写：监听 Vela 的删除/隐藏/参数变化，按整块 `studies[]` 提交（§9.2、§14.4）。
6. 按 workspace 校验执行体（同一 cwd 只允许一个活动页面），或明确把“按 session 隔离”写进设计并删掉“按 workspace”表述（§8.4）。
7. 画线坐标归一化（bar 边界 + 价格精度）（§15.4）。

### P1：把“可被人和 agent 共同观察”的数据面补上

1. `host/providers` + `host/service` 接进 `apply`，提供 `ctx.investSources`；把 `HostFeed` 作为它的一个内置 source，或把两者合并（§6、§17）。
2. ✅ `ctx.investActions` 宿主服务化，第三方可以注册宿主动作（§6.2）；首个消费者是 `dsh-invest-watchlist` 的 `watchlist.*`。
3. `evt doc` 全链路 + 报告 UI + 观测面板最小版（§12.1）。
4. `view` 落盘 + 250ms 合批（§9.2、§24）。

### P2：完整架构的宿主数据引擎

1. source actor 状态机、心跳/重连/订阅恢复/序号缺口/令牌桶/背压（§17）。
2. `data/catalog.json` + 分片 + 异步批量写（§21）。
3. `/v1/sources`、`/v1/sources/{id}/call`、`/v1/market/bars`、`/v1/health`、`/v1/metrics`（§19）。
4. 第一跳 RPC 关联表 + 幂等/unknown/对账（§18）。
5. `openapi.json` + CLI 独立包（§19、§20）。

### P3：策略 / 提示词 / 交易

1. `ctx.investStrategies`、`EventBus`、`generation`、shadow（§7、§22）。
2. 准入门 + `prompt.submit/ack` + `followup/steer/inject`（§22）。
3. 订单门、paper/live 执行器、账本、风控、审批、kill switch（§12.1、§23；第二版 P2/P4）。
4. 观测面板完整版与运维 reload/rollback 端点（§12.1、§19）。

---

## 9. 证据索引

### 9.1 关键源码

| 主题 | 文件 |
|---|---|
| host 入口 / 路由 / apply 接线 | `packages/dsh-invest/src/index.ts` |
| 动作契约 / 失败码 | `packages/dsh-invest/src/shared/actions.ts` |
| 动作代理 / 清单 | `packages/dsh-invest/src/host/actions/broker.ts` |
| 唯一工具 / 截图落盘 | `packages/dsh-invest/src/host/actions/tool.ts` |
| WS 通道 / 接管 / epoch | `packages/dsh-invest/src/host/channel/server.ts` |
| 帧契约 | `packages/dsh-invest/src/shared/frames.ts` |
| 文档模型 / 校验 / 存储 | `src/shared/document.ts`、`src/host/document/{shape,store}.ts` |
| 画布 / 动作 / 画线 | `src/client/chart/{vela-controller,actions,drawings,host-provider}.ts` |
| 页面 / 壳 / 路由 | `src/client/{shell,router}.ts`、`src/client/components/chart-page.tsx` |
| 工作区解析 | `packages/dsh-invest/src/host/workspace.ts` |
| 宿主行情缓存 | `packages/dsh-invest/src/host/feed/{index,route,venues}.ts` |
| 回测 | `packages/dsh-invest/src/host/backtest/index.ts` |
| 引擎契约 | `packages/dsh-invest/src/shared/engines.ts` |
| Pine 两适配器 | `packages/dsh-invest-pine/src/{host,client,shared}/**` |
| 未接线的数据基础 | `packages/dsh-invest/src/host/providers/**`、`src/host/service/**` |

### 9.2 关键测试

| 场景/契约 | 测试 |
|---|---|
| 冷启动 / 文档损坏 / 重试 / 来源徽标 | `tests/client/scenarios/first-paint.spec.tsx`、`tests/client/chart/page.spec.tsx` |
| 加均线全栈 | `tests/client/scenarios/apply-ema.spec.ts`、`tests/client/chart/actions.spec.ts` |
| 画线往返 / 防抖 | `tests/client/chart/drawings.spec.ts`、`tests/client/scenarios/first-paint.spec.tsx` |
| 回测确定性 / 失败码 / 报告追加 | `tests/host/backtest/backtest.spec.ts` |
| 工具面 / 失败码 / 截图 | `tests/host/actions/tool.spec.ts` |
| 路由 / autoOpen / 会话 | `tests/host/actions/routing.spec.ts` |
| 通道 / 接管 / epoch | `tests/host/channel/server.spec.ts`、`tests/client/supersede.spec.ts` |
| 文档 CAS / 备份 / 路由 | `tests/host/document/*.spec.ts` |
| 工作区解析 | `tests/host/workspace.spec.ts` |
| 行情缓存 | `tests/host/feed/feed.spec.ts` |
| 引擎注册 | `tests/host/engines/registry.spec.ts` |

### 9.3 现有验收记录里的“诚实边界”

[`acceptance.md`](./acceptance.md) 已经记录了三条与本报告一致的债务：

- `fallback`/`displayed:false` 分支只在假 Vela 上验证；真实 Vela 的 `addIndicator` 不抛；
- 回测的 WS 报告广播没发、5000 根分块没做；
- `stale-revision` 的具体 revision 只出现在 message 里，失败结果没有结构化 revision。

本报告另外补了 `client.revision`、`evt doc`、报告 UI/去重、markers、inputs、`view` 合批、
按 workspace 的单执行体、画线坐标归一化、在途上限/心跳、引擎 `apiVersion` 等缺口。

---

## 10. 一句话版本

> **第一版的“人—画布—agent—回测”闭环已经跑通；完整架构的“宿主数据引擎—策略—提示词门—
> 控制面—落盘—观测—交易”还没有开始。第一版内部最该补的不是新能力，而是把
> revision、文档广播、报告 UI、markers/inputs 这几个“已经承诺但没闭环”的契约收口。**
