# e2e —— 真实 DSH 页面里的用户故事

一个文件夹 = 一个套件。套件里放的是 `scripts/e2e/run.mjs` 起一台隔离 DSH 之后，
Playwright 在**真页面**上点出来的轨迹；组件行为与产物接线由 `packages/*/tests`、
`verify` 负责，这里不重复。

## 目录分层

```
e2e/
├─ apps/                           apps/dsh-invest-app-*
│  └─ dsh-invest-app-industry-chain/ dsh-invest-app-world/
├─ packages/                       packages/dsh-invest-* 与核心面
│  ├─ asset/ calendar/ chart/ download/ home/ market/ me/ schedule/
│  ├─ stock-detail/ executor-session/ session-panel/ watchlist/
│  └─ core/{stream, mux, ui}/
├─ integrations/                   integrations/dsh-invest-provider-*
│  └─ dsh-invest-provider-<name>/
│     ├─ ui/                      插件页 / 设置 / 账户 / 下单 / 自选
│     ├─ data/                    直接打 router / data / datasets 的取数故事
│     └─ venues/<venue-id>/       「搜到 → 点中 → 画出 K 线」
├─ install/{core,upgrade,platform,mirror}/  安装与跨平台验证
├─ journey/{workbench,onboarding,domestic}/  用户路径、首次引导与国内用户
├─ docs/                          文档配图
├─ performance/                    资源账单
├─ support/                       跨套件共用动作：导航/图表/自选/行情/首页/我的/详情/设置/provider 故事
├─ reporters/                     Playwright 自定义 reporter（生成 job summary 的紧凑结果）
├─ fixtures/                      mock 上游与脚本化模型
└─ README.md
```

`packages/core/ui/` 是核心插件详情页（通用/回放/代理分组、外部链接）与首页搜索面板的
价格/走势，它不在任何其它套件的目录下，所以单独登记成 `packages-core-ui`。

## 真实行情与跳过条件

需要 Binance 公网行情的用例在操作前调用 [requireServices](./support/upstream.ts)，
例如现货 K 线用 `await requireServices('spotData')`，纸面撮合还要 `spotStream`。
provider 故事在 `services` 声明。现货、U 本位和币本位各自检查 REST、所需的
WebSocket 握手或历史归档。空态、布局、语法检查等纯功能用例不调用探针。
同一故事里能独立运行的功能和行情断言分开写。

[探针](./support/availability.ts)直连公开端点。单次最多 8 秒，网络错误复查一次，
同一 worker 内复用结果 60 秒。仅明确的连接故障、服务限制或网关不可用允许跳过。
CI 摘要列出用例、服务和原因。TLS 校验失败、错误路径、无效响应和探测通过后的
产品错误均应报错。不要用宿主报错、空数据或断言超时推断网络不可达。
探针的离线单测用 `node --test scripts/e2e/upstream.test.mjs` 运行。

## 套件

套件 id 就是目录相对 `e2e/` 的路径，把 `/` 换成 `-`（例：`packages/core/mux` →
`packages-core-mux`，`integrations/dsh-invest-provider-longbridge` →
`integrations-dsh-invest-provider-longbridge`）。路径的第一段是分组名（`apps`、`packages`、
`integrations`，以及各跨包目录），手动触发时 `suites` 填分组名会把整组套件一起
放进矩阵并行。

### apps/

目录名与 `apps/` 下的应用包全名一致。手动触发 E2E 时，`suites=apps` 选中所有应用，
`suites=apps-dsh-invest-app-world` 只选世界应用。

| 套件（CI id） | 目录 | 回答什么 | 需要 |
|---|---|---|---|
| `apps-dsh-invest-app-industry-chain` | [`apps/dsh-invest-app-industry-chain/`](./apps/dsh-invest-app-industry-chain/) | 产业链工艺图、公司与原料联动、展开面板 | 公网（多市场目录和行情） |
| `apps-dsh-invest-app-world` | [`apps/dsh-invest-app-world/`](./apps/dsh-invest-app-world/) | 世界页：可旋转地球、默认自动播放、悬停联动、国家档案、对比与着色 | World Bank 实时数据与重试，交互用固定 WDI 帧，国界取本地 Natural Earth |

