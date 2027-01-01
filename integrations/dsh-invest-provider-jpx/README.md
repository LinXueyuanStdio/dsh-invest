<p align="center">
  <img src="https://raw.githubusercontent.com/LinXueyuanStdio/dsh-invest/main/integrations/dsh-invest-provider-jpx/icon.svg" width="80" height="80" alt="">
</p>

<h1 align="center">dsh-invest-provider-jpx</h1>

<p align="center">
  <a href="https://www.npmjs.com/package/dsh-invest-provider-jpx"><img alt="npm" src="https://img.shields.io/npm/v/dsh-invest-provider-jpx?label=npm&amp;color=4d6bfe"></a>
  <a href="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml/badge.svg"></a>
  <a href="https://github.com/LinXueyuanStdio/dsh-invest/blob/main/integrations/dsh-invest-provider-jpx/LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-2f6f4f.svg"></a>
</p>

[日本交易所集团（JPX）](https://www.jpx.co.jp/) 发布东京证券交易所上市名录，并通过 [J-Quants](https://jpx-jquants.com/en) 向个人投资者提供历史行情。本包搜索日股无需密钥，查看日线需要 J-Quants API Key。

## 安装与配置

```bash
pnpm add dsh-invest-provider-jpx
```

注册 J-Quants 并选择数据方案，登录[控制台](https://jpx-jquants.com/dashboard/quickstart)，在 **API Keys** 页面签发密钥。在「投资 → 设置 → 提供商配置」中选择东京证交所并保存密钥，或在启动宿主前设置环境变量 `JQUANTS_API_KEY`。可在图表中打开 `jpx:7203` 查看日线。详见 [V2 接入指南](https://jpx-jquants.com/en/spec/quickstart)。

## 提供什么

| 面 | 上游 | 内容 |
|---|---|---|
| 目录 | `www.jpx.co.jp/.../data_j.xlsx`（上場銘柄一覧） | プライム / スタンダード / グロース 三个内国股票板块（四位代码 + 銘柄名） |
| 日线 | `api.jquants.com/v2/equities/bars/daily`（J-Quants） | 未复权日线 OHLC + 成交量 |

标的写法：`jpx:7203`、`7203`、`7203.T`、`jp7203` 都认；代码按四位补零。

## 日线权限

免费档的历史数据延迟 12 周，每分钟最多请求 5 次。查询近期行情前请核对订阅范围。

没有 Key 时目录照常可用，画图会明确报「缺少 JQUANTS_API_KEY」。

## 周期与复权

只有日线。复权只有 `none`。

## 限速

J-Quants 两次请求之间至少 12.5 秒（免费档 5 次/分钟），一页按一年一个窗口往回翻，
最多 3 个窗口；429 抛 `rate-limited`。

## 已知限制

- 没有分钟线与实时推送。
- 目录只收三个内国股票板块；ETF・ETN、REIT 等不在这个市场里。
- 免费档的日线延迟 12 周：图上的最后一根不是最新交易日。上游会回一句「订阅覆盖
  2024-09-21 ~ 2026-09-21」这样的区间，本包读到之后把这个区间记下来、把窗口收窄到
  区间内再读一次，所以图上是「有数据的尾部」而不是一个 400。区间随时间往后滚。

## 许可

本包 MIT；运行期依赖 `dsh-invest-shared`（内含编译后的 SheetJS，Apache-2.0）。上游数据由东京证券交易所公开发布，见 [THIRD-PARTY-NOTICES.md](./THIRD-PARTY-NOTICES.md)。
