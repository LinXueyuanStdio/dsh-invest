# e2e —— 真实 DSH 页面里的用户故事

[本地与 CI 共用的套件清单](../scripts/e2e/suites.mjs) 中的每个路径对应一组 Playwright 故事。
常规运行由 [run.mjs](../scripts/e2e/run.mjs) 启动隔离 DSH，浏览器按用户路径操作，部分用例直接验证宿主返回值或持久化结果。组件行为和产物接线分别由包内单测与 `verify` 验证。

## 目录分层

```
e2e/
├─ apps/                           apps/dsh-invest-app-*
│  └─ dsh-invest-app-industry-chain/ dsh-invest-app-world/
├─ packages/                       packages/dsh-invest-* 与核心面
│  ├─ asset/ calendar/ chart/ download/ home/ market/ me/ schedule/
│  ├─ stock-detail/ executor-session/ session-panel/ valuation/ watchlist/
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
├─ rsi/                            Token Plan 与本地模拟交易闭环
├─ backtest/                       独立 Node 验收脚本，不在套件矩阵内
├─ support/                       跨套件共用动作：导航/图表/自选/行情/首页/我的/详情/设置/provider 故事
├─ reporters/                     Playwright 自定义 reporter（生成 job summary 的紧凑结果）
├─ fixtures/                      mock 上游与脚本化模型
└─ README.md
```

`packages/core/ui/` 是核心插件详情页（通用/回放/代理分组、外部链接）与首页搜索面板的
价格/走势，它不在任何其它套件的目录下，所以单独登记成 `packages-core-ui`。

## 真实行情、受限和跳过

把纯界面、空态、语法检查与依赖实时行情的断言分开。测订阅、撮合或历史行情时，保留实际取数链路。测布局或缓存时可以固定目标帧，报告里写明覆盖范围。

| 场景 | 如何判断 |
|---|---|
| 有独立探针 | 在依赖行情的 test 开头调用 [requireServices](./support/upstream.ts)。现货 K 线用 `if (!(await requireServices('spotData'))) return;`，现货模拟撮合加 `'spotStream'`。provider 故事通过 `services` 声明具体市场的 REST、盘口、成交流或归档。 |
| 探针不可达 | helper 记录 `upstream-restriction` 并返回 `false`，调用方立即结束该条。向读者说明未验证的成功路径。探测通过后缺帧、错误协议或产品请求失败仍需报错。 |
| 无独立探针 | 根据[上游错误判据](./support/upstream.ts)检查状态、错误码与可读说明。UI 用例还要核对目标区域的错误和重试入口。没有证据的超时、空列表、占位符或未知 502 不能当作受限。 |
| 前置条件不适用 | 由 `test.skip` 给出明确原因，按[发布规则](../scripts/e2e/policy.mjs)核对文件、平台、开关或凭据。运行时上游失败不能改成跳过。 |

