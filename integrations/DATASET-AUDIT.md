# Provider dataset 接入审查与修复复测

[逐接口 CSV](dataset-audit.csv) · [来源、README、图标与测试入口](DATASET-SOURCES.md) · [无直绑接口去向](DATASET-CONSUMERS.md) · [消费路径 CSV](dataset-consumers.csv) · [D1–D9 验收标准](../.agents/skills/writing-dsh-invest-provider/references/10-checklists/06-dataset-and-config.md)

覆盖 86 个 provider。51 个包注册 560 个默认 dataset，另含通过 `DSH_INVEST_YAHOO_PRIVATE_RSS=1` 在测试进程启用的 `yahoo:finance-news`。合计 561 个接口，其中 534 个 HTTP、26 个 TCP、1 个本地静态数据。另 35 个包无 dataset。初审见 `1b20dccfe`，上轮选源修复见 `d0d72c6a8`。本轮只统计 provider 的 dataset，不含应用自己的 6 个 dataset 和 4 条绑定。

**上轮列出的 315 个接口不再复现原有失败项。** 其中包括修复后通过的用例和修正测量位置后重新分类的接口。完整验收仍有缺口。尤其要核对 39 个包中 141 个依赖宿主拦截强刷的 HTTP 接口、78 个接受原始 JSON 对象的 Finnhub 接口及未实机验证的配置和页面。各组可重叠。

## 结果与待办

| 项目 | 已验证的行为 | 尚缺的证据 |
|---|---|---|
| D1 上游 | 51 个包已检查仓内声明、打包清单、图标和测试入口 | 每个接口的实际授权、发布时点、档位与配额范围，见来源专题 |
| D2 主动限流 | 534 个 HTTP 接口遇 429 后同参数强刷，模拟传输层新增拨号均为 0。50 组并发样本取消后未再拨号 | 特定账户和跨主机额度、分页、跨进程共享需逐源核实。仅本地静态源不适用 |
| D3 数据契约 | 534 个 HTTP 接口首读及强刷均返回 `rate-limited`。原 20 个错码、全段失败报成功、Infoway 超时均未复现 | 完整正常、合法空、缺字段和超限夹具，以及原始 JSON 的逐字段契约 |
| D4 宿主缓存 | 561 个 Reader 隔离用例、371 条绑定的 SQLite 小帧回放、大帧与总量边界通过 | 真实业务载荷和完整宿主重启逐源验证 |
| D5 场景 | 271 个接口、236 个场景、371 条绑定，两种加载顺序一致。原 17 个接口的异常样本不再通过 41 条绑定 | 真实凭据、参数覆盖和合法空值。290 个未直绑接口去向已单列 |
| D6 选源 | 139 个单候选场景普通读和强刷各尝试一次，97 个多源场景隔离回退通过。实机验证排除与恢复 | 逐场景核对持久化设置和实际帧来源 |
| D7 浏览器缓存 | 日历、首页快讯、东财分时的 7 个场景、13 个接口补回读。Chrome 实测大帧恢复及淘汰 | 慢加载、禁用 IndexedDB、旧形状及切换来源的逐页面覆盖 |
| D8 页面 | 首页快讯和东财分时共 4 个接口修复旧值与错误态，补重试、切换和卸载回归 | 不同业务页和凭据组合的完整状态测试 |
| D9 联调 | 隔离 DSH 与 Chrome 的 5 条定向用例通过，无跳过或重试 | 仅部分场景实测，部分输入是替身。沪深涨跌分布实机显示限流和重试，未验证取数成功 |

CSV 按完整清单保守标记。仅 OpenFIGI 的单实例匿名额度 D2 记通过。9 条专用非页面路径的 D5–D8 按用途不适用，币安票据主动拒绝旧价，另将 D7 标为不适用。其余未覆盖完整条件的项仍记「未验证」。**没有将 561 个接口整体判为验收通过。**

## D2 的两个测量位置

