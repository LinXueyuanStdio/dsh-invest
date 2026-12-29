<p align="center">
  <img src="https://raw.githubusercontent.com/LinXueyuanStdio/dsh-invest/main/integrations/dsh-invest-provider-nse/icon.svg" width="80" height="80" alt="">
</p>

<h1 align="center">dsh-invest-provider-nse</h1>

<p align="center">
  <a href="https://www.npmjs.com/package/dsh-invest-provider-nse"><img alt="npm" src="https://img.shields.io/npm/v/dsh-invest-provider-nse?label=npm&amp;color=4d6bfe"></a>
  <a href="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml/badge.svg"></a>
  <a href="https://github.com/LinXueyuanStdio/dsh-invest/blob/main/integrations/dsh-invest-provider-nse/LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-2f6f4f.svg"></a>
</p>

印度国家证券交易所（NSE）的上市名录、日线与收盘快照。数据来自交易所自己发布的归档文件，不需要 API Key。

## 提供什么

| 面 | 上游 | 内容 |
|---|---|---|
| 目录 | `nsearchives.nseindia.com/content/equities/EQUITY_L.csv` | 全部上市股票（代码 + 公司名 + 系列 + ISIN） |
| 日线 | `nsearchives.nseindia.com/products/content/sec_bhavdata_full_DDMMYYYY.csv` | 每个交易日的全市场收盘行情，逐日拼成一页 |
| 快照 | 同上，取最近一个交易日 | 最新收盘价、涨跌幅、成交额 |

标的写法：`nse:RELIANCE`、`RELIANCE`、`RELIANCE.NS` 都认。

## 周期与复权

只有日线。交易所没有「一只票一段历史」的公开文件，历史只能靠逐日文件拼；分钟线更是没有。
复权只有 `none`，价格就是交易所披露的未调整收盘价。

## 分页与成本

一根日线 = 一个全市场文件（约 400 KB）。一页最多 60 根，也就是一次读最多打开 60 个文件；
同一份文件在进程内按日期缓存（90 个交易日），所以**同一窗口的第二只票几乎不再打上游**。
第一次读一只票、60 根日线约 24 MB 流量，之后同一窗口内换票基本免费。

## 限速

两次上游读之间至少 200 毫秒，同一批文件最多 4 个并发；遇到 HTTP 429 抛 `rate-limited`。

## 已知限制

- 没有分钟线与实时推送。
- 日线与快照跳过周末及已知的 2026–2027 年 NSE 全天休市日。临时停市仍按日文件的 404 跳过。
- 归档里没有「代码 → 最新报价」的轻量接口，快照要读一整份全市场文件。
- 同一代码在多个系列（EQ / BE / BZ）里出现时优先 `EQ`。

## 许可

本包 MIT。上游数据由印度国家证券交易所公开发布，见 [THIRD-PARTY-NOTICES.md](./THIRD-PARTY-NOTICES.md)。