[探针](./support/availability.ts)单次最多 8 秒，网络错误复查一次，同一 worker 内复用 60 秒。WebSocket 探针只验握手。TLS 校验失败、错误路径和无效响应仍会报错。
离线复核用 `node --test scripts/e2e/upstream.test.mjs scripts/e2e/runner.test.mjs scripts/release/e2e-policy.test.mjs`。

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
| `packages-watchlist` | [`packages/watchlist/`](./packages/watchlist/) | 自选表、分组、表格设置、A 股源 | 腾讯、新浪、Binance 等，动态分组的真实模型用例另需凭据 |
| `packages-core-mux` | [`packages/core/mux/`](./packages/core/mux/) | 订阅平面：一页一条 `/dsh-invest/mux`、自选不再轮询报价 | 公网（Binance/腾讯）与脚本化模型 |
| `packages-core-stream` | [`packages/core/stream/`](./packages/core/stream/) | 合并推送：宿主只挂一条上游连接 | 公网；起本地 CONNECT 代理 |
| `packages-core-ui` | [`packages/core/ui/`](./packages/core/ui/) | 投资核心插件详情页的偏好分组、更新通道、外部链接；首页搜索行的价格与走势 | 公网（新浪 A 股） |
| `packages-asset` | [`packages/asset/`](./packages/asset/) | 资产页：账户空态、策略组合、空持仓 | 本地 paper 会话、组合和报价替身 |
| `packages-market` | [`packages/market/`](./packages/market/) | 行情页：分区、真实指数/全球行情、窄栏 | 常规故事使用公网和固定帧，另有离线与逐源联调模式 |
| `packages-valuation` | [`packages/valuation/`](./packages/valuation/) | 无凭据时的官方估值与配置 TuShare 后的切换 | 官方文件和本地 TuShare 替身 |
| `packages-chart` | [`packages/chart/`](./packages/chart/) | 图表 tab、布局、标的选择 | 公网 |
| `packages-executor-session` | [`packages/executor-session/`](./packages/executor-session/) | 交易页、策略/Executor Session、下单与审批 | 公网；多条会话故事使用脚本化模型 |
| `packages-session-panel` | [`packages/session-panel/`](./packages/session-panel/) | 会话面板分区按工作区内容显隐 | 脚本化模型 |
| `packages-stock-detail` | [`packages/stock-detail/`](./packages/stock-detail/) | 标的详情的资讯/简况/盘口/分时与状态 | 混合固定响应和真实行情，部分用例需凭据或 `DSH_E2E_REAL_DETAIL=1` |
| `packages-download` | [`packages/download/`](./packages/download/) | 执行器的数据下载全形状：1 年 / 全史 / 6 个月 / 多周期 / 多标的 | binance 公网 + ccxt mock；全矩阵用 `DSH_E2E_DOWNLOAD_MARKETS` 扩 |
| `packages-home` | [`packages/home/`](./packages/home/) | 首页：发现页卡片网格/详情栈/自定义布局/搜索，以及 Token Plan 登录、第二源与快讯缓存 | 公网（东财/腾讯/新浪；Viben 走 mock） |
| `packages-calendar` | [`packages/calendar/`](./packages/calendar/) | 日历翻周、筛选、发现卡片导航与 IndexedDB 回放 | 固定场景帧，真实浏览器缓存 |
| `packages-me` | [`packages/me/`](./packages/me/) | 「我的」收口页与二级页：页头统一、深色底色、390px 窄屏 | 无（只用本地页面与路由） |
| `packages-schedule` | [`packages/schedule/`](./packages/schedule/) | 事件提醒：发车板 → 详情页（执行历史与命中）→ 编辑器；价格预警的穿线、outbox 消息页、toast 与暂停；深色与 390px | 无（事件提醒与价格预警由故事自己建） |

### integrations/

每个 provider 目录各一个套件；目录名就是它的 npm 包名 `dsh-invest-provider-<name>`。
`needs` 里的凭据缺失时，`plan` job 会跳过整个套件。长桥另查 OAuth 配对或 Legacy token。单条用例的可选能力和跳过条件见 [provider 索引](./integrations/README.md)。

