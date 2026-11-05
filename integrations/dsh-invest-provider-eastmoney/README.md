# dsh-invest-provider-eastmoney

把**东方财富的场内 ETF 目录与前复权 K 线**注册进核心 `dsh-invest` 的微内核。

装上它，核心就多出两样东西：

```text
图表:  EASTMONEY.HOST:510050      (或 EASTMONEY.HOST:sh510050)
搜索:  场内 ETF 目录（约 1000 只，按 `type: etf` 归到 Vela 的 ETFs 页签）
```

卸掉它，图表里就没有 `EASTMONEY.HOST`，ETF 搜索也少这一份目录 —— 不会留下一个
永远空白的价。

## 详情面板

本包还向 `ctx.investDetails` 注册 `eastmoney:stock`：

- `news`：A 股个股新闻（标题/摘要/来源/时间/外链，支持翻页）；
- `profile`：15 段 F10（公司概况、发行上市、所属板块、核心题材、主要财务、
  盈利预测、机构观点、股东结构、分红送转、主营构成、经营评述、最新公告、
  公司简介、经营范围、特色指标）；
- 东财请求串行 1s + 0–250ms 抖动；可选段失败只进 `warnings`，不拖垮整块简况；
- 标的范围：沪深 A 股（0/3/6 开头）；ETF/B 股/北交所暂不提供，面板会显示空态。

## 安装

```bash
pnpm add dsh-invest-provider-eastmoney
```

然后把包内 `cordis.patch.yml` 插进 profile（`dsh.bundle.patch` 已声明）：

```yaml
- insert:
    - id: dsh-invest-provider-eastmoney
      name: dsh-invest-provider-eastmoney
```

## 提供什么

| 面 | 内容 |
|---|---|
| venue | `eastmoney`，路由前缀 `/dsh-invest/data/eastmoney` |
| 周期 | `1 / 5 / 15 / 30 / 60 / D / W / M`（上游 `klt` 1/5/15/30/60/101/102/103） |
| 复权 | 前复权（`fqt=1`），与腾讯源同一口径 |
| 目录 | `clist` 的四个 `MK` 板块（沪/深 ETF、沪/深 LOF），按 `type: etf` 上报 |

代码写法：裸 6 位（`510050`）或带前缀（`sh510050` / `sz159915`）。只认场内基金
代码段（`5` 开头沪市、`15/16/18` 开头深市），且**前缀不能覆盖代码段**：`sh600519`
（股票）与 `sh159915`（深市代码写沪市前缀）都是 `not-covered`，不打上游 ——
否则这个「ETF 源」会静默去拉股票或一个不存在的 secid。

## 数据完整性

- 目录分页读取，`total` 缺席时最多读 `100 × 100` 条就停，不猜上限死循环。
- K 线列序是 `date, open, close, high, low, volume, amount`（**不是** OHLC），
  用例钉住它。
- 日线时间戳固定为该交易日的 `00:00 UTC`；分钟线按上海时区换算。

## 许可

MIT。上游端点是公开接口，没有 SLA；使用前请自行确认服务条款。
