# dsh-invest-provider-futu

通过本机 **FutuOpenD**（WebSocket 33333）取港股 / 美股 / A 股 K 线。

| venue | 市场 | 标的写法 | 周期 |
|---|---|---|---|
| `futu.hk` | 港股 | `700.HK` | `1m / 5m / 15m / 30m / 1h / 1d` |
| `futu.us` | 美股 | `AAPL.US` | 同上 |
| `futu.sh` | 沪股 | `600519.SH` | 同上 |
| `futu.sz` | 深股 | `000001.SZ` | 同上 |

## 前置条件

1. 本机运行 **FutuOpenD** 并登录，开启 WebSocket 端口（默认 `33333`，地址 `ws://127.0.0.1:33333`）。
2. 账户有对应市场的**行情权限**；没有权限时上游在 `retMsg` 里说原因，图表显示 `not-covered`。
3. 宿主部署打开了 `EgressPort.openWebSocket`（只允许 loopback）。没有时本源的端点不存在。

不需要 API Key：凭据是「本机 OpenD 已经登录」。

## 限制

- 单次最多 **1000 根**；翻页由核心按 `to` 往回走。
- 不复权（`rehabType = 0`）。
- 目录走 OpenD 的 `Qot_GetStaticInfo`（`market + secType=股票`）拉全市场；OpenD 未运行时目录读取失败，不再用内置种子冒充全市场。
- 本地模拟盘用现有行情权限订阅 [盘口](https://openapi.futunn.com/futu-api-doc/quote/get-order-book.html) 和 [逐笔成交](https://openapi.futunn.com/futu-api-doc/quote/get-ticker.html)，占用 OpenD 订阅额度。每 3 秒读取最多 10 档和最近 1000 笔，按成交序号去重。只用有主动方向的正常成交推进排队。没有实盘交易。
- 协议帧与字段号依据 `futu-api@10.12.7208`，见 [docs/protocol.md](docs/protocol.md)；上游改协议只能靠测试发现。

## 验证

```bash
pnpm --filter dsh-invest-provider-futu run check:all
```

单测用假 WebSocket（不发真连接），真机 e2e 见 `e2e/integrations/dsh-invest-provider-futu/data/20-futu.spec.ts`，没有本机 OpenD 时跳过。