| 套件（CI id） | 目录 | 回答什么 | 需要 |
|---|---|---|---|
| `integrations-dsh-invest-provider-alpaca` | [`...provider-alpaca/`](./integrations/dsh-invest-provider-alpaca/) | 美股 5m、替身交易链路改单 | `APCA_API_KEY_ID` + `APCA_API_SECRET_KEY` |
| `integrations-dsh-invest-provider-binance` | [`...provider-binance/`](./integrations/dsh-invest-provider-binance/) | Binance 现货与 COIN-M 行情 | 公网 |
| `integrations-dsh-invest-provider-ccxt` | [`...provider-ccxt/`](./integrations/dsh-invest-provider-ccxt/) | CCXT 长尾所：图表、Key、下单、自选 | 默认 mock；真实公网 opt-in |
| `integrations-dsh-invest-provider-eastmoney` | [`...provider-eastmoney/`](./integrations/dsh-invest-provider-eastmoney/) | 东方财富 ETF 行情 | 公网 |
| `integrations-dsh-invest-provider-finnhub` | [`...provider-finnhub/`](./integrations/dsh-invest-provider-finnhub/) | 目录、报价、简况、新闻与免费 dataset，另有高级数据开关 | `FINNHUB_API_KEY` |
| `integrations-dsh-invest-provider-fmp` | [`...provider-fmp/`](./integrations/dsh-invest-provider-fmp/) | EOD 图表与自选 | `FMP_API_KEY` |
| `integrations-dsh-invest-provider-futu` | [`...provider-futu/`](./integrations/dsh-invest-provider-futu/) | 港股 5m | 默认本地 OpenD 替身，`FUTU_E2E=1` 连真实网关 |
| `integrations-dsh-invest-provider-infoway` | [`...provider-infoway/`](./integrations/dsh-invest-provider-infoway/) | 美股目录与日线，以及插件详情页 | 公网；缺少 `INFOWAY_API_KEY` 时 venue 故事自己 skip |
| `integrations-dsh-invest-provider-kalshi` | [`...provider-kalshi/`](./integrations/dsh-invest-provider-kalshi/) | Kalshi 预测市场下单、改单、撤单 | 本地替身 |
| `integrations-dsh-invest-provider-longbridge` | [`...provider-longbridge/`](./integrations/dsh-invest-provider-longbridge/) | 长桥行情与账户 | 长桥 token |
| `integrations-dsh-invest-provider-massive` | [`...provider-massive/`](./integrations/dsh-invest-provider-massive/) | Massive 数据读取 | `MASSIVE_API_KEY` |
| `integrations-dsh-invest-provider-polygon` | [`...provider-polygon/`](./integrations/dsh-invest-provider-polygon/) | 美股 5m | `POLYGON_API_KEY` |
| `integrations-dsh-invest-provider-polymarket` | [`...provider-polymarket/`](./integrations/dsh-invest-provider-polymarket/) | Polymarket 预测市场行情 | 公网 |
| `integrations-dsh-invest-provider-sse` | [`...provider-sse/`](./integrations/dsh-invest-provider-sse/) | 上交所 ETF | 公网 |
| `integrations-dsh-invest-provider-szse` | [`...provider-szse/`](./integrations/dsh-invest-provider-szse/) | 深交所 ETF | 公网 |
| `integrations-dsh-invest-provider-tdx` | [`...provider-tdx/`](./integrations/dsh-invest-provider-tdx/) | 通达信盘后数据的下载与选源 | 公网 |
| `integrations-dsh-invest-provider-tencent-finance` | [`...provider-tencent-finance/`](./integrations/dsh-invest-provider-tencent-finance/) | 腾讯 A 股 | 公网 |
| `integrations-dsh-invest-provider-ths` | [`...provider-ths/`](./integrations/dsh-invest-provider-ths/) | 公开榜单、研报和区间收益 | 公开数据走公网，UI 需 `HITHINK_FINANCE_API_KEY` |
| `integrations-dsh-invest-provider-tiingo` | [`...provider-tiingo/`](./integrations/dsh-invest-provider-tiingo/) | 美股 5m | `TIINGO_API_KEY` |
| `integrations-dsh-invest-provider-tushare` | [`...provider-tushare/`](./integrations/dsh-invest-provider-tushare/) | TuShare A 股（沪市） | `TUSHARE_TOKEN` + `TUSHARE_E2E=1` |
| `integrations-dsh-invest-provider-twelvedata` | [`...provider-twelvedata/`](./integrations/dsh-invest-provider-twelvedata/) | 美股 5m | `TWELVEDATA_API_KEY` |
| `integrations-dsh-invest-provider-yahoo` | [`...provider-yahoo/`](./integrations/dsh-invest-provider-yahoo/) | 美股/港股/A 股三档周期 | 公网 |

### 跨包目录