### packages/

| 套件（CI id） | 目录 | 回答什么 | 需要 |
|---|---|---|---|
| `packages-watchlist` | [`packages/watchlist/`](./packages/watchlist/) | 自选表、分组、表格设置、A 股源 | 公网（腾讯） |
| `packages-core-mux` | [`packages/core/mux/`](./packages/core/mux/) | 订阅平面：一页一条 `/dsh-invest/mux`、自选不再轮询报价 | 公网（Binance/腾讯） |
| `packages-core-stream` | [`packages/core/stream/`](./packages/core/stream/) | 合并推送：宿主只挂一条上游连接 | 公网；起本地 CONNECT 代理 |
| `packages-core-ui` | [`packages/core/ui/`](./packages/core/ui/) | 投资核心插件详情页的偏好分组、更新通道、外部链接；首页搜索行的价格与走势 | 公网（新浪 A 股） |
| `packages-asset` | [`packages/asset/`](./packages/asset/) | 资产页：账户空态、策略组合、空持仓 | 无（自己建 paper Executor Session，不启动） |
| `packages-market` | [`packages/market/`](./packages/market/) | 行情页：分区、真实指数/全球行情、窄栏 | 公网（腾讯/新浪；东财可选） |
| `packages-chart` | [`packages/chart/`](./packages/chart/) | 图表 tab、布局、标的选择 | 公网 |
| `packages-executor-session` | [`packages/executor-session/`](./packages/executor-session/) | 交易页、策略/Executor Session、下单与审批 | 公网；agent 那条用脚本化模型 |
| `packages-session-panel` | [`packages/session-panel/`](./packages/session-panel/) | 会话面板分区按工作区内容显隐 | 脚本化模型 |
| `packages-stock-detail` | [`packages/stock-detail/`](./packages/stock-detail/) | 标的详情的资讯/简况/盘口/分时与状态 | 默认 `page.route` 注入；东财分时用本地替身；真实源 opt-in |
| `packages-download` | [`packages/download/`](./packages/download/) | 执行器的数据下载全形状：1 年 / 全史 / 6 个月 / 多周期 / 多标的 | binance 公网 + ccxt mock；全矩阵用 `DSH_E2E_DOWNLOAD_MARKETS` 扩 |
| `packages-home` | [`packages/home/`](./packages/home/) | 首页：发现页卡片网格/详情栈/自定义布局/搜索，以及 OAuth 登录 | 公网（东财/腾讯/新浪；Viben 走 mock） |
| `packages-calendar` | [`packages/calendar/`](./packages/calendar/) | 日历翻周、筛选、发现卡片导航与 IndexedDB 回放 | 固定场景帧，真实浏览器缓存 |
| `packages-me` | [`packages/me/`](./packages/me/) | 「我的」收口页与二级页：页头统一、深色底色、390px 窄屏 | 无（只用本地页面与路由） |
| `packages-schedule` | [`packages/schedule/`](./packages/schedule/) | 事件提醒：发车板 → 详情页（执行历史与命中）→ 编辑器；价格预警的穿线、outbox 消息页、toast 与暂停；深色与 390px | 无（事件提醒与价格预警由故事自己建） |

### integrations/

每个 provider 目录各一个套件；目录名就是它的 npm 包名 `dsh-invest-provider-<name>`。
`needs` 里的凭据缺失时，`plan` job 会跳过整个套件。

