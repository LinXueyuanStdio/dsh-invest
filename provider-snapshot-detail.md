---
title: 快照、报价与标的详情
description: 区分市场快照、自选批量报价与单个标的的详情请求。参考巨潮资讯的实现为已有股票补充公告，处理部分缺行、空列表、分页和多来源回退。
---

## 目标

先根据调用方手里的信息选接口。排行榜需要一批行情，自选已经有明确的目标列表，详情页则只请求某只标的的一个栏目。

| 调用场景 | 接口 | 返回内容 |
| --- | --- | --- |
| 获取市场快照 | `snapshot.read(port)` | `{ tickers, asOf }` |
| 请求一组特定标的的报价 | `quote.quote(targets, port, options)` | `{ rows, asOf, missing? }` |
| 查看某只股票的公告 | `detail.announcements(query, ports)` | 成功的数据页或带错误码的失败结果 |

## 要改哪些文件

在 `src/shared/manifest.ts` 选择要实现的能力。行情请求和字段换算放进 `src/host/`。批量报价参考 [<img class="package-icon" src="/blume-assets/content/_/e5b16a4641e3cdf0.svg" alt="" width="20" height="20" />Binance](https://github.com/LinXueyuanStdio/dsh-invest/tree/main/integrations/dsh-invest-provider-binance)的 [`tests/quote.spec.ts`](https://github.com/LinXueyuanStdio/dsh-invest/blob/main/integrations/dsh-invest-provider-binance/tests/quote.spec.ts)，详情参考 [<img class="package-icon" src="/blume-assets/content/_/9d6859a1a213ec40.svg" alt="" width="20" height="20" />巨潮资讯](https://github.com/LinXueyuanStdio/dsh-invest/tree/main/integrations/dsh-invest-provider-cninfo)的 [`src/host/detail.ts`](https://github.com/LinXueyuanStdio/dsh-invest/blob/main/integrations/dsh-invest-provider-cninfo/src/host/detail.ts)。

## 契约

### 快照和报价

每条快照至少包含 `ticker` 和 `price`。`changePct` 用百分数，例如上涨 2% 写 `2`。`volume` 是成交量，`quoteVolume` 是计价成交额。`asOf` 记录取得快照的时刻，单位为毫秒。

批量报价使用 `{ venue, ticker, market? }` 指定每个目标。通过 `caps.batch` 声明单次上限。只返回部分标的时，在 `missing` 里列出未覆盖的目标，宿主据此决定是否换源。

### 为其他来源的股票补公告

详情源可以没有自己的市场。以巨潮资讯为例，用户从腾讯行情打开股票时，`accepts` 收到的是这只股票的来源和代码。只比较自己的来源 ID 会漏掉这些请求。

在 `src/shared/manifest.ts` 中可以这样把现有详情实现包装为切面。此片段使用巨潮包内的函数。

```ts
import type { DetailFacet } from 'dsh-invest';
import { cninfoDetailProvider } from '../host/detail.ts';

const provider = cninfoDetailProvider();
const detail: DetailFacet = {
  caps: { sections: ['announcements'] },
  accepts: ref => provider.accepts({ venue: ref.venue, ticker: ref.symbol }),
  announcements: (query, ports) => provider.announcements!(query, ports),
};
```

`caps.sections` 要与实现的方法对应。`news` 和 `announcements` 可以在候选间回退，启用场景选源时顺序还会受可用性影响。`profile` 合并多个成功来源的段落，合并时按优先级排列，同 ID 的段只保留第一份。

## 失败与重试

标的存在但没有公告时返回空列表。映射表里没有对应代码时返回 `not-covered`。上游限流或结构异常要明确报告错误，临时失败用 `retryable` 表示能否重试。保留分页游标，避免翻页后重复返回首页。

## 验证

```bash
pnpm --filter dsh-invest-provider-cninfo exec vitest run tests/detail.spec.ts
pnpm --filter dsh-invest-provider-binance exec vitest run tests/quote.spec.ts
```

公告用例覆盖合法空集、代码未覆盖和上游失败。报价用例检查是否只映射请求的字段。自己的实现还要测试部分标的缺失的情况。界面联调时，从行情源打开详情，确认没有公告的标的仍可查看其他栏目。

**查看界面示例 · 标的详情中的资料栏目**

![标的详情中的资料栏目](/blume-assets/content/content/_screenshots/10-provider-snapshot-detail.png)