| 套件（CI id） | 目录 | 回答什么 | 需要 |
|---|---|---|---|
| `install-core` | [`install/core/`](./install/core/) | 核心独立使用、逐步安装腾讯和 TuShare、有无市场偏好时的首图，以及世界与产业链依次安装 | npm 依赖、腾讯公网行情、TuShare 本地替身 |
| `install-mirror` | [`install/mirror/`](./install/mirror/) | **国内用户身份**：从 npmmirror 装已发布的 `dsh-invest-workbench`，验证 A 股报价与 Pine 编辑器加载 `pinets` | 公网 + npmmirror + Chrome |
| `install-platform` | [`install/platform/`](./install/platform/) | **跨平台烟测**：各平台的投资面板与工作区路径，Windows 盘符工作区的执行会话落盘 | 无 |
| `install-upgrade` | [`install/upgrade/`](./install/upgrade/) | **工作台版本安装**：把当前源码打成下一补丁版本，像正式包一样安装到干净 profile 并加载 | Linux、macOS、Windows；公网 |
| `journey-domestic` | [`journey/domestic/`](./journey/domestic/) | **国内用户身份**：zh-CN / Asia/Shanghai，中文导航、红涨绿跌、A 股行情与自选 600519 | 公网（腾讯） |
| `journey-onboarding` | [`journey/onboarding/`](./journey/onboarding/) | 首次引导：窄档整页、宽档弹窗、问卷、跳过与重开 | 无（只用本地引导状态） |
| `journey-workbench` | [`journey/workbench/`](./journey/workbench/) | 新用户路径：装包后入口、首跑、看盘、自选、建策略、纸面盘、复盘 | 公网（行情）+ 本地 Viben 替身和脚本化模型 |
| `rsi` | [`rsi/`](./rsi/) | 递归自我改进闭环：Token Plan 登录 → 连接交易所 → 实盘会话 → Agent 联建/切模型/下单平仓 → 收益 → 续费 | 无（Token Plan 与 ccxt 都是本地替身） |
| `performance` | [`performance/`](./performance/) | 资源账单：启动 → 打开投资 tab、5000 行自选的空帧/滚动/隐藏、隐藏页行情停推 | 隐藏页用例需要 Binance 公网，面板重建用例需要脚本化模型 |
| `docs` | [`docs/`](./docs/) | 文档配图：按编号对应文档页面，截图写进 `apps/docs/content/_screenshots/` | 公网 + Chrome |

整合包（`integrations/`）的索引、`ui/data/venues` 的落位规则和各源的运行条件，
见 [`integrations/README.md`](./integrations/README.md)。

本地和 CI 都读取 [suites.mjs](../scripts/e2e/suites.mjs) 的 `SUITES`，上表是索引。`plan` job 会扫描磁盘上的
所有 `*.spec.ts`，逐个核对它是否落在某个已登记的 `path` 下，漏登记会让它直接 `exit 1`。

CI 的 `e2e` job 是「套件 × 平台」矩阵：全部套件在 Linux（`ubuntu-latest`）、
macOS（`macos-latest`）、Windows（`windows-latest`）上各跑一次。手动触发时
`suites` 可填 `all`、分组名或具体套件 id，`platforms` 可填 `all` 或
`linux,windows` 收窄；本地 `pnpm run e2e` 只跑当前平台。

[外部策略接入与回测验收](./backtest/README.md)使用独立脚本，不通过 `DSH_E2E_PATH` 选择。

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

- **新增套件**：建目录，写 `NN-*.spec.ts` + `README.md`，在共享 `SUITES` 登记 `path`、`cache`、必要的 `needs` 和 `env`。
  套件独有动作放 `helpers.ts`，共用动作放 [support/](./support/)。每个 spec 必须恰好被一个路径覆盖。
  迁移套件时还要检查 `run.mjs` 的加载分支、[独立安装工作流](../.github/workflows/install-apps.yml)、Playwright project、发布规则和对应单测。
- **新增 provider 故事**：先看 [`integrations/README.md`](./integrations/README.md) 的
  落位规则 —— `venues/<venue-id>/`（搜到→点中→画 K 线）、`data/`（直接打路由）、
  `ui/`（插件页/设置/账户/下单/自选）。目录名就是 provider 的 npm 包名
  `dsh-invest-provider-<name>`。
- **独立 Playwright project**：套件目录有自己的 project 时（如
  `ccxt`、`longbridge`），
  在 [`playwright.config.ts`](../playwright.config.ts) 里登记即可；CI 的矩阵 job
  只传该套件的目录，Playwright 会按目录筛完项目，不需要再指定 project。
