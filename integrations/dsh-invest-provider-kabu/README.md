<p align="center">
  <img src="https://raw.githubusercontent.com/LinXueyuanStdio/dsh-invest/main/integrations/dsh-invest-provider-kabu/icon.svg" width="80" height="80" alt="">
</p>

<h1 align="center">dsh-invest-provider-kabu</h1>

<p align="center"><strong>三菱 UFJ eSmart · kabu Station</strong></p>

<p align="center">
  <a href="https://www.npmjs.com/package/dsh-invest-provider-kabu"><img alt="npm" src="https://img.shields.io/npm/v/dsh-invest-provider-kabu?label=npm&amp;color=4d6bfe"></a>
  <a href="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml/badge.svg"></a>
  <a href="https://github.com/LinXueyuanStdio/dsh-invest/blob/main/integrations/dsh-invest-provider-kabu/LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-2f6f4f.svg"></a>
</p>

[三菱 UFJ eSmart 证券](https://kabu.com/) 的 kabuステーション API 通过本机终端提供证券交易接口。本包使用终端令牌访问日本股票账户。

## 安装与配置

```bash
pnpm add dsh-invest-provider-kabu
```

按[官方开通流程](https://kabucom.github.io/kabusapi/ptal/howto.html)申请使用 API，在[终端的 API 设置](https://kabu.com/kabustation/manual/system_setting15.html)启用接口并设置 API 密码。通过对应环境的 `POST /token` 获取令牌，将返回的 Token 填入券商连接。

## 终端与账户限制

按[官方 REST 1.5 规范](https://github.com/kabucom/kabusapi/blob/master/reference/kabu_STATION_API.yaml)接本机终端，只支持日本股票特定口座、日元、100 股整手、东证+ 限价。授权后在对应环境输入 /token 取得的令牌。测试用本机 18081，生产用 18080。终端验证环境仅用于协议核验，不以其结果推断实盘撮合。实盘默认只读，写入另填 LIVE。

令牌与已登录的单个终端绑定，终端没有独立的账户标识，切换账户或更换登录令牌时须新建连接，旧委托请到终端核对。终端不提供独立账面现金字段，账户现金按证券端现货可买额 AuKCStockAccountWallet 展示，不含银行联动额度，不能用作净值核算。持仓读取终端当前价，挂单按特定口座现货查询，累计成交量须与明细一致。可显式选择 IOC 限价单（FrontOrderType=27）。默认普通限价单的 ExpireDay=0 按终端的最近可交易日解释，收盘后可能是下一交易日。查询与撤单用终端回执 OrderId，超时不补发。仅离线验证。