初审将替身接在 `DatasetReader` 传给 provider 的端口。原来的 290 个「再次出站」指再次调用该端口，不能推断为生产环境再次拨号。生产路径的[设置运行时](../packages/dsh-invest/src/host/settings/runtime.ts)早已接入进程共享的[主机闸门](../packages/dsh-invest/src/host/feed/host-gate.ts)、工作区并发队列和端点退避。本轮保留两个计数。

1. **裸端口**。用隔离的 provider 实例、假凭据和 CSV 中的测试参数，让替身直接返回 429，再同参数 `force: true`。393 个接口未再调用端口，141 个仍调用。某接口未调用端口只证明本次冷却窗口的表现。
2. **实际拨号位置**。每个接口用独立的 [DatasetPort](../packages/dsh-invest/src/host/invest/datasets/port.ts) 装配 [createFetchJson](../packages/dsh-invest/src/host/feed/index.ts) 与真实主机闸门、端点退避、并发队列，只替换最内层网络传输。首次和强刷共用该组限流状态。534 个接口的强刷均未新增拨号。首次请求仍能看到原始 429，全部请求被本地闸门拒绝时保留限流分类和建议等待时间。

[出站回归](../packages/dsh-invest/tests/host/feed/host-gate-wiring.spec.ts)还覆盖响应头到达即退避、晚到成功不清除当前冷却、排队取消、队满及超时、重拨扣额度、不同工作区与接口共享限额。主机默认突发 10 次、每秒补 5 次、最多等 2 秒、24 个排队。工作区默认并发 6，轮询读取另限制并发队列。Retry-After 的秒数和 HTTP 日期均受冷却上限约束。按主机保护无法代替按账户、套餐、业务码及跨域的额度管理。

| provider | 补充处理及本地策略 | 定向证据 |
|---|---|---|
| OpenFIGI、TuShare、Infoway | 匿名 25 次/分钟且 4 在途。TuShare 按 Token 串行、保守 50 次/分钟。Infoway 同 Key 共享客户端、默认间隔 1100ms，金银 7.5 秒预算内遇 429 不重试 | `a9d5347c0`，17 个文件 202 项 |
| 东财 | 主机调度、5 在途、16 排队。修正 429、股东数据全段失败及缺容器处理 | `e1118d3b4`，7 个文件 226 项 |
| Finnhub、同花顺 | Finnhub 按 Key 管理秒、分钟及并发额度。同花顺分官方与公开入口，分别默认 6 和 4 次/秒，区分秒限与日限 | `126399a20`，24 个文件 161 项 |
| 新浪、腾讯、SEC、国证、币安 | 纠正错码、跨主机回退和坏载荷。SEC 跨域 10 次/秒，币安公开接口分组调度 | `a93a2d2f1`，22 个文件 301 项 |
| CoinGlass、Massive、BaoStock | CoinGlass 30 次/分钟。Massive 免费档按资产桶 5 次/分钟。BaoStock 串行、滚动 24h 计 5 万帧，盘后截面同工作区共享，最后一位消费者退出才取消 | `62cdf4ba4`、`91a85b81e` 和[共享会话端口](../packages/dsh-invest/src/host/invest/datasets/port.ts)，16 个文件 177 项 |
| 核心 | HTTP 读取按工作区选端口，传递读取消信号，TCP 共享会话由 provider 管理消费者 | `1bf8a8cd4`，6 个文件 85 项 |

这些数值是实现的保护策略，不能作为供应商给某一账户的承诺。各插件实例或进程的本地计数不会自动在多机间合并。

## D3–D6 数据、缓存和选源

