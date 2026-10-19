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
| `binance` | Binance | crypto spot | ✅ HostFeed | ✅ | ✅ | ✅（Binance executor） |
| `binance-testnet` | Binance Testnet | crypto spot | ✅ HostFeed | ✅ | ✅ | ✅ testnet |
| `coinbase` | Coinbase | crypto spot | ✅ HostFeed | ✅ | ✅ | ❌ |
| `hyperliquid` | Hyperliquid | crypto perp | ✅ HostFeed | ✅ | ✅ | ❌ |
| 其它 | — | — | 需新增 Venue | 需接线 | 需目录/类别 | 需 executor |

**没有内置股票/期货/外汇/宏观数据源**。自选“添加标的”的目录目前固定请求 Binance
`exchangeInfo`（只覆盖 crypto），别把参考图里的美股/CME 当成已支持。

## 1. 两条实现路线（先选路线，再动手）

### 路线 A：核心内置市场（今天就能做，默认路线）

适用于：Binance、Coinbase、Hyperliquid、Kraken、OKX 这类**公开行情端点**，
或者公司内部希望随核心一起发布的源。

要改的位置是核心 + 自选插件：

```
shared/settings.ts          BUILTIN_PROVIDERS / DEFAULT_SETTINGS
host/feed/venues.ts         Venue 工厂 + BUILTIN_FACTORIES + VENUES
host/feed/index.ts          HostFeed 的 venue 表（通常不用改）
client/chart/vela-controller.ts  hostProviders / createVelaProviders
client/components/chart-page.tsx tickerForProvider / providerIdsOf
watchlist add-symbol + grouping   市场元数据、资产类别、交易所列表
tests + e2e                见 07
```

### 路线 B：独立 provider 插件（目标形态，当前**没有**注册缝）

适用于：第三方数据源、需要 API_KEY、需要独立版本节奏、不能改核心的场景。

⚠️ **当前核心没有 `ctx.investProviders`/`ctx.investFeed` 这类注册服务**。
现有 `Venue` 表只从 `BUILTIN_PROVIDERS`/`custom` 设置构造（`createVenues`）。
因此路线 B 不是“照着模板写个插件”就能装上的；必须先完成：

1. 核心提供一个 host 服务（建议 `ctx.investProviders.register(descriptor)`），
   生命周期可 dispose、失败开放；
2. `createVenues` 从注册表合并，而不是只读内置设置；
3. 客户端能读到 provider 的展示名、资产类别、默认 ticker 映射；
4. 权限/凭据/限速/许可字段进入 descriptor；
5. 测试覆盖“插件缺失/注册失败/重复 id”三种状态。

在这些完成前，**批量 agent 请走路线 A**，不要把未实现的 API 写进插件。
路线 B 的契约草案见 [`06-provider-plugin-contract.md`](./06-provider-plugin-contract.md)；
它标注了“目标 / 未实现”，不能当作现状引用。

## 2. 文档地图

| 文档 | 回答什么 | 什么时候读 |
|---|---|---|
| [`01-domain-model.md`](./01-domain-model.md) | 市场、标的、挂牌、覆盖率、身份字符串；哪些是契约，哪些是当前实现 | 动手前 |
| [`02-host-feed-venue.md`](./02-host-feed-venue.md) | 怎样写一个 `Venue`：request/parse/周期/限速/错误/quoteVolume；HostFeed 的不变量 | 写数据层 |
| [`03-settings-and-client-wiring.md`](./03-settings-and-client-wiring.md) | 设置里的 provider、图表 `.HOST` provider、activeProvider、ticker 映射 | 接图表 |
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
4. `client/components/chart-page.tsx`：`tickerForProvider` 加映射。
5. `watchlist`：`parseInstrument` 通常已支持 `venue:ticker`；补 asset class/venue 展示与
   add-symbol 目录。
6. 测试与 e2e。

具体逐文件顺序见 [`02-host-feed-venue.md`](./02-host-feed-venue.md) 与
[`03-settings-and-client-wiring.md`](./03-settings-and-client-wiring.md)。
