# 首页卡片与榜单的第二源

Status: implemented（2026-12-08）

## 0 · 问题

首页发现页的 9 张数据卡里 8 张直连单一 provider dataset；榜单页 31 个场景里 16 个只有
一个候选；全球卡依赖的 `market:global` 也只有新浪。任何一个源（尤其东财）被限流或
故障时，用户看到的是错误态，而不是另一家的同一份数据。

这一轮把首页能确定同义的数据槽位改成场景订阅，并补上第二源；没有同义源的不硬凑。

## 1 · 发现页卡片

卡片载荷契约归首页（`packages/dsh-invest-home/src/shared/card-scenes.ts`）。卡片仍声明
兜底 dataset，同时声明首选场景；宿主解析出 `resolved` 后客户端只订阅它。

| 场景 | 主源 | 第二源 | 载荷差异 |
|---|---|---|---|
| `home:today` | `eastmoney:headlines` | `sina:news-roll`（新增） | 无；新浪给 `{items:[{id,title,time,summary,url}]}` |
| `home:hot-stocks` | `eastmoney:hot-stocks` | `sina:a-share-movers` | `code→ticker`、`amount→turnover` |
| `home:hot-sectors` | `eastmoney:hot-sectors` | `sina:sector-boards`（新增） | 新浪没有 BK 代码与主力净流入；行是静态行，资金列自动隐藏 |
| `home:limit-up` | `eastmoney:limit-up` | `ths:limit-up` | 同花顺是 `items` 与文字连板；总数取涨停统计 |
| `home:turnover` | `tencent:turnover` | `eastmoney:turnover`（新增） | 同形 `{points:[{date,amount}]}` |
| `home:capital-flow` | `eastmoney:capital-flow` | `sina:a-share-inflow`（新增） | 东财是主力净额，新浪是全单净额；卡片按实际字段选表头 |
| `home:calendar` | `eastmoney:calendar` | `forex-factory:calendar` | 字段名与时区折一次；只覆盖本周宏观事件 |

`home:ma` 没有第二家（并购事件是东财的报表口径）；`home:data-center` 是静态入口。

## 2 · 榜单页

在既有场景上补候选，场景 id 不改（pin / exclude 与历史样本都挂在它上面）。

| 场景 | 新增候选 | 口径 |
|---|---|---|
| `home:ranking:eastmoney.a-share-losers` | `sina:a-share-losers`（新增） | 跌幅榜带全单净额 |
| `home:ranking:eastmoney.a-share-main-inflow` | `sina:a-share-inflow`（新增） | 全单净流入，不是主力口径 |
| `home:ranking:eastmoney.a-share-net-outflow` | `sina:a-share-outflow`（新增） | 同上 |
| `home:ranking:eastmoney.sector-gainers` | `sina:sector-boards`（新增） | 行业聚合，无 BK 代码、无主力流入 |
| `home:ranking:eastmoney.sector-industry` | `sina:sector-boards`（新增） | 同上 |
| `home:ranking:dsh-invest-home.crypto-gainers` | `binance:top-tickers` | 没有市值列 |
| `market:global` | `tencent:global`（新增） | 腾讯只有 5/7 个资产，日经与韩综进 `unavailable` |

## 3 · 兼容列

榜单表只固定标的列（名次 / 名称 / 代码 / 副标题）。其余列由描述符声明，渲染时：

- 只要这一列在当前行里一个有效值都没有，整列不画；
- 有值的列按 tier 重排出唯一档位：第一列 primary、第二列 secondary、其余 tertiary；
- 容器查询据此在窄屏只留一列、中屏两列、宽屏全部。

所以同一个场景换源后，东财的「主力净额」与新浪的「净额」不会同时出现，也不会把
另一家的空列画成破折号。每列仍由 `price / percent / money / integer / delta / text`
六种既有渲染逻辑之一负责。

## 4 · 仍未双源的场景

| 场景 | 原因 |
|---|---|
| `sector-concept` | 新浪的概念板块汇总页已 404；没有第二家 |
| `sector-flow` | 唯一能补的新浪行业聚合没有主力净额，补上会变成「用涨跌幅冒充资金流」 |
| 四个期货榜 | 每家交易所的日行情只有本所发；新浪期货是连续合约快照，不是同一批标的 |
| 两个港股榜 | 腾讯没有公开的港股排行榜；新浪港股是固定 15 只快照，不是全市场涨幅榜 |
| `crypto-market-cap` | 市值只有 CoinGecko 一类聚合源给；Binance 没有市值 |

## 5 · 验证

```bash
pnpm --filter dsh-invest-home exec vitest run
pnpm --filter dsh-invest-provider-eastmoney exec vitest run
pnpm --filter dsh-invest-provider-sina exec vitest run
pnpm --filter dsh-invest-provider-tencent-finance exec vitest run
pnpm --filter dsh-invest-provider-ths exec vitest run
pnpm --filter dsh-invest-provider-forex-factory exec vitest run
pnpm --filter dsh-invest-provider-binance exec vitest run
```

覆盖点：场景声明与 seed 对齐、每个校验器的坏形状、适配器的字段映射、空列隐藏与档位、
资金卡两种表头、非 BK 板块行的静态渲染、东财成交额的两个指数交集、腾讯全球的 5/7 与
`unavailable`、财经日历的时区换算。