| 套件（CI id） | 目录 | 回答什么 | 需要 |
|---|---|---|---|
| `integrations-dsh-invest-provider-alpaca` | [`...provider-alpaca/`](./integrations/dsh-invest-provider-alpaca/) | 美股 5m | `APCA_API_KEY_ID` + `APCA_API_SECRET_KEY` |
| `integrations-dsh-invest-provider-binance` | [`...provider-binance/`](./integrations/dsh-invest-provider-binance/) | Binance 现货与 COIN-M 行情 | 公网 |
| `integrations-dsh-invest-provider-ccxt` | [`...provider-ccxt/`](./integrations/dsh-invest-provider-ccxt/) | CCXT 长尾所：图表、Key、下单、自选 | 默认 mock；真实公网 opt-in |
| `integrations-dsh-invest-provider-eastmoney` | [`...provider-eastmoney/`](./integrations/dsh-invest-provider-eastmoney/) | 东方财富 ETF 行情 | 公网 |
| `integrations-dsh-invest-provider-finnhub` | [`...provider-finnhub/`](./integrations/dsh-invest-provider-finnhub/) | 目录、报价、简况、新闻与免费 dataset | `FINNHUB_API_KEY` |
| `integrations-dsh-invest-provider-fmp` | [`...provider-fmp/`](./integrations/dsh-invest-provider-fmp/) | EOD 图表与自选 | `FMP_API_KEY` |
| `integrations-dsh-invest-provider-futu` | [`...provider-futu/`](./integrations/dsh-invest-provider-futu/) | 港股 5m | 默认本地 OpenD 替身，`FUTU_E2E=1` 连真实网关 |
| `integrations-dsh-invest-provider-infoway` | [`...provider-infoway/`](./integrations/dsh-invest-provider-infoway/) | 美股目录与日线，以及插件详情页 | 公网；缺少 `INFOWAY_API_KEY` 时 venue 故事自己 skip |
| `integrations-dsh-invest-provider-kalshi` | [`...provider-kalshi/`](./integrations/dsh-invest-provider-kalshi/) | Kalshi 预测市场下单、改单、撤单 | 本地替身 |
| `integrations-dsh-invest-provider-longbridge` | [`...provider-longbridge/`](./integrations/dsh-invest-provider-longbridge/) | 长桥行情与账户 | 长桥 token |
| `integrations-dsh-invest-provider-polygon` | [`...provider-polygon/`](./integrations/dsh-invest-provider-polygon/) | 美股 5m | `POLYGON_API_KEY` |
| `integrations-dsh-invest-provider-polymarket` | [`...provider-polymarket/`](./integrations/dsh-invest-provider-polymarket/) | Polymarket 预测市场行情 | 公网 |
| `integrations-dsh-invest-provider-sse` | [`...provider-sse/`](./integrations/dsh-invest-provider-sse/) | 上交所 ETF | 公网 |
| `integrations-dsh-invest-provider-szse` | [`...provider-szse/`](./integrations/dsh-invest-provider-szse/) | 深交所 ETF | 公网 |
| `integrations-dsh-invest-provider-tdx` | [`...provider-tdx/`](./integrations/dsh-invest-provider-tdx/) | 通达信盘后数据的下载与选源 | 公网 |
| `integrations-dsh-invest-provider-tencent-finance` | [`...provider-tencent-finance/`](./integrations/dsh-invest-provider-tencent-finance/) | 腾讯 A 股 | 公网 |
| `integrations-dsh-invest-provider-tiingo` | [`...provider-tiingo/`](./integrations/dsh-invest-provider-tiingo/) | 美股 5m | `TIINGO_API_KEY` |
| `integrations-dsh-invest-provider-tushare` | [`...provider-tushare/`](./integrations/dsh-invest-provider-tushare/) | TuShare A 股（沪市） | `TUSHARE_TOKEN` + `TUSHARE_E2E=1` |
| `integrations-dsh-invest-provider-twelvedata` | [`...provider-twelvedata/`](./integrations/dsh-invest-provider-twelvedata/) | 美股 5m | `TWELVEDATA_API_KEY` |
| `integrations-dsh-invest-provider-yahoo` | [`...provider-yahoo/`](./integrations/dsh-invest-provider-yahoo/) | 美股/港股/A 股三档周期 | 公网 |

### 跨包目录

