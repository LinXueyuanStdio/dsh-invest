<p align="center">
  <img src="https://raw.githubusercontent.com/LinXueyuanStdio/dsh-invest/main/integrations/dsh-invest-provider-twelvedata/icon.svg" width="80" height="80" alt="">
</p>

<h1 align="center">dsh-invest-provider-twelvedata</h1>

<p align="center">
  <a href="https://www.npmjs.com/package/dsh-invest-provider-twelvedata"><img alt="npm" src="https://img.shields.io/npm/v/dsh-invest-provider-twelvedata?label=npm&amp;color=4d6bfe"></a>
  <a href="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml/badge.svg"></a>
  <a href="https://github.com/LinXueyuanStdio/dsh-invest/blob/main/integrations/dsh-invest-provider-twelvedata/LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-2f6f4f.svg"></a>
</p>

[Twelve Data](https://twelvedata.com/) 通过统一的行情 API 提供多市场时间序列。本包接入美股和外汇的标的目录、分钟线和日线，两类市场都需要密钥。

## 安装与配置

```bash
pnpm add dsh-invest-provider-twelvedata
```

登录账户，在 [API Keys](https://twelvedata.com/account/api-keys) 复制密钥，在「投资 → 设置 → 提供商配置」中选择 Twelve Data 并保存。也可以在启动宿主前设置环境变量 `TWELVEDATA_API_KEY`。插件优先读取工作区凭据。

## 市场与周期

| venue | 市场 | 标的写法 | 周期 |
|---|---|---|---|
| `twelvedata` | 美股 | `AAPL` / `BRK.B` | `1m / 5m / 15m / 30m / 1h / 1d` |
| `twelvedata.fx` | 外汇 | `EURUSD` / `EUR/USD` | `1m / 5m / 15m / 30m / 1h / 1d` |

## 目录

全量美股目录：`/stocks?country=United States&type=Common Stock`，按 `count` 逐页补齐。
外汇目录：`/forex_pairs`，一次返回约 1399 个货币对，契约 ticker 统一成 `EURUSD`。

## 限制

- 免费 **Basic**：8 credits/分钟、800/天。包内令牌闸在额度用完时最多等 5 秒，再抛 `rate-limited`。
- `1min` 数据只从 **2020-02-10** 开始；intraday 一般只有几年。
- **只开美股与外汇**：HKEX 与 A 股交易所需要 Pro 及以上档位，本包不声明这两个市场（声明了就是让用户点了才 403）。
- 不复权；`status:'error'` 的 200 响应会当错误抛，不折成空页。