- HTTP 200 携带无关对象 `{"__unexpected_audit_field":true}`，二进制路径用无效字节。534 个接口中 443 个返回 `upstream-error`、13 个 `not-covered`、78 个 Finnhub 原始对象返回成功。对成功结果直接执行绑定的 adapt 和 validate，本轮无一通过。该测试只验证给定输入，不代表所有畸形变体都已拦截。尤其需区分无覆盖与坏响应。
- Reader 在真实声明上替换 read 为小帧，验证同键并发、键序、参数、工作区、过期、负缓存与带原 asOf 的 stale。371 条绑定使用合成场景端口、真实 Hub 和 SQLite 验证同版本重开、不同版本不回放和新帧覆盖，另以真实浏览器 store 和内存持久化替身测身份隔离。
- 原有 136 个声明上限超过 2 MiB 的接口中，BaoStock 26 个、同花顺 109 个、TDX 1 个。现在 [Reader](../packages/dsh-invest/src/shared/invest/dataset.ts) 单条 6 MiB、总计 8 MiB，两端快照和 [mux 的 dataset 下行](../packages/dsh-invest/src/shared/mux/limits.ts) 单条 6 MiB + 16 KiB，预留元数据。SQLite 和 IndexedDB 总预算仍为 24 和 32 MiB，入站与其他下行限制未扩大。超限仍可能跳过持久化，不能将声明上限当成实测大小。
- `3bc410ee6`、`018c2a0df` 的 7 个定向文件 142 项通过。真实 Chrome 的 IndexedDB 用替身流写入 6 份各 6 MiB 的中文 JSON，保留 5 份合计 31,477,840 字节。重建后等 ready 读到原时间、来源和 stale，新帧覆盖通过。
- 两种加载顺序下，候选、顺序及版本匹配一致。无直接绑定的 290 个中，9 个有宿主专用入口，281 个仅确认手动按需路径（含可选 RSS）。[去向复核](DATASET-CONSUMERS.md)覆盖诊断、宿主 API 和画布自定义订阅，未发现明确漏绑的固定业务页。不能仅凭通用入口推断某个页面在使用它。
- 选源复测保留登记的候选、顺序和版本，隔离凭据、参数过滤及业务校验。多源验证自动切换、degraded、预算不足、指定和排除，全部验证 declared。单源以立即限流、无旧值、有预算的替身验证真实 Reader。[回归](../packages/dsh-invest/tests/host/scenes/runtime.spec.ts)覆盖配置与用户排除后仅剩一个源。单次读取只试一次与两次独立强刷之间的冷却须分开验。

## D7–D9 页面与联调

`531ba38cd` 在[日历](../packages/dsh-invest-calendar/src/client/use-feed.ts)、[首页快讯](../packages/dsh-invest-home/src/client/discover/feed.tsx)、[东财分时](dsh-invest-provider-eastmoney/src/client/intraday-tab.tsx)补充同步与异步回读、晚到保护、断线保留和重试。6 个文件 69 项通过，三包构建、类型和产物校验通过。

`f89c4499b` 在隔离的 DSH 0.4.0-rc.1 和 Chrome 中验证了以下路径。实机数据来源分开记录。

| 入口 | 观测 |
|---|---|
| [行情指数](../e2e/packages/market/01-market.spec.ts) | `market:a-share-indices` 由公网 `tencent:index-quotes` 返回 4 条，asOf 为 1798643568647，重开显示上次数据和重试。旁边沪深涨跌分布仍显示限流 |
| [选源](../e2e/packages/market/02-scenes.spec.ts) | 排除主源后诊断 next 改变，解除后恢复 |
| [东财分时](../e2e/packages/stock-detail/16-intraday.spec.ts) | 本地上游替身，真实宿主与 IndexedDB，`eastmoney:symbol-trends` 240 点 |
| [日历](../e2e/packages/calendar/01-agenda.spec.ts)、[快讯](../e2e/packages/home/16-news.spec.ts) | 延迟注入 `calendar:macro` 与 `market:flash` 的场景帧，验证真实 IndexedDB 重开、旧值提示与新帧覆盖 |