| 套件（CI id） | 目录 | 回答什么 | 需要 |
|---|---|---|---|
| `install-core` | [`install/core/`](./install/core/) | 核心独立使用、逐步安装腾讯和 TuShare、有无市场偏好时的首图 | npm 依赖、腾讯公网行情、TuShare 本地替身 |
| `install-mirror` | [`install/mirror/`](./install/mirror/) | **国内用户身份**：从 npmmirror 装已发布的 `dsh-invest-workbench`，打开投资面板并拿到 A 股报价 | 公网 + npmmirror + Chrome |
| `install-platform` | [`install/platform/`](./install/platform/) | **跨平台烟测**：各平台的投资面板与工作区路径，Windows 盘符工作区的执行会话落盘 | 无 |
| `install-upgrade` | [`install/upgrade/`](./install/upgrade/) | **工作台版本安装**：把当前源码打成下一补丁版本，像正式包一样安装到干净 profile 并加载 | Linux、macOS、Windows；公网 |
| `journey-domestic` | [`journey/domestic/`](./journey/domestic/) | **国内用户身份**：zh-CN / Asia/Shanghai，中文导航、红涨绿跌、A 股行情与自选 600519 | 公网（腾讯） |
| `journey-onboarding` | [`journey/onboarding/`](./journey/onboarding/) | 首次引导：首开弹窗、问卷、跳过与重开 | 无（只用本地引导状态） |
| `journey-workbench` | [`journey/workbench/`](./journey/workbench/) | 新用户路径：装包后入口、首跑、看盘、自选、建策略、纸面盘、复盘 | 公网（行情）+ 本地 mock Viben |
| `rsi` | [`rsi/`](./rsi/) | 递归自我改进闭环：Token Plan 登录 → 连接交易所 → 实盘会话 → Agent 联建/切模型/下单平仓 → 收益 → 续费 | 无（Token Plan 与 ccxt 都是本地替身） |
| `performance` | [`performance/`](./performance/) | 资源账单：启动 → 打开投资 tab、5000 行自选的空帧/滚动/隐藏、隐藏页行情停推 | 无（数字随机器负载抖动，只做对比） |
| `docs` | [`docs/`](./docs/) | 文档配图：每篇 md 一条，截图写进 `apps/docs/content/_screenshots/` | 公网 + Chrome |

整合包（`integrations/`）的索引、`ui/data/venues` 的落位规则和每个源的已知跳过，
见 [`integrations/README.md`](./integrations/README.md)。

CI 的套件清单只有一份，在 [`.github/workflows/e2e.yml`](../.github/workflows/e2e.yml)
的 `SUITES` 里；上表是索引，**两边不一致时以 CI 为准**。`plan` job 会扫描磁盘上的
所有 `*.spec.ts`，逐个核对它是否落在某个已登记的 `path` 下，漏登记会让它直接 `exit 1`。

CI 的 `e2e` job 是「套件 × 平台」矩阵：全部套件在 Linux（`ubuntu-latest`）、
macOS（`macos-latest`）、Windows（`windows-latest`）上各跑一次。手动触发时
`suites` 可填 `all`、分组名或具体套件 id，`platforms` 可填 `all` 或
`linux,windows` 收窄；本地 `pnpm run e2e` 只跑当前平台。

自动交易的设计笔记不在 e2e 里：它在 [`docs/trading/README.md`](../docs/trading/README.md)。

## 用户身份

`e2e/support/personas.ts` 定义「这次跑的是谁」。现在只有 `DOMESTIC`（国内用户）：

| 维度 | 国内用户 | 钉在哪 |
|---|---|---|
| 界面语言 | `zh-CN` | 故事里 `test.use(DOMESTIC.browser)`；一级导航必须是中文 |
| 时区 | `Asia/Shanghai` | 同一份 `test.use`；A 股/分时的本地时间按北京时间算 |
| 装包来源 | `https://registry.npmmirror.com` | `DSH_E2E_INSTALL=mirror`（见 `install/mirror/`） |

身份的两条护栏：

1. **发布前**：`node scripts/release.mjs verify-mirror` 把 tarball 解成 workspace 成员，
   用 pnpm 从 npmmirror 装一遍并再跑 `--frozen-lockfile`（用户更新时 pnpm 会按
   `minimumReleaseAge` 校验整份锁文件）。版本在镜像上缺失会在这里红。
2. **发布后**：`install-mirror` 套件安装 npmmirror 上已发布的 workbench 并打开页面，
   证明「镜像用户装得上、打得开」；产品面的中文/红涨绿跌/A 股由 `journey-domestic` 套件覆盖。

## 规则

- **新增套件**：建目录，写 `NN-*.spec.ts` + `README.md`，把目录登记进 CI 的 `SUITES`。
  套件自己的点击动作放 `helpers.ts`；跨套件会复用的动作放 `e2e/support/`（见下表）。
  缺登记会让 CI 红或者让它静默不跑。
