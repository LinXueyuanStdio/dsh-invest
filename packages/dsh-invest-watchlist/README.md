# dsh-invest-watchlist

**自选股主表**：DSH 右侧栏「自选」tab + 投资工作台 `watchlist:table` 窗口。
数据与扩展点由核心 `dsh-invest` 拥有；本包是**主表的唯一实现**。

- 0 / 1 / 1,234 / 10,000 行都能用，表格只渲染可见行（Grid Lite 虚拟化）。
- 自选文档落**本地 JSON 文件**，原子写、备份、revision CAS、版本迁移、损坏不覆盖。
- 刷新由 `refreshSec`（默认 **5 秒**）决定，窗口隐藏时暂停，提供「立即刷新」。
- **没有** demo 的 1 Hz / 4 Hz / 10 Hz / 暂停控件，也没有 1,000 行上限。

## 运行

```bash
pnpm install
pnpm --filter dsh-invest-watchlist run check:all   # build + typecheck + verify + verify:plugin + test
pnpm dev:register                                  # 把核心与子插件注册进 profile（见根 README）
pnpm dev:web                                       # 重启 dsh web
```

`dev:register` 注册的是**包目录**（`packages/dsh-invest-watchlist`），不是仓库根；
仓库根没有 `dsh` 元数据，宿主会跳过整个 bundle。

## 数据与文件

| 作用域 | 路径 |
|---|---|
| 工作区 | `<workspace>/.dsh/invest/watchlist.json` |
| 全局 | `$DSH_HOME/invest/watchlist.json` |

- 形状 `{ schemaVersion: 2, revision, createdAt, updatedAt, groups[], items[], labels?, view? }`；
  v1 会迁移，`>2` 返回 `not-implemented` 且**不写入**。
- `items[]` 是 **membership**（`id / instrumentId / groupId / order / addedAt`，可选
  `provider / market / pinned / note / tags`）。同一只票可以在多个组；同一
  `(groupId, instrumentId)` 唯一。`provider` 是加入时的行情来源 id，`market` 是规范
  市场键（`spot` / `linear-usdt` / …）：同一 venue 的现货与永续可能共用 ticker，读取
  行情时用存下来的市场键，不再从 ticker 猜；旧文档没有这两个字段时按
  `instrumentId` 的前缀兜底。
- 文档只存**用户意图**，不含任何价格/涨跌/成交字段；行情来自核心的 quote source。
- 写入 `tmp → fsync → rename`，替换前原子备份 `.bak`，提交前重读文件做 revision CAS。
- 主文件损坏/不可读时**不覆盖、不建默认文档**：能读 `.bak` 就展示并提示；本次进程内
  拒绝提交，直到修好/删除文件后重试。
- 安全上限：`items` 50,000、`groups` 1,000、文件 8 MB（远大于 1,000，不是分页上限）。

## 添加标的

- 弹窗本体是核心的 `SymbolSearchPanel`（从本包搬到 `dsh-invest/client`）；自选只传目录端口、行情、图标、手动解析与多选提交。首页头部搜索复用同一份面板的单选 + `panel` 模式。
- 市场 tab 由数据源打平生成（A 股 / 港股 / 美股 / ETF / 加密…），单行横滑；右侧是 venue 单选（含「全部市场」），选中只查该源。缺省图标按资产类别画（A 股 `A`、港股 `HK`、美股 `US`、ETF…）。
- 预测市场按 event 聚合：一行一个事件，右侧列出该 event 的 multi outcome（结果名 + 概率）；勾选事件等于勾选全部 outcome。股票行主文案用名称，代码在副行。
- 同一只股票的不同代码形态先规范化再聚合：去掉 `hk`/`sh`/`sz` 前缀与 `.HK`/`.SZ` 等后缀，港交所代码再去前导零；`hk09988`、`09988`、`09988.HK`、`9988.HK` 折成一行，`000002`、`000002.SZ` 折成一行。
- 多市场预测事件（一个 event 下多个 market）右侧用 market 问题里的候选名作为 outcome 文案，例如 chess winner 显示 Alice / Bob，不再重复 Yes。
- 列表是**分页浏览**：宿主索引按 base 稳定排序，弹窗一次取 500 行（`offset` 游标）；
  渲染窗口首屏 40 行，滚到底追加 60 行，已加载的行快见底时预取下一页，到末尾显示
  「已加载全部」。上一页失败只给可重试的「加载更多」，不自动重连。
