<p align="center">
  <img src="https://raw.githubusercontent.com/LinXueyuanStdio/dsh-invest/main/integrations/dsh-invest-provider-krx/icon.svg" width="80" height="80" alt="">
</p>

<h1 align="center">dsh-invest-provider-krx</h1>

<p align="center">
  <a href="https://www.npmjs.com/package/dsh-invest-provider-krx"><img alt="npm" src="https://img.shields.io/npm/v/dsh-invest-provider-krx?label=npm&amp;color=4d6bfe"></a>
  <a href="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml/badge.svg"></a>
  <a href="https://github.com/LinXueyuanStdio/dsh-invest/blob/main/integrations/dsh-invest-provider-krx/LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-2f6f4f.svg"></a>
</p>

[韩国交易所（KRX）](https://www.krx.co.kr/) 的上市名录可直接搜索。图表日线取自韩国金融委员会在公共数据门户发布的股票行情，需向该门户申请服务密钥。

## 安装与配置

```bash
pnpm add dsh-invest-provider-krx
```

1. 登录韩国公共数据门户，打开[股票行情服务（금융위원회_주식시세정보）](https://www.data.go.kr/data/15094808/openapi.do)，点击「활용신청」。
2. 在「投资 → 设置 → 提供商配置」中保存 `일반 인증키(Decoding)`，或在启动宿主前设置环境变量 `DATA_GO_KR_KEY`，然后打开 `krx:005930`。插件会对密钥编码，填写 Encoding 版本会导致重复编码。

## 提供什么

| 面 | 上游 | 内容 |
|---|---|---|
| 目录 | `kind.krx.co.kr` 的 상장법인목록（EUC-KR 表格） | 유가 / 코스닥 / 코넥스 三个市场（六位代码 + 公司名） |
| 日线 | `apis.data.go.kr/1160100/service/GetStockSecuritiesInfoService_V2/getStockPriceInfo_V2` | 未复权日线 OHLC + 成交量 |

标的写法：`krx:005930`、`005930`、`005930.KS`、`005930.KQ`、`kr005930` 都认。

## 未配置密钥

没有密钥时目录照常可用，画图会明确报「缺少 DATA_GO_KR_KEY」。

## 周期与复权

只有日线。复权只有 `none`。

## 限速

两次上游读之间至少 300 毫秒；一页最多翻 6 页上游（每页 100 行）；429 抛 `rate-limited`。

## 已知限制

- 没有分钟线与实时推送。
- 目录按交易所的「상장법인목록」下载解析（EUC-KR 表格），下载文件的列名变了会报错而不是静默变空。
- 公共数据门户的日线接口按「일별」粒度，盘中没有当日未完成的 K 线。

## 许可

本包 MIT。上游数据由韩国交易所与金融委员会公开发布，见 [THIRD-PARTY-NOTICES.md](./THIRD-PARTY-NOTICES.md)。
