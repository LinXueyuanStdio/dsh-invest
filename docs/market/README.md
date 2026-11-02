# 新增一个 market：实现指南

> 这份目录回答一个问题：**给 dsh-invest 增加一个市场（market），到底要改哪些东西？**
>
> 读者是后续批量开发 dsh 插件的子 agent，以及做最终验收的人。每份文档都尽量落到
> **文件、函数、测试和验收命令**，而不是“设计原则”。先读本页，再按任务选读。

## 0. 先统一三个词

| 词 | 在本仓库里的含义 | 代码落点 |
|---|---|---|
| **market / venue** | 一个交易场所（Binance、Coinbase、Hyperliquid、上交所…）。新增一个市场，本质是新增一个 `Venue` 配置 | `packages/dsh-invest/src/host/feed/venues.ts` |
| **provider** | 一个**数据源**。它可能服务一个或多个市场；也是一个 venue 在图表里的 provider 名 | `Venue.provider`、`BUILTIN_PROVIDERS` |
| **instrument / listing** | 可寻址实体与它在某市场的挂牌。行情和自选里的身份是 `venue:ticker`（图表里写作 `VENUE.HOST:TICKER`） | `shared/market/ids.ts`、`shared/document.ts` |

**市场不是标签，是一组规则**：时区、交易日历、交易时段、币种、最小变动单位、
结算/交收、复权、合约乘数。今天的 feed 只实现了「K 线读取」这一层；如果新市场需要
交易日历/集合竞价/复权，必须先补模型，再谈接数据（见 [`01-domain-model.md`](./01-domain-model.md)）。

## 0.1 当前已接的市场（2026-10，代码事实）

| venue | provider | 类型 | 数据层 | 图表 `.HOST` | 自选 | 交易 |
|---|---|---|---|---|---|---|
| `binance` | Binance（`dsh-invest-provider-binance`） | crypto spot | ✅ 插件 venue | ✅ | ✅ | ✅（Binance executor） |
| `binance-testnet` | Binance Testnet（插件） | crypto spot | ✅ 插件 venue | ✅ | ✅ | ✅ testnet |
| `coinbase` | Coinbase（`dsh-invest-provider-ccxt`） | crypto spot | ✅ 插件 venue | ✅ | ✅ | ❌ |
| `hyperliquid` | Hyperliquid（`dsh-invest-provider-ccxt`） | crypto perp | ✅ 插件 venue | ✅ | ✅ | ❌ |
| `tencent` | 腾讯行情（`dsh-invest-provider-tencent-finance`） | A 股 / 指数 | ✅ 插件 venue | ✅ | ✅（手动/导入） | ❌ |
| `eastmoney` | 东方财富 ETF（`dsh-invest-provider-eastmoney`） | 场内 ETF | ✅ 插件 venue | ✅ | ✅（手动/导入） | ❌ |
| `sse` | 上交所 ETF（`dsh-invest-provider-sse`） | 场内 ETF | ✅ 插件 venue | ✅ | ✅（手动/导入） | ❌ |
| `szse` | 深交所 ETF（`dsh-invest-provider-szse`） | 场内 ETF | ✅ 插件 venue | ✅ | ✅（手动/导入） | ❌ |
| `fmp` | Financial Modeling Prep（`dsh-invest-provider-fmp`） | 美股 EOD | ✅ 插件 venue（**需 API Key**） | ✅ | ✅（手动/导入） | ❌ |
| 其它 | — | — | 需新增 Venue | 需接线 | 需目录/类别 | 需 executor |

**核心是微内核**：交易所实现全部在 `integrations/dsh-invest-provider-*`，核心**不带任何**
交易所。A 股来自 `dsh-invest-provider-tencent-finance`（装上才有 `TENCENT.HOST`），
Binance 来自 `dsh-invest-provider-binance`，Coinbase / Hyperliquid / OKX / Bybit / Kraken
来自 `dsh-invest-provider-ccxt`；美股 EOD 来自 `dsh-invest-provider-fmp`（需要 API Key，
目录按订阅能力降级：付费读全量名录，免费退到三个活跃榜）。自选“添加标的”的目录目前
固定请求 Binance `exchangeInfo`（只覆盖 crypto）；A 股靠“按代码加入”手动输入或
TradingView 导入（`SSE:600519`），不要把它当成目录搜索已经支持股票。