- **市场 tab 下推到宿主**：切到「A 股 / 港股 / 美股 / ETF / 加密…」时把该市场的源子集
  （`venues`）随查询发下去，宿主只在这些源里分页；每个 tab 的游标、渲染窗口与
  「已加载全部」各自独立。预热期间只把新行合并进来（按 instrumentId 去重），不重建
  列表、不清已选择的行。
- 预热有源失败时，弹窗列出失败源数与前几个 id，并可**就地重试**（只重排失败的源）。
- 索引预热分两段：打开时先排**主源**（按 `/sources` 的 `order` 前 20 个），这一轮排完
  自动把长尾源也排进去（不必等输入）；输入 ≥2 字符会立刻排全部源。预热期间轮询
  `/catalog/status`：行数变化时重取第 0 页，这一轮结束再把已经翻到的页重取一遍 ——
  新索引出来的标的自己出现，不用关掉重开。关掉再打开走会话缓存（源目录 10 分钟、
  搜索 30 秒）。
- 宿主有 `/dsh-invest/catalog/*` 时走 SQLite 目录索引：一次 `/catalog/search` 拿结果；
  索引不可用（旧宿主/坏库）自动退回逐源 `/data/:venue/symbols`，旧路径滚到底同样会补
  长尾源。
- 索引是全局缓存：`$DSH_HOME/invest/cache/catalog.sqlite`。它可丢、可重建，由
  `POST /catalog/warm` 按需填充（并发 4，24 小时内已写过的 venue 跳过）。

## 行情

- 最新价是**最近一根 1 分钟**收盘价（不是日线收盘）；前收是**上一交易日**日线收盘价，
  所以涨跌幅是相对昨收的**当日涨跌**，不是 1 分钟变化，也不是 24 小时滑动窗口。
- 日线请求带**显式窗口** `[今天-1 天, 今天+1 天]`、`limit 3`：宿主缺省窗口会按
  `to - limit × 一天` 往前推，而 Binance 的 `limit` 从 `from`（含）往后数 —— 只给
  `limit 2` 拿到的是 D-2/D-1，整行会晚一天。窗口不完整（缺 D-1 或今日）时该只票失败，
  不拿手里的那根顶替。
- 开 / 高 / 低与成交量来自**今天正在形成的那根**日线；成交额 = 成交量 × 最新价，是近似的
  计价货币成交额（交易所口径可能不同），没有量时整个字段缺席而不是 0。
- 主表的 **走势**（Trend）列是 48 根 1 分钟收盘价的迷你面积图：红/绿随当日方向，
  右端有当前点；列排在涨跌幅之后、涨跌额之前，窄到 343px 也保留。分钟线读不到才退回
  小时线（48 点），再失败就不画。
- `asOf` 是**最后一根 bar 的时间**，`fetchedAt` 是取数时间；界面按 `asOf` 判断新鲜度，
  不按取数时间 —— 取数时间永远新鲜，拿它判断等于永远说「实时」。
- 一只票两次读取（1 分钟 48 根 + 日线显式窗口 3 根）都走宿主 `HostFeed` 的缓存/单飞/
  代理，自选不是绕过服务面的第二条出站路径。

## 刷新策略

