<p align="center">
  <img src="https://raw.githubusercontent.com/LinXueyuanStdio/dsh-invest/main/packages/dsh-invest/icon.svg" width="80" height="80" alt="">
</p>

<h1 align="center">dsh-invest</h1>

<p align="center">
  <a href="https://www.npmjs.com/package/dsh-invest"><img alt="npm" src="https://img.shields.io/npm/v/dsh-invest?label=npm&amp;color=4d6bfe"></a>
  <a href="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml/badge.svg"></a>
  <a href="https://github.com/LinXueyuanStdio/dsh-invest/blob/main/packages/dsh-invest/LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-2f6f4f.svg"></a>
</p>

<p align="center"><strong>简体中文</strong> · <a href="https://github.com/LinXueyuanStdio/dsh-invest/blob/main/packages/dsh-invest/README.en.md">English</a></p>

**`dsh-invest` 是 [DeepSeek Harness（DSH）](https://github.com/deepseek-ai/deepseek-harness) 投资工作台的核心包。**
单独安装即可使用「图表」和「策略」。你可以先写一份策略，再接入所需市场的行情，画图、回测和模拟交易。

> **想一次装好首页、行情、自选、资产和内置数据源？** 请安装[整合包 `dsh-invest-workbench`](https://github.com/LinXueyuanStdio/dsh-invest/tree/main/apps/dsh-invest-workbench)。它已包含本包，同一份配置只需选择一种安装方式。

![接入行情数据源后，在图表中并排对照不同市场的 K 线](https://raw.githubusercontent.com/LinXueyuanStdio/dsh-invest/main/assets/readme/chart-multiples.png)

[使用文档](https://docs.dsh-invest.com) · [按市场选择数据源](https://github.com/LinXueyuanStdio/dsh-invest#整合包预装的数据源交易所应用) · [更新日志](https://github.com/LinXueyuanStdio/dsh-invest/blob/main/packages/dsh-invest/CHANGELOG.md) · [反馈问题](https://github.com/LinXueyuanStdio/dsh-invest/issues)

## 📦 安装

**Web 版**先安装核心。以下命令使用 `web` 配置，后续添加的插件也要装在同一份配置里。

```bash
dsh plugin --profile web add dsh-invest
```

**DSH Desktop** 请在应用内打开「插件 → 添加插件」，输入 `dsh-invest`，安装并启用。桌面配置由应用管理。

重启 DSH 并刷新页面，从右侧栏打开「投资」。默认也可以从左侧栏打开全页工作台。只装核心时，一级导航显示「图表」和「策略」。

### 第一次使用

1. **保存策略**。在「策略」中新建策略。还没有行情时，可以在数据源步骤选「下一步」，先把策略文档保存下来。
2. **接入行情**。在「图表 → 打开插件页 → 添加插件」输入数据源包名。以 A 股为例，安装并启用 `dsh-invest-provider-tencent-finance`。Web 版也可运行下方命令。
3. **打开首张图**。按提示重启或刷新后回到「图表」。如果图库为空，工作台会用可用数据源声明的默认标的创建首图。没有默认标的时，可自行搜索标的建图。

```bash
dsh plugin --profile web add dsh-invest-provider-tencent-finance
```

本地开发时，请指向包含 DSH 清单的包目录。仓库根目录是私有的 pnpm 工作区，宿主会跳过它。

```bash
dsh plugin --profile web add /path/to/dsh-invest/packages/dsh-invest
dsh plugin --profile web add /path/to/dsh-invest/integrations/dsh-invest-provider-tencent-finance
```

## 🧩 核心与扩展能力

| 你想做什么 | 核心提供 | 按需添加 |
| --- | --- | --- |
| 看图、研究标的 | 图库、画线、多图、标的详情和行情选源 | [数据源插件](https://github.com/LinXueyuanStdio/dsh-invest/tree/main/integrations)提供行情、目录与详情数据 |
| 使用指标 | 图表的指标扩展接口 | `dsh-invest-indicator` 提供指标库，`dsh-invest-pine` 执行 Pine 脚本 |
| 跟踪市场和自选 | 自选文件、报价服务、数据订阅 | `dsh-invest-home`、`dsh-invest-market`、`dsh-invest-watchlist` 提供对应页面 |
| 验证与执行策略 | 策略文档、回测、模拟执行器、执行会话和风控 | 实盘需要支持交易的券商或交易所插件，`dsh-invest-asset` 提供资产页 |
| 接入 DSH 对话 | `invest_action` 工具以及 `data.read_quotes`、`data.list_catalogs` 等动作 | 需要定时执行任务时添加 `dsh-invest-schedule` |

宿主端注册 `/dsh-invest/*` 路由，浏览器端提供工作台和窗口管理。插件通过 `ctx.invest` 注册数据源、交易执行器和界面组件。宿主端负责选择数据源，界面订阅所需数据。详见[插件源码](https://github.com/LinXueyuanStdio/dsh-invest/tree/main/packages/dsh-invest/src)与[命令行工具](https://github.com/LinXueyuanStdio/dsh-invest/tree/main/apps/dsh-invest-cli)。

## 📈 从发现到交易

[阶段模型](https://github.com/LinXueyuanStdio/dsh-invest/blob/main/packages/dsh-invest/src/shared/stages.ts)由宿主端和浏览器端共享。发现阶段记录候选标的与筛选条件，研究阶段整理基本面、同行对比和估值，交易阶段记录买入理由、失效条件、仓位与成交。回测、模拟盘和实盘都是交易阶段的执行方式。

> **风险提示**　行情可能延迟或缺失。AI 分析、策略与回测结果仅供参考，不构成投资建议或收益承诺。实盘委托会发送至券商或交易所，可能造成资金损失。请在提交前核对账户、交易环境与订单。

### 自动交易

打开运行中的执行会话，在 **交易详情 → 自动交易 → 新建策略** 选择账户和标的。
支持现货、股票、ETF，以及能提供下单规则、预演和持仓快照的合约执行器。实盘从资产页连接账户并进入实盘会话。
合约需选多空方向、杠杆和名义预算。开多买入，开空卖出，只减仓方向相反。启动前核对数量单位、限价、名义金额和预计保证金。
反向合约按张数和面值计算名义金额，按结算币显示预计占用。已有仓位的已知杠杆与计划不同时会拦截下单。

也可以在 DSH 投资对话中说“在模拟盘预演 BTC/USDT U 本位做空网格，先列出还缺的参数，暂不启动”。
通过 `invest_action` 调用 `executor.automation.preview` 预演，关联执行会话后可用 `start`、`list`、`stop` 管理计划。
对话启动实盘策略要求逐单审批模式，还需本人在宿主问题卡片上确认启动。单笔委托走 `executor.submit`，请从订单和成交记录核实结果。

同一执行会话内，同一账户同一标的同时只能运行一个计划。宿主按账户汇总策略预算并检查可用余额，停用后仍有挂单的计划继续占用预算。
预算估算不含费用，交易所不会为策略另设子账户或冻结专款。

- **有限网格**现货和多头先买后卖，空头先卖后买。每档开仓全部成交后才在相邻档挂反向单，合约平仓腿只减仓。平仓全部成交后才进入下一轮。
- **价格条件单**由本地宿主比较相邻两根 1 分钟 K 线的收盘价。首次收到行情或行情断档后先记录基准，穿越阈值时提交一次限价单。缺少分钟行情时不会触发。
- **定期定量**与 **TWAP 等量拆单**填写每笔数量。**VWAP 拆单**填写总量，按最近同周期已收盘 K 线的成交量分配，按下单步长取整，启动后固定分配。预演时需要足够的有效成交量数据。
- 定时策略上一笔全部成交且间隔已到才提交下一笔限价单。等待审批或成交会延长总执行时间，离线期间错过的委托不会集中补发。

运行期间请保持宿主在线。重启后，会话重新接管并对账后才继续执行。每笔委托都要经过原有风控和审批。
若委托被拒、撤销或状态无法确认，先在订单和成交记录里核对。**停用只停止后续委托，交易所已有的挂单需要单独撤销。**

## 宿主版本要求

核心声明的三个宿主 UI 依赖均要求 **DSH ≥ 0.2.2-rc.1**。安装后看不到「投资」时，请检查宿主版本与 `skippedBundles`，宿主可能因依赖版本不满足而跳过整个插件。已验证的宿主版本及对应 Node.js 要求见[兼容性说明](https://github.com/LinXueyuanStdio/dsh-invest/blob/main/COMPATIBILITY.md)。

## 语言与设置

**界面语言跟随 DSH 的语言设置**（`设置 → 通用 → 语言`），中英双语随包发布，
不需要额外安装任何东西。切换语言后面板立即重渲染，不用刷新页面。

**偏好**在 `设置 → 插件 → dsh-invest` 那张卡片里：

| 偏好 | 作用 |
|---|---|
| 后台会话要打开面板时 | `直接切`（窗口会自己切到请求方会话）或 `先问我`（停下等批准） |
| 固定到左侧栏 | 默认开：左侧栏常驻「投资」入口，点开在中列整页打开工作台（DSH 原生 `sidebar.panellist` + `main` 席位）。右侧栏的投资 tab 不受影响 |

这些偏好是**宿主持久化**的（不是本插件的私库存），所以在哪个浏览器打开都一样；
只读连接（远程浏览器等）上控件会禁用并给出说明，而不是让你点了没反应。

**降级行为**：没有装语言插件时界面走英文；没有设置面板时用默认偏好。
两者都不会让 tab 消失。

## 🗂️ 本地数据与备份

| 位置 | 保存的内容 |
| --- | --- |
| 工作区 `.dsh/invest/` | 图库、策略、工作区自选、回测结果、执行会话，以及 `settings.json` 中的代理设置 |
| 全局 `$DSH_HOME/invest/`（默认 `~/.dsh/invest/`） | 数据源和交易所连接设置、账户配置、全局自选、实盘会话与行情湖 |

迁移前停止相关会话，备份这两个目录。通过 DSH 保存的密钥由宿主凭据服务管理，迁移后需另行配置。订单、审批和风控事件保存在执行会话的 `session.sqlite`，排查交易结果时请查看会话记录。

## HTTP 接口

核心在宿主的 Web 服务上注册 `/dsh-invest/*` 路由。请通过已认证的本机会话访问。下表列出常用接口，完整列表见[路由清单](https://github.com/LinXueyuanStdio/dsh-invest/blob/main/packages/dsh-invest/scripts/http-routes.mjs)。

| 方法与路径（省略 `/dsh-invest`） | 用途 |
| --- | --- |
| `GET /health`、`GET /stages` | 查看运行状态与阶段模型 |
| `GET /charts`、`GET /charts/:slug` | 列出图库、读取单张图表文档 |
| `GET /catalog/search?q=BTCUSDT&limit=5`、`GET /catalog/status` | 跨源搜索标的、查看目录索引状态 |
| `GET /data/:venue/bars`、`GET /datasets` | 从已注册的数据源读取 K 线、列出数据集 |
| `GET /settings`、`PUT /settings` | 读取或更新设置 |
| `GET /telemetry?limit=200` | 查看最近的诊断日志、事件与计数 |
| `GET /update-check` | 按「设置 → 关于」选择的 `latest` 或 `next` 通道检查更新，各通道分别缓存 24 小时 |

### 日志与遥测

日志通过宿主的 `ctx.logger` 输出，服务缺席时回退到 console。宿主日志与结构化事件保存在 `$DSH_HOME/invest/logs/host-<pid>.jsonl` 和 `telemetry-<pid>.jsonl`（各 8 MiB，轮转保留一份）。浏览器的警告和错误经 `/client-log` 写入工作区 `.dsh/invest/client.log`（5 MiB，轮转保留一份）。`GET /health` 返回的 `observability` 字段可查看开关与路径。

子插件通过 `ctx.investTelemetry` 记录事件，浏览器端使用 `ctx.invest.report(event, fields)`。核心的 `logLevel`、`telemetry` 和 `otlpEndpoint` 由部署方配置，核心的 OTLP 导出默认关闭。

整合包另含 [`dsh-invest-telemetry`](https://github.com/LinXueyuanStdio/dsh-invest/tree/main/packages/dsh-invest-telemetry)，默认开启「加入体验改善计划」。在插件详情页关闭该选项后，事件和数据源请求链路停止上报，本地日志保留。详见[隐私说明](https://docs.dsh-invest.com/privacy)。

## 自选（watchlist，核心能力面）

自选的数据属于**核心**，主表属于子插件 `dsh-invest-watchlist`。这样同一份自选只有
一个真源：其他插件通过注册表加列/行动作/详情页/行情，不拥有第二份数据。

### 文件

| 作用域 | 路径 |
|---|---|
| 工作区 | `<workspace>/.dsh/invest/watchlist.json` |
| 全局 | `$DSH_HOME/invest/watchlist.json` |

- 当前格式为 `schemaVersion: 3`。首次读取有效的 v2 主文件时，核心在同目录将原文件逐字节
  备份到 **`watchlist.json.v2.bak`**，再原子替换主文件。迁移保留 `revision` 和时间戳。
  后续保存只轮换 `.bak`。已有迁移备份内容不同时，先将旧备份另存并移走，再重试。
- 每条 `items[]` 记录包含 `id/venue/ticker/groupId/order/addedAt`，可选
  `market/name/pinned/note/tags` 等。同组内 `(venue, market, ticker)` 唯一。
  迁移优先使用条目已有的来源、代码和市场，从 `instrumentId` 补齐缺失字段，
  并把 `labels` 中的名称存入条目的 `name`。无法确定标的、校验或备份失败时保留原文件。
- v1 返回 `invalid`，高于 v3 的版本返回 `not-implemented`，均不改写主文件。
- 只存用户意图：**任何价格/涨跌/成交字段都不允许出现**（解析时 `invalid`）。
- 日常保存采用 `tmp → fsync → rename`，替换前原子备份 `.bak`，提交前重读文件做 revision CAS。
- 主文件损坏/不可读时**不覆盖、不建默认文档**：读回 `.bak`（界面据此提示），
  本次进程内拒绝提交，直到用户修好/删除文件后重试。
- 安全上限：`items` 50,000、`groups` 1,000、文件 8 MB —— 远大于 1,000，不是分页上限。

### 自选接口

- `GET /dsh-invest/watchlist` 读取工作区自选，加 `?scope=global` 读取全局自选。
- `PUT /dsh-invest/watchlist` 提交 `baseRevision` 和 `ops`、`patch` 或 `document` 其中一项。
- `POST /dsh-invest/watchlist/quotes` 按标的批量查询报价。例如，已安装 Binance 数据源时可提交以下 JSON。

```json
{ "targets": [{ "venue": "binance", "ticker": "BTCUSDT" }] }
```

文档变更不走 HTTP 轮询：mux 的 `watchlist` kind 推送整份文档，服务内写入与
`watchlist.json` 的外部改动都会触发一次去抖后的重读。

工作区由**服务端**按 `x-dsh-invest-session` 解析（会话 cwd），客户端从不发路径；
`scope=global` 才读写全局文件。写冲突返回 `409 { code: 'stale-revision', revision }`。

### 图表侧栏

「投资」tab 的 Vela 图表侧栏「自选」读的是**同一份**文档：浏览器用
`withSessionHeader()` 请求 `/dsh-invest/watchlist`，按 `venue:ticker` 去重后
列出标的；点击行调用 `ctx.setSymbol()` 切换图表。读不到时显示可重试错误，
**没有**硬编码 demo 标的。

`dsh-invest-watchlist` 通过 `ctx.invest.watchlist.registerPanelView()` 注入**富自选
视图**（分组、带走势的表格、增删改查、详情）。有视图时侧栏直接挂载它，首次打开
铺满图表区（可恢复为并排）；没有视图时才退回上面的标的列表。视图的点击联动走
同一个 `onSelectSymbol`。

### 扩展面

行情来源**不是**自选自己的注册表：`ctx.investWatchlists` 只提供文档 CRUD 与
`getQuotes`，后者委托给通用报价面（`host/quotes/service.ts`）。要给你的标的报价，
在 venue manifest 上注册 `quote` 切面（批量、一次一批）：

```ts
const myVenue: VenueManifest = {
  id: 'my-feed', display: { zh: '我的源', en: 'My feed' },
  markets: [{ family: 'stock', display: { zh: '美股', en: 'US stock' }, symbols: { matches: (s) => /^[A-Z]{1,5}$/.test(s) } }],
  facets: {
    quote: {
      caps: { batch: 100 },
      // ids 是 `venue:ticker`；覆盖不到的放 missing，不要抛整批。
      async quote(ids, port) { /* … */ return { rows: [], asOf: Date.now(), missing: [...ids] }; },
    },
  },
};
ctx.effect(() => ctx.invest.provideVenues([myVenue]), 'my-feed:venue');
```

报价链是 `quote` 切面 → 缺的 id 交 ticker 聚合（stream 首帧）→ 再兜底走 bars；
`WatchlistQuoteSource` 这个类型仍在 `shared/watchlist.ts`，但**扩展面已删除**
（2026-11-26 的 quote plane）。

浏览器半通过 `ctx.invest.watchlist`（**只 `import type`**）：

```ts
ctx.inject(['invest'], (injected) => {
  const invest = injected.get('invest') as InvestWorkbenchServiceLike;
  if (!invest.features.includes('watchlist')) return;
  return invest.watchlist.registerColumn({
    id: 'alert:pe',
    title: () => 'PE',
    width: 72,
    cell: ({ quote }) => quote?.price ?? '—',
  });
});
```

四个注册表：`registerColumn` / `registerRowAction` / `registerDetailTab` / `on(event)`，
能力清单见 `WATCHLIST_FEATURES`。贡献 id 必须 `<plugin>:<local>`；同 id 第二次注册抛错；
`requires` 不满足时抛 `unsupported feature`（调用方在 `ctx.effect` 里 `try/catch` 降级）。

最后的 bars 兜底是 **`dsh-invest:feed`**（`host/quotes/bar-quotes.ts`）：它把
`venue:ticker` 翻译成宿主 `HostFeed` 的一次读取，与图表共用同一份工作区 settings
（代理、启用的 venue）和同一个按根缓存的行情实例。价格/涨跌幅来自最近两根日线，
分时来自最近 48 根分钟线；缓存命中、限速、单飞都在 `HostFeed` 里，自选不会成为
绕过服务面的第二条出站路径。没有对应 venue 的 `instrumentId` 会得到明确的
`quote-failed`，而不是模拟数字。

子插件的类型入口是 `src/client/service.ts`（`export type *` only）。它没有发布为
运行期 export：本仓库的子插件在 `tsconfig.json` 里用 `paths` 把它映射到
`../dsh-invest/src/client/service.ts`，与 `dsh-invest` 主入口一致。任何
value-import 都会把核心打进子插件产物（两份注册表），构建期由
`tests/build/watchlist-entry.spec.ts` 拦下。

### dataset 数据面

venue 面回答「某只标的的 K 线」，dataset 回答「一份**命名、参数化**的 JSON」——
排行榜、涨跌家数、资金流、资讯列表、首页布局这类没有 symbol/timeframe 轴的数据。
两者共用同一个 WS、同一套缓存纪律，但身份与读路径分开。

**宿主注册**（`ctx.invest`，全部动态注入；缺了只少数据，不让插件 pending）：

```ts
/** 一次上游读取：核心负责缓存/单飞/超时/载荷上限，provider 只管拿数。 */
async function read({ port }: DatasetReadContext): Promise<unknown> {
  return { rows: [] };
}

const provider: DatasetProvider = {
  id: 'eastmoney:hot-stocks',                 // <plugin>:<local>，两段都小写
  title: { zh: '热门股票', en: 'Hot stocks' },
  description: { zh: '按涨跌幅排序', en: 'Ranked by change' },
  minIntervalMs: 30_000,                      // 可选；核心取 max(5s, 这个值)
  cacheTtlMs: 30_000,                         // 可选；读缓存的 TTL
  read,
  // 上游自己推数据时才实现；不实现就由宿主按地板轮询 read。
  subscribe({ minIntervalMs, port, signal }, emit) {
    const timer = setInterval(() => { void read({ params: {}, port, signal }).then(emit); }, minIntervalMs);
    return { stop: () => { clearInterval(timer); } };
  },
  classifyError(error) { return 'upstream-error'; },  // 可选，折成数据面码
};

ctx.inject(['invest'], (injected) => {
  const seam = injected.get('invest') as InvestSeam;
  return seam.provideDatasets([provider]);
});
```

规则：

- **id 只注册一次**：批量注册 all-or-nothing（批内/批外重复都整批拒绝）；disposer
  带身份检查，只删自己那一条。撤销会通知宿主停掉该 id 的活跃上游。
- **参数先规范化再当身份**：键序无关；根必须是普通对象；≤2048 字节、≤8 层；不是
  JSON 的值直接拒绝（`bad-request`），不截断。缺省 / `null` / `{}` 是同一份身份。
- **地板与上限**：轮询不低于 5s（`DATASET_FLOOR_MS`；`control: true` 为 0，布局这类
  控制数据用它）。读缓存按 `cacheTtlMs`（同样不低于 5s，`control` 为 0）、同键单飞、
  8s 超时；单份载荷默认上限 512 KiB，超限是失败，不静默丢字段。
- **页面只看推送**：`/dsh-invest/market` 这条唯一 WS 新增 `kind: 'dataset'` 帧
  （行情帧不带 `kind`，缺省即 market）；订阅帧 `{ op:'subscribe', kind:'dataset',
  dataset, params? }`，`refresh` 让宿主重读一次。上游没有推送能力时由宿主按地板
  轮询，页面这一侧仍然是推送 —— **不要**在卡片里自己 `setInterval` 或 `fetch`。
- **浏览器面**：`ctx.invest.data`（`InvestWorkbenchServiceLike.data`）只有
  `subscribe(dataset, params, onData, onError?, onStatus?)` / `refresh` / `peek` /
  `status`，**没有 `read`**。同一 key 的 N 个订阅共用一个上游；全零后 1s 宽限再停；
  页面隐藏时摘掉订阅但保留最后一份值（`peek` 同步可读，不发请求）。
- **诊断**：`GET /dsh-invest/datasets`（目录投影：id/title/params/control/
  minIntervalMs/hasSubscribe）与 `GET /dsh-invest/datasets/:id?params=...`
  （读一份，与 WS 的读路径同一套缓存/单飞）。`/health` 里带 dataset 计数。

`Kind: 'dataset'` 的帧与市场帧共用一条连接与重连逻辑，所以「页面只挂一条上游连接」
这条约束在加了一整类数据之后仍然成立。

### 场景化选择

一个**场景**是应用插件声明的语义槽位：稳定 id、载荷版本与运行时 `validate`。
provider 自荐「我能以这个版本供这个场景」；核心按场景记账（耗时/成功率/失败码），
用确定性打分 + 探测配额选下一个源，并支持一次顺序回退。核心不认识“全球快照”这类
应用语义 —— 它只维护场景表、绑定表、样本与选择器。

```ts
// 应用侧（host 半）：声明场景；validate 是载荷契约的唯一运行时判据。
const dispose = ctx.invest.provideScene({
  id: 'market:global',
  version: 1,
  title: { zh: '全球行情', en: 'Global quotes' },
  validate: (data) => (isGlobalPayload(data) ? true : '形状不对'),
  // accept / order 可选：只能收紧自荐，不能凭空增加候选。
});

// provider 侧：自荐绑定（旧核心没有这个方法时跳过，dataset 仍可直连）。
ctx.invest.provideSceneBinding({
  scene: 'market:global', sceneVersion: 1,
  source: 'sina:global', plugin: 'dsh-invest-provider-sina',
});
```

- **选择在宿主**：客户端订阅场景 id（与 dataset 同形）；hub 在每次 poll 时选源，
  帧里带 `source` 与可选的 `degraded`。同一场景的多个参数各自一个 topic。
- **样本落全局库** `$DSH_HOME/invest/selection.sqlite`：每 `(scene, version, source)`
  最近 200 条、总 2 万行、14 天；热路径只读内存投影，5s 批量落盘。坏库改名 `.bad`
  后重建，打不开就降级为内存。
- **失败开**：场景未注册按 dataset id 解析；零候选回 `not-covered`；候选被排除光了
  忽略排除；全熔断仍选最不坏的；有 last-good 时不现场回退。
- **诊断**：`GET /dsh-invest/scenes` 给出权重、样本数、成功率、p50、熔断与理由；
  `PUT /dsh-invest/scenes/:id/exclude` 设置或取消排除。插件页的
  「场景选择」段用的就是这两条。
- **部署保险丝**：`sceneSelection: 'auto' | 'declared'`（默认 `auto`）。`declared`
  只按 `order`/自荐顺序取第一个，不探测、不熔断、不回退。
- **不做旧宿主兼容**：场景 id 只发给带 `scenes` 能力的核心；应用包的
  `peerDependencies` 要钉住首个带 `provideScene` 的版本。
- **候选可用性（D-20）**：`SceneBinding.available` 可以自报 Token/API Key 是否已配置；
  返回 false 的候选不进选择、不记样本、不熔断。全部候选都 false 时场景返回
  `unconfigured`，市场卡片据此默认隐藏（`useDataset` 的独立状态 / `SectionBody`）。
- **详情与 bars（M6）**：详情 `news` / `announcements` / `depth` 与
  `bars:history` 也走同一套账本，但它们是 **core-owned** 场景：候选来自 manifest
  的 `detail` 切面与目录的 venue 表，不新增 `provideSceneBinding`。详情仍按
  `priority` 链回退（`profile` 合并式不参与）；bars 每个上游失败最多换一个 venue，
  湖/缓存命中不记样本、空 bar 页不回退；bars 统计按**可互换分组**拆成
  `bars:history:<plane>` —— 分组由 provider 在 `history.caps.planes` 里声明
  （`stock:cn` / `stock:us` / `etf:cn` …），缺省是市场键；测试网这类非真实行情
  标 `synthetic`，不进分组也不参与裸标的的自动选源。详情载荷在记账前做基本形状校验，
  坏载荷记 `malformed` 且不写正缓存。`/scenes` 会多出这些平面的读数，
  `/health.scenes.registered` 也把它们算进去。候选可用 `available` 声明“Token/Key 未配置”
  并用 `supports` 声明“这组参数不归我供”；hub 订阅时会先拿 configured 快照，全不可用
  直接发 `unconfigured`，补完配置后照常恢复。

### provider 一致性套件（`dsh-invest/testing`）

数据源/交易所插件可以用同一份纯数据检查验收 manifest，不需要先接宿主：

```ts
import { describe, it } from 'vitest';
import { describeVenue, type ExistingVenue } from 'dsh-invest/testing';

const existing: ExistingVenue[] = [];
for (const manifest of myManifests()) {
  const known = [...existing];
  for (const check of describeVenue(manifest, { existing: known })) it(check.name, check.run);
  existing.push({ id: manifest.id, markets: [] });
}
```

子导出自带类型（`lib/testing.d.ts`），provider 的 `tsconfig` 不需要再把核心源码目录
当类型 ABI。传 `existing` 才会检查跨 manifest 撞 id（V1）。

`describeVenue(manifest)` 返回 12 条独立检查：注册期校验（V1–V7）、marketKey、
caps ⊆ markets、history 周期、stream `connKey`/`unwatch`、detail sections、
lake ⊆ history、execution/adapter 闭集、图标 sanitize、caps 纯数据、双语 label。
`assertVenue(manifest)` 一次跑完并把所有失败列在一条消息里。套件不建连接、不打网络、
不造定时器。

## 会话绑定

宿主按 DSH 会话分发 `invest_action` 动作。浏览器通过 `/dsh-invest/mux` 报告当前会话和工作区，行情、自选和页面动作共用这条连接。两个标签页可以分别绑定不同会话。在同一页面切换会话时，浏览器会更新绑定，截图等需要页面的动作只发给对应会话。

<a id="d-20"></a>
## 动作的三类（哪些真的需要前端）

每个动作声明的 `class` 决定「没有画着本会话的页面时还能不能执行」：

| class | 例子 | 没有页面时 |
|---|---|---|
| `render` | `chart.screenshot` | 失败（`client-unavailable`）：结果只存在于渲染里，后台无法复现 |
| `display` | `chart.set_instrument` / `set_timeframe` / `apply_script` | 照常执行并落盘；前端只是展示面，用户打开图表页就能看到 |
| `headless` | 账户/策略/Executor Session/交易/设置、`chart.get_state` / `list` / `run_script` | 照常执行，没有前端展示面 |

于是**后台会话不需要切到前台**：除截图外，`invest_action` 的调用都不要求面板开着，
也不要求窗口停在发起调用的那个会话上。`list_actions` 仍会**顺手**把面板摆出来，但
那是展示建议；摆不开只会在结果里多一句 `reminder`，不阻塞任何动作。

前端**订阅**这类动作：宿主在 `display` 动作成功后沿实时通道推一帧 `display`（只带动作名，
不带文档），页面收到后重读**自己那张图**，把市场与脚本指标跟上去 —— 所以后台改完，
用户眼前那张图也会自己刷新。没有页面时通知静默，状态照样落盘；下次挂载时页面会按文档
校准活动 cell 的市场，并补上根文档里的脚本指标。

`display` 通知是**建议**：页面读失败只给一句可读告警，不改写一次已经成功的动作结果。

⚠️ `chart.run_script` / `apply_script` 的 bars 来自**宿主行情面**（与图表状态行同一条
流水线），不保证与用户屏幕上那一段逐根相同；返回里的 `bars` 字段让这件事可核对。

## 开发

```bash
pnpm install
pnpm run build          # lib/index.js(host, esm) + lib/client.js(browser, ModuleLoader 包装)
pnpm run test           # vitest：host 走 node、浏览器半走 jsdom + 真 React 渲染器
pnpm run typecheck      # tsc --noEmit（src + tests；esbuild 只打包、不做类型检查）
pnpm run verify         # 用替身宿主验证两半**产物**的接线（发布前必跑）
pnpm run verify:plugin  # 包可用性（清单 / ModuleLoader id / 外部依赖 / 打包内容）
pnpm run check          # 产物语法检查（node --check）
pnpm run check:all      # 一条命令跑齐上面全部（prepublishOnly 与 CI 用的就是它）

pnpm run dev:watch      # esbuild 监听两半，并说明「该重启 dsh」还是「刷新页面」
pnpm run dev:web        # 重启 dsh web（先杀旧实例），打印带 token 的 URL
pnpm run dev:register   # 把本包目录（packages/dsh-invest）注册到 profile（默认 web，DSH_PROFILE 可覆盖）
```

详见 [CONTRIBUTING.md](https://github.com/LinXueyuanStdio/dsh-invest/blob/main/CONTRIBUTING.md) 与 [AGENTS.md](https://github.com/LinXueyuanStdio/dsh-invest/blob/main/AGENTS.md)。

### 三条验证链的分工

| 命令 | 跑什么 | 回答的问题 |
|---|---|---|
| `pnpm run test` | vitest + jsdom，import `src/**` | **行为对不对**：真渲染、服务到达时序、双语、偏好、错误边界 |
| `pnpm run verify` | 替身宿主跑 `lib/**` | **产物接对没有**：banner id、席位 key、`apply` 的清理、路由与访问门 |
| `pnpm run verify:plugin` | `pnpm pack` | **用户装得上吗**：清单自洽、外部依赖已声明、包内容完整 |

`verify` 那层的替身**刻意不装 React 渲染器**（只提供 `createElement`/`Component`），
所以渲染断言只在 `test` 那层 —— 在替身环境里写渲染断言只会得到恒真的假绿灯。

`pnpm run build` 包含五项**预构建自检**，可提前发现以下问题。

1. CSS 模板里有游离反引号（会让 esbuild 把 CSS 当 TS 解析并报出指不到病根的语法错）；
2. 重复的顶层选择器（后写的静默覆盖前者）；
3. 引用了宿主**不存在**的主题令牌（`var()` 求值失败，整条声明被丢掉，界面悄悄退化）；
4. TSX 里用了但样式表里没有的类名（结构在、样式缺）。
5. JSX 使用了当前文件未定义或未导入的组件。

`pnpm run verify` 把两半产物当纯产物、用替身契约真的调用一次：host 的路由与访问门、
`apply` 的注册与清理、`Config` schema 的设置元数据（默认值 / volatile / loose）、
客户端 `__ModuleLoader__` factory、三个席位的注册、阶段 id 序列
（`discover → research → trade → review`，合并生效的判据）、以及**二次挂载守卫真的生效**。
静态检查抓不到「banner id 写错」「席位 key 写错」这类问题，只有调用一次才行。

`pnpm run test` 补的是替身环境结构上抓不到的那一层：真 React 渲染、服务晚到时已渲染的
界面重渲染、偏好开关、错误边界与重试、以及命名空间未被服务时不画设置卡片。

发布时 `prepublishOnly` 会先跑整条 `check:all`（构建 → 类型 → 产物语法 → 产物行为 →
行为测试 → 包可用性），所以 npm 上的产物一定是新鲜且验过的。

### 目录

```
src/index.ts                  host 半：路由 + apply
src/config.ts                入口配置 schema（Plugins 页表单的真源）
src/shared/prefs.ts          偏好的运行时单一真源（字段名 / 取值 / 默认值）
src/shared/stages.ts         阶段模型（双语，双半共享的单一真源）
src/shared/locale.ts         语言 id 与双语文案类型
src/client/index.ts          浏览器半：注册 tab + 接语言与设置
src/client/components/       界面组件（面板 / tab 根 / 设置卡片 / 错误边界）
src/client/settings.ts       偏好 store（同步、乐观回显、回滚）
src/client/styles.ts         作用域化样式表（容器查询）
src/client/types.ts          宿主契约的最小结构重述
locale/{zh,en}.json          插件展示元数据（插件管理页读它）
scripts/build.mjs            构建 + 五项预构建自检 + 产物自检
scripts/esbuild-config.mjs   两半的 esbuild 配置（build 与 watch 共用）
scripts/verify.mjs           两半产物的接线验证
scripts/verify-plugin.mjs    包可用性验证
scripts/{watch,web,register}.mjs  开发闭环
tests/                       vitest（host / client 两个项目）
cordis.patch.yml             在 profile 里插入插件行的 bundle patch
```

## 诊断行情流量

在已认证的本机会话中查看 `GET /dsh-invest/health` 返回的 `traffic` 字段，按主机和路由检查最近一分钟的请求数和响应字节数。要从代理一侧估算下载量，可在仓库根目录运行下方命令。持续时间短于 0.4 秒的连接可能漏计。

```bash
node scripts/tools/measure-egress.mjs --host fapi.binance.com --seconds 60
```

**这两个数字量的不是同一样东西,别拿它们对账**:`/health` 的 `traffic` 记的是
**解压之后**的字节(它回答「我们读进内存多少」,所以 `GET /fapi/v1/exchangeInfo`
在那里依然是 1.17 MB 量级,这是对的);代理侧的 `measure-egress.mjs` 记的是**线上**
字节(gzip 之后,52 KB 量级)。要看「省了多少」看代理那一侧;要看「我们在读什么」
看 `/health` 按 route 的分布。

代理通道的压缩链断了的判据是:**代理侧**同一条 route 的字节数回到 1 MB 量级
(说明 `accept-encoding` 没发出去或响应没解压,见 `proxy.ts` 的 `withAcceptEncoding`
与 `decodeBody`)。

改完之后各场景的参考值(同一条代理、同一个工作区):

| 场景 | 目标 |
|---|---|
| 投资面板关闭、没有 Executor Session | ≈0 |
| 打开一张图 | ≤2 MB/min |
| 一个 Executor Session 在跑(26 标的) | ≤5 MB/min |

### 为什么会失控(2026-11 实测的三条)

1. **代理通道没有 gzip**。`requestOver` 原先不带头,永续的 `exchangeInfo` 一次
   1.17 MB;补上 `accept-encoding: gzip` 后同一份 52 KB。
2. **10 秒超时 + 失败不缓存**。大包在慢链路上必然超时,而失败不进缓存、没有退避,
   5 秒一轮的调用方于是把它变成永久重试。现在是「失败负缓存 + 指数退避(2s→60s)
   + 每 host 并发 6」。
3. **同一序列被订阅两遍、读四五遍**。盯盘与浏览器推送各建一条 WS;图表/自选/盯盘
   各读一次上游。现在一条序列一条上游(`live-registry.ts`),读走共享面
   (`shared-feed.ts`):内存 → 实时尾巴 → 行情湖 → 上游,只有最后一档花流量。

## 设计取舍

- **`sidebarRightTabs` 走动态 `ctx.inject`，不写进静态 `inject`。** cordis 的静态
  `inject` 只有「必需」一种语义：声明了就必须等到位，而等待会挡住整条客户端启动链
  （表现是整个 Web UI 起不来）。右侧栏服务真会来，只是比 `apply` 晚 ——
  `ctx.get()` 采样一次会漏（服务晚到就永远不注册且不报错），动态注入才同时对。
  `slots` 是外壳核心服务，留在静态 `inject` 里，这样 `ctx.slots` 是合法的属性访问。
- **样式表每个顶层选择器都是 `.dsh-invest-*` 类。** 这是宿主界面里的一个面板，
  裸元素选择器或与宿主撞名的类会污染整个 DSH。响应式走**容器查询**而不是视口
  media query：面板是侧栏里的一列，宽度跟随折叠与拖拽，而视口在这个过程中一动不动。
- **依赖三个宿主 UI peer，范围 `>=0.2.2-rc.1`。**
  声明它们就等于让 harness 的插件兼容预检开始审查本插件，这也是唯一能表达「低于下界不装」
  的方式；代价是低版本宿主上 **静默不加载**（见「宿主版本要求」一节）。服务面仍然全走可选接缝、在使用点再证形状；
  原语只在真的用得上时才 value-import（窗口的关闭图标、通知的图标与关闭按钮），而且**必须**
  是真 import —— 只声明 peer 而不使用，等于让预检开始读我们却换不到任何东西。`dockkit`
  目前没有使用（只出现在 `package.json` 的 peer/dev）。
- **`ctx.inject` 不会为一个可选能力停下。** `sidebarRightTabs`、`locale`、`configForms`
  全是延迟注入，用之前再证形状；缺了只是降级（没有 tab / 界面走英文 / 用默认偏好），
  而不是让 fiber 一直 pending。
- **按需订阅行情。** 浏览器通过 `ctx.invest.data` 订阅场景，宿主负责选源与回退。
- **两侧共享一份阶段模型，且它是双语的。** 各写一份的代价落在漂移上：漂移只在界面上看得见、在代码里看不见。领域文案留在模型里（不进界面字典），
  因为那份模型同时是 HTTP 契约 —— 见 [COMPATIBILITY.md](https://github.com/LinXueyuanStdio/dsh-invest/blob/main/COMPATIBILITY.md) 的 locale 协议。
- **静态 inject 之外的每个服务都要能在缺席时工作。** 新增能力时先问「没有它界面还能用吗」；
  能，就走动态注入 + 降级 + 一条测降级路径的用例。

## ⚖️ 许可证

核心采用 [MIT](https://github.com/LinXueyuanStdio/dsh-invest/blob/main/packages/dsh-invest/LICENSE)，第三方依赖见[声明清单](https://github.com/LinXueyuanStdio/dsh-invest/blob/main/packages/dsh-invest/THIRD-PARTY-NOTICES.md)。Pine 引擎由 [`dsh-invest-pine`](https://github.com/LinXueyuanStdio/dsh-invest/tree/main/packages/dsh-invest-pine) 独立发布，采用 AGPL-3.0-only。