## 1. 两条实现路线（先选路线，再动手）

### 路线 A：核心内置市场（当前不适用）

微内核之后核心**不带任何交易所**，`BUILTIN_PROVIDERS` / `VENUES` 都是空表。
这条路线只留给「公司内部希望随核心一起发布」的源；公网交易所一律走路线 B。
下面的改法是这条缝还在时的样子，新增核心自带源时照着补。

要改的位置是核心 + 自选插件：

```
shared/settings.ts          BUILTIN_PROVIDERS / DEFAULT_SETTINGS
host/feed/venues.ts         Venue 工厂 + BUILTIN_FACTORIES + VENUES
host/feed/index.ts          HostFeed 的 venue 表（通常不用改）
client/chart/vela-controller.ts  hostProviders / createVelaProviders
client/components/chart-page.tsx providerIdsOf
watchlist add-symbol + grouping   市场元数据、资产类别、交易所列表
tests + e2e                见 07
```

### 路线 B：独立 provider 插件（已有**窄缝**，2026-10-20）

适用于：第三方数据源、需要 API_KEY、需要独立版本节奏、不能改核心的场景。

现状比 [`06-provider-plugin-contract.md`](./06-provider-plugin-contract.md) 的草案少很多，
但**取数已经能接**：

1. 核心的 `ctx.investSources` 注册表接受一个 host-only 的 `venue`
   （`request` / `parse` / 可选 `accepts`）；`/sources` 只把
   `{ id, timeframes, maxLimit }` 投影给浏览器，函数不会过 wire。
2. `createVenues(settings, pluginVenues)` 把插件 venue 合并在内置/自定义之后，
   同 id 先到者胜出；`HostFeed` 对没有设置项的插件 venue 跟随全局代理，注册表版本
   进缓存签名（晚注册也会在下次取数生效）。
3. 图表页从 `/sources` 读周期表并注册 `TENCENT.HOST` 这类 provider；
   自选靠“按代码加入”/TradingView 导入加入 `tencent:600519`。
4. 参考实现：`integrations/dsh-invest-provider-tencent-finance`（纯 REST）、
   `integrations/dsh-invest-provider-binance`（四张注册表全用）、
   `integrations/dsh-invest-provider-ccxt`（SDK 型 `bars`/`symbols` 接缝）、
   `integrations/dsh-invest-provider-fmp`（**需要 API Key**：config 里的
   `apiKey`/`apiKeyEnv` + 每次请求 `ctx.credentials.resolve`）。

**仍然没有**：插件级启停、按 venue 的代理设置、**清单级**的凭据/限速/许可/coverage
声明（凭据今天只有插件自己 Config 里的引用名，见
[architecture/17 §5.3](../architecture/17-data-source-plugins.md)）。
所以路线 B 对**需要 API_KEY 的源**已经通了（`fmp` 是活样本），代价是凭据引用名与
本地开关都得由插件自己的 `Config` 承载，而不是清单里的 `credentials` 字段。
`ctx.investProviders` 这个**应用层派生视图**也还没做
（注册面是拆开的：数据源 `investSources`、执行器 `investExecutors`）。

## 2. 文档地图