- 文档走 mux 的 `watchlist` kind 推送：服务内写入与 `watchlist.json` 的外部改动
  都会推整份文档，客户端收到后只重读一次。**正常情况下没有周期性的文档轮询**；
  订阅断开才退回 `refreshSec` 链式轮询，并按 30 秒重连。
- `refreshSec`（1–300 秒，默认 5）仍决定断线后的文档轮询节奏，以及行情回退轮询。
- 窗口 `visible === false`（最小化）时**完全退订**；恢复时立即刷新一次并重新接上推送。
- 手动「立即刷新」只刷新，不改变节奏。
- 行情只取**可见窗口**（表格把当前可见范围的 instrumentId 交给 store，去重后取），
  所以 10,000 行的自选不会一打开就发 10,000 条请求。
- 状态行按**行情年龄**说「实时 / 延迟（≤30 分钟）/ 过期 / 无行情」，来源自称模拟时说「模拟」；
  只统计**当前视图的行**。`.bak` / 空文档这类**文档来源**是单独一条横幅，不算行情状态。

## 动态分组

分组下拉里的「+ 新建动态分组」会打开弹窗：输入自然语言选股问句，选择宿主模型
（`ctx.llm.listProviders/listModels` 的真实目录）、是否自动更新与周期（15m/1h/6h/24h）。

- 创建/刷新由 host 路由 `/dsh-invest-watchlist/dynamic/create|run` 执行；候选池由
  host 从标的目录 + 报价服务现场构建，模型只允许从池里选，服务端不接受模型编造的
  instrumentId。
- 可选数据源**不在插件里硬编码**：host 从核心消费面 `ctx.investMarket.sources()`
  读取所有 `dynamicScreen: true` 的 manifest 投影（Binance/Coinbase/Hyperliquid 等
  由各自 provider 经 `ctx.invest.provideVenue(s)` 注册，核心不内置），
  经 `/dsh-invest-watchlist/dynamic/sources` 交给弹窗。
- 候选池也走 host：弹窗用 `/dsh-invest-watchlist/dynamic/candidates` 展示计数，
  `create|run` 内部用同一份构建。目录从 `ctx.investMarket.catalog()` 按 venue 全量读
  （本地 SQLite），不再由浏览器拉 `/catalog/search` 或 `/data/:venue/symbols`。
- 报价才是有成本的一步：有批量报价切面的源按目录全量参与；没有批量面的源（逐只读
  bar）每个源最多报价 600 行并在读数里标 `truncated`。目录冷启动时返回 `warming`，
  后台刷新一次后重试。
- 新增插件源时，在 manifest 上声明 `dynamicScreen: true`，再经 `ctx.invest.provideVenue(s)` 注册。
- 选中的标的是普通 membership（`origin: 'dynamic'`），刷新只替换该分组的 items，
  不伪造行情，也不合成跨市场标的；候选带的 `market` 会随 membership 落盘。
- **模式由模型在一次调用里决定**，不暴露手动切换：
  - `strategy: "rules"` + `filter`：静态受限表达式（字段 `price/pct/amount/code/name`
    以及目录字段 `market/base/quote/status/assetClass/type`，只允许比较/逻辑/括号），
    刷新时本地重跑，不再调模型；
  - `strategy: "model"` + `prompt` + `symbols`：保存细化选股 prompt，后续刷新再调模型。
  同一次 JSON 还返回分组 `name`（用户没填时采用）。
- 新建/刷新会显示「拉取市场信息 → 生成选股条件 → 完成」进度。
- 动态分组元数据（prompt/provider/model/sources/mode/filter/autoRefresh/intervalSec/
  lastRunAt/lastStatus）存在当前工作区的 `.dsh/invest/watchlist.json` 的 group 上；
  刷新/自动更新会原子写回。
- 表格上方显示「上次更新」与刷新按钮；自动更新由 host 把每个动态分组注册成 core 的
  定时任务（`ctx.investSchedule.define`），面板关掉也照常到点运行。这些任务以
  owner `dsh-invest-watchlist` 出现在「我的 → 自动化任务」的内置分节，可查看下次时点与
  上次结果。
