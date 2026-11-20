# Changelog

## 0.5.0

- `index-fundamental` / `index-constituents` 增加 `market`（`cn` 默认 / `hk` / `us`）。
  港股指数代码是大写（`HSI`），美股允许前导点（`.INX`）。
- 新增 `index-candlestick`：指数日 K，`normal` 不复权 / `total_return` 全收益，
  默认 120 根、上限 500（上游没有 `limit`，按自然日窗口取回再切）。
- 新增 `company-profile`（cn / hk；美股上游未实现 → `not-covered`）与
  `company-dividend`（cn / hk / us；港股「无股息」记录保留原文）。
- 新增 `fund-dividend`：基金每份分红 + 除息日，默认回溯 5 年、上限 10 年。
- 指数载荷开始回显 `market`。

## 0.4.0

- `company-fundamental` / `company-financials` 增加 `market` 参数（`cn` 默认 / `hk` / `us`），
  走 `/api/{cn,hk,us}/company/...`。港股代码自动补零（`700` → `00700`），美股代码大写。
- 财报指标按地区拼：港股/美股没有 `y.ps.wroe.t`（带上整批 400）。
- payload 回显 `market`。
- 个股「基本面」tab 对港股/美股个股也出现。

## 0.3.0

- 新增 `lixinger:company-financials`：最近 5 期年报指标（营收/归母净利/扣非/毛利率/
  ROE/资产负债率/EPS/经营现金流）。指标按财报口径拼——银行/证券/保险没有毛利率。
- 新增 `lixinger:fund-profile`（基金类型/场内场外/成立退市日）与
  `lixinger:fund-net-value`（最近 N 个交易日净值）。
- 个股「基本面」tab 增加年报指标表。

## 0.2.0

- 新增三份 dataset：`lixinger:index-fundamental`（指数估值 + 10/5 年分位）、
  `lixinger:index-constituents`（指数样本，无权重）、`lixinger:company-fundamental`
  （A 股个股估值 + 10 年分位，按 `fsTableType` 选财报口径）。
- 分位点/股息率统一折成百分数出口；空窗口回显身份而不是报错。
- 接口调用收进 `host/http.ts`：429 → `rate-limited`、`code !== 1` 带上游 message、
  Token 不进 URL 与错误消息。

## 0.1.0

- 新建包：把理杏仁的指数跟踪基金从 `dsh-invest-provider-eastmoney` 里搬出来，
  注册成 `lixinger:tracking-fund`（参数 `index`，过滤出场内 ETF）。
- 新增 Token 配置卡片（`lixinger`）：写进官方凭据域 `LIXINGER_TOKEN`，启动环境兜底；
  不再依赖「恰好进程环境里有这个变量」。
- 指数详情页的「相关 ETF」tab 改订 `lixinger:tracking-fund`。
