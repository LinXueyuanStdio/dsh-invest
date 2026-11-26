# 17 · 全市场数据供应：插件化、候选源与 API_KEY 凭据面

> 本文回答三件事：
> ① **全市场供应怎么由插件拼出来**（为什么必然是插件化，而不是"核心内置几个源"）；
> ② **有哪些现成的 TypeScript 数据源包**，它们各自过不过得了我们那三道闸（含逐包核实结论）；
> ③ ★ **允许插件声明需要 API_KEY 的数据源** —— 声明放哪、值从哪来、值到哪去，
> 以及**宿主今天已经给出的凭据缝**（实测，不是设计愿景）。
>
> **裁定来源（2026-10）**：你的两条指示 —— *"我们会考虑通过插件化实现全市场数据供应"*、
> *"允许插件声明需要 API_KEY 的数据源"* ⇒ 登记为 [D-18](#d-18)，
> 由此派生的四个待裁项见 [U-34…U-37](#u-37)。
>
> **核实时点与范围**：npm registry 元数据 + `npm pack` 读产物；宿主 = DSH `0.2.0-rc.2`
> （`/Applications/DSH Desktop.app/Contents/Resources/app/node_modules/@deepseek-ai/`）。
> 每条结论都标了**核实等级**（见 §8），凡只有 README 支撑的一律写"声称"。

## 0 · 一句话结论

**全市场不是"选一个包"，是"填一张格子表"**；每个源一个包，每个包自己声明能力格、
限速、许可与凭据需求；**需要 API_KEY 的源在契约里本来就有位子**
（`credentials: 'none' | 'user-provided'`，[`coverage.ts:118`](../../packages/dsh-invest/src/shared/market/coverage.ts)），
而**值不该由我们发明一套存储** —— 宿主已经有凭据缝，且它给的模型
（配置里放**引用名**、值由提供方持有、消费方**每次操作解析一次**）与 [05 §4](./05-data.md)
"凭据只由 provider 自己持有，核心只存'引用'不存明文"**逐字同构**。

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
| 1 | **transport 可注入** | provider 拿不到 `fetch`（[`providers/types.ts:30-46`](../../packages/dsh-invest/src/host/providers/types.ts) 只有 `readTextFile` / `getJson` / `now` / `warn`）。一个自己 `import` 网络的 SDK 只能靠猴补丁全局 `fetch` 才能围起来 —— 那等于把红线写在文档里而不是类型里 | [06 §5 红线 2](./06-plugin-contract.md)、[`types.ts:11`](../../packages/dsh-invest/src/host/providers/types.ts) 逐字 *"约束写在类型里,不写在文档里"* |
| 2 | **依赖重量** | 零依赖优先。原生模块要进 `pnpm-workspace.yaml` 的 `allowBuilds`（**现只有 esbuild**，[AGENTS.md](../../AGENTS.md)）；带安装脚本的依赖默认不跑脚本 | [AGENTS.md](../../AGENTS.md)、[08 §1.6](./08-engineering.md) |
| 3 | **许可与 ToS** | B 类源是**借用的公开端点**：*"按 provider 限速、指数退避、熔断"*；GPL 类传染性许可直接排除 | [07 §3](./07-trust-and-roadmap.md) |

**外加一条不是闸的澄清**：红线 2 **不禁止用库**。它禁止的是"**第二个取数入口**" ——
SDK 必须是 provider 包内部的实现细节，出站仍然经核心的端口发（[06 §7.1](./06-plugin-contract.md) 的"唯一出口"）。
所以闸 1 的准确问法是：**这个 SDK 允许我把 transport 换成核心的端口吗？**

## 3 · 候选清单（2026-10 核实）

> 阅读约定：**版本 / 许可 / 月下载**来自 npm registry（下载量只是活跃度的粗糙代理，不等于质量）；
> **transport 列**是本文最花力气核实的一列，标注了是读了产物代码还是只看了 README。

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
2. **包名** `dsh-invest-provider-<slug>`；[02 §(数据源插件)](./02-repo.md) 已留两个位子
   （`dsh-invest-provider-ths/`、`dsh-invest-provider-tushare/`）。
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

wire 投影在 `/sources`（`ProviderVenueInfo.displayName / requiresApiKey / clock / symbolIcon / capabilities`）；
`displayName` 是双语的，客户端按当前 locale 选一个交给 Vela。按标的解析的时钟与能力走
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
`apply` 建 `InvestRuntime`（`packages/dsh-invest/src/host/invest/runtime.ts`），provider 用
`ctx.invest.provideVenue(s)` / `provideDataset(s)` / `provideSceneBinding` 注册；读取由
Router 选源（`host/invest/bars-selection.ts`）、HostFeed 缓存与湖热读承担，出站统一经
`EgressPort`（代理 / 限速 / 计量）。旧文引用的 `host/providers/**`、`host/service/**` 与
"`ProviderPorts` 出站实现为空"描述的是迁移前的那一代。

## 5 · ★ 需要 API_KEY 的数据源

### 5.1 契约里今天已有的位子

```ts
// packages/dsh-invest/src/shared/market/coverage.ts:118
/** 是否需要用户提供凭据。核心**不持有**凭据，只记这个标记。 */
readonly credentials: 'none' | 'user-provided';
```

**位子已经有**，所以"允许插件声明需要 API_KEY 的数据源"不是新开一条路，
而是**把它填满**：声明（`descriptor`）→ 引用（`providerConfig`）→ 值（宿主凭据缝）。

### 5.2 宿主已有凭据缝（**实测**，不是设计愿景）

[07 §2](./07-trust-and-roadmap.md) 写的是 *"**若**宿主提供凭据缝（`packages/credentials/*`），走它"* ——
**它确实有**（宿主 `0.2.0-rc.2`）：

| 包 | 角色 |
|---|---|
| `@deepseek-ai/dsh-credentials` | **缝的定义**：`ctx.credentials`（cordis `Service`） |
| `@deepseek-ai/dsh-credentials-local` | **文件型实现**：`$DSH_HOME/.credentials.yaml`，POSIX 上**拒绝加载**其他用户可读的文件（要 `chmod 600`） |

缝的面（行号取自 `dsh-credentials-local/lib/index.js` 的实现）：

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

解析优先级：*"密钥按一个固定顺序解析——先有值的位置胜出"*
（`dsh-credentials-local/README.zh.md` 逐字）⇒ **启动环境 > 存储文件 > 项目 `.env` > 主目录 `.env`**；
启动环境那份是**只读**的（写入被拒绝）。

⚠️ **两条必须照抄的诚实条款**（同一个 README，逐字），别美化：

> *"只有你的 OS 用户能读取该文件，但 agent（智能体）的工具进程以同一用户身份运行，
> 因此该存储**无法向 agent 隔离机密**。"*
>
> *"这是**审慎，不是边界**：必须让提供方密钥远离自身 agent 的部署无法靠文件权限做到。"*

这与 [16 §2 第 8 条](./16-storage-evidence.md)（*"不能把'凭据服务'当成安全边界来卖"*）
是同一条纪律的两个来源 ⇒ **我们的 T2 故事只能说"集中存放 + 不进配置/界面/浏览器 + 不看就算了"**，
不能说"加密"、不能说"隔离"。

<a id="u-35"></a>
### 5.3 声明面：用 config 的 **role**，别自己造清单字段

**先例实测**（`@deepseek-ai/dsh-web-search-deepseek` —— 一个"需要 API_KEY 的插件"，
正是我们要问的那类东西）：

| 行 | 内容 | 意义 |
|---|---|---|
| `lib/index.js:2` | `import { credentialRef } from "@deepseek-ai/dsh-credentials";` | 引的是**缝**，不是某个存储实现 |
| `:277` | `apiKey: z.string().role("secret").volatile(),` | **字面量密钥**（逃生口） |
| `:278` | `apiKeyEnv: z.string().role("credential-ref").default("DEEPSEEK_API_KEY").volatile(),` | ★ **声明面**：一个"**引用名**"字段，不是值 |
| `:303` | `const apiKeyEnv = credentialRef(config.apiKeyEnv);` | 名字 → branded ref |
| `:312-314` | `const credentials = ctx.get("credentials"); if (credentials !== void 0) return (await credentials.resolve(apiKeyEnv))?.value; const ambient = launchEnvironmentOf(ctx).get(apiKeyEnv);` | **动态取缝 + 降级**（缝不在就退启动环境），照我们 [AGENTS.md](../../AGENTS.md) 的服务注入判据 |
| `:170-171` | *"Resolve one operation's authentication headers **without retaining a credential on the provider**"* | 值只在调用点存在 |
| `:204` | 缺值报错逐字 *"…has no API key for …; store it through the credentials service …, export it in the launching environment, or set a literal "apiKey" …"*，带机器 code `WEB_PROVIDER_CREDENTIAL_MISSING` | 缺值 = **可重试的失败说明**（我们的数据态约定） |
| `:31`（`peerDependencies`） | `@deepseek-ai/dsh-credentials` | 类型边 |

浏览器侧同一个循环（`dsh-client-ui-settings-web-search/lib/client.js`）：
`:212` `await this.ctx.remote.credentials.describe([ref])`、`:252` `set(refOf(...), value)`
—— 页面**从 config 快照里取引用名**（`:195` 注释逐字 *"Ask the credentials domain about the reference the section currently names"*），
再问凭据域"配了没"。宿主侧是 `dsh-api-settings-controller/lib/types/credentials.js`
（`describe` 有 `MAX_DESCRIBE_REFS = 64` 的批量上限）。

**⇒ 我们该抄的形状**：provider 的 config 里放一个 `role('credential-ref')` 的**名字**字段，
用户填的是"**哪个环境变量/凭据名**"，值由宿主凭据域持有；
我们**不新增清单字段、不自建密钥存储、不把值画进界面**。

⚠️ **反过来说一条**：[07 §1](./07-trust-and-roadmap.md) 说 *"等级是插件清单里的声明，运行时由用户在插件页授予"* ——
**这条在宿主里今天没有位子**。实测 `@deepseek-ai/dsh-package-manifest` 的 `DshManifest`
只有 `manifestVersion` / `bundle.patch` / `client`（README 字段表）+ `engines.dsh`，
**没有 permission / capability / credential 字段**，而且它自述 *"兼容性仅作声明"*、
安装器**不强制检查**。所以"T2 授权"今天唯一的真实落点是
**config 的 role + 用户在设置页填/选一个引用名这个动作本身**。
⇒ 要么接受这个落点（我倾向接受：**装这个插件 = 第一次授权，填这个 key = 第二次**），
要么按 [D-11b](./01-scope.md#d-11b) 的判据承认"插件页 T2 授权"是核心缺的位子。→ **[U-35](#u-35)**

<a id="u-36"></a><a id="u-37"></a>
### 5.4 值与出站的关系（真正要裁的一条）

**关键事实：鉴权不只有"加一个头"。**

| 形态 | 例子 | 核心能统一注入吗 |
|---|---|---|
| 静态 header / query | finnhub、polygon、stock-sdk 类 | 能 |
| **POST body 带 token** | Tushare Pro（HTTP + token） | 旧端口不能（`getJson(url)` 连 POST 都没有，[`types.ts:42`](../../packages/dsh-invest/src/host/providers/types.ts)）；**manifest 的 `EgressPort.fetchJson` 可以**（`method` / `headers` / `body` / `binary`），`dsh-invest-provider-tushare` 就是这么接的 |
| **HMAC 签名**（时间戳 + nonce + secret） | ccxt 的私有接口 | 不能 |
| **socket / protobuf** | @stoqey/ib（TWS）、老虎（protobuf）、长桥 | 不能 |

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

- provider 在 `execution` 切面的 `adapter` 与执行器上声明 `credentials`；
- 默认实现 `ctx.invest.credentialStore({ scope, fields, idOf })` 把记录写进官方凭据域
  （`<scope>/<连接或账户 id>`，payload 只有 provider 解释），字段的 `env` 作为默认值；
- `ctx.invest.credentials` 直接暴露接缝（`resolve` / `describe` / `set` / `unset`），
  provider 配置页用它读写全局引用；
- 核心侧**没有** `.dsh/invest/credentials.json`，也不再在取数时读交易所连接密钥；
  需要 Key 的 venue 由 provider 自己解析（FMP 已如此，长桥保留 env 兜底）。

### 5.5 授权 = T2 的那道闸，插件化让它更清楚

[07 §1](./07-trust-and-roadmap.md) 的表：T2（*"券商持仓同步、需 API key 的数据源"*）
⛔ 默认关、**需显式授权**、且**只能插件**。插件化之后这条变得**可执行**：

- provider 是**独立包** ⇒ 用户**装它** = 第一次授权（不装就一格都没有，界面上是 `not-covered`）；
- 用户**填/选引用名** = 第二次授权（不填就是 `*_CREDENTIAL_MISSING`，一条可重试的说明）；
- 核心侧只有 `credentials: 'user-provided'` 这个**标记**，永远不碰值。

**核心永不内建 key 源**（否则 T2 越了 [D-11](./07-trust-and-roadmap.md#d-11)）。B 类内建源应当**只要 `credentials: 'none'`**。

## 6 · 现状缺口（接线断在哪，逐条）

| # | 缺口 | 状态 | 归属 |
|---|---|---|---|
| 1 | `apply` 不 import `host/providers/**` / `host/service/**` | 库已写好、无接线 | 无待裁 |
| 2 | **出站端口的实现**（超时 / 并发 / 响应体上限 / 重定向 / 仅 http(s) / UA） | **空** | 无待裁（**不是** [U-07](./08-engineering.md#u-07)） |
| 3 | **出站端口的能力面**：旧 `getJson(url)` **只有 GET**，没有 POST / header 注入 / 流 / WS | **manifest 的 `EgressPort` 已解决那一半**：`fetchJson(url, { method, headers, body, binary })` 支持 POST（TuShare 走这条）。流 / WS 仍走 `stream` 切面的 `ConnectionDriver`，不经过出站端口 | 签名类仍待裁（[U-37](#u-37)） |
| 4 | 端口是否按用途分裂（provider 只读 / 文件存储读写） | 待裁 | [U-28](./15-cache-and-architecture.md#u-28) |
| 5 | HTTP 面的承载（`connection.fetch` + 前缀变更） | 待裁 | [U-07](./08-engineering.md#u-07) |
| 6 | 第一个真实源 | **已落地两个**：`dsh-invest-provider-tencent-finance`（A 股/指数公开 K 线，`credentials: none`）与 `dsh-invest-provider-fmp`（美股 EOD，**需 API Key** —— 值走 §5.3 的 `credential-ref` + 每次操作解析） | [U-02](./01-scope.md#u-02) / [U-34](#u-34) |
| 7 | **插件 venue 注册面** | `ctx.invest.provideVenues(manifest)`：catalog / history 切面随 manifest 注册，`/sources` 只投影 `{ id, timeframes, maxLimit }` | 2026-10-20 落地，见 `docs/superpowers/specs/2026-10-20-dsh-invest-provider-tencent-finance-design.md` |

> **2026-10-20 的边界**：缺口 1 的「接线」只解决了**第三方 K 线 venue**这一半。
> `host/providers/**` 那套 `ProviderPorts` / coverage 契约仍然没有被 `apply` import；
> 缺口 2、3、4、5 一条都没变。所以本页 §6 的「出站端口实现为空」仍然成立 ——
> 腾讯包用的是 `HostFeed` 已有的 `fetch`，不是 `ProviderPorts`。

## 7 · 建议的接入顺序

1. **先定 [U-02](./01-scope.md#u-02) 与 [U-34](#u-34)**（第一个市场、插件粒度）—— 这两条不定，下面全是空转。
2. **出站端口实现 + 能力面**（缺口 2、3）：超时/限量/重定向/UA/限速/熔断**在核心实施一次**，
   并把 `getJson` 扩到"能带 header 与 POST"。（WS/socket 类源先不进第一个 provider。）
3. **凭据只做两件事**：`credentials: 'user-provided'` 标记 + config 里的 `credential-ref` 名字字段；
   值走宿主缝（[U-35](#u-35) / [U-36](#u-36) 裁定后落）。
4. **第一个 provider：A 股公开端点**（B 类、`credentials: 'none'`）—— 用 `stock-sdk` 的**形状**当参照
   （零依赖 + 可注入 transport + 自带限速/熔断/hostFallback），但不把它当契约。
5. **第二个 provider：一个 key 源**（`credentials: 'user-provided'`）—— 目的是**证明
   "加一个源 = 加一个包 + 用户填一个引用名"**，这正是插件化要买的那个性质。

## 8 · 核实方法与版本（读本文前先读这一节）

| 标记 | 含义 |
|---|---|
| **代码** | 我 `npm pack` 下载产物并逐行读了 `.d.ts` / `.js`（本文最强的等级） |
| **元数据** | 只读了 npm registry 的字段（version / license / dependencies / `time.modified` / 下载量） |
| **README（声称）** | 只有包自己的文档说它做了什么，**未读实现** ⇒ 写"声称" |
| **未查** | 没动 |

**未核实项（诚实清单）**：

1. `market-feed` 的 provider 列表与"自动降级"（仅 README）。
2. `futu-api` 的**包身份**（npm 上的版本号与 Python 包同构，可疑）—— 未核实作者与仓库。
3. 各 key 源的 **SDK 是否允许注入 transport**（本文多数标"未查"）——
   这一列在真要接某个源时必须补，因为它决定闸 1。
4. `stock-sdk` 的限速/熔断**实现质量**：我核实了**类型上有这些选项**，没读实现、没跑真网络。
5. 所有"公开端点"的**当前可用性与 ToS**：本文一律不作保证 ——
   [07 §3](./07-trust-and-roadmap.md) 的立场是"它是借来的"，用之前请自行确认服务条款。
6. 下载量为 2026-10 的**上月**快照。

**宿主侧的锚点根**：`/Applications/DSH Desktop.app/Contents/Resources/app/node_modules/@deepseek-ai/`
（DSH `0.2.0-rc.2`）；本文引用宿主时的行号都**相对该包的 `lib/`**，跨版本复核请重新定位。

## U-38 · WebSocket 出站：Futu 这类「本机网关」怎么进

**事实**（`futu-api@10.12.7208` 的 `proto/`、`main.js:11-37`、`base.js:32-33,134-160`，
完整字段表见 `integrations/dsh-invest-provider-futu/docs/protocol.md`）：

- FutuOpenD 不提供 HTTP 行情面。两条传输：**TCP 11111**（长度前缀 + `Common.PacketID` + 业务包）
  与 **WebSocket 33333**（44 字节头 + 业务包），业务协议号 `1001` 初始化、`3103` 拉 K 线。
- 现有 `EgressPort` 只有 `fetchJson`；`stream` 切面的 `ConnectionDriver` 是**推送**通道，
  不是「请求-应答」的会话式连接，套不上。

**裁定**：`EgressPort` 增加**可选** `openWebSocket(url) => SocketLike`（`send` / `receive` / `close`），
策略与出站闸同层：**只允许 `ws://127.0.0.1` / `ws://[::1]`**，端口限 1024–65535，
连接与单帧超时由实现负责。协议帧（44 字节头 + protobuf）由 provider 自己拼，
核心不认识 Futu。没有这个方法的部署里，Futu 端点不存在（不是报错）。

**为什么不选另外两条**：

- 走 TCP 11111：要自己在 core 里实现 `PacketID` 封装与长度前缀，而 SDK 的 Node 侧实现是
  WebSocket 版（`futu-api` 的 `base.js` 就是 WS），TCP 的逐字节布局**没有可读参考**。
- 引 `futu-api` / `protobufjs` 当运行期依赖：违反 provider「零 dependencies」约束，
  且 `futu-api` 自身依赖一串包（供应链面积大）。

**代价**：核心多一条出站能力面（安全敏感，必须只放 localhost）；Futu 的 protobuf 编解码
要手写最小子集，字段号只能靠 `docs/protocol.md` 里的抄录，上游改协议时只能靠测试发现。
