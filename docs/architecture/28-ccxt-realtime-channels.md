# 28 · CCXT Pro 实时通道（公开 8 + 私有 4）

> 2026-11-24 落地。本文只记**不能从代码直接读出来的口径**；字段与实现以
> `packages/dsh-invest/src/shared/invest/stream.ts`、`host/invest/hub/`、
> `integrations/dsh-invest-provider-ccxt/src/host/stream-pro.ts` 为准。

## 1. 通道清单

| 公开 | ccxt Pro | 投递 |
|---|---|---|
| `bars` | `watchOHLCV` | journal |
| `ticker` | `watchTicker` | latest |
| `trades` | `watchTrades` | journal |
| `orderbook` | `watchOrderBook`（经 `detail.live('depth')`） | latest |
| `markPrice` | `watchMarkPrice` | latest |
| `fundingRate` | `watchFundingRate` | latest |
| `liquidations` | `watchLiquidations`（全市场，symbol=`*`） | journal |
| `bidsAsks` | `watchBidsAsks` | latest |

| 私有 | ccxt Pro | 身份 |
|---|---|---|
| `balance` | `watchBalance` | `credentialRef` |
| `orders` | `watchOrders` | `credentialRef` + 可选 symbol |
| `positions` | `watchPositions` | `credentialRef` + 可选 symbol |
| `myTrades` | `watchMyTrades` | `credentialRef` + 可选 symbol |

契约里的 `StreamChannel` 就是这 12 个。`orderbook` 仍由宿主的 detail-depth
适配器提供（provider 有原生推送时复用它），其余由 provider 的 `stream` 切面提供。

## 2. 私有流的凭据轴

- `StreamRequest.credentialRef` 是**不透明引用**（连接 id，`testnet:<id>` 走测试网），
  不是密钥；它只对 `balance/orders/positions/myTrades` 进 topic 键。
- 宿主授权在**订阅入口**做：`/stream` 的 `authorizeCredential` 与 mux 私有
  kind 的 planner 共用同一个 `canUseCredential`（工作区账户登记表）。没有授权
  回调时**拒绝所有私有订阅**（fail closed），错误码 `forbidden`。
- Provider 用 `ccxtCredentials(info, credentialStore).read({ id, mode })` 读密钥；
  读不到就拒绝订阅，绝不把空 Key 交给 ccxt。

## 3. CCXT Pro 的两条硬口径

1. **必须用 `ccxt.pro.<id>`**：REST 类上的同名 `watch*` 只是 `NotSupported` 桩。
   `loadCcxtProExchange` 只从 `ccxt.pro` 取类；能力发现 (`hasWatch*`) 也实例化
   Pro 类读，不看 REST 类。
2. **代理只传 `wsProxy`**：REST 已走宿主的 `fetchImplementation`，再让 ccxt 代理
   一次会绕开宿主记账。`ConnectionInit.proxyUrl` / `DetailPorts.proxyUrl` 由宿主按
   工作区解析，`ccxtProxyConfig` 折成 `{ wsProxy }`。

## 4. 失败与回退

- 首帧失败 → `ready` 拒绝 → Hub 的 `subscribe` 失败；bars 由 `manifestLive`
  退回宿主轮询（`transport` 从 websocket 变 polling），其余通道由调用方决定重试。
- 公共通道按 `hasWatch*` 发现结果声明；没有声明的交易所继续轮询，不假装有推送。
- 私有通道只在有 `credentialStore` 时声明——声明了也读不到 Key 的通道只会把
  「未配置」变成订阅错误。
