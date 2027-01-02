---
title: 标的目录与历史 K 线
description: 让搜索结果与历史行情使用一致的标的代码，声明真实可用的周期和复权方式，处理请求窗口、成交量缺失、上市前的空数据和上游限流。
---

## 目标

搜索 `600519` 选中腾讯行情后，应能用同一代码读取日线。目录负责列出标的，历史接口负责按市场、周期和时间范围返回 K 线。排查空图时需要分别验证这两步。

## 要改哪些文件

以 [<img class="package-icon" src="/blume-assets/content/_/7845d0fb2d122ee3.svg" alt="" width="20" height="20" />`integrations/dsh-invest-provider-tencent-finance/`](https://github.com/LinXueyuanStdio/dsh-invest/tree/main/integrations/dsh-invest-provider-tencent-finance) 为例，先读 `src/shared/manifest.ts` 的市场声明，再看 `src/host/facets.ts` 的请求构造、`symbol.ts` 的代码转换和 `parse.ts` 的响应解析。

## 契约

### 从目录返回可重用的代码

`catalog.list(market, port)` 返回 `SymbolRow[]`。`ticker` 使用来源内部的代码，如 `600519`。只在构造上游请求时补上交易所前缀。提供名称时填 `description`，并在 `catalog.caps` 声明 `names: true`。目录中每个代码都应能被对应的 `markets[].symbols` 接受。

### 声明真实可用的周期

`history.caps` 中的 `timeframes`、`pageSize` 和 `adjust` 都需要填写。下面的声明适用于只提供不复权日线、每页最多 100 根的来源。

```ts
import type { HistoryFacet } from 'dsh-invest';

const caps: HistoryFacet['caps'] = {
  timeframes: ['1d'],
  pageSize: 100, // [!code highlight]
  adjust: ['none'],
};
```

只覆盖部分市场时加上 `markets`。多个供应商确实能回答同一批请求时，才把它们归到同一个 `planes` 分组。即使市场类型都是 `stock`，A 股与美股也需要区分。

核对 `HistoryCaps` 时还应检查 `notCoveredStatus`（上游表示标的不在覆盖范围的 HTTP 状态码）和 `synthetic`（测试或模拟数据，排除在自动选源之外）。完整声明见 [manifest.ts](https://github.com/LinXueyuanStdio/dsh-invest/blob/main/packages/dsh-invest/src/shared/invest/manifest.ts)。

### 实现历史读取

`history.fetch(query, port)` 接收 `query.series` 和可选的 `from`、`to`、`limit`。按 `series.symbol`、`timeframe` 和 `adjust` 构造请求，经 `port.fetchJson` 读取并检查响应，再返回 `{ bars }`。

每根 K 线的 `eventTime` 是起始时刻的 Unix 毫秒值。`open`、`high`、`low`、`close` 都必须是有效数字。缺少成交量时省略 `volume`，只有确定没有成交时才填零。检查跨日时区和午休，避免把收盘时间当作开盘时间。

## 失败与重试

| 上游结果 | 如何返回 |
| --- | --- |
| 标的存在，查询窗口早于上市日 | 成功返回 `{ bars: [] }` |
| 明确表示标的不存在 | 用 `classifyError` 归为 `not-covered`，或声明对应的 `notCoveredStatus` |
| 触发配额限制 | 归为 `rate-limited`，让宿主安排退避 |
| 响应结构变化或数值无法解析 | 返回可诊断的上游错误，避免把异常变成空历史 |

## 验证

```bash
pnpm --filter dsh-invest-provider-tencent-finance exec vitest run tests/facets.spec.ts tests/parse.spec.ts
```

检查用例覆盖日线和分钟线的请求参数、复权选择、返回窗口及无数据情况。接入自己的源时，增加同一代码的目录和历史联测。安装后在图表中选择搜索结果，切换到声明的周期，并按[数据读取与订阅](/data-flow)核对实际来源。

**查看界面示例 · 在标的搜索中筛选来源**

![在标的搜索中筛选来源](/blume-assets/content/content/_screenshots/09-provider-catalog-history.png)