最终合并复测了核心限流、设置、Reader、Hub、选源、快照、mux、浏览器 store 和应用订阅门禁，16 个定向文件共 270 项通过。各组测试有重叠，不合并计数。核心类型检查、构建和双端产物验证通过。构建脚本跳过了主题令牌检查，另用已安装的 DSH 主题包与 Web 资源核对了核心引用的 39 个令牌及本次新增引用，均有声明。首页与东财已有的 `--dsw-alias-font-mono` 仅找到字体回退值，未在本次修改。未执行全量测试，未用真实账户逐一验收。

## 逐包清单

每列按接口去重。裸端再调为 429 后强刷仍会调用裸端口的接口数。新增拨号为接入主机保护后仍会触发传输的接口数。透传为无关形状返回成功，大帧为声明上限超过原 2 MiB，页面回归为本次三个前端入口涉及的接口数。破折号表示无 HTTP 样本。

最后一列为 50 组并发取消样本，记录 local 名与约 30ms 后的首批拨号数。每组挂起 26 个同参数、不同工作区的读，OpenFIGI 用同工作区不同查询。共享相同的模拟凭据和主机闸门。取消后释放首批，再观察是否出站。各组均无新增拨号，短时间观测不能代替完整窗口测试。

| provider | 接口 | 直绑 | 无直绑 | HTTP | 裸端再调 | 新增拨号 | 透传 | 大帧 | 页面回归 | 突发样本 local / 次数 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|
| [alternative-me](dsh-invest-provider-alternative-me/src/index.ts) | 1 | 0 | 1 | 1 | 1 | 0 | 0 | 0 | 0 | fear-greed / 10 |
| [baostock](dsh-invest-provider-baostock/src/index.ts) | 26 | 7 | 19 | 0 | — | — | — | 26 | 0 | — |
| [binance](dsh-invest-provider-binance/src/index.ts) | 6 | 3 | 3 | 6 | 0 | 0 | 0 | 0 | 0 | top-tickers / 2 |
| [bis](dsh-invest-provider-bis/src/index.ts) | 4 | 0 | 4 | 4 | 4 | 0 | 0 | 0 | 0 | policy-rate / 10 |
| [blockchain-com](dsh-invest-provider-blockchain-com/src/index.ts) | 2 | 0 | 2 | 2 | 2 | 0 | 0 | 0 | 0 | chart / 10 |
| [cboe](dsh-invest-provider-cboe/src/index.ts) | 1 | 1 | 0 | 1 | 1 | 0 | 0 | 0 | 0 | vix / 10 |
| [cffex](dsh-invest-provider-cffex/src/index.ts) | 3 | 1 | 2 | 3 | 3 | 0 | 0 | 0 | 0 | futures-daily / 10 |
| [cftc](dsh-invest-provider-cftc/src/index.ts) | 1 | 0 | 1 | 1 | 1 | 0 | 0 | 0 | 0 | cot / 10 |
| [chinabond](dsh-invest-provider-chinabond/src/index.ts) | 1 | 1 | 0 | 1 | 1 | 0 | 0 | 0 | 0 | yield-curve / 10 |
| [chinamoney](dsh-invest-provider-chinamoney/src/index.ts) | 3 | 1 | 2 | 3 | 3 | 0 | 0 | 0 | 0 | ccpr / 10 |
| [cnindex](dsh-invest-provider-cnindex/src/index.ts) | 3 | 3 | 0 | 3 | 3 | 0 | 0 | 0 | 0 | csi-constituents / 10 |
| [cninfo](dsh-invest-provider-cninfo/src/index.ts) | 1 | 0 | 1 | 1 | 1 | 0 | 0 | 0 | 0 | announcement-search / 10 |
| [coindesk](dsh-invest-provider-coindesk/src/index.ts) | 1 | 1 | 0 | 1 | 1 | 0 | 0 | 0 | 0 | headlines / 10 |
| [coingecko](dsh-invest-provider-coingecko/src/index.ts) | 2 | 2 | 0 | 2 | 2 | 0 | 0 | 0 | 0 | top-coins / 10 |
| [coinglass](dsh-invest-provider-coinglass/src/index.ts) | 19 | 8 | 11 | 19 | 0 | 0 | 0 | 0 | 0 | etf-flows / 4 |
| [czce](dsh-invest-provider-czce/src/index.ts) | 3 | 1 | 2 | 3 | 3 | 0 | 0 | 0 | 0 | futures-daily / 10 |
| [defillama](dsh-invest-provider-defillama/src/index.ts) | 3 | 0 | 3 | 3 | 3 | 0 | 0 | 0 | 0 | chains / 10 |
| [dexscreener](dsh-invest-provider-dexscreener/src/index.ts) | 1 | 0 | 1 | 1 | 1 | 0 | 0 | 0 | 0 | pairs / 10 |
| [eastmoney](dsh-invest-provider-eastmoney/src/index.ts) | 54 | 44 | 10 | 54 | 0 | 0 | 0 | 0 | 5 | hot-stocks / 3 |
| [ecb](dsh-invest-provider-ecb/src/index.ts) | 3 | 0 | 3 | 3 | 3 | 0 | 0 | 0 | 0 | yield-curve / 10 |
| [federal-reserve](dsh-invest-provider-federal-reserve/src/index.ts) | 2 | 1 | 1 | 2 | 2 | 0 | 0 | 0 | 0 | h15 / 10 |
| [finnhub](dsh-invest-provider-finnhub/src/index.ts) | 107 | 2 | 105 | 107 | 0 | 0 | 78 | 0 | 0 | market-status / 6 |
| [fmp](dsh-invest-provider-fmp/src/index.ts) | 3 | 2 | 1 | 3 | 3 | 0 | 0 | 0 | 0 | etf-holdings / 10 |
| [forex-factory](dsh-invest-provider-forex-factory/src/index.ts) | 1 | 1 | 0 | 1 | 1 | 0 | 0 | 0 | 1 | calendar / 1 |
| [fortytwo](dsh-invest-provider-fortytwo/src/index.ts) | 1 | 1 | 0 | 1 | 1 | 0 | 0 | 0 | 0 | predictions / 10 |
| [gfex](dsh-invest-provider-gfex/src/index.ts) | 2 | 1 | 1 | 2 | 2 | 0 | 0 | 0 | 0 | option-daily / 10 |
| [hkex](dsh-invest-provider-hkex/src/index.ts) | 2 | 0 | 2 | 2 | 2 | 0 | 0 | 0 | 0 | northbound / 10 |
| [ine](dsh-invest-provider-ine/src/index.ts) | 3 | 1 | 2 | 3 | 3 | 0 | 0 | 0 | 0 | futures-daily / 10 |
| [infoway](dsh-invest-provider-infoway/src/index.ts) | 1 | 1 | 0 | 1 | 0 | 0 | 0 | 0 | 0 | metals / 1 |
| [kalshi](dsh-invest-provider-kalshi/src/index.ts) | 1 | 1 | 0 | 1 | 1 | 0 | 0 | 0 | 0 | predictions / 10 |
| [lixinger](dsh-invest-provider-lixinger/src/index.ts) | 15 | 9 | 6 | 15 | 15 | 0 | 0 | 0 | 0 | tracking-fund / 10 |
| [massive](dsh-invest-provider-massive/src/index.ts) | 58 | 0 | 58 | 58 | 0 | 0 | 0 | 0 | 0 | market-status / 4 |
| [natural-earth](dsh-invest-provider-natural-earth/src/index.ts) | 1 | 1 | 0 | 0 | — | — | — | 0 | 0 | — |
| [nbs](dsh-invest-provider-nbs/src/index.ts) | 3 | 0 | 3 | 3 | 3 | 0 | 0 | 0 | 0 | pmi / 10 |
| [openfigi](dsh-invest-provider-openfigi/src/index.ts) | 1 | 0 | 1 | 1 | 0 | 0 | 0 | 0 | 0 | map / 4 |
| [pbc](dsh-invest-provider-pbc/src/index.ts) | 2 | 0 | 2 | 2 | 2 | 0 | 0 | 0 | 0 | social-financing / 10 |
| [polymarket](dsh-invest-provider-polymarket/src/index.ts) | 1 | 1 | 0 | 1 | 1 | 0 | 0 | 0 | 0 | predictions / 10 |
| [sec](dsh-invest-provider-sec/src/index.ts) | 1 | 0 | 1 | 1 | 0 | 0 | 0 | 0 | 0 | xbrl / 1 |
| [sge](dsh-invest-provider-sge/src/index.ts) | 1 | 0 | 1 | 1 | 1 | 0 | 0 | 0 | 0 | spot / 10 |
| [shfe](dsh-invest-provider-shfe/src/index.ts) | 3 | 1 | 2 | 3 | 3 | 0 | 0 | 0 | 0 | futures-daily / 10 |
| [sina](dsh-invest-provider-sina/src/index.ts) | 26 | 25 | 1 | 26 | 26 | 0 | 0 | 0 | 2 | global / 10 |
| [sse](dsh-invest-provider-sse/src/index.ts) | 4 | 3 | 1 | 4 | 4 | 0 | 0 | 0 | 0 | etf-shares / 10 |
| [sws](dsh-invest-provider-sws/src/index.ts) | 1 | 0 | 1 | 1 | 1 | 0 | 0 | 0 | 0 | industry-history / 10 |
| [szse](dsh-invest-provider-szse/src/index.ts) | 3 | 2 | 1 | 3 | 3 | 0 | 0 | 0 | 0 | etf-shares / 10 |
| [tdx](dsh-invest-provider-tdx/src/index.ts) | 1 | 0 | 1 | 1 | 1 | 0 | 0 | 1 | 0 | daily-package / 10 |
| [tencent-finance](dsh-invest-provider-tencent-finance/src/index.ts) | 14 | 11 | 3 | 14 | 8 | 0 | 0 | 0 | 0 | index-quotes / 10 |
| [theblock](dsh-invest-provider-theblock/src/index.ts) | 1 | 1 | 0 | 1 | 1 | 0 | 0 | 0 | 0 | headlines / 10 |
| [ths](dsh-invest-provider-ths/src/index.ts) | 117 | 106 | 11 | 117 | 0 | 0 | 0 | 109 | 5 | hot-list / 2、api-tickers / 4 |
| [tushare](dsh-invest-provider-tushare/src/index.ts) | 23 | 12 | 11 | 23 | 0 | 0 | 0 | 0 | 0 | trade-calendar / 1 |
| [worldbank](dsh-invest-provider-worldbank/src/index.ts) | 7 | 5 | 2 | 7 | 7 | 0 | 0 | 0 | 0 | indicators / 10 |
| [yahoo](dsh-invest-provider-yahoo/src/index.ts) | 17 | 10 | 7 | 17 | 17 | 0 | 0 | 0 | 0 | finance-news / 10 |
| **合计，含可选 RSS** | **561** | **271** | **290** | **534** | **141** | **0** | **78** | **136** | **13** | 50 组 |

### 无 dataset 注册的 35 个包

D1–D9 对本次 dataset 审查不适用，未评价其 venue、图表、交易或其他功能。

`alpaca`、`ccxt`、`chief`、`emquant`、`emt`、`etrade`、`fubon`、`futu`、`ibkr`、`jpx`、`kabu`、`kis`、`klineshare`、`krx`、`longbridge`、`moomoo`、`nse`、`polygon`、`robinhood`、`saxo`、`shioaji`、`tickdb`、`tiger`、`tiingo`、`tradestation`、`tradier`、`trading212`、`twelvedata`、`twse`、`usmart`、`vbkr`、`viben`、`webull`、`xtp`、`xtquant`。