- **命名**：`NN-kebab-slug.spec.ts`；编号只要求**唯一**，不要求连续（历史缺号不用补）。
  测试标题用 `test.describe('US-<N> <中文标题>')`，读故事时应能直接看到用户做了什么。
- **串行**：`workers: 1`，所有故事共用同一份 profile 与工作区。每条故事自己建数据
  （`unique(prefix)` 后缀），不要依赖执行顺序。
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
  自动收起的一级导航在 DOM 中也可能滑出视口。优先复用页面入口，手动重试时每轮先关遮罩、调用 `ensureRailNav(page)` 再点击。
  会被宿主门挡住的按钮（例如 Plugins 页的插件卡）用 `clickThroughGates`，别自己复制重试循环。
- **公共 fixture**：`fixtures/mock-*.mjs`、`fixtures/scripted-model.mjs` 由
  `scripts/e2e/run.mjs` 注入，别在 spec 里自己起。
- **截图**用 `testInfo.outputPath()` 或 [shot](./support/shot.ts)，落在 `artifacts/e2e/results-<RUN_ID>/`。核对本次截图和 HTML 附件，普通测试截图不提交。
  [文档配图](./docs/README.md)还会更新站点资产，[执行会话图册](./packages/executor-session/ui/README.md)有独立产物目录。
- **汇总**：`reporters/summary-reporter.ts` 把用例结果写成 `artifacts/e2e/summary.json`，
  `scripts/e2e/summary.mjs` 在 CI 里生成 job summary（环境、首次通过/受限/失败/跳过/重试通过统计、
  失败用例与错误，并链接 HTML 报告 artifact）；本地没有 `GITHUB_STEP_SUMMARY` 时打印到终端。
  CI 收尾 job 还会把所有套件的 HTML 报告与压缩后的截图收进 docs 分支的
  `e2e/<run>/`，静态地址是 `https://docs.dsh-invest.com/e2e/<run>/<套件>/<平台>/`；
  trace zip 留在 Actions artifact，不进入静态站；成功运行最多保留 3 个，当前失败
  运行也会保留一份用于排查，旧 run 在超量或超体积时自动删除。
- **latest 非演练发布**时 Release 对同一提交自动启用 `require_full`，手动运行 E2E 也可勾选。完整矩阵中的每个任务都必须有有效报告，
  非预期跳过和重试通过都必须为零。平台不适用和未开启的可选能力（含可选凭据）按
  [文件、原因及环境](../scripts/e2e/policy.mjs)逐项匹配。全部命中豁免的套件显示“全部跳过”。
  缺少必需的矩阵任务、无原因跳过、失败后跳过和把上游错误当作跳过都会阻断发布。已核实的受限分支需单独注明。
  普通手动运行会报告这些问题，保留 Playwright 原始退出状态。本地可设置 `E2E_REQUIRE_FULL=true` 和
  `E2E_PLATFORM=linux|macos|windows` 后运行 `node scripts/e2e/summary.mjs` 复核单个任务。
- **隔离**：`scripts/e2e/run.mjs` 用临时 `DSH_HOME` + 临时工作区；不碰开发机 profile。
  host 半改动必须重启 dsh，浏览器半刷新页面即可。

## 本地运行

在仓库根目录执行。先安装工作区依赖，确认 `dsh` 在 PATH（多版本时可用 `DSH_BIN` 指定），本机安装 Chrome。根据套件准备公网、模型或供应商凭据。`pnpm run e2e` 先构建再按路径运行，已有最新构建时用 `pnpm run e2e:run`。

### 按套件批跑

```sh
pnpm run e2e:all --list
pnpm run e2e:all
pnpm run e2e:all --no-build --suites 'packages-calendar,integrations-dsh-invest-provider-massive'
```

