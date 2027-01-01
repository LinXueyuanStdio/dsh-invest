<p align="center">
  <img src="https://raw.githubusercontent.com/LinXueyuanStdio/dsh-invest/main/integrations/dsh-invest-provider-tradier/icon.svg" width="80" height="80" alt="">
</p>

<h1 align="center">dsh-invest-provider-tradier</h1>

<p align="center"><strong>Tradier</strong></p>

<p align="center">
  <a href="https://www.npmjs.com/package/dsh-invest-provider-tradier"><img alt="npm" src="https://img.shields.io/npm/v/dsh-invest-provider-tradier?label=npm&amp;color=4d6bfe"></a>
  <a href="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml/badge.svg"></a>
  <a href="https://github.com/LinXueyuanStdio/dsh-invest/blob/main/integrations/dsh-invest-provider-tradier/LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-2f6f4f.svg"></a>
</p>

[Tradier](https://tradier.com/) 提供美股行情及经纪账户 API。本包支持日线、现金账户查询和美股整股交易。个人账户使用 Access Token。

## 安装与配置

```bash
pnpm add dsh-invest-provider-tradier
```

登录 [API Settings](https://web.tradier.com/user/api)，根据[官方认证说明](https://docs.tradier.com/brokerage-api/overview/authentication)分别复制 Live 或 Sandbox 令牌。交易连接按环境填写。行情单独使用 Live 令牌。在「投资 → 设置 → 提供商配置」中选择 Tradier 并保存，或在启动宿主前设置环境变量 `TRADIER_MARKET_TOKEN`。

在券商连接中选择 Tradier，填写同一环境的 Account ID 和 Access token。仅接入已授权的本人美元现金账户，限普通美股、字母代码和整股。账户含期权、空头或不支持的代码时拒绝快照。代其他用户接入前须按 [授权说明](https://docs.tradier.com/brokerage-api/overview/faq) 确认 Partner 资格。

## 选择执行方式

| 模式 | 行情与成交 | 账户 |
| --- | --- | --- |
| 本地模拟盘 paper | 宿主的 Tradier 日线或会话回放，按现金模拟盘规则撮合，默认零费用 | 会话内独立记账，不向券商提交 |
| 测试 testnet | [Sandbox](https://docs.tradier.com/brokerage-api/overview/endpoints) 使用延迟行情 | 测试账户及其令牌 |
| 实盘 live | [生产交易接口](https://docs.tradier.com/brokerage-api/trading) | 默认只读，另填 `LIVE` 才可写入 |

## 报单、改单与对账

- 券商端支持当日有效的限价、市价、止损市价和止损限价。市价单参考价仅用于预览和资金检查，实际成交价格可能不同。
- [委托列表](https://docs.tradier.com/brokerage-api/accounts/get-account-orders)覆盖当前交易日。跨日 GTC 委托可能缺失，因此本插件不提交 GTC。未知类型、账户错配或分页不完整会中止本次对账。
- [原单改价](https://docs.tradier.com/brokerage-api/trading/change-order)仅限可核验的普通限价单。改价和撤单前都核对客户标记。只在[单笔回查](https://docs.tradier.com/brokerage-api/account-details/get-single-order)确认后更新状态。收到超时或未确认结果时，请先到券商核对原单。
- [账户事件 WebSocket](https://docs.tradier.com/brokerage-api/streaming) 属于 Beta，默认关闭。将连接的订单推送字段设为 `STREAM` 后重新打开执行会话。需宿主提供 WebSocket。每份插件同时仅开一条账户流，同一连接的会话共享订阅，其他连接仍可主动查单。按账户过滤后触发回查，消息本身不作为成交依据。

## 行情与日线

在提供商设置的 Tradier 美股行情中配置生产环境令牌，或使用 `TRADIER_MARKET_TOKEN`。行情走独立的凭据配置，不自动读取交易连接的令牌。令牌可能有完整账户权限，请勿写入代码或日志。

支持[批量报价](https://docs.tradier.com/brokerage-api/markets/get-quotes)和[历史日线](https://docs.tradier.com/brokerage-api/market-data/get-historical-pricing)。日线以交易日 UTC 零点为时间戳，使用 `qfq` 标识。上游只调整拆股，不调整现金分红。沙箱延迟行情不写入这套行情缓存。

测试使用离线响应。尚未进行真实账户、推送或撮合联调。