- 模型调用失败时**不会**留下一个空分组（新建失败直接报错）；已存在的分组会记录
  `lastStatus: 'error'` 与可读原因。
- 已知限制：`dynamicScreen` 目前只开在 crypto 源上；模型默认项来自宿主，如果 provider
  凭据无效，弹窗会显示错误，用户需换一个模型。某个数据源不可达时候选池里就没有它的
  标的，不会伪造代码。

## 持仓页签

分组页签的第二个固定项是「持仓」（第一个是「全部」）。它订阅资产包暴露的
`ctx.investAsset.subscribe()`（纯类型契约在 `dsh-invest-asset/client/service`），
走核心的组合推送面而不是自己轮询 HTTP：

- 按**组合**分段，组合标题来自资产包的组合标签；同一只标的在两个组合里各占一行，
  不跨组合合并。
- 行只借自选表自己的列（价格/涨跌等仍走自选行情订阅），不搬资产页的账目列。
- 持仓页签的列配置与其余页签共用同一份 `view`；行模式（聚合/分组）在这一页不生效，
  工具栏会收起那个控件。
- 资产插件缺席、服务晚到或读失败时失败开放：页签不画/给可重试横幅，自选本身不受影响。
- 现货账户快照可能给不带 venue 的 `BTC/USDT`；这类 id 不进宿主报价请求（报价面按
  `venue:ticker` 分组），行上显示 `—`。

## agent 动作

本包**不注册独立工具**：agent 侧只有核心的 `invest_action`，能力靠 `list_actions`
在运行期发现。四条宿主动作注册进 `ctx.investActions`：

| 动作 | 作用 |
|---|---|
| `watchlist.list` | 分页列出分组与 membership（默认 100，最大 500；**不返回全量**） |
| `watchlist.add` | 加 membership（`baseRevision` 必填；同组重复被拒） |
| `watchlist.remove` | 按 membership id 删；只给 `instrumentId` 时删它所有 membership |
| `watchlist.move` | 改 membership 的 groupId（不复制） |

作用域由 host 从动作上下文的 `cwd`（即 `exec.agent.session.header.cwd`，绝对路径）
解析；拿不到就是全局自选。参数不合法与写冲突（`stale-revision`）抛带码的错误；
文件层拒绝（`invalid` / `unreadable` / `too-large` / `io-error`）是业务拒绝，
工具层显示为「未完成（code）」。写冲突后模型必须重读 revision 再做。

## 扩展面（给其他插件）

主表的列、行动作、详情页都来自核心注册表；第三方插件**只改自己的包**就能加：
`ctx.invest.watchlist.registerColumn/registerRowAction/registerDetailTab`（浏览器半）。
行情来源**不在**自选注册表里：它走 venue manifest 的 `quote` 切面（批量报价）→
ticker 聚合 → bars 兜底，`registerQuoteSource` 已于 2026-11-26 删除。贡献 id 必须
`<plugin>:<local>`，同 id 第二次注册抛错。详见核心 `README.md` 的「自选」一节与
`docs/superpowers/plans/2026-10-19-dsh-invest-watchlist/WATCHLIST-SCHEMA.md`。

## Cordis / DSH 能力对照

