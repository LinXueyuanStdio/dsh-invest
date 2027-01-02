# Dataset 匿名联网验收

[223 项实测明细](dataset-live.csv) · [561 项 D1–D9 总表](dataset-audit.csv) · [需真实凭据的 338 项](DATASET-CREDENTIALS.md) · [复测工具](../scripts/tools/dataset-live.mjs)

北京时间 2026-12-31，按 44 个 provider 的 223 个接口逐项核对。**194 项独立发起网络请求，1 项复用本轮真实截面，27 项因同源故障停发，1 项读取包内数据。** 未配置任何用户凭据。实测覆盖一组参数下的读取结果，未逐项验证发布时效、许可、商业配额或 D9 页面联调。

| 互斥结果 | HTTP | 匿名 TCP | 本地 | 合计 |
|---|---:|---:|---:|---:|
| 非空，未观察到下列缺项 | 140 | 26 | 0 | 166 |
| 部分数据 | 3 | 0 | 0 | 3 |
| 已请求但未获可用结果 | 26 | 0 | 0 | 26 |
| 同源冷却，未发包 | 27 | 0 | 0 | 27 |
| 静态读取 | 0 | 0 | 1 | 1 |
| **合计** | **196** | **26** | **1** | **223** |

BaoStock 通过真实匿名 TCP 会话取数，`baostock:market-breadth` 复用同轮 `baostock:daily` 的 5,225 行截面，5,216 家有效，涨平跌合计相符。Natural Earth 在包内读到 177 条国家数据。未将这两项计为独立拨号。

## 三项部分数据

| 接口 | 实测结论 |
|---|---|
| `sina:index-constituents` | 沪深 300 的 9 次请求共返回 300 行，有 10 行跨页重复，只得到 290 个唯一成分。现返回 `partial` 和 `duplicateCount`，不推测缺失成分 |
| `tencent:global` | 支持的 5 项全部有报价。KOSPI 和日经指数按[当前覆盖约定](dsh-invest-provider-tencent-finance/src/shared/datasets.ts)列入 `unavailable` |
| `eastmoney:hot-rank` | 取得 50 条排名，行情补全受同源冷却影响，未核实补全字段 |

## 26 项请求失败与 27 项停发

| 范围 | 已请求失败 | 未发 | 证据及重验条件 |
|---|---:|---:|---|
| 东财 | 7 | 12 | `UND_ERR_SOCKET`。12 项与断连请求共用路径，含 push2 的 clist 9 项、ulist.np 2 项、push2his 的 trends2 1 项。冷却结束后已小批复测，3 项恢复，后续仍断连。待网络恢复后按主机逐个探测 |
| Yahoo 行情 | 1 | 15 | `query1.finance.yahoo.com` 首项返回 403，停止其余同主机读取。须先确认访问条件。没有对这 15 项观察到独立的 HTTP 拒绝 |
| Yahoo 私人 RSS | 1 | 0 | 单独显式开启，间隔五分钟复测。HTTP 200 但为 HTML，缺少 RSS 结构。保留解析失败，未抓取网页 |
| BIS | 4 | 0 | 信贷缺口、房价、政策利率、实际有效汇率均返回 HTTP 503，待服务恢复 |
| CFTC、申万 | 2 | 0 | `cftc:cot` 返回 403。申万默认信任库校验失败，使用系统信任库复测为 HTTP 508，未关闭证书校验 |
| 连接或响应超时 | 11 | 0 | 币安合约 4 项、CoinGecko 2 项、Blockchain.com 统计、CoinDesk、DEX Screener、Kalshi、Polymarket 各 1 项。延长诊断中，除 Blockchain.com 已完成 TLS 但等待响应头超时外，其余六个主机的代表请求均在 TCP 建连阶段超时。未据此改动凭据要求或全局超时 |

## 已修复并回归

| 范围 | 处理与复测 | 提交 |
|---|---|---|
| 腾讯 | 目录限流或取消后停止续页重试。逐笔按所需窗口停止、匹配连续重复接缝，读预算 30 秒，载荷上限 2 MiB。默认窗口实测 26 页、2,000 行。ETF 份额调整验收脚本分页预算后取得 1,763 行 | `617b131eb`、`ee3499874` |
| BaoStock | 月度货币供应按回显方法识别上游 56 号响应帧，保留方法校验。复测 2023 年一季度取回 3 行 | `34e58948a` |
| 通达信、深交所、申万 | 盘后包下载限时 30 秒、读取限时 35 秒、累计解压上限 96 MiB，实测约 9 秒取 5 行。深交所遇拒绝停止后续请求。申万 508 保留为上游错误 | `4a38de110` |
| 郑商所 | 取消后停止回溯交易日，核准五家交易所文件请求数说明 | `4d701dda4` |
| 新浪 | 显式标记成分股跨页重复造成的不完整结果，补重复行数回归 | `f0cfe4f1d` |
| 币安 | 现货榜读取预算单独调整为 12 秒，复测 10.5 秒取回 50 行 | `1873eb6de` |
| 东财 | push2 编号镜像共享额度与拒绝退避，保留限流错误和等待时间。复测断连后只在原地址由核心重拨一次，未切换编号镜像。修正名单全部过期时的误报 | `d7c008343` |

以上修复均有包内定向用例。另对涉及的 9 个包执行离线探测，134 项通过，含 108 个 HTTP 接口。验收工具另测排队间隔、请求预算、封停、取消和响应字节上限。未运行仓库全量测试。

## 证据与复测方法

- 明细按接口保留选定样本，时间为 UTC。HTTP 列统计该次读取的传输调用，包含重拨。TCP 列统计探测期间的会话，含历史窗口复查。返回字节指结果 JSON 大小，TCP 专项不填。未保存响应正文、含查询串的 URL 或用户配置。延长超时的诊断结果不计为正式成功。
- 使用真实注册项，HTTP 走核心 Reader 和出站保护。BaoStock 专项走注册的 `read` 与核心 TCP 端口。测试参数优先选取有发布记录的样本日期，例如港交所和能源中心采用 2026-12-03。表中“非空”只确认本次样本返回数据。
- 从仓库根目录显式指定接口或包。工具读取明细中的实测参数，使用临时工作区和空凭据解析器。可用 `--params=本地文件` 覆盖历史日期，文件为按 dataset ID 索引的参数对象。仅私人非商业 RSS 测试可显式加 `--private-rss`。
- 复测工具在生产限流外同主机串行启动，默认间隔至少 1 秒、单项最多 24 次。指定分页接口间隔至少 550 毫秒、最多 55 次。HTTP 401、403、412、418、429 后本进程停发该主机。匿名 TCP 仅允许 BaoStock 指定地址，连接间隔至少 1.3 秒。不要并行启动同源进程或通过重启绕过冷却。需人工复核结果中的缺项和时效。

```sh
node --experimental-transform-types scripts/tools/dataset-live.mjs chinamoney:shibor baostock:stock-basic natural-earth:countries
node --test scripts/tools/dataset-live-transport.test.mjs
node --experimental-transform-types scripts/tools/dataset-offline.mjs tencent-finance czce baostock tdx szse sws sina binance eastmoney
```
