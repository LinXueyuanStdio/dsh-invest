# 17 · 全市场数据供应：插件化、候选源与 API_KEY 凭据面

> 本文回答三件事：
> ① **全市场供应怎么由插件拼出来**（为什么必然是插件化，而不是"核心内置几个源"）；
> ② **哪些数据源插件已经落地**、候选库哪些被采纳（§3.0 按 `integrations/` 的 26 个包列全名）；
> ③ ★ **允许插件声明需要 API_KEY 的数据源** —— 声明放哪、值从哪来、值到哪去，
> 以及**宿主今天已经给出的凭据缝**（实测，不是设计愿景）。
>
> **裁定来源（2026-10）**：你的两条指示 —— *"我们会考虑通过插件化实现全市场数据供应"*、
> *"允许插件声明需要 API_KEY 的数据源"* ⇒ 登记为 [D-18](#d-18)，
> 由此派生的四个待裁项见 [U-34…U-37](#u-37)。
>
> **核实时点与范围（2026-11-27 校正）**：`integrations/` 有 **26** 个 provider 包，全部经
> `ctx.invest` 注册；核心的 `BUILTIN_PROVIDERS` / `VENUES` 都是空表
> （[`shared/settings.ts:40`](../../packages/dsh-invest/src/shared/settings.ts#L40)、
> [`host/feed/venues.ts:290`](../../packages/dsh-invest/src/host/feed/venues.ts#L290)）。
> §3 的第三方库版本/下载量仍是 **2026-10 的 npm registry 快照**，只作候选评估，
> **不是**现有依赖清单；宿主侧锚点改为仓库内 `references/deepseek-harness`
> @ `0.2.3-alpha.2` + 本仓库代码。每条结论都标了**核实等级**（见 §8）。

## 0 · 一句话结论

**全市场不是"选一个包"，是"填一张格子表"**；每个源一个包，每个包自己声明能力格、
限速、许可与凭据需求；**需要 API_KEY 的源在契约里本来就有位子**
（`credentials: 'none' | 'user-provided'`，[`coverage.ts:118`](../../packages/dsh-invest/src/shared/market/coverage.ts)），
而**值不该由我们发明一套存储** —— 宿主已经有凭据缝，且它给的模型
（配置里放**引用名**、值由提供方持有、消费方**每次操作解析一次**）与 [05 §4](./05-data.md)
"凭据只由 provider 自己持有，核心只存'引用'不存明文"**逐字同构**。

**现状（2026-11-27）**：这条结论已经兑现。26 个源各一个包、各自注册（§3.0），核心不认识
任何交易所；凭据面是 `ctx.invest.credentialStore`（按账户/连接的 `grant` 记录）
+ `ProviderConfigBackend`（secret 字段 + 环境引用名）+ 工作区 `.env` 读取层，
**没有**核心自己的 `credentials.json`（§5.4）。

## 1 · 为什么必然是插件化（不是架构偏好）

三条既有裁定合起来只剩这一个答案：

| 依据 | 逐字 / 要点 |
|---|---|
| [D-03](./01-scope.md#d-03) + [`coverage.ts`](../../packages/dsh-invest/src/shared/market/coverage.ts) 文件头 | *"**全覆盖 ≠ 现在就握有全部数据**。全覆盖是**契约**的全覆盖，数据是一格一格被 provider 填上的"* |
| [`coverage.ts`](../../packages/dsh-invest/src/shared/market/coverage.ts) 文件头 | *"**新增一个市场/品种 = 新增一格能力，而不是修改任何分支**"* |
| [02 §(数据源插件)](./02-repo.md) | *"**数据源也是插件** —— 这一条是 [06](./06-plugin-contract.md) 那个'留位'判据的试纸：一个新数据源如果只能靠改核心才能接进来，那核心就缺一个位置（是缺陷，不是非功能）"* |

再加一条**实测**：覆盖率不是理论担忧。即使覆盖面最广的公开源
（[stock-sdk](https://www.npmjs.com/package/stock-sdk)），它自己在 README 的市场矩阵里也留着
大量 ❌/⚠️（期货分钟线 ❌、公募基金分钟线 ⚠️ 仅场内 ETF/LOF、港股/美股分红派送 ❌、
资金流/龙虎榜/融资融券仅 A 股）。**没有一个源能单独填满"全市场"** —— 全市场只能是并集。

> 由此得到一条判据（写下来是为了防止后来者"选一个大包一把梭"）：
> **一个包的 README 里出现 ❌ 的地方，就是另一个包的位子。**

## 2 · 三道闸（决定"这个包能不能用"）

| # | 闸 | 判据 | 出处 |
|---|---|---|---|
| 1 | **transport 可注入** | provider 只拿 `EgressPort`：`fetchJson(url, { method, headers, body, binary })`，另有可选 `openWebSocket(url)`（**只允许 loopback**，端口 1024–65535，带连接/单帧超时）。自己 import 网络的 SDK 必须把 transport 换掉（ccxt 就是这么接的：`ccxtFetchOf(port.fetchJson)`），否则等于把红线写在文档里而不是类型里 | [`manifest.ts:92-130`](../../packages/dsh-invest/src/shared/invest/manifest.ts#L92-L130)、[`ws.ts:13-40`](../../packages/dsh-invest/src/host/feed/ws.ts#L13-L40)、[`exchange.ts:197`](../../integrations/dsh-invest-provider-ccxt/src/host/exchange.ts#L197) |
| 2 | **依赖重量** | 零依赖优先，但不是教条：26 个包里有运行时 `dependencies` 的只有 3 个（`cnindex` → `xlsx`、`longbridge` → `longbridge`、`viben` → OTel + `lucide-react`）。原生模块要进 `pnpm-workspace.yaml` 的 `allowBuilds`（现只有 esbuild） | 各包 `package.json`、[AGENTS.md](../../AGENTS.md) |
| 3 | **许可与 ToS** | B 类源是**借用的公开端点**：*"按 provider 限速、指数退避、熔断"*；GPL 类传染性许可直接排除 | [07 §3](./07-trust-and-roadmap.md) |

**外加一条不是闸的澄清**：红线 2 **不禁止用库**。它禁止的是"**第二个取数入口**" ——
SDK 必须是 provider 包内部的实现细节，出站仍然经核心的端口发（[06 §7.1](./06-plugin-contract.md) 的"唯一出口"）。
所以闸 1 的准确问法是：**这个 SDK 允许我把 transport 换成核心的端口吗？**

## 3 · 候选清单（2026-10 库存）与落地状态（2026-11-27）

> 阅读约定：**版本 / 许可 / 月下载**来自 npm registry（下载量只是活跃度的粗糙代理，不等于质量）；
> **transport 列**是本文最花力气核实的一列，标注了是读了产物代码还是只看了 README。

### 3.0 落地状态（2026-11-27，按代码）

> **2026-12-05**：这一节是 2026-11-27 的快照（26 个包）。当前是 **54 个包 / 138 个
> dataset**，新增的九张卡与逐层覆盖见
> [22 数据覆盖路线图](./22-data-coverage-roadmap.md) §1；本节其余内容讲的是**契约与形状**，
> 与包数量无关，仍然有效。

**26 个 provider 包，一个源一个包**（`integrations/` 目录即清单）。**下表是 2026-11-27 的 26 包快照**；
2026-12-05 之后新增的九包见本节末尾的补充表（当前共 54 包）：

| 包（`dsh-invest-provider-…`） | 源 / 市场 | 注册面（代码事实） | 凭据 |
|---|---|---|---|
| `tencent-finance` | A 股 / 指数 / 带前缀 ETF / 港美指数 | 4 份 venue（主 `tencent` 全切面；`tencent-1d` 是日线模拟盘；`tencent.index` / `tencent.index.world` 只有 history）+ 3 dataset（`tencent:index-quotes` / `turnover` / `quotes`）+ 2 首页卡 | 免 |
| `eastmoney` | 沪深 ETF、沪深京 A 股、指数、板块、世界指数、港美个股 | 10 份 venue（5 份交易所×品种：`eastmoney.sh.etf` / `.sh.stock` / `.sz.etf` / `.sz.stock` / `.bj.stock`，catalog·history·lake·quote·stream·execution，detail 只挂 `.sh.stock`；另 5 份只有 history：`.index` / `.board` / `.world` / `.hk.stock` / `.us.stock`）+ **23** 个 dataset（`eastmoneyDatasetProviders()`）+ 8 张首页卡 | 免 |
| `sse` / `szse` | 沪深 ETF | 各 1 份 venue（catalog·history·lake·execution） | 免 |
| `tushare` | 沪深京 A 股 | 3 份 venue（`tushare.sh.stock` / `.sz.stock` / `.bj.stock`；catalog·history）+ 8 个 dataset + provider 配置卡片 | `TUSHARE_TOKEN` |
| `lixinger` | cn·hk·us 指数 / 个股 / 基金 | **15** 个 dataset（`shared/dataset.ts`）+ provider 配置卡片 | `LIXINGER_TOKEN` |
| `cnindex` | 中证 / 国证指数 | 3 个 dataset（成分 / 权重 / 估值；官方 xls/xlsx 走 `binary: true` + SheetJS） | 免 |
| `ths` | A 股人气榜 / 北向 / 涨停揭秘 | 3 个 dataset（`ths:hot-list` / `northbound` / `limit-up`），无 venue | 免 |
| `cninfo` | 沪深京公告 + 互动问答 | 1 份 detail-only venue（`announcements` + `profile` 合并段） | 免 |
| `sina` | 全球 / 港 / 美 / 期货 / 贵金属 / 可转债快照、指数成分、期权链 | 9 个 dataset + 1 份 history-only venue `sina.futures`（日/周/月）+ 场景自荐 | 免 |
| `coindesk` / `theblock` | 加密 RSS | 各 1 份 detail-only venue（`news`） | 免 |
| `coingecko` | 币种资料、市值榜、全局统计 | 1 份 detail-only venue（`profile`）+ 2 个 dataset + provider 配置卡片 | 可选 `COINGECKO_API_KEY` |
| `binance` | 加密现货 / USDⓈ-M / COIN-M | 2 份 venue（`binance`、`binance-testnet`；markets `spot` + 线性永续（USDT 结算）+ 反向永续（BTC 结算））+ execution·lake·stream·quote·detail，另有 1 份只给模拟执行器的 `binance-1d`（日线口径） | 交易走 `credentialStore` |
| `ccxt` | 6 家 curated（coinbase / hyperliquid / polymarket / okx / bybit / kraken）+ 运行时发现的长尾 | venue id 一律 `ccxt.<exchange>`（catalog·history·lake·quote·execution） | 交易走 `credentialStore` |
| `polymarket` | 预测市场（事件合约） | 1 份 venue：catalog·history·snapshot·detail·lake·stream·quote + **paper** execution（无凭据、无真实下单） | 免 |
| `longbridge` | 港股 / 美股 | 1 份 venue（history·detail·stream·execution）+ provider 配置卡片 | `LONGBRIDGE_APP_KEY` / `_APP_SECRET` / `_ACCESS_TOKEN` |
| `fmp` | 美股 EOD | 2 份 venue（`fmp`：catalog·history·detail·lake·execution；`fmp-1d`：日线模拟盘 catalog·history·detail·execution）+ 2 个 dataset + provider 配置卡片 | `FMP_API_KEY` |
| `yahoo` | 美股 / 港股 / A 股分钟线 | 3 份 history-only venue（`yahoo.us` / `.hk` / `.cn`） | 免 |
| `polygon` | 美股分钟线 | 1 份 history-only venue | `POLYGON_API_KEY`（只读启动环境） |
| `twelvedata` | 美股分钟线 | 1 份 history-only venue | `TWELVEDATA_API_KEY`（只读启动环境） |
| `alpaca` | 美股分钟线 | 1 份 history-only venue | `APCA_API_KEY_ID` / `APCA_API_SECRET_KEY`（只读启动环境） |
| `tiingo` | 美股分钟线 | 1 份 history-only venue | `TIINGO_API_KEY`（只读启动环境） |
| `futu` | 港股 / 美股 / 沪深股（本机 FutuOpenD） | 4 份 history-only venue（`futu.hk` / `.us` / `.sh` / `.sz`），经 `openWebSocket` | 免（需本机 OpenD） |
| `infoway` | 美 / 港 / A / 日 / 印 / 韩 / 台 / 加密 / 外汇 | 9 份 venue（catalog·history·stream·execution）+ provider 配置卡片 | `INFOWAY_API_KEY` |
| `viben` | 社区动态流 | 1 个 dataset（`viben:today`）+ 自己的 `/dsh-invest-viben/*` 路由 + 首页 tab，不注册 invest 数据面 | 可选（登录走 OAuth） |

**2026-11-28 ~ 12-05 新增的 28 个包**（上表之后的第二批，仍然一个源一个包）：

| 包 | 源 / 市场 | 注册面（代码事实） | 凭据 |
|---|---|---|---|
| `cffex` / `shfe` / `ine` / `czce` / `gfex` | 五家期货交易所 | 各 3 个 dataset：`futures-daily` / `option-daily` / `position-rank`（`gfex` 没有持仓排名，上游不公布） | 免 |
| `sge` | 上海黄金交易所 | 1 个 dataset：`sge:spot` | 免 |
| `chinabond` | 中央结算公司 | 1 个 dataset：`chinabond:yield-curve` | 免 |
| `chinamoney` | 中国货币网 | 1 个 dataset：`chinamoney:repo-fixing` | 免 |
| `pbc` | 人民银行 | 1 个 dataset：`pbc:social-financing` | 免 |
| `nbs` | 国家统计局 | 1 个 dataset：`nbs:pmi` | 免 |
| `sws` | 申万研究 | 1 个 dataset：`sws:industry-history` | 免 |
| `hkex` | 港交所 | 1 个 dataset：`hkex:northbound` | 免 |
| `tdx` | 通达信官网盘后包 | 1 个 dataset：`tdx:daily-package`（自带解压）；1 个 venue：catalog / history / snapshot / lake（逐日包拼日线） | 免 |
| `cftc` | CFTC | 1 个 dataset：`cftc:cot` | 免 |
| `cboe` | Cboe | history-only venue `cboe` + 1 个 dataset：`cboe:vix` | 免 |
| `federal-reserve` / `ecb` / `bis` / `worldbank` | 美联储 · 欧央行 · BIS · 世界银行 | dataset ×2 / ×3 + venue ×1 / ×4 / ×1 | 免 |
| `sec` | SEC EDGAR | detail venue `sec`（`announcements` + `profile`）+ 1 个 dataset：`sec:xbrl` | 免 |
| `kalshi` | 预测市场 | 1 份 venue（catalog·history·quote·detail） | 免（行情） |
| `defillama` / `dexscreener` / `alternative-me` / `blockchain-com` | 加密旁路 | dataset ×3 / ×1 / ×1 / ×2 | 免 |
| `forex-factory` | 全球财经日历 | 1 个 dataset | 免 |
| `openfigi` | 标识映射 | 1 个 dataset | 免 |
| `finnhub` | 美股 / 外汇 / 加密 | venue ×3 + 百余个 dataset + 动作 + 推送 | `FINNHUB_API_KEY` |

**候选库 → 决策**（§3 的 A–F 表是库级调研；下表是「最后用了谁」）：

| 候选 | 决策 | 证据 |
|---|---|---|
| stock-sdk / stock-api / tushare-js-sdk | **未采用**：各 provider 自写 transport 与解析；`stock-api` 只当端点清单参照 | 26 个包的 `dependencies` 里都没有它们 |
| yahoo-finance2 | **未采用**：`provider-yahoo` 直打 `v8/finance/chart` | `integrations/dsh-invest-provider-yahoo` 零依赖 |
| ccxt | **采用**（`peerDependencies: ccxt@^4.5.90`），transport 注入 `port.fetchJson` | [`exchange.ts:197`](../../integrations/dsh-invest-provider-ccxt/src/host/exchange.ts#L197) |
| longport | **采用**（包名 `longbridge`，`dependencies: ^4.5.0`） | `integrations/dsh-invest-provider-longbridge/package.json` |
| binance / okx / bybit SDK | **未采用**：`provider-binance` 自写 REST/WS 与签名 | `integrations/dsh-invest-provider-binance` 零依赖 |
| futu-api / protobufjs | **未采用**：手写最小帧与 protobuf 子集，走 `openWebSocket` | `integrations/dsh-invest-provider-futu/src/host/{frame,proto}.ts` |
| hyparquet + hyparquet-writer | **采用**：核心行情湖的 Parquet 读写 | [`host/lake/compact.ts:13-14`](../../packages/dsh-invest/src/host/lake/compact.ts#L13-L14) |
| parquet-wasm / apache-arrow / duckdb / arquero / danfojs | **未采用** | 核心 `package.json` 无这些依赖 |
| csv-parse / papaparse | **未采用**：核心自带严格 CSV | [`host/providers/csv.ts`](../../packages/dsh-invest/src/host/providers/csv.ts) |
| xlsx（SheetJS） | **采用**：中证/国证官方文件 | `integrations/dsh-invest-provider-cnindex/package.json` |
| OpenTelemetry | **采用**：Viben 遥测 | `integrations/dsh-invest-provider-viben/package.json` |
| alphavantage / iex-cloud / eodhd | **未接入** | `integrations/` 无对应包 |

### A · 中国行情（A 股 / 港股 / 美股）

| 包 | 版本 / 许可 | 月下载 | 覆盖 | transport 可注入 | 判读 |
|---|---|---|---|---|---|
| [stock-sdk](https://www.npmjs.com/package/stock-sdk) | 2.4.6 / ISC | ~10.3k | A股/港股/美股/基金/期货/期权 + 交易日历 + 技术指标 + CLI + 内置 MCP | ✅ **代码**：`fetchImpl?` 客户端级与逐请求级 | **唯一通过闸 1 的中国源**；零依赖 |
| [stock-api](https://www.npmjs.com/package/stock-api) | 2.7.5 / MIT | ~2.3k | A股/港股/美股（腾讯 / 新浪 / 东财，`auto` 兜底） | ❌ **代码**：直连 `globalThis.fetch` | 零依赖、实现干净，但**过不了闸 1**；作为**端点清单**参照 |
| [tushare-js-sdk](https://www.npmjs.com/package/tushare-js-sdk) | 1.1.0 / MIT | 8 | TuShare Pro | 未查 | 社区包，`time.modified` = 2025-06-06 ⇒ **事实停更** |
| （akshare / baostock） | — | — | — | — | **npm 上无同名包**（实测 404）⇒ 这些知名库是 Python 生态 |

**代码核实（`npm pack` 后读产物，不是 README）**：

- stock-sdk `dist/sdk-DK8wj2nh.d.ts`
  - `:18` `type FetchImpl = typeof fetch;`
  - `:66` `fetchImpl?: FetchImpl;`（client 级，注释逐字 *"可注入的自定义 fetch 实现（代理 / mock / 日志）"*）
  - `:83` `fetchImpl?: FetchImpl;`（逐请求级，优先级更高）
  - 同一接口还带 `:55` `rateLimit`、`:59` `circuitBreaker`、`:64` `providerPolicies`、`:81` `hostFallback`
- stock-api `dist/utils/fetch.js`
  - `:48` `if (typeof globalThis.fetch !== "function")` → `:54` `const response = await globalThis.fetch(url, {…})`
  - **没有任何注入面**；它自己写了 UA（*"Mozilla/5.0 (compatible; stock-api/2.0)"*）、retries、timeout —— 即闸 1 那条"各写一遍"的教科书样本。

> stock-sdk 的 README 自述两条我们**必须当事实记住**的风险（声称，未逐行核实）：
> 数据来自腾讯财经 / 东方财富等公开接口，**"非实时撮合，通常有数十秒到数分钟延迟，不适合高频交易决策"**；
> A 股 K 线以东方财富为主源，遇 `push2his` 频控断连或软限流时**按腾讯、新浪顺序切换**备用源。

### B · 海外公开端点

| 包 | 版本 / 许可 | 月下载 | transport 可注入 | 判读 |
|---|---|---|---|---|
| [yahoo-finance2](https://www.npmjs.com/package/yahoo-finance2) | 4.0.4 / MIT | **2.66M** | ✅ **代码** `esm/src/lib/yahooFinanceFetch.d.ts:7` `fetch: Fetch \| null;`、`:31` 逐调用 `fetch?: Fetch` | 生态事实标准，但**依赖 7 个**（含 `tough-cookie-file-store` **会写 cookie 文件**、`@modelcontextprotocol/sdk`、`@deno/shim-deno`），`engines: node>=22` ⇒ 是我们**依赖重量**最重的一个候选 |
| [market-feed](https://www.npmjs.com/package/market-feed) | 1.2.0 / MIT | ~1.8k | 未查（**README 声称**） | 聚合 Yahoo / AlphaVantage / Polygon / Finnhub / TwelveData / Tiingo + **自动降级** + 缓存 + ws。**当设计参照读**（它的降级链与 [10 §参照 OpenTerminal](./10-reference-review.md) 的 provider registry 同构），不当依赖 |
| [finnhub](https://www.npmjs.com/package/finnhub) | 2.0.15 / Apache-2.0 | ~10.5k | 未查 | 官方 SDK，**需 key** |
| [@polygon.io/client-js](https://www.npmjs.com/package/@polygon.io/client-js) | 8.2.0 / MIT | ~64.7k | 未查 | 官方，**需 key**；同名新版为 [@massive.com/client-js](https://www.npmjs.com/package/@massive.com/client-js) 10.8.0（Polygon 改名 Massive，~48.3k） |
| [alphavantage](https://www.npmjs.com/package/alphavantage) | 2.5.0 / MIT | ~14k | 未查 | **需 key** |
| [twelvedata](https://www.npmjs.com/package/twelvedata) | 3.0.1 / MIT | 762 | 未查 | **需 key** |
| [iex-cloud](https://www.npmjs.com/package/iex-cloud) | 2.2.0 / MIT | — | 未查 | **需 key** |
| [eodhd](https://www.npmjs.com/package/eodhd) | 1.1.0 / MIT | — | 未查 | **需 key** |
| intrinio-sdk | 7.2.0 / **GPLv3** | — | — | ⚠️ **排除**（传染性许可） |

### C · 加密

| 包 | 版本 / 许可 | 月下载 | 备注 |
|---|---|---|---|
| [ccxt](https://www.npmjs.com/package/ccxt) | 4.5.87 / MIT | ~526k | 100+ 交易所，TS；依赖 `ws` / `undici` / `@noble/*` / `@scure/*`。**它有签名类鉴权**（见 §5.4），是最能说明"核心无法统一注入鉴权"的例子 |
| [binance](https://www.npmjs.com/package/binance) 3.6.7 / [okx-api](https://www.npmjs.com/package/okx-api) 3.2.6 / [bybit-api](https://www.npmjs.com/package/bybit-api) 4.8.2 | 均 MIT | — | 逐交易所的 TS 封装；**需 key** |

### D · 券商 / 交易通道（`kind: 'broker'`，按 [05 §4](./05-data.md) **永不内建**）

| 包 | 版本 / 许可 | 月下载 | 备注 |
|---|---|---|---|
| [longport](https://www.npmjs.com/package/longport) | 4.3.7 / MIT OR Apache-2.0 | ~2k | **长桥官方**（`longportapp/openapi`），TS |
| [tigeropen](https://www.npmjs.com/package/tigeropen) | 0.5.5 / MIT | 39 | **老虎官方**（`tigerfintech/openapi-typescript-sdk`），protobuf |
| [@stoqey/ib](https://www.npmjs.com/package/@stoqey/ib) | 1.6.12 / MIT | ~865k | IBKR **TWS / IB Gateway 的 socket 协议**，不是 HTTP |
| [ib](https://www.npmjs.com/package/ib) | 0.2.9 / MIT | ~2.2k | 更老的同族 |
| futu-api | 10.11.7108 / ISC | — | ⚠️ **身份未核实**：npm 上的版本号照抄 Python 包的版本方案，描述只有 "Futu Websocket API for Node.js"。**要用先自查作者与仓库**，别当成官方 SDK |

### E · 离线文件与格式（`user-file` 是**一等公民**，[05 §4](./05-data.md)）

| 用途 | 包 | 版本 / 许可 | 月下载 |
|---|---|---|---|
| Parquet（**纯 JS**） | [hyparquet](https://www.npmjs.com/package/hyparquet) | 1.31.4 / MIT | **5.86M** |
| Parquet（wasm / Arrow） | parquet-wasm 0.9.0、[apache-arrow](https://www.npmjs.com/package/apache-arrow) 21.2.0 | MIT·Apache-2.0 | — |
| DuckDB | [duckdb](https://www.npmjs.com/package/duckdb) 1.4.4（**原生模块** ⇒ 要进 `allowBuilds`）、@duckdb/duckdb-wasm | MIT | ~2.35M |
| DataFrame | [arquero](https://www.npmjs.com/package/arquero) 8.0.3 / BSD-3、danfojs-node 1.2.0 | — | 283k / 20.8k |
| 严格 CSV | csv-parse 7.0.3、papaparse 5.7.0 | MIT | — |

> 我们**已经有**严格 CSV 解析（`src/host/providers/csv.ts`）；上表的意义是
> "**买来的离线包**"这一半 —— 很多人的数据是 Parquet 或 Excel，而不是我们能挑的 CSV。

### F · 元数据、金额与日历（契约要用，容易被漏掉）

| 用途 | 包 | 备注 |
|---|---|---|
| 中国节假日 / 调休 | [chinese-days](https://www.npmjs.com/package/chinese-days) 1.5.9 / MIT | ⚠️ **≠ 交易所日历**。05 §5 规则 3 要的是"时段、集合竞价、半日市、临时休市" |
| 通用节假日 | date-holidays 3.37.0 | 多国 |
| 金额与币种 | dinero.js 2.0.2、currency.js 2.0.4、decimal.js 10.6.0 | 对应 05 §5 规则 2"一切金额带币种、跨币种显式换汇"与价格精度 |
| 技术指标 | trading-signals 8.3.0、technicalindicators 3.1.0 | 属**渲染期**，不落盘（05 §5 规则 1：不落"复权后价格"） |

<a id="d-18"></a><a id="u-34"></a>
## 4 · 一个 provider 一个包

包形态 [02 §(四类包的共同约束)](./02-repo.md) 已经定死，这里只补**数据源特有的三条**：

1. **粒度 = 一个源一个包**（不是"一个市场一个包"）。理由：**凭据、限速、许可、
   抓取脆弱性**全是**每个源**的属性。合成"一个市场一个包"之后，
   "这个源坏了"与"这个市场没有源"在界面上变成同一句话 —— 而
   [`coverage.ts`](../../packages/dsh-invest/src/shared/market/coverage.ts) 的 `ProviderPlan`
   刻意把这两件事分成 `serve` 与 `missing`。→ **[U-34](#u-34)**
2. **包名** `dsh-invest-provider-<slug>`；02 当年只留了两个位子（`-ths`、`-tushare`），
   现在已落地 26 个（§3.0）。
3. **`peerDependencies` 放核心、绝不放 `dependencies`** —— 02 §(四类包的共同约束) 逐字：
   *"放进去包管理器会装出**第二份核心**，于是两份注册表、两套状态；症状是'插件注册成功了，但界面上什么都没有'"*。

### 4.1 时钟、开市日历、能力与图标（2026-11-05）

`Venue` 除了 `request/parse`，还可以声明下面这些**图表侧事实**。不声明即保持旧行为（24x7 / 无图标 / 由宿主推断能力）：

| 字段 | 形状 | 作用 |
|---|---|---|
| `clock` | `{ timezone, sessions[], extended?, holidays? }` | venue 级时区与交易时段；`sessions: [{open:'HH:MM',close:'HH:MM'}]` 支持多段（A 股午休），`holidays` 是额外的当地休市日 |
| `clockOf(ticker)` | `(ticker) => VenueClock \| undefined` | 按标的细化时钟（长桥 `700.HK` / `AAPL.US` / `D05.SG`） |
| `symbolIcon` | `string` | 标的图标 URL 模板，占位符 `{ticker}` / `{base}`；缺省无图标 |
| `requiresApiKey` | `boolean` | 只影响 `ProviderInfo.requiresApiKey` 提示；值始终由宿主设置/凭据面持有 |
| `capabilitiesFor(ticker)` | `(ticker) => ProviderVenueCapabilities \| undefined` | 逐标的能力；宿主经 `/symbol` 响应带给客户端，客户端在 `getSymbolInfo` 时缓存 |
| 能力 | 由 `venueInfoOf` 推导 | `enumerate` = 有目录方法；`symbolInfo` = 有目录**或**有时钟；`stream` 恒 true |

wire 投影在 `/sources`（清单）与 `/sources/:id`（单条，信封同形）：
`ProviderVenueInfo.displayName / requiresApiKey / clock / symbolIcon / capabilities`；
`displayName` 是双语的，客户端按当前 locale 选一个交给 Vela。浏览器侧由核心的
`Shell.sources` 读面（`dsh-invest/client` 也导出 `loadSourceInfos` / `loadSourceInfo`）
提供，设置面不再兼管数据源目录。打开投资 tab 的首帧由 `GET /bootstrap` 一次带回
charts / document / settings / sources / onboarding；单个资源仍保留各自路由，
bootstrap 缺席时客户端回退到它们。详情模板判定与详情 K 线
只要一个 venue 的事实，走 `/sources/:id`，不为一条源拉整份清单。按标的解析的时钟与能力走
`GET /data/:venue/symbol`（无目录也返回 `{ticker, clock}`），开市窗口走
`GET /data/:venue/calendar?ticker=&from=&to=&session=`。`bars` 与浏览器推送都接受可选
`session ∈ {regular, extended}`；regular 与 extended 在内存缓存、单飞、湖、WS 多路复用键上都分开。

**两条口径必须记住**：

1. **feed 的时钟默认周末休市**，`holidays` 只列额外休市日；lake 的 `MarketCalendar` 要求周末也显式列进
   `holidays`。两套口径各自服务不同问题，不合并。2026 年的 lists 来自：沪深交易所 2025-12-22
   休市安排、NYSE Holidays & Trading Hours、HKEX 通告 CT/075/25、新加坡 MOM 公共假期。
   **每年 12 月更新一次**；半日市不是休市，当前不建模。
2. **落盘缓存布局不变**：非 regular 的读不读盘也不写盘（一个 parquet 装两套时段会互相覆盖）。
   扩展时段的读因此没有 `stale` 回退。

**现在的状态（2026-11-27 校正）**：数据路径已经接进插件，早已不是「断在哪」。
`apply` 建 `InvestRuntime`（`packages/dsh-invest/src/host/invest/runtime.ts`，由
`src/index.ts:106` 引入），provider 用 `ctx.invest.provideVenue(s)` / `provideDataset(s)` /
`provideProviderConfig` / `provideSceneBinding` 注册；读取由 Router 选源
（`host/invest/bars-selection.ts`）、HostFeed 缓存与湖热读承担，出站统一经 `EgressPort`
（`fetchJson` + 可选 `openWebSocket`，代理 / 限速 / 计量 / 退避都在
`host/feed/index.ts` 与 `host/feed/proxy.ts`）。旧文引用的「`apply` 不 import
`host/providers/**`」描述的是迁移前的那一代：`host/providers/**`（CSV / user-file /
registry）与 `host/service/**` 仍在代码里，但**没有任何外部引用**（`grep` 只在
`host/service/market-data.ts` → `providers/registry` 之间互相引用），**不是** provider 的
接入路径。

## 5 · ★ 需要 API_KEY 的数据源

### 5.1 契约里今天已有的位子

活着的声明面是 manifest 与 provider 配置（`coverage.ts:118` 的 `credentials` 只在
旧 `host/providers/**` 里还被 csv / user-file / registry 读，**不是** provider 的接入面）：

| 位子 | 形状 | 读它的人 |
|---|---|---|
| `VenueManifest.requiresApiKey` | `boolean`（[`manifest.ts:425`](../../packages/dsh-invest/src/shared/invest/manifest.ts#L425)） | 设置页/详情来源提示；值始终由凭据面持有 |
| `ExecutionFacet.credential` | `readonly ExchangeCredentialField[]`（[`manifest.ts:354`](../../packages/dsh-invest/src/shared/invest/manifest.ts#L354)） | 执行器/连接表单据此渲染字段；binance / ccxt / longbridge 用它 |
| `ProviderConfigField` | `kind: 'secret'` + `env?: string`（[`shared/provider-config.ts`](../../packages/dsh-invest/src/shared/provider-config.ts)） | 插件页/管理面的配置弹窗；secret 值**永不回传**，只给 `configured` + 掩码 |
| `ctx.invest.credentialStore(options)` | 按 `<scope>/<账户或连接 id>` 写 `grant` 记录，字段的 `env` 作默认值（[`runtime.ts`](../../packages/dsh-invest/src/host/invest/runtime.ts)、[`trading/credentials.ts`](../../packages/dsh-invest/src/host/trading/credentials.ts)） | 需要多账户/多连接的交易所连接器 |
| `ctx.invest.credentials` | `resolve` / `describe` / `set` / `unset` + 记录读写（`records`） | provider 配置卡片读写引用值 |

**位子已经有**，所以"允许插件声明需要 API_KEY 的数据源"不是新开一条路，
而是**把它填满**：声明（`requiresApiKey` / `secret` 字段）→ 引用（`env` 名）→ 值（凭据域
或工作区 `.env` / 启动环境）。

### 5.2 宿主已有凭据缝（**实测**，不是设计愿景）

[07 §2](./07-trust-and-roadmap.md) 写的是 *"**若**宿主提供凭据缝（`packages/credentials/*`），走它"* ——
**它确实有**（宿主 `0.2.0-rc.2`）：

| 包 | 角色 |
|---|---|
| `@deepseek-ai/dsh-credentials` | **缝的定义**：`ctx.credentials`（cordis `Service`） |
| `@deepseek-ai/dsh-credentials-local` | **文件型实现**：`$DSH_HOME/.credentials.yaml`，POSIX 上**拒绝加载**其他用户可读的文件（要 `chmod 600`） |

缝的面（行号取自 `dsh-credentials-local/lib/index.js` 的实现，**DSH `0.2.0-rc.2` 实测**；
跨版本复核请重新定位）：

| 方法 | 返回 | 行 |
|---|---|---|
| `resolve(ref)` | `{ value, source: 'env' \| 'file' \| … } \| undefined` —— **唯一能拿到值的口** | `:473` |
| `describe(ref)` | `{ configured, source?, writable }` —— **永不返回值** | `:491` |
| `set` / `unset` | 写 / 删（空串被拒绝：*"use unset"*） | `:513` / `:517` |
| `readRecord` / `describeRecord` / `listRecords` / `modifyRecord` / `deleteRecord` | 按 `<owner>/<id>` 的**插件记录**（`api-key` / `grant`，grant 的 payload 由拥有者解释） | `:520`-`:568` |

**它的定位与我们同构**（`dsh-credentials/lib/types/index.js:1-6` 逐字）：

> *"Settings and composition files carry **references** to secrets — environment-variable names —
> while providers own the actual values and their storage. Consumers resolve a reference **once per
> operation**, so a changed credential reaches the next operation without any plugin restart, and
> configuration surfaces **describe a reference without ever seeing its value**."*

**我们自己的接缝**（`host/trading/credentials.ts`，结构类型、不 value-import 宿主包）：

| 面 | 行为 |
|---|---|
| `resolve(ref, workspaceRoot?)` | **工作区 `.env` → 启动环境 → 官方凭据域**；`workspaceRoot` 由调用方显式给（桌面端进程 cwd 是 profile 目录，不是用户工作区） |
| `describe(ref, workspaceRoot?)` | 是否配置 / 来源层 / 可写 / 掩码；**永不返回值** |
| `set` / `unset` | 只写官方凭据域；没有可写服务时**抛错**，不假装成功 |
| `readRecord` / `modifyRecord` / `deleteRecord` | provider 自有记录（`<scope>/<id>` 的 `grant`）；服务没有记录面时 `records === false` |
| `credentialStore({ scope, fields, idOf })` | 默认实现：记录优先、字段的 `env` 兜底；空串 = 保留原值；全部字段删空时删记录 |

工作区 `.env` 是**只读**的一层
（[`workspace-credentials.ts`](../../packages/dsh-invest/src/host/trading/workspace-credentials.ts)：
读 `join(root, '.env')`，写永远进全局凭据域）。

⚠️ **两条必须照抄的诚实条款**（同一个 README，逐字），别美化：

> *"只有你的 OS 用户能读取该文件，但 agent（智能体）的工具进程以同一用户身份运行，
> 因此该存储**无法向 agent 隔离机密**。"*
>
> *"这是**审慎，不是边界**：必须让提供方密钥远离自身 agent 的部署无法靠文件权限做到。"*

这与 [16 §2 第 8 条](./16-storage-evidence.md)（*"不能把'凭据服务'当成安全边界来卖"*）
是同一条纪律的两个来源 ⇒ **我们的 T2 故事只能说"集中存放 + 不进配置/界面/浏览器 + 不看就算了"**，
不能说"加密"、不能说"隔离"。

<a id="u-35"></a>
### 5.3 声明面：**secret 字段 + 环境引用名**（不是自造清单字段）

**宿主先例**（`@deepseek-ai/dsh-web-search-deepseek`，DSH `0.2.0-rc.2` 实测）证明了这条路的
形状：config 里放 `apiKeyEnv: z.string().role('credential-ref').default('DEEPSEEK_API_KEY')`
（`lib/index.js:278`），调用点 `credentialRef(config.apiKeyEnv)` 再 `credentials.resolve(...)`
（`:303`、`:312-314`），缺值报机器码 `WEB_PROVIDER_CREDENTIAL_MISSING`（`:204`），
值*"without retaining a credential on the provider"*（`:170-171`）。浏览器侧只
`describe([ref])` / `set(ref, value)`（`dsh-client-ui-settings-web-search/lib/client.js:212`、`:252`）。

**我们最终没走 schemastery 的 role**：provider 的字段声明已经在
`ProviderConfigField` 里（`shared/provider-config.ts`），不需要再进宿主 config schema。
落地形状是：

| 层 | 机制 | 例子 |
|---|---|---|
| 声明 | `ProviderConfigBackend.fields` 里 `kind: 'secret'` + `env`（引用名） | FMP：`apiKey` / `env: 'FMP_API_KEY'` |
| 界面 | 插件页/管理面的配置弹窗按字段渲染；`secret` 值**永不回传**，只有 `configured` + 掩码 | `ProviderConfigView.secrets` |
| 读写 | `ProviderConfigBackend.read/write` → `ctx.invest.credentials`（`resolve` / `set`） | `integrations/dsh-invest-provider-fmp/src/host/provider-config.ts` |
| 多账户 | `ctx.invest.credentialStore({ scope, fields, idOf })` → `<scope>/<id>` 的 `grant` 记录 | binance / ccxt / longbridge 的交易所连接 |

**已注册配置卡片的 8 个源**（`provider-catalog.ts` 的 `configurable: true`）：
`tushare`、`lixinger`、`infoway`、`fmp`、`longbridge`、`binance`、`ccxt`、`coingecko`。
其余需要 Key 的源（polygon / twelvedata / alpaca / tiingo）**只从启动环境读**
（`POLYGON_API_KEY` / `TWELVEDATA_API_KEY` / `APCA_*` / `TIINGO_API_KEY`），
没有设置页表单、也不走工作区 `.env` —— 这是现状，不是文档漏写。

⚠️ **反过来说一条**：[07 §1](./07-trust-and-roadmap.md) 说 *"等级是插件清单里的声明，运行时由用户在插件页授予"* ——
**这条在宿主里今天没有位子**。实测 `@deepseek-ai/dsh-package-manifest` 的 `DshManifest`
只有 `manifestVersion` / `bundle.patch` / `client`（README 字段表）+ `engines.dsh`，
**没有 permission / capability / credential 字段**，而且它自述 *"兼容性仅作声明"*、
安装器**不强制检查**。所以"T2 授权"今天唯一的真实落点是
**secret 字段 + 用户在设置页填/选一个引用名这个动作本身**。
⇒ 要么接受这个落点（我倾向接受：**装这个插件 = 第一次授权，填这个 key = 第二次**），
要么按 [D-11b](./01-scope.md#d-11b) 的判据承认"插件页 T2 授权"是核心缺的位子。→ **[U-35](#u-35)**

<a id="u-36"></a><a id="u-37"></a>
### 5.4 值与出站的关系（真正要裁的一条）

**关键事实：鉴权不只有"加一个头"。**

| 形态 | 例子 | 核心能统一注入吗 |
|---|---|---|
| 静态 header / query | finnhub、polygon、stock-sdk 类 | 能 |
| **POST body 带 token** | Tushare Pro（HTTP + token） | 旧端口不能（`getJson(url)` 连 POST 都没有，[`types.ts:42`](../../packages/dsh-invest/src/host/providers/types.ts)）；**manifest 的 `EgressPort.fetchJson` 可以**（`method` / `headers` / `body` / `binary`），`dsh-invest-provider-tushare` 就是这么接的 |
| **HMAC 签名**（时间戳 + nonce + secret） | ccxt 的私有接口 | 不能（签名知识留在 provider） |
| **socket / protobuf** | Futu（本机 WS + 自写帧）、长桥（官方 SDK 的私有连接） | 半开：请求-应答类可走 `openWebSocket`（**只 loopback**）；编解码仍由 provider 自己写 |

⇒ **核心不可能实现"一个带好鉴权的出站"**。两个方案：

| | 方案 ①：核心注入凭据 | 方案 ②：provider 在调用点解析 |
|---|---|---|
| 形状 | 核心持有值，出站端口按 ref 拼好 header | provider 每次操作 `resolve(ref)` 拿明文，自己拼请求，仍经核心出站端口发出 |
| provider 看得到明文？ | **否**（最强） | 是（内存里，一次操作） |
| 覆盖 | **只对静态 header/query 类源成立** | 全部（含签名、POST、socket） |
| 代价 | 核心要知道每个源的鉴权细节 ⇒ 每加一个源就要改核心（**正好违反 [D-11b](./01-scope.md#d-11b)**） | 明文进 provider 内存 |

**推荐 ②，但配三条约束**（每条都有先例，不是我编的）：

1. **值只在调用点存在**，不落任何字段、不进日志、不进 `descriptor` —— 照
   web-search-deepseek `:170-171` 逐字 *"without retaining a credential on the provider"*；
2. **审计记"这次出站用了哪个 ref"，不记值** —— 照 [07 §4](./07-trust-and-roadmap.md)
   的审计形状（`{ at, kind, actor, target, params, basis, result }` 里没有值的位置）；
3. **缺值 = `*_CREDENTIAL_MISSING` 的可重试失败说明**，不是异常 —— 照 [AGENTS.md](../../AGENTS.md) 的数据态约定
   与先例 `:204`。

⇒ **[U-36](#u-36)**

**2026-11 落地的接缝**（取代“值由核心按工作区注入”的旧路径）：

- provider 在 `execution` 切面的 `adapter` / 执行器上声明 `credential`
  （`ExchangeCredentialField[]`），由 `credentialStore` 按账户/连接读写；
- 默认实现 `ctx.invest.credentialStore({ scope, fields, idOf })` 把 `grant` 记录写进官方
  凭据域（`<scope>/<connectionId ?? id>`，payload 只有 provider 解释），字段的 `env` 作为
  默认值；读失败/没记录时退到该 `env` 的 `resolve`；
- `ctx.invest.credentials` 直接暴露接缝（`resolve` / `describe` / `set` / `unset` +
  `records`），配置卡片用它读写全局引用；解析顺序是
  **工作区 `.env` → 启动环境 → 官方凭据域**；
- 核心侧**没有** `.dsh/invest/credentials.json`，也不再在取数时读交易所连接密钥；
  `HistoryQuery.credentials` 只留给嵌入方/旧测试（类型上已标 `@deprecated`，
  默认装配不填，[`manifest.ts:174-181`](../../packages/dsh-invest/src/shared/invest/manifest.ts#L174-L181)）。
  需要 Key 的 venue 由 provider 自己解析：FMP / TuShare / 理杏仁 / Infoway 走
  `credentials.resolve`（工作区 `.env` → 启动环境 → 官方凭据域），
  Polygon / Twelve Data / Alpaca / Tiingo 只读 `process.env`，长桥保留 env 兜底；
  Binance / CCXT 的**交易**凭据走 `credentialStore`。

### 5.5 授权 = T2 的那道闸，插件化让它更清楚

[07 §1](./07-trust-and-roadmap.md) 的表：T2（*"券商持仓同步、需 API key 的数据源"*）
⛔ 默认关、**需显式授权**、且**只能插件**。插件化之后这条变得**可执行**：

- provider 是**独立包** ⇒ 用户**装它** = 第一次授权（不装就一格都没有，界面上是 `not-covered`）；
- 用户**填/选引用名** = 第二次授权（不填就是 `*_CREDENTIAL_MISSING`，一条可重试的说明）；
- 核心侧只有 `requiresApiKey` 这个**标记**与一份 secret 字段投影，永远不碰值。

**核心永不内建 key 源**（否则 T2 越了 [D-11](./07-trust-and-roadmap.md#d-11)）。B 类内建源应当**只要 `credentials: 'none'`**。

## 6 · 现状缺口（2026-11-27 对账）

| # | 缺口 | 状态 | 归属 |
|---|---|---|---|
| 1 | 旧 `host/providers/**` / `host/service/**` 与 `apply` 的关系 | **已不是接入路径**：provider 全走 `ctx.invest`；这两套只剩互相引用（`service/market-data.ts` → `providers/registry.ts`），`apply` 不 import，也没有别的消费者 | 无待裁 |
| 2 | **出站端口的实现**（超时 / 并发 / 退避 / 计量 / 代理 / 响应体上限） | **大部分已落地**：`createFetchJson` 有 10s 超时、并发闸、按端点的退避冷却、连接层失败重拨一次（超时不重拨，重拨发生在退避之前）、流量计量与 `feed.request` 遥测；`host/feed/proxy.ts` 做 CONNECT 隧道（只支持 `http://` 代理）。**出站读入的响应体本身仍没有上限**（dataset 侧另有一层：`DATASET_PAYLOAD_MAX_BYTES = 512 KiB` 或 provider 的 `maxBytes`，见 `host/invest/datasets/read.ts:290-310`） | 无待裁（**不是** [U-07](./08-engineering.md#u-07)） |
| 3 | **出站端口的能力面** | **已落地**：`fetchJson(url, { method, headers, body, binary })`（POST 走 TuShare；`binary: true` 给原始 `bytes`，官方 xls/xlsx 与 GBK 页面都因此能接），另有可选 `openWebSocket(url)`（Futu / Polymarket）。流仍走 `stream` 切面的 `ConnectionDriver` | 签名类由 provider 自己拼（[U-37](#u-37)） |
| 4 | 端口是否按用途分裂（provider 只读 / 文件存储读写） | 仍待裁；当前 provider 只用到出站面，本地文件读（`homeDir` / `user-file`）都在核心侧 | [U-28](./15-cache-and-architecture.md#u-28) |
| 5 | HTTP 面的承载（`connection.fetch` + 前缀变更） | 本页不再跟踪：provider 用 `EgressPort` 出站，需要自己的 HTTP 面的包（Viben）直接注册 `/dsh-invest-viben/*` | [U-07](./08-engineering.md#u-07) |
| 6 | 第一个真实源 | **已落地 26 个**（§3.0）；第一个是 `tencent-finance`（2026-10，公开 K 线 + `credentials: none`），第一个 key 源是 `fmp` | [U-02](./01-scope.md#u-02) / [U-34](#u-34) |
| 7 | **插件注册面** | `provideVenue(s)` / `provideDataset(s)` / `provideProviderConfig` / `credentialStore` / `provideScene(Binding)` / `homeDir`（`InvestSeam`，[`runtime.ts`](../../packages/dsh-invest/src/host/invest/runtime.ts)）；`/sources` 只投影只读元数据 | 2026-10-20 起步，2026-11 扩到 dataset / 配置 / 凭据 / 场景 |

> **旧文的「2026-10-20 边界」已过期**：那一版只接了第三方 K 线 venue；此后 manifest 补齐了
> 七切面（含 lake / execution / detail / stream / quote）、dataset 与场景注册，出站端口也补齐了
> POST / binary / WebSocket —— 所以「出站端口实现为空」这句话不再成立。

## 7 · 接入顺序（已走完，保留作回放）

1. **先定 [U-02](./01-scope.md#u-02) 与 [U-34](#u-34)** —— 第一个市场与插件粒度；结论是
   一个源一个包、A 股公开端点先行。
2. **出站端口实现 + 能力面** —— 已落地：`fetchJson`（超时/并发/退避/计量/代理）、
   `binary`、`openWebSocket`（只 loopback）。WS / socket 类源（Futu）因此能进。
3. **凭据只做两件事** —— 已落地为 secret 字段 + `credentialStore` / `credentials` 接缝
   （§5.3/§5.4）；值走工作区 `.env` / 启动环境 / 官方凭据域。
4. **第一个 provider：A 股公开端点** —— `tencent-finance`。
5. **第二个 provider：一个 key 源** —— `fmp`。

**剩余工作**（不是顺序问题，是覆盖问题）：

- 仍缺的品类见 [22 §3/§5](./22-data-coverage-roadmap.md)：宏观（社融 / PMI / 中债 / LPR）、
  期货持仓排名、可转债身份模型、研报 PDF / 一致预期；
- 预测市场第二家（Kalshi）仍只是计划；
- 响应体上限（§6 缺口 2）还没做 —— 大文件类源只能靠 provider 自己截断。

## 8 · 核实方法与版本（读本文前先读这一节）

| 标记 | 含义 |
|---|---|
| **代码** | 我 `npm pack` 下载产物并逐行读了 `.d.ts` / `.js`（本文最强的等级） |
| **元数据** | 只读了 npm registry 的字段（version / license / dependencies / `time.modified` / 下载量） |
| **README（声称）** | 只有包自己的文档说它做了什么，**未读实现** ⇒ 写"声称" |
| **未查** | 没动 |

**未核实项（诚实清单）**：

1. `market-feed` 的 provider 列表与"自动降级"（仅 README；最终没有采用它）。
2. `futu-api` 的**包身份**（npm 上的版本号与 Python 包同构，可疑）—— 未核实作者与仓库；
   我们最终没用它（`provider-futu` 手写最小帧，见 U-38）。
3. 各 key 源的 **SDK 是否允许注入 transport**（§3 多数标"未查"）—— 实际接入时都绕开了
   SDK（除 ccxt / longbridge），所以这一列不再是阻塞。
4. `stock-sdk` 的限速/熔断**实现质量**：只核实了**类型上有这些选项**，没读实现、没跑真网络；
   最终没有采用它。
5. 所有"公开端点"的**当前可用性与 ToS**：本文一律不作保证 ——
   [07 §3](./07-trust-and-roadmap.md) 的立场是"它是借来的"，用之前请自行确认服务条款。
6. §3 的下载量为 2026-10 的**上月**快照，与 26 个包的当前依赖无关。

**宿主侧的锚点**：DSH 自身的凭据域（§5.2 的行号来自 **DSH `0.2.0-rc.2`** 的
`dsh-credentials-local/lib/index.js`）；仓库内的宿主参照是
`references/deepseek-harness` @ `0.2.3-alpha.2`（`plugins.*` 席位与 `PluginManagerPage` 的行号
相对它）。跨版本复核请重新定位。

## U-38 · WebSocket 出站：Futu 这类「本机网关」怎么进

**状态（2026-11-27）**：**已落地**。`EgressPort.openWebSocket` 在
[`host/feed/ws.ts`](../../packages/dsh-invest/src/host/feed/ws.ts) 实现（只 `ws://`、只 loopback、
端口 1024–65535、连接 5s / 单帧 10s 超时），`provider-futu` 用它做请求-应答，
Polymarket 的 `stream` 也用它订阅 CLOB（`wss://ws-subscriptions-clob.polymarket.com/ws/market`）。
下面是当时的调研与裁定，保留作依据。

**事实**（`futu-api@10.12.7208` 的 `proto/`、`main.js:11-37`、`base.js:32-33,134-160`，
完整字段表见 `integrations/dsh-invest-provider-futu/docs/protocol.md`）：

- FutuOpenD 不提供 HTTP 行情面。两条传输：**TCP 11111**（长度前缀 + `Common.PacketID` + 业务包）
  与 **WebSocket 33333**（44 字节头 + 业务包），业务协议号 `1001` 初始化、`3103` 拉 K 线。
- 落地前 `EgressPort` 只有 `fetchJson`；`stream` 切面的 `ConnectionDriver` 是**推送**通道，
  不是「请求-应答」的会话式连接，套不上。

**裁定**：`EgressPort` 增加**可选** `openWebSocket(url) => SocketLike`（`send` / `receive` / `close`），
策略与出站闸同层：**只允许 `ws://127.0.0.1` / `ws://[::1]`**，端口限 1024–65535，
连接与单帧超时由实现负责。协议帧（44 字节头 + protobuf）由 provider 自己拼，
核心不认识 Futu。没有这个方法的部署里，Futu 端点不存在（不是报错）。

**为什么不选另外两条**：

- 走 TCP 11111：要自己在 core 里实现 `PacketID` 封装与长度前缀，而 SDK 的 Node 侧实现是
  WebSocket 版（`futu-api` 的 `base.js` 就是 WS），TCP 的逐字节布局**没有可读参考**。
- 引 `futu-api` / `protobufjs` 当运行期依赖：违背「provider 默认零依赖」的取向（例外只有
  cnindex / longbridge / viben 三处），且 `futu-api` 自身依赖一串包（供应链面积大）。

**代价**：核心多一条出站能力面（安全敏感，必须只放 localhost）；Futu 的 protobuf 编解码
要手写最小子集，字段号只能靠 `docs/protocol.md` 里的抄录，上游改协议时只能靠测试发现。
