---
name: writing-dsh-invest-provider
description: 'Use when adding, changing, or reviewing a dsh-invest provider plugin in this repo — a new venue/data source (K-line history, catalog, lake), a chart integration, or a provider bug. Triggers: 数据源插件, provider, venue, VenueManifest, history facet, catalog facet, K线, K-line, 图表只有一根 K 线, 回溯分页, empty page 502, 拉不到历史, 图表没数据, 搜不到标的, TENCENT.HOST, new exchange, 接入行情.'
---

# 写一个 dsh-invest provider

核心是**微内核**：只认识 `VenueManifest` 和几张注册表。**一个上游源一个包**；数据源默认
**只有 host 半**，图表通过 `/sources` 自动发现，不需要浏览器半。

这个技能是**协议地图 + 症状分诊 + 分类检查清单**，不是 API 参考。精确签名以
`packages/dsh-invest/src/{shared,host}/**` 为准；文档 06/17 有旧名字（见 protocol §10）。

## 先读

| 你要做的事 | 读 |
|---|---|
| 协议全图（包、manifest、投影、数据路径、命名、验证） | [`references/protocol.md`](references/protocol.md) |
| 检查清单索引与严重度 | [`references/checklists/README.md`](references/checklists/README.md) |
| **数据源**（K 线/目录/湖；最常见的坑） | [`references/checklists/01-data-source.md`](references/checklists/01-data-source.md) |
| manifest / 注册 / 生命周期 | [`references/checklists/02-manifest-lifecycle.md`](references/checklists/02-manifest-lifecycle.md) |
| 图表发现 / 标的 / 时段 / 贡献 | [`references/checklists/03-chart-client.md`](references/checklists/03-chart-client.md) |
| 资讯 / 快照 / 推送 / 交易 | [`references/checklists/04-detail-snapshot-stream-execution.md`](references/checklists/04-detail-snapshot-stream-execution.md) |
| 打包 / 接线 / 测试 / 发布 | [`references/checklists/05-packaging-and-verification.md`](references/checklists/05-packaging-and-verification.md) |

## 五条硬约束

1. **只通过 `ctx.invest.provideVenues` 注册**，包在 `ctx.effect` 里；旧的
   `investSources`/`investExecutors`/`investExchanges`/`investLakeVenues` 已删除。
2. **manifest 是契约，caps 是数据**：周期用契约写法、`pageSize` 是真实上限、
   `adjust`/`sections`/`markets` 不撒谎。
3. **数据面四条**：每页是紧邻 `to` 的那一页；**空页是合法页，不是 502**；日线时间戳是
   `00:00 UTC`（所有市场）；分钟是交易所本地 bar 开盘转 epoch ms。
4. **一个出站口**：用 `EgressPort`，不直接 `fetch`；不 value-import 核心；不持有第二份
   数据/缓存/状态。
5. **验证到“看得见图”**：单测 + 包内 `check:all` + 真实 e2e；e2e 必须断言
   `bars.length > 1`，**只断言 200 会放过“1 根 K 线”**。

## 最小 host 半

```ts
import type { InvestHostCtx } from 'dsh-invest';
import { acmeManifests } from './shared/manifest.ts';

export const name = 'dsh-invest-provider-acme';
export const inject = ['invest'];

export function apply(ctx: InvestHostCtx): void {
  ctx.effect(() => ctx.invest.provideVenues(acmeManifests()), 'acme:venues');
}
```

## 症状分诊

| 症状 | 先查 |
|---|---|
| **图表只有 1 根 K 线** | `01-data-source` §0.1：上市前/空窗口返回 `[]` 被当成 502，progressive 丢失，轮询只补 1 根 |
| 往左拖没历史 / 只有一页 | `01-data-source` §0.2：每页返回窗口头部或最新 N，而不是紧邻 `to` 的 tail |
| 日期差一天 / 自选“缺少今日” | `01-data-source` §0.3：日线用了市场本地零点 |
| 图能画但 OHLC/成交量全错 | `01-data-source` §3：列序、单位、缺字段补 0 |
| 搜不到标的 / 源不出现在图表 | `03-chart-client` §1、§6：`/sources`、`assetClass`、id 含 `_`/`-`、目录只拉一页 |
| 插件装了但没反应 | `02-manifest-lifecycle` §5：投影、`capabilities`、注册是否抛错 |
| 交易/盘口/资讯不对 | `04-...`：section 1:1、`DataResult`、unknown 状态、对账 |

## 一条经验

**空数组有两种含义**：代码不存在，或代码存在但这段区间没有交易日。把后者当错误，会毁掉
图表的回溯分页（2026-11-14 腾讯 688836 日线只剩 1 根的真实事故）。只有当你能**可靠**
区分时才报错（404、元数据空、`qt` 空）；否则空页就是空页。

## 完成前

```bash
pnpm --filter dsh-invest-provider-<slug> run check:all
pnpm run check:all
DSH_E2E_PATH=e2e/providers/<story> pnpm run e2e
```

host 半改动必须重启 DSH；只刷新页面不生效。
