# FutuOpenD 协议事实

来源：`futu-api@10.12.7208`（npm），逐条取自包内 `proto/*.proto` 与 `main.js` / `base.js`。
**只读事实，不进依赖**：本包不引 `futu-api`、不引 `protobufjs`。

## 1 · 两种传输

| 传输 | 默认端口 | 帧 | 帧内结构 |
|---|---|---|---|
| TCP | 11111 | `u32` 长度前缀 + 两个 protobuf（`Common.PacketID` + 业务包） | SDK 不在本包里，未核实逐字节布局 |
| **WebSocket** | **33333** | 一个二进制消息 = 一个包 | 44 字节头 + protobuf 业务包（见下） |

选 **WebSocket**：Node 22 起有全局 `WebSocket`，零运行期依赖；TCP 那条要自己实现
`PacketID` 封装与长度前缀，而 SDK 在本机没有可读的实现可供对照。

## 2 · WebSocket 帧头（`base.js:32-33, 134-160`）

**请求与响应的头不一样长**：`packBuff` 只写 sign + cmd + section（20 字节）就接 body；
`unpackBuff` 读的是 44 字节（多 error i32 + errmsg 20）。

```
偏移  长度  字段
0     8     sign      固定 "ft-v1.0"，不足 8 字节补 0
8     4     cmd       协议号，大端 u32
12    8     section   大端 u64（请求里用 0）
20    4     error     大端 i32（响应里 0 = 成功）
24    20    errmsg    UTF-8，补 0
44    —     body      protobuf
```

## 3 · 协议号（`main.js:11-37`）

| cmd | 协议 | 用途 |
|---|---|---|
| 1001 | `InitConnect` | 建连后必须先发；回 `connID`、`keepAliveInterval` |
| 1004 | [KeepAlive](https://openapi.futunn.com/futu-api-doc/en/ftapi/protocol.html) | 心跳，C2S.time 为 Unix 秒 |
| 3001 | [Qot_Sub](https://openapi.futunn.com/futu-api-doc/en/quote/sub.html) | 订阅盘口和逐笔，不注册推送 |
| 3010 | [Qot_GetTicker](https://openapi.futunn.com/futu-api-doc/quote/get-ticker.html) | 逐笔成交，序号为 int64 |
| 3012 | [Qot_GetOrderBook](https://openapi.futunn.com/futu-api-doc/quote/get-order-book.html) | 卖盘字段 2，买盘字段 3 |
| 3103 | `Qot_RequestHistoryKL` | 拉历史 K 线 |
| 3202 | `Qot_GetStaticInfo` | 按市场拉全市场静态信息（目录） |

## 4 · `Qot_RequestHistoryKL`（`proto/Qot_RequestHistoryKL.proto`）

请求 `Request{ c2s = 1: C2S }`，`C2S` 字段：

| 号 | 字段 | 类型 | 说明 |
|---|---|---|---|
| 1 | rehabType | int32 | `Qot_Common.RehabType`：0 不复权，1 前复权，2 后复权 |
| 2 | klType | int32 | `Qot_Common.KLType` |
| 3 | security | Security | `{ market = 1, code = 2 }` |
| 4 | beginTime | string | `YYYY-MM-DD` |
| 5 | endTime | string | `YYYY-MM-DD` |
| 6 | maxAckKLNum | int32 | 单次最多返回根数（本包用 1000） |
| 8 | nextReqKey | bytes | 分页 key |

响应 `Response{ retType = 1, retMsg = 2, errCode = 3, s2c = 4 }`；
`s2c.klList`（号 2，repeated `Qot_Common.KLine`），`nextReqKey`（号 3）。
**`retType != 0` 即失败**，`retMsg` 给原因（无权限/订阅不足都在这里）。

`Qot_Common.KLine` 字段：`time = 1`（`YYYY-MM-DD HH:mm:ss` 本地串）、`isBlank = 2`、
`high = 3`、`open = 4`、`low = 5`、`close = 6`、`lastClose = 7`、`volume = 8`（int64）、
`turnover = 9`。**`isBlank = true` 的点只有时间**，必须丢。

`Qot_Common.KLType`：`1Min = 1`、`Day = 2`、`5Min = 6`、`15Min = 7`、`30Min = 8`、`60Min = 9`。

## 5 · 行情权限

- `RequestHistoryKL` 需要对应的市场行情权限（港股/A 股 LV1、美股视账户）。
- 无权限时 `retType` 非 0、`retMsg` 含权限说明 —— 这是**配置问题**，不是空页。
- 单次最多 1000 根；更多要带 `nextReqKey` 翻页。

## 6 · `Qot_GetStaticInfo`（`proto/Qot_GetStaticInfo.proto`、`Qot_Common.proto`）

请求 `Request{ c2s = 1: C2S }`，`C2S` 字段：

| 号 | 字段 | 类型 | 说明 |
|---|---|---|---|
| 1 | market | int32 | `Qot_Common.QotMarket` |
| 2 | secType | int32 | `Qot_Common.SecurityType`；目录用 `3`（正股） |
| 3 | securityList | repeated Security | 不传：按 market + secType 返回全市场 |

响应 `s2c`（号 4）的 `staticInfoList`（号 1，repeated `SecurityStaticInfo`）；
每条取 `basic`（号 1）里的 `security`（号 1，`{market = 1, code = 2}`）、
`secType`（号 4）、`name`（号 5）、`delisting`（号 7，可选 bool）。
退市行为不进目录。
