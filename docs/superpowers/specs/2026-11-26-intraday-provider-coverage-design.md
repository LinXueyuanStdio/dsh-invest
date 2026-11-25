# 分时与分钟级行情 provider 覆盖设计

**Status:** ready-for-agent
**Date:** 2026-11-26
**Target:** 让 A 股 / 港股 / 美股在图表上都能选到分钟周期，并补齐零 key 与带 key 两条路径。

## 1 · 问题

2026-11-26 的代码与实测核对（见 §3）显示：分钟线只有 A 股是**零 key 可用**的，
港股与美股要么依赖凭据，要么把周期声明在了上游根本不认的标的上。三处「声明与实现不符」：

1. `tencent.hk` / `tencent.index` 的 history caps 声明了 `1m–60m`，但腾讯 `mkline`
   只认沪深代码（`hk00700` / `hkHSI` / `usINX` 回 `param error`）。
2. 东财 `1m` 走 `kline&klt=1`，而东财 1 分钟的正路是 `trends2`（akshare 全是这么取的）。
3. 东财港股/美股只有日线，尽管上游对港股支持 `klt=5/15/30/60`、对港美都支持 5 天 1 分钟分时。

## 2 · 目标与非目标

**目标**

- 三个市场的图表都能选 `1m/5m/15m/30m/60m`，且每一档都有**说得出上游限制**的实现。
- 至少两条独立路径：零 key（Yahoo + 东财）与带 key（Twelve Data / Alpaca / Tiingo / Polygon）。
- 每档新增的源都做**限流**与**错误分类**，不出现「图表转圈到死」。

**非目标**

- 盘口 / 逐笔 / Level-2 / 实时推送（现有 stream 不动）。
- 复权计算：Yahoo 只声明 `none`；东财分钟本来就是不复权；Twelve Data 用原始价。
- Futu 的**交易**面：本设计只要它的行情。
- 期货、期权、可转债分钟线。
- `eastmoney:trends` dataset 扩到港美个股（分时线，不是 K 线）。

## 3 · 现状矩阵（2026-11-26 实测）

| 源 | 市场 | 分钟能力 | 门槛 |
|---|---|---|---|
| tencent | 沪深京 / ETF | `1m–60m`，只最近 ≤320 根，无 `from/to` | 零 key |
| tencent.hk | 港股 | caps 有、上游无（`param error`） | — |
| tencent.index | 指数 | 只有 A 股指数可用；`hk*/us*` 分钟不可用 | — |
| eastmoney A 股/ETF | 沪深京 | caps `1m–60m`；5–60m 走 kline，1m 待改 trends2 | 零 key |
| eastmoney hk/us | 港股/美股 | 只有日周月 | 零 key |
| longbridge | HK/US/SG | `1–240m`，单次 ≤1000 | OpenAPI 凭据 |
| infoway | 9 市场 | `1m–4h`，单页 500 | API Key |
| fmp | 美股 | `1–240m`，注册期开关，免费档 402 | 付费订阅 |
| tushare | A 股 | 无（`stk_mins` 未接） | 单独分钟权限 |
| binance/ccxt | 加密 | 全档 | — |

## 4 · 决策

**D1 · 零 key 优先。** 先用 Yahoo + 东财把三个市场铺满，keyed 源是冗余与质量升级，不是前置条件。

**D2 · Yahoo 做 history-only 的三市场 venue。** 不建包内 catalog；id 用 `yahoo.us` / `yahoo.hk` /
`yahoo.cn` 三个（一个 venue 里三个同 family 的 market 会被 `marketKey` 去重拒掉）。
符号写法：`AAPL`、`0700.HK`、`600519.SS`；同时接受仓库既有的 `hk00700` / `sh600519` / `sz000001`。

**D3 · 东财扩口而不是新增包。** 港股 `klt=5/15/30/60` + 三市场 `trends2` 的 1 分钟；
美股只声明 `1m`（5–60m 在 akshare 里也只有 trends2）。上游没有的能力不写进 caps。

