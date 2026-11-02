# dsh-invest-provider-szse

把**深交所的 ETF 目录与日线**注册进核心 `dsh-invest` 的微内核。

装上它，核心就多出两样东西：

```text
图表:  SZSE.HOST:159915        (或 SZSE.HOST:sz159915)
搜索:  深交所 ETF 目录（约 770 只，按 `type: etf` 归到 Vela 的 ETFs 页签）
```

卸掉它，图表里就没有 `SZSE.HOST`，ETF 搜索也少这一份目录 —— 不会留下一个
永远空白的价。

## 安装

```bash
pnpm add dsh-invest-provider-szse
```

然后把包内 `cordis.patch.yml` 插进 profile（`dsh.bundle.patch` 已声明）：

```yaml
- insert:
    - id: dsh-invest-provider-szse
      name: dsh-invest-provider-szse
```

## 提供什么

| 面 | 内容 |
|---|---|
| venue | `szse`，路由前缀 `/dsh-invest/data/szse` |
| 周期 | `D / W / M`（上游只有日线；周/月按 ISO 周 / 自然月从日线聚合） |
| 目录 | 深交所「ETF列表」（`CATALOGID=1945`），按 `type: etf` 上报 |
| 推送 | 没有（未声明 `stream`，核心走 HTTP 轮询与落盘缓存） |

代码写法：裸 6 位（`159915`）或带前缀（`sz159915` / `SZ159915`）。只认深市 ETF
代码段（`158` / `159`）—— 沪市股票（`600519`）、沪市 ETF（`510050`）、深市 LOF
（`16xxxx`）在这里都是 `not-covered`，不打上游。

## 数据完整性

- **目录分页**：每页 10 条、共约 770 条 / 77 页，串行读完；按**原始行数**推进，
  空页 / 短页 / 到达 `recordcount` 才停。首页有行却一行都解析不出时**报错**，
  不静默回一个空目录。
- **单元格是 HTML**：`sys_key` 形如 `<a …><u>159915</u></a>`，`kzjcurl` 形如
  `<a … title='点击简称查询公告'><u>创业板ETF易方达</u></a>`。代码与简称都从
  `<u>` 里取；`title` 只是操作提示，不能当名称。
- **K 线列序不是 OHLC**：`picupdata` 的一行是
  `[date, open, close, low, high, change, pct, volume, amount]` —— 第 3 列是收盘、
  第 4 列是**最低**、第 5 列是**最高**。用例用线上原始行钉住它（把第 4 列当 high
  会得到 `high < close`）。
- **时间戳**：日线固定为该交易日的 `00:00 UTC`；周/月的桶取周期起点
  （ISO 周一 / 当月 1 日）的 `00:00 UTC`。
- **周/月聚合**：open 取桶内首根、close 取末根、high 取 max、low 取 min、
  volume（与成交额，若每根都有）求和。整桶都没有成交量时不输出 `volume`
  （0 会被画成「零成交」）。
- **上游失败语义**：未知代码与沪市代码都回 `HTTP 200 + code:"-1"`，本包折成可读
  错误；核心按契约映射成 `upstream-error`（可重试），而不是「这只票没有 K 线」。

### 已知边界

- 上游只回最近约 **201 个交易日**的日线（实测 159915：2025-12-30 起 201 根），
  且**不接受窗口参数**；本包按 `from/to/limit` 在本地裁剪，所以更早的历史取不到。
  周/月线由这段日线聚合，深度与日线相同。
- 上游还有 `cycleType=33/34` 的周/月端点（周线可回溯到 2012 年），本包**没有用**：
  统一从日线聚合，日线与周/月线才是同一份口径。
- 没有分钟线，所以 `timeframes` 只有 `D/W/M`。
- 目录是串行 77 页；上游会偶发 `502`（实测连续多页），失败时整次枚举以
  `upstream-error` 结束、不返回一份残缺列表 —— 下一次查询会重来，成功后被核心
  缓存一小时。

## 许可

MIT。上游端点是公开接口，没有 SLA；使用前请自行确认服务条款。