| 能力 | 用法 |
|---|---|
| `ctx.effect` | 所有注册(tab、窗口、列、命令、快捷键、设置卡片)都返回 disposer;卸载时逐条撤销 |
| `ctx.inject` | `sidebarRightTabs` / `locale` / `configForms` / `layout` / `invest` / `commandUi` / `shortcuts` / `notifications` / `investActions` 全部动态注入,缺席只降级 |
| `ctx.slots` | 静态注入;两阶段注册正文与标题席位(`sidebar.right.pane.tab` / `.title`) |
| `ctx.invest` | 窗口类型 `watchlist:table`、内建列、行点击联动 `setActiveInstrument` |
| `ctx.investWatchlists`(host) | 文档/文件/行情/订阅;agent 动作从这里取数 |
| `ctx.investActions`(host) | 注册 `watchlist.list/add/remove/move/pin` 与 `watchlist.group.add/rename/remove`(默认 100 条分页,最大 500);由核心唯一的 `invest_action` 工具发现 |
| `commandUi`(client) | `/watchlist`:先展开右侧栏再开 tab。host 的 `ctx.commands` 管命令执行文本,不是输入框 UI 动作,所以这里用 `commandUi`(旧部署保留 `commands` 降级) |
| `shortcuts`(client) | `Mod+Shift+W`;已出现在宿主的快捷键速查里 |
| `configForms` | 偏好卡片(刷新/密度/配色/默认分组);字段名与 host `Config` 由测试逐项比对 |
| `locale` | 命名空间 `dsh-invest-watchlist`;中英字典 key/占位符由测试钉住 |
| `theme` | 不直接调服务:样式全部用宿主主题令牌 + fallback,明暗切换由宿主令牌驱动(已用真实深色主题验证) |
| `notifications` | 该部署没有全局通知服务;面板内有 `role=status` 提示。若服务存在,额外交给它 |
| `webServer` / `workspaceRegistry` / `sessions` | 由核心持有:路由、工作区解析与访问门都在核心;插件只调 `/dsh-invest/watchlist` |
| `ctx.authorization` | 不使用:自选路由沿用核心的 loopback + 会话门,没有额外的权限面 |

## 已知限制

- **详情页**：默认「概览」显示场所、最新价与涨跌、前收 / 开盘 / 最高 / 最低 / 成交量 /
  成交额 / 更新时间，行情缺哪个字段就显示 `—`（没有行情时整屏 `—` 并说明暂无行情）；
  「分时」画 host 给的 48 点 `spark`；「派生」是由 48 根 1 分钟收盘价聚合出来的视图
  （8 根蜡烛），**不是日 K**，界面与文案都这么写。
  **没有**合成的五档盘口 —— 不会画出行情里没有的挂单。
- 行情来自核心的 **`dsh-invest:feed`**：`venue:ticker`（如 `binance:BTCUSDT`）走宿主
  已有的数据面（settings 的代理 / 启用 venue + `HostFeed` 缓存）。
  标的必须写成 `venue:ticker`（如 `binance:BTCUSDT`）；裸代码不再用某个全局默认源
  补 venue，会直接报「instrumentId 不合法(应写成 venue:ticker)」，不会显示模拟价格。
- **交易所前缀只认 `/sources`**：TradingView 导入与手动输入都按源的 `id` / `aliases`
  解析，插件里没有内置交易所缺省表；源还没就绪时两者都给可重试的提示，不猜一个
  默认交易所。新增 provider 只要在 manifest 里声明 `id` / `aliases` 就能被导入识别。
- 分组只支持**两级**；UI 不提供新建/重命名分组（文件里可以手写，`watchlist.move` 可移动 membership）。
- 列的顺序/宽度/显隐写回 `view.columns`；未知列 id 会保留（插件卸载后不丢），但不渲染。
- 导入/导出的 JSON 只含用户意图；导入在客户端做结构校验，服务端再做一次。
- 没有多端同步：文件在本地，两个 DSH 实例同时写同一文件时后写者会拿到 `stale-revision`。

## Credit

- 主表使用 **Highcharts Grid Lite v3.2.0**（本地 `vendor/` 副本，运行时零 CDN），
  © 2009–2026 Highsoft AS，见 `THIRD-PARTY-NOTICES.md` 与
  <https://www.highcharts.com/license>。界面保留 Highcharts credit。
- React / React DOM 由 DSH 宿主提供，不打进本包。

## License

MIT（见 `LICENSE`）。