**D4 · keyed provider 一市场一包，市场/周期由注册期配置决定。** 不凭「猜订阅档位」写 caps；
免费档拿不到的交易所就不声明（Twelve Data 的 HKEX/SSE 走 `markets` 配置，默认只有 US）。

**D5 · 限流写进 provider。** 免费档额度（Twelve Data 8/min、Polygon 5/min、Tiingo 50/h 且
1000/day）由包内的令牌桶或串行闸控制，等待而不是 429；被限流一律 `rate-limited` 长退避。
依据：`Tushare 积分/OA 权限` 与三家官方文档；用户此前明确要求限流进代码。

**D6 · Futu 走 WebSocket 出站（修订）。** FutuOpenD 有两条传输：TCP 11111（长度前缀 +
`PacketID`）与 **WebSocket 33333**（44 字节头 + protobuf）。Node 22 起有全局 `WebSocket`，
零运行期依赖；TCP 那条没有可读参考实现。所以核心给 `EgressPort` 加可选
`openWebSocket`（只允许 localhost），Futu 包自己拼 44 字节头与最小 protobuf 编解码。
裁定与证据见 [17 §U-38](../architecture/17-data-source-plugins.md)。这一步是**核心契约变更**，
单独成 plan，排在最后。

**D7 · 验收口径：fixtures 单测 + 真实 e2e 标 manual。** 无 key 的 provider 用录制的
响应 fixture 做单测；真实上游 e2e 写成 manual story，README 写清需要的权限档位。
零 key 的（Yahoo/东财）加一条可自动跑的 e2e。

**D8 · 四处接线一次做完。** 每个新包都要：根 `package.json` 的 `build:all` + `check:all`、
workbench 的 `dependencies` + `cordis.patch.yml`、`scripts/e2e.mjs` 的 provider 常量，以及核心
`src/client/provider-catalog.ts` 的 `PROVIDER_CATALOG` 登记（漏这处 workbench 的 `verify` 直接红）。

**D9 · 日线时间戳一律 `00:00 UTC`。** Yahoo / Twelve Data 的日线按交易所本地开盘给，
必须折到 UTC 日零点；分钟线用真实时区与 DST。

## 5 · 共通契约（所有 plan 都隐含）

- 一页：升序 → 按 `eventTime` 去重（留最后）→ 裁 `[from,to]` → 多于 `limit` 时留**尾部**。
- 空页合法：`{ bars: [] }`；只有 404/上游明说不认识才 `not-covered`。
- 错误：429 → `rate-limited`；4xx 不认识 → `not-covered`；其余 → `upstream-error`。
- `caps.timeframes` 只写能兑现的；`pageSize` 是上游单页真实上限。
- 出站只走 `EgressPort`（Futu 例外，见 D6）；值导入只允许 `dsh-invest/identity` 与 `dsh-invest/testing`。
- 包内无运行期 `dependencies`；`dsh-invest` 只做 `workspace:^` peer。

## 6 · 落地顺序

1. Yahoo（零 key，覆盖 A/H/US）
2. 东财补口（零 key，港股 5–60m + 三市场 1m）
3. Tushare 分钟（A 股长历史，需权限）
4. Polygon（美股，需 key）
5. Twelve Data（全球 + 配额闸）
6. Alpaca（美股，IEX）
7. Tiingo（美股，小额度）
8. Futu（核心加 `SocketPort` + OpenD）

## 7 · 风险

| 风险 | 处理 |
|---|---|
| Yahoo 非官方、按 IP 限流、随时改 schema | 只做 history、caps 保守、解析对缺字段抛错但空页不抛；429 独立分类 |
| 东财按 IP 封（本次探测 6 次后被断连） | 单请求不循环、429 长退避、不并发 |
| Twelve Data 免费档拿不到港/A 股 | 市场由配置声明，默认只有 US；README 写清档位 |
| Futu 无运行期依赖约束 | 最小 protobuf 编解码 + 核心 `SocketPort`；e2e 必须 manual |
| 分钟线历史很浅（Yahoo 7 天、东财 5 天） | caps 不变，README 与 plan 写清；靠 pager 自然停 |