- **新增 provider 故事**：先看 [`integrations/README.md`](./integrations/README.md) 的
  落位规则 —— `venues/<venue-id>/`（搜到→点中→画 K 线）、`data/`（直接打路由）、
  `ui/`（插件页/设置/账户/下单/自选）。目录名就是 provider 的 npm 包名
  `dsh-invest-provider-<name>`。
- **独立 Playwright project**：套件目录有自己的 project 时（如
  `integrations-dsh-invest-provider-ccxt`、`integrations-dsh-invest-provider-longbridge`），
  在 [`playwright.config.ts`](../playwright.config.ts) 里登记即可；CI 的矩阵 job
  只传该套件的目录，Playwright 会按目录筛完项目，不需要再指定 project。
- **命名**：`NN-kebab-slug.spec.ts`；编号只要求**唯一**，不要求连续（历史缺号不用补）。
  测试标题用 `test.describe('US-<N> <中文标题>')`，读故事时应能直接看到用户做了什么。
- **串行**：`workers: 1`，所有故事共用同一份 profile 与工作区。每条故事自己建数据
  （`unique()` 后缀），不要依赖执行顺序。
- **顺序**：`ccxt` 是独立的 Playwright project 且**最后**跑 —— 它会留下交易所连接、账户
  与策略；`longbridge` 也是独立 project，排在它前面。其它 provider 套件都在 `main`
  project 里，各自一个矩阵 job，目录筛选已经把它们分开了。
- **共享入口轨迹**：跨套件动作统一放 [`support/`](./support/)，import 直接指向具体模块
  （导航 → `support/trading.ts`，图表标签 → `support/chart.ts`，自选 → `support/watchlist.ts`，
  provider 故事 → `support/provider-story.ts`，完整表见技能文档）。套件 `helpers.ts` 只留
  这个套件独有的动作。改 support 里的函数签名要全仓搜一遍调用方。
- **公共启动门与引导状态**：干净 `DSH_HOME` 首屏那几层遮蔽只有一份实现 ——
  `support/gates.ts`（宿主登录 / API key / 预览 + 投资首启引导）与
  `support/onboarding.ts`（引导整页/弹窗、`onboarding.json`、浏览器兜底键）。
  直接 import support，新故事别再复制 `Get started`、`onboarding-page` 这一套选择器。`openChart` 默认在导航前抑制引导；**测引导本身**的套件传
  `openChart(page, { suppressOnboarding: false })`，并且只用 `dismissHostGates`
  关宿主门（用完整版会关掉被测对象）。
  会被宿主门挡住的按钮（例如 Plugins 页的插件卡）用 `clickThroughGates`，别自己复制重试循环。
- **公共 fixture**：`fixtures/mock-*.mjs`、`fixtures/scripted-model.mjs` 由
  `scripts/e2e/run.mjs` 注入，别在 spec 里自己起。
- **截图**：一律走 `testInfo.outputPath()`（或 `support/shot.ts` 的 `shot()`），落在
  `artifacts/e2e/results-<RUN_ID>/`；`e2e/*/screenshots/` 已 gitignore，**截图不进仓库**。
  固定路径会在每次运行后改写工作区，旧图还会被当成这次运行的证据。
- **汇总**：`reporters/summary-reporter.ts` 把用例结果写成 `artifacts/e2e/summary.json`，
  `scripts/e2e/summary.mjs` 在 CI 里生成 job summary（环境、通过/失败/跳过/重试统计、
  失败用例与错误，并链接 HTML 报告 artifact）；本地没有 `GITHUB_STEP_SUMMARY` 时打印到终端。
  CI 收尾 job 还会把所有套件的 HTML 报告与压缩后的截图收进 docs 分支的
  `e2e/<run>/`，静态地址是 `https://docs.dsh-invest.com/e2e/<run>/<套件>/<平台>/`；
  trace zip 留在 Actions artifact，不进入静态站；成功运行最多保留 3 个，当前失败
  运行也会保留一份用于排查，旧 run 在超量或超体积时自动删除。