| 文档 | 回答什么 | 什么时候读 |
|---|---|---|
| [`01-domain-model.md`](./01-domain-model.md) | 市场、标的、挂牌、覆盖率、身份字符串；哪些是契约，哪些是当前实现 | 动手前 |
| [`02-host-feed-venue.md`](./02-host-feed-venue.md) | 怎样写一个 `Venue`：request/parse/周期/限速/错误/quoteVolume；HostFeed 的不变量 | 写数据层 |
| [`03-settings-and-client-wiring.md`](./03-settings-and-client-wiring.md) | 设置里的 provider、图表 `.HOST` provider、标的的 `VENUE:TICKER` 写法 | 接图表 |
| [`04-watchlist-and-catalog.md`](./04-watchlist-and-catalog.md) | 自选如何读新市场；symbol 目录、筛选、分组、资产类别、图标 | 接自选 |
| [`05-trading-execution.md`](./05-trading-execution.md) | 行情市场 ≠ 交易通道；什么时候要做 executor、风控、凭据、审批 | 需要下单时 |
| [`06-provider-plugin-contract.md`](./06-provider-plugin-contract.md) | 独立 provider 插件的目标契约与核心缺口 | 要做第三方源时 |
| [`07-testing-and-acceptance.md`](./07-testing-and-acceptance.md) | 单测/路由/客户端/e2e/真实数据/截图验收；命令与门禁 | 每个任务收尾 |
| [`08-subagent-playbook.md`](./08-subagent-playbook.md) | 批量子 agent 的拆分、文件所有权、依赖 DAG、prompt 模板 | 编排开发时 |
| [`09-cookbook-add-kraken.md`](./09-cookbook-add-kraken.md) | 一个完整示例：新增 Kraken 现货（含映射、代码骨架、测试） | 第一次练手 |
| [`10-checklist.md`](./10-checklist.md) | 一页纸勾选清单 | 提交前 |
| [`11-failure-modes.md`](./11-failure-modes.md) | 真实踩过的坑与反模式 | 卡住/评审时 |

## 3. Definition of Done（新增市场的总门禁）

一个市场只有同时满足以下条件，才算“接好了”：

- [ ] **G0 类型/构建**：`pnpm --filter dsh-invest run check:all` 与
      `pnpm --filter dsh-invest-watchlist run check:all` 绿。
- [ ] **G1 数据**：真实上游能返回 K 线；venue 的 `parse` 有「字段缺失/非数/乱序/重复」用例；
      错误映射为 `not-covered` / `rate-limited` / `upstream-error` / `bad-args`。
- [ ] **G2 图表**：设置里出现新 provider；`BINANCE.HOST` 式的 `.HOST` provider 能切图；
      ticker 映射正确（新市场如果是 `BTC-USD`/`XBTUSD`，不能直接拿 `BTCUSDT`）。
- [ ] **G3 自选**：`venue:TICKER` 能加入/读取/刷新；卡片/详情显示真实 quote 或明确的 `—`；
      筛选/分组不会把新市场误判成 crypto/stocks（或明确加入对应资产类别）。
- [ ] **G4 真实 e2e**：`DSH_E2E_PATH=e2e/watchlist pnpm run e2e:run` 至少覆盖
      「加入新市场标的 → 表格有价 → 点行切图」；不允许使用本地模拟行情服务。
- [ ] **G5 视觉**：深色/浅色各一张截图；新增 provider 的设置行/列表没有破版。
- [ ] **G6 文档**：本目录对应页面的「新增市场清单」勾完；新 market 的时区/币种/限速/许可写清楚。

## 4. 给批量 agent 的三条硬规则

1. **一条行情路径**：浏览器与插件都不能自己 `fetch` 上游行情；必须经
   `HostFeed` → `/dsh-invest/data/:venue/bars`（或未来的 provider 服务）。
   新增市场时**不要**复制一份 fetch 逻辑。
2. **不许 mock**：验收必须用真实 provider（e2e 当前直连 Binance 公共端点）；
   测试 fixture 可以造，但产品路径不能有假行情。
3. **改共享文件要串行**：`shared/settings.ts`、`host/feed/venues.ts`、
   `chart-page.tsx`、`add-symbol-dialog.tsx` 是热点；多个 agent 同时改会互相覆盖。
   见 [`08-subagent-playbook.md`](./08-subagent-playbook.md) 的所有权表。

## 5. 最小改动示例（路线 A）

只接行情/图表，不做交易，最小集合是：

1. `shared/settings.ts`：加 `BUILTIN_PROVIDERS` 一项。
2. `host/feed/venues.ts`：写 `xxxVenue(baseUrl)`，加入 `BUILTIN_FACTORIES` 与 `VENUES`。
3. `client/chart/vela-controller.ts`：`hostProviders` + `createVelaProviders` 加 `.host`。
4. `watchlist`：`parseInstrument` 通常已支持 `venue:ticker`；补 asset class/venue 展示与
   add-symbol 目录。
5. 测试与 e2e。

具体逐文件顺序见 [`02-host-feed-venue.md`](./02-host-feed-venue.md) 与
[`03-settings-and-client-wiring.md`](./03-settings-and-client-wiring.md)。