- `--list` 核对全部 spec 的归属，列出所选套件、文件数、缓存策略及缺失前提。`--suites` 与 CI 共用分组和套件 ID。清除 `DSH_E2E_PATH`、`DSH_E2E_PROJECTS`、`DSH_E2E_GREP`、安装和行情专项过滤后再批跑。
- 默认构建一次。已有最新产物可加 `--no-build`。每套串行启动隔离 DSH，失败后继续。无筛选的 `e2e` 和 `e2e:run` 也走同一入口。按文件调试仍用 `DSH_E2E_PATH`。
- 打开本轮 `artifacts/e2e/full-local-*/index.html` 或读取同目录 `summary.json`。每套有独立的 `run.log`、`summary.json`、`html/` 和 `results-*/`。本地批跑不会改写文档站配图。要更新配图，单跑 `e2e/docs`。
- 五类用例互斥。首次受限单列 `restricted` 并保留原因，失败后重试通过记 `flaky`。原生 Playwright 通过数含已确认的受限路径。缺前提的套件单列 `omitted`，不计入已收集的用例。批跑遇到整套缺席、漏文件、无效报告、进程或测试失败、非预期跳过、重试通过时退出非零。`completed` 仍可能含受限与合规跳过。

### 分开验证 UI 与真实供数

对已拆分的故事，`@ui` 表示关键断言使用固定帧或仅依赖本地状态，`@live` 表示保留真实取数链路。UI 仍使用真实宿主，未命中的背景订阅可访问网络。首批覆盖首页热榜、资讯、首页与行情选源及同花顺研究。旧故事未全部分类，完整验收不加标签过滤。

```sh
DSH_E2E_PATH=e2e/packages/home DSH_E2E_GREP='@ui' pnpm run e2e:run
DSH_E2E_PATH=e2e/packages/home DSH_E2E_GREP='@live' pnpm run e2e:run
```

### 用例历史

`pnpm run e2e:history` 列出本机最近 20 次实际执行中出现过重试通过、首轮失败的用例，按重试和失败次数降序，再按最近耗时排序，最多 30 条。本地批跑总表和 CI 摘要也会显示本轮结果和历史。只查看记录，不启动 DSH。

- `summary.json` 中的 `attemptDetails` 按顺序保存各次尝试的状态和毫秒数，`firstFailure` 保存首轮失败信息。首轮失败后跳过仍受原门禁约束。
- `artifacts/e2e/history/<平台>/` 按项目、相对文件和完整用例标题记录时间、缓存模式、结果和逐次耗时。移动文件或改标题会开始新序列。纯跳过与仅列举用例不写入。历史中位数只取本轮之前同缓存模式、首次完整通过的样本，耗时变化仅供诊断。
- 常规运行器自动写历史。CI 按套件和平台缓存，缓存失效会重新积累样本。详细报错和附件留在单次报告，历史不保存错误正文。行情专项关闭 HTML、重试和 trace，仍写 JSON 和历史。

### 本机代理

`e2e`、`e2e:run` 和 `e2e:lake` 在本机默认检测静态 HTTP 代理。启动日志只显示配置来源。代理用于本次测试的 Node 网络请求和隔离 DSH 的行情设置，不修改系统代理或日常工作区。

- 先用 `HTTPS_PROXY`、`HTTP_PROXY`，缺省时也识别 `ALL_PROXY`，变量名可用小写。DSH 只有一个代理地址，优先取 HTTPS 目标的配置。
- 没有显式代理时，Windows 读当前用户的 Internet 设置，macOS 读 `scutil --proxy`，Linux 读 GNOME 的 `gsettings` 或 KDE 的 `kioslaverc`。无可用配置时照常启动。自动检测不执行 PAC 脚本，也不把 SOCKS 地址当成 HTTP 代理。
- Node 进程合并已有的 `NO_PROXY` 和系统例外，并让 `localhost`、`127.0.0.1`、`::1` 直连。用 `DSH_E2E_SYSTEM_PROXY=0` 关闭系统检测，显式代理仍生效。CI 默认不读桌面设置，可用 `DSH_E2E_SYSTEM_PROXY=1` 开启。行情离线套件不注入代理。

### Windows PowerShell

