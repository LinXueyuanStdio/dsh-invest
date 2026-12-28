<p align="center">
  <img src="https://raw.githubusercontent.com/LinXueyuanStdio/dsh-invest/main/integrations/dsh-invest-provider-chief/icon.svg" width="80" height="80" alt="">
</p>

<h1 align="center">dsh-invest-provider-chief</h1>

<p align="center"><strong>致富证券 Chief Open Link</strong></p>

<p align="center">
  <a href="https://www.npmjs.com/package/dsh-invest-provider-chief"><img alt="npm" src="https://img.shields.io/npm/v/dsh-invest-provider-chief?label=npm&amp;color=4d6bfe"></a>
  <a href="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml/badge.svg"></a>
  <a href="https://github.com/LinXueyuanStdio/dsh-invest/blob/main/integrations/dsh-invest-provider-chief/LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-2f6f4f.svg"></a>
</p>

仅接入实盘港股现金托管账户（U 类型，P 开头），以港元计价。先按[新手指引](https://documents.chiefgroup.com.hk/open-link/)完成授权及客户端测试，启动官方客户端，仅监听本机 9001 端口。配置账户 ID、APPID 和 Base64 格式的 SECRET。签名在本机完成。测试客户端的固定参数不能验证撮合，因此未开放模拟环境。

按[交易和资金接口](https://documents.chiefgroup.com.hk/open-link/api/)读取余额、冻结资金、净资产、持仓现价及当日未结委托，使用五位港股代码（例如 00700）提交当日普通限价单。数量和价格须符合标的每手股数和报价档位。仅支持尚未成交、可修改的当日普通限价单原地改价，按今日订单回查原单号和新委托价。查询及撤销只接受同账户港元订单，撤销需详情确认。未获确认时请先到客户端核对，不要重复下单。测试使用离线响应，未接触真实账户。