- **正式发布**时 Release 自动启用 `require_full`，手动运行 E2E 也可勾选。完整矩阵中的每个任务都必须有有效报告，
  非预期跳过和重试通过都必须为零。平台不适用和未开启的可选能力（含可选凭据）按
  [文件、原因及环境](../scripts/e2e/policy.mjs)逐项匹配。全部命中豁免的套件显示“全部跳过”。
  上游拒绝、超时、限流、缺少必需凭据、无原因跳过及失败后跳过都会阻断发布。
  普通手动运行会报告这些问题，保留 Playwright 原始退出状态。本地可设置 `E2E_REQUIRE_FULL=true` 和
  `E2E_PLATFORM=linux|macos|windows` 后运行 `node scripts/e2e/summary.mjs` 复核单个任务。
- **隔离**：`scripts/e2e/run.mjs` 用临时 `DSH_HOME` + 临时工作区；不碰开发机 profile。
  host 半改动必须重启 dsh，浏览器半刷新页面即可。

## 跑

前置：`dsh` 在 PATH、本机有 Chrome（配置用 `channel: 'chrome'`）、`pnpm install` 过、
能访问公网。

```bash
pnpm run e2e                                            # build:all + 隔离 DSH + 全部套件
DSH_E2E_PATH=e2e/apps/dsh-invest-app-world pnpm run e2e:run  # 世界应用
DSH_E2E_PATH=e2e/journey pnpm run e2e:run               # 按子目录依次启动隔离宿主
DSH_E2E_PATH=e2e/install/upgrade pnpm run e2e:run       # 自动使用版本化安装
DSH_E2E_PATH=e2e/packages/watchlist pnpm run e2e        # 只跑一个套件
DSH_E2E_PATH=e2e/packages/watchlist/01-open-and-browse.spec.ts pnpm run e2e
DSH_E2E_GREP='US-13' pnpm run e2e:run                   # 已构建过，只重跑
DSH_E2E_KEEP=1 pnpm run e2e:run                         # 保留临时 HOME/工作区
```

`e2e:run` 不会构建：改过 `src/` 却只跑它，测的是旧 `lib/`。

行情缓存跨次复用：临时 HOME 的 `invest/cache`（目录、数据集、K 线）与 `invest/lake`
接到 `.tmp/e2e-cache`，下一次运行直接命中；设置、自选、日志与凭据仍留在临时 HOME。
`DSH_E2E_NO_CACHE=1` 跑冷启动，`DSH_E2E_CACHE_DIR=...` 换目录（CI 用工作区里的
`.e2e-cache` 交给 actions/cache，按套件与平台每周滚动）。两个 e2e 抢同一个目录时，
后到的自动冷启动。e2e 的截图与报告会进入静态站点，原始 trace 留在 artifact，不进入缓存。

## 装一遍（不属于套件矩阵）

矩阵里的套件用 `dsh plugin add <包目录>` 装插件，Node 会从仓库往上走、吃到仓库的
devDependencies —— 某个包**没声明**的运行期依赖照样解析得到，缺声明的回归测不出来。
`packed-install` job（`pnpm run e2e:packed-install`）把当前提交的每个可发布包打成
tarball、装进一个空消费者，再自检：声明的 `dependencies` 都解析得到、宿主半都
`import` 得动、ccxt 的动态加载真能发现长尾。链接目录的套件测不到这三条。

写故事、找截图、失败取证的完整流程见仓库技能
[`.agents/skills/writing-e2e-ui-checks/SKILL.md`](../.agents/skills/writing-e2e-ui-checks/SKILL.md)。

## 历史名字

`stock-detail/` 原名带下划线（`stock_detail`）。`docs/superpowers/` 下的历史计划/规格仍用旧名，命令里的路径需要按上表
替换；已提交过的旧截图在 git 历史里，工作区不再保留。`download-historical-data/` 已随旧下载页一起删除，
历史数据相关故事改在 `e2e/packages/download/` 与 `e2e/packages/executor-session/12-simulator.spec.ts`、
`13-data-ledger.spec.ts`。`providers/` 在 2026-12 拆成
`e2e/integrations/dsh-invest-provider-*/`；`charts/`、`downloads/` 同期改名为
`packages/chart/`、`packages/download/`。`trading/`、`perf/` 再改名为
`packages/executor-session/`、`performance/`。