```powershell
$previous = $env:DSH_E2E_PATH
$started = Get-Date
try {
  $env:DSH_E2E_PATH = 'e2e/packages/watchlist/05-responsive-theme-language.spec.ts'
  pnpm run e2e:run
} finally {
  $env:DSH_E2E_PATH = $previous
}
Get-ChildItem -Path 'artifacts/e2e/results-*' -File -Recurse -Filter 'us5-narrow.png' |
  Where-Object { $_.LastWriteTime -ge $started } |
  Select-Object LastWriteTime, FullName
```

### Bash

```bash
# 先指定目标，避免无过滤运行加载无关故事
DSH_E2E_PATH=e2e/apps/dsh-invest-app-world pnpm run e2e:run  # 世界应用
DSH_E2E_PATH=e2e/journey pnpm run e2e:run               # 按子目录依次启动隔离宿主
DSH_E2E_PATH=e2e/install/upgrade pnpm run e2e:run       # 自动使用版本化安装
DSH_E2E_PATH=e2e/packages/watchlist pnpm run e2e        # 只跑一个套件
DSH_E2E_PATH=e2e/packages/watchlist/01-open-and-browse.spec.ts pnpm run e2e
DSH_E2E_PATH=e2e/packages/watchlist DSH_E2E_GREP='US-13 ' pnpm run e2e:run
DSH_E2E_PATH=e2e/packages/watchlist DSH_E2E_KEEP=1 pnpm run e2e:run  # 保留临时 HOME/工作区
```

### 本地环境和排查

- DSH 加载 `lib/`。改过 `src/` 先重建，host 半还要重启对应的隔离实例。不要在正在使用的 DSH Web 会话里随手运行 `pnpm dev:web`，它可能停掉当前宿主。
- 运行器读取仓库根 `.env`，非空凭据优先于同名启动变量，忽略文件里的 `DSH_E2E_*` 控制项。验证无凭据场景还要设置 `DSH_E2E_DISABLE_DOTENV=1` 并排除 shell 中的同名值。核心安装和离线行情不读根 `.env`。按目录或文件选择[估值套件](./packages/valuation/README.md)会清除 TuShare 和理杏仁凭据。
- `DSH_E2E_KEEP=1` 会打印并保留临时 HOME 和工作区，宿主和替身仍会停止。不要和复制真实凭据的 `DSH_E2E_REUSE_CREDENTIALS=1` 一起使用。
- 本地串行运行，默认 HTML 和 summary 会覆盖前一批。按截图名、写入时间、用例和重试编号找本次结果。首轮失败时在同一测试目录查 `test-failed-1.png`、`error-context.md`、`trace.zip`。默认 trace 没有录屏。

本地传 `e2e/apps`、`e2e/install` 或 `e2e/journey` 时，运行器逐个启动独立宿主。`install/{core,upgrade,platform,mirror}` 分别选择 `core`、`versioned`、`local`、`mirror` 安装方式。工作台旅程、核心 mux、执行会话、会话面板与性能套件按清单默认启用脚本化模型。

[缓存策略](../scripts/e2e/market-cache.mjs)按套件声明，路径包含多个套件时取最严格的策略。所有套件的 `lake/_state`、锁、设置、自选、日志和凭据都留在临时环境。报告的 `cacheMode` 记录实际生效值。

| 模式 | 复用范围 |
|---|---|
| `cold` | 不挂跨次行情缓存。安装、首次引导、估值、性能和行情专项用此模式 |
| `fresh-lake` | 仅复用 `invest/cache`。下载与执行会话独立建湖，避免旧分片填平缺口或省掉预期请求 |
| `shared-data` | 还会挂载共享湖内已有的数据子目录，不共享 Intent 和结算状态 |

默认缓存目录为 `.tmp/e2e-cache`。
`DSH_E2E_NO_CACHE=1` 跑冷启动，`DSH_E2E_CACHE_DIR=...` 换目录（CI 用工作区里的
`.e2e-cache` 交给 actions/cache，按套件与平台每周滚动）。两个 e2e 抢同一个目录时，
后到的自动冷启动。CI 的截图与报告会进入静态站点，原始 trace 留在 artifact，不进入缓存。

## 装一遍（不属于套件矩阵）

本地目录模式的套件用 `dsh plugin add <包目录>` 装插件，Node 会从仓库往上走、吃到仓库的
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
