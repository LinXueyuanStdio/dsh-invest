---
title: 历史回填与行情湖
description: 为已有行情源提供历史下载，声明交易日历、品种、周期和请求预算。检查分页游标和错误分类，排查下载完成后图表仍读不到本地数据的原因。
---

## 目标

为已有行情源增加历史回填 (按给定标的、周期和时间范围，把缺少的历史数据补到本地。)能力。以日线为例，下载完成后，同一市场和标的的已收盘 K 线应能从本地读取。提供商负责分页取数，调度、写入和压实由宿主管理。

## 要改哪些文件

以 [<img class="package-icon" src="/blume-assets/content/_/7845d0fb2d122ee3.svg" alt="" width="20" height="20" />`integrations/dsh-invest-provider-tencent-finance/`](https://github.com/LinXueyuanStdio/dsh-invest/tree/main/integrations/dsh-invest-provider-tencent-finance) 为例。`src/shared/manifest.ts` 声明 `facets.lake`，`src/host/lake.ts` 实现交易日历和日线驱动。分页与错误类型见核心的 `src/shared/lake/driver.ts`。

## 契约

### 对齐读写身份

`lake.caps.markets` 只能包含已声明的市场。每个市场都要在 `caps.calendars` 配置日历。通常还要有对应的 `history` 读取能力。仅用于下载时，明确设置 `backfillOnly` 或 `backfillOnlyMarkets`。

用 `map` 指定单个映射，多市场分别映射时使用 `maps`，两者不能同时声明。腾讯股票的单市场映射只需要来源 ID 和市场类型。

```ts
import type { LakeFacet } from 'dsh-invest';

const map: LakeFacet['map'] = {
  venue: 'tencent',
  marketType: 'stock',
};
```

检查 `map.venue` 与驱动 ID、`marketType` 与驱动支持的市场是否相符。代码转换后也要核对，例如上游使用 `sh600519`，本地读写必须一致地使用同一个代码。

### 返回一页已收盘数据

`create(port)` 返回一个或多个 `VenueDriver`。K 线驱动需要提供 `BarSource` 的日历、请求权重、标的目录、分页和错误分类。

| 接口 | 关键约束 |
| --- | --- |
| `limits.weightPerMinute`、`limits.cost(request)` | 按上游配额声明每分钟预算和单次成本 |
| `listInstruments` | 输出市场内可下载的标的 |
| `fetchBars(request)` | 尊重 `from`、`to`、`tf`、`kind` 和 `limit`，返回 `{ records, nextFrom? }` |
| `classifyError(error)` | 返回带 `kind` 的错误分类对象，可附 `retryAfterMs` |

回填接受不超过一天的固定时长周期。周线、月线和按成交笔数聚合的周期不适用。返回下一页游标时必须向前推进，避免反复下载同一页。

## 失败与重试

湖驱动使用 `rate-limit`、`transient`、`fatal` 分别表示限流、暂时失败和不可恢复的错误。它们与[在线历史接口](/provider-catalog-history)的错误码不同。将分类交还调度器，避免驱动自行无限重试。

空页可能是休市，也可能是上游截断。只有能用交易日历或相应市场规则证明这段确无数据时，才可以标记为已核实的空区间。

## 验证

```bash
pnpm --filter dsh-invest-provider-tencent-finance exec vitest run tests/lake.spec.ts
```

确认日历、下载窗口和已收盘数据的筛选符合预期。接入后用 `GET /dsh-invest/lake/venues` 查驱动，用 `GET /dsh-invest/lake/markets` 查市场。下载一个已结束的小窗口，再读同一标的、市场和周期。下载成功却读不到时，先对照映射和代码转换。

**查看界面示例 · 模拟交易中的历史数据与补齐入口**

![模拟交易中的历史数据与补齐入口](/blume-assets/content/content/_screenshots/13-provider-lake.png)
