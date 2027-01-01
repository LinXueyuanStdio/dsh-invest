<p align="center">
  <img src="https://raw.githubusercontent.com/LinXueyuanStdio/dsh-invest/main/integrations/dsh-invest-provider-kis/icon.svg" width="80" height="80" alt="">
</p>

<h1 align="center">dsh-invest-provider-kis</h1>

<p align="center"><strong>Korea Investment &amp; Securities</strong></p>

<p align="center">
  <a href="https://www.npmjs.com/package/dsh-invest-provider-kis"><img alt="npm" src="https://img.shields.io/npm/v/dsh-invest-provider-kis?label=npm&amp;color=4d6bfe"></a>
  <a href="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml/badge.svg"></a>
  <a href="https://github.com/LinXueyuanStdio/dsh-invest/blob/main/integrations/dsh-invest-provider-kis/LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-2f6f4f.svg"></a>
</p>

[韩国投资证券（KIS）](https://securities.koreainvestment.com/) 通过 KIS Developers 提供行情和交易接口。本包接入韩国股票现金交易，模拟和实盘使用不同的应用凭据。

## 安装与配置

```bash
pnpm add dsh-invest-provider-kis
```

按 [KIS Open API 申请指引](https://apiportal.koreainvestment.com/about-howto)关联证券账户和用户 ID，在官网或 App 申请 Open API 服务，分别领取 App Key 和 App Secret，再为相应环境获取访问令牌。

支持 KIS 个人综合账户（八位 CANO 加 `-01`），仅限韩元、KRX 六位数字代码和当日普通限价。按[官方示例](https://github.com/koreainvestment/open-trading-api/blob/main/kis_devlp.yaml)分开配置模拟和实盘的账户、App Key、App Secret 和对应的有效 Access Token（不含 Bearer）。令牌由用户自行更新。实盘交易还需显式启用 LIVE。

[官方国内证券接口](https://github.com/koreainvestment/open-trading-api/tree/main/examples_llm/domestic_stock)提供余额与持仓现价、现金下单、逐日成交和撤单。按韩国交易日查询 KRX 现金未结委托，以订单组织编号和订单号还原回执，跨日或分页不完整时拒绝结果。买入先查询不使用信用的可买量与金额，卖出使用普通卖出。价格为整数韩元，还需符合标的价格档。查询按韩国日期和订单号定位。仅撤销当日余量，实盘额外校验可撤数量，模拟按当日委托剩余量判断。撤单受理后需再次查询确认。未确认请在券商终端核对。测试仅使用本地响应。
