<p align="center">
  <img src="https://raw.githubusercontent.com/LinXueyuanStdio/dsh-invest/main/integrations/dsh-invest-provider-tiingo/icon.svg" width="80" height="80" alt="">
</p>

<h1 align="center">dsh-invest-provider-tiingo</h1>

<p align="center">
  <a href="https://www.npmjs.com/package/dsh-invest-provider-tiingo"><img alt="npm" src="https://img.shields.io/npm/v/dsh-invest-provider-tiingo?label=npm&amp;color=4d6bfe"></a>
  <a href="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml/badge.svg"></a>
  <a href="https://github.com/LinXueyuanStdio/dsh-invest/blob/main/integrations/dsh-invest-provider-tiingo/LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-2f6f4f.svg"></a>
</p>

[Tiingo](https://www.tiingo.com/) 提供证券和外汇等市场的历史与实时数据。本包接入美股和外汇目录，以及两个市场的分钟线和日线。

## 安装与配置

```bash
pnpm add dsh-invest-provider-tiingo
```

登录后在 [API Token 页面](https://api.tiingo.com/account/api/token)复制个人令牌。在「投资 → 设置 → 提供商配置」中选择 Tiingo 并保存令牌，或在启动宿主前设置环境变量 `TIINGO_API_KEY`。只填令牌本身，插件会添加 `Authorization: Token` 请求头。

## 市场与周期

| venue | 市场 | 标的写法 | 周期 |
|---|---|---|---|
| `tiingo` | 美股 | `AAPL` / `BRK.B` | `1m / 5m / 15m / 30m / 1h / 1d` |
| `tiingo.fx` | 外汇 | `EURUSD` / `EUR/USD` | `5m / 1h / 1d` |

## 目录

全量美股目录：官方公开的 `supported_tickers.zip`（ZIP 内 `supported_tickers.csv`），
只取 `assetType=Stock`。清单没有名称列，目录行用 ticker 当展示名；K 线仍按
`TIINGO:TICKER` 取（注意免费档的 500 标的/月）。

外汇目录：`/tiingo/fx`，一次返回 290 个三位 ISO 货币对；`us100usd` 这类指数 /
商品行按 base/quote 字段过滤掉。

## 限制

- 免费档：**500 个唯一标的/月、50 次/小时、1000 次/天**。包内按 50 次/小时做令牌闸，
  额度用完最多等 5 秒再抛 `rate-limited`。
- 美股分钟走 `/iex/{ticker}/prices`（IEX 实时），日线走 `/tiingo/daily/{ticker}/prices`。
- 外汇走 `/tiingo/fx/{ticker}/prices`，`resampleFreq` 分别取 `5min` / `1hour` / `1day`。
- 不复权：用原始价字段，不碰 `adj*`。
- 没有详情/盘口。
