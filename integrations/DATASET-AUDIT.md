# Provider dataset 离线复测与联网验收清单

[565 项 D1–D9 明细](dataset-audit.csv) · [真实凭据清单](DATASET-CREDENTIALS.md) · [逐项凭据 CSV](dataset-credentials.csv) · [选源证据](DATASET-ROUTING.md) · [来源和交付材料](DATASET-SOURCES.md) · [消费路径](DATASET-CONSUMERS.md) · [验收标准](../.agents/skills/writing-dsh-invest-provider/references/10-checklists/06-dataset-and-config.md)

**[223 项匿名实测](DATASET-LIVE.md)**（2026-12-31 北京时间）覆盖 44 个包。166 项取得非空数据，3 项部分数据，26 项请求失败，27 项主动停发，另 1 项为本地静态数据。[逐项证据](dataset-live.csv)记录实测参数、主机、错误码和结果摘要。总表末两列同步结果，D1–D9 各列保留原验收范围。接口返回数据仍需另核来源许可、时效、套餐及页面联调。

**8 个包的 342 个接口需要真实凭据验证线上成功响应。** 另外 223 个不要求用户密钥，包括 2 个可选密钥、28 个有非密钥条件、192 个普通 HTTP 接口及 1 个静态数据集。

## 同花顺联网验收（2027-01-01 北京时间）

[121 项逐项结果](dataset-live-ths.csv)记录本次只读小样本。官方接口经 THS 的 dataset 读取并校验响应，串行请求间隔至少 600 毫秒。未调用全市场数据导出和在线回测。此前匿名基线与凭据分类仍按原日期保留。

| 范围 | 获得非空样本 | 说明 |
|---|---:|---|
| 官方 REST | 110 / 113 | 每项至少一次 HTTP 200、业务码 0。元旦凌晨的全市场和单股当日异动均为空。基金资讯用多只场内外基金复查也未取得非空样本。 |
| 聚合日历 | 3 / 3 | 沪深京新股、港股新股、基金募集的 10 次子请求全部成功，三个日历的 `partial` 均为 `false`。 |
| 免密钥 | 4 / 5 | 解禁日历查 2 天返回空列表，扩大到 90 天后第二页 HTTP 401，停止请求。该接口不使用官方 API Key。 |

样本数按表中字段统计，批量查询按外层分组计数，详情按对象计数。每项保留一个有效样本，另注空结果、参数差异及额外请求中的异常。历史样本主要选取 2026 年 12 月下旬，持仓按 12 月 30 日，基金持仓报告按 6 月 30 日。样本覆盖不代表所有代码、日期或套餐都有数据。

104 个官方数据集和 3 个聚合日历共对应 **117 条场景绑定**。适配结果经过 JSON 序列化和反序列化后，应用校验均返回 `true`，含 3 个空列表。批量财报按页面参数每家公司取最近一年。此项验证数据形状，不统计实际访问量。

其余 **9 个官方接口**覆盖目录、报价、日线、周线及新闻。6 个交易场所的默认标的均取得报价和 5 根日线，沪市股票另取 5 根周线，深市个股新闻 5 条。目录按返回的交易所回放 10 条沪市样本，未遍历全量分页。

元旦的首页与复盘竞价卡原先请求休市日并显示空列表。改用包内休市日历后，默认日期回到 2026-12-31，两个场景各返回 6 条。默认竞价与涨停池在北京时间 09:25 切日，期货日持仓在 15:00 切日。时间是默认查询的分界，无法保证上游此时已发布。显式日期仍按用户选择查询。

**[THS 端到端用例](../e2e/integrations/dsh-invest-provider-ths)** 在临时 DSH 工作区和 Chrome 中分批通过 12 项。修复后的整组复跑通过 11 项，其中成分股年报在取样前剔除 B 股，避免一只不支持的股票使整批无法查询。最后一项基金经理用例调整后单独通过。该用例临时指定 THS 为基金资料来源并恢复自动选源，检查有实际披露的经理收益率。自动选源若命中只含经理姓名的东财摘要，页面仍不能从姓名打开经理详情。

## 同花顺专项补测（2026-12-31）

同花顺共 121 项，含 113 个官方数据集、3 个聚合日历、5 个免密钥数据集。
本次增补 4 项，另将基金诊断从按需查询移到行情页。以下结果只覆盖本次复测范围。

| 范围 | 结果 |
|---|---|
| D1、D3 真实样例和数据契约 | 5 个接口均实际返回成功。可选日期 243 个，最近交易日 2026-12-31 共 902 条竞价记录。基金 RSI 样例时间轴和数值各 22 项。两只基金的周最大回撤保留小数字符串，诊断按年限对齐同类分组。结果会随业务日期和账户变化。 |
| D2、D4 限流与缓存 | THS 121 项离线回归，检查同键复用、工作区隔离、6 MiB 官方数据集边界、429 后强刷和恢复。新场景相关请求共用每密钥秒窗和 4 个并发名额。模拟冷却期间端口与拨号增量为零，期满恢复。实际套餐额度未做压测。 |
| D5、D6 场景 | 仅加载 THS 和应用声明，检查 125 条绑定、250 帧，含应用提供的绑定。覆盖声明顺序、缺凭据、无效参数、指定来源和单源失败。此范围不验证其他 provider 之间的优先级。 |
| D4、D7 回放 | 121 个场景、10 个无直绑数据集。Hub 与 SQLite 重建、工作区及版本隔离、Chrome IndexedDB 重建和新帧替换均使用离线标记帧。 |
| D8、D9 页面 | 临时 web profile 与 Chrome 实测[行情页用例](../e2e/integrations/dsh-invest-provider-ths/ui/02-research.spec.ts)。核对 5 个来源、竞价切日及数值、390 像素宽度下的 RSI 图、双基金对比、同类评分、切回 RSI。未对其余接口重跑公网验收。 |

```sh
node --experimental-transform-types scripts/tools/dataset-offline.mjs ths
node --experimental-transform-types scripts/tools/dataset-routing.mjs --provider=ths
node --experimental-transform-types scripts/tools/dataset-replay.mjs --provider=ths
```

## 离线验收基线（同花顺新增四个接口前）

本轮在 86 个 provider 中加载 51 个注册了 dataset 的包，共 560 个默认接口和仅在隔离进程开启的 `yahoo:finance-news`。合计 534 个 HTTP、26 个 TCP、1 个本地静态接口。应用自有的 6 个 dataset 和 4 个场景不计入。上轮基线为 `2624139d7`，本轮没有用真实密钥或公网响应代替离线夹具。

## 结果与证据范围

| 项目 | 验证及修复 | 保留的限制 |
|---|---|---|
| D1 上游 | 1,462 次离线读取覆盖每个接口的无凭据和凭据替身分支。338 个必需接口未配置时全部零出站，340 个可用密钥接口携带替身遇 401 均返回 `unconfigured`。修正了工作区传递、错误分类及配置回退 | 不证明真实账户的套餐、授权和数据时效。按[来源专题](DATASET-SOURCES.md)继续核实 |
| D2 主动限流 | 534 个 HTTP 接口收到 429 后立即强刷均零新增拨号，返回 `rate-limited`。模拟 Retry-After 60 秒，在 59,999 ms 仍拦截，到期后 563 次宿主传输恢复。141 个依赖宿主的接口另做并发与取消验证 | 仅推进宿主时钟。账户、业务码、跨域和多进程配额要看各包策略及部署条件 |
| D3 数据契约 | 561 个注册项逐一验证独立注册撤销、重复冲突、非法 JSON 参数、声明上限及超一字节。534 个 HTTP 接口遇无关对象或无效字节均返回 `upstream-error`。原 78 个成功透传和 13 个误判无覆盖已修正 | 按下表的夹具范围记录。原样透传接口只校验约定结构，未穷举上游字段或业务参数组合 |
| D4 宿主缓存 | 561 项验证缓存键、同键单飞、工作区隔离、TTL、负缓存、旧值时间和失效。371 条场景绑定及 290 个按需入口通过 SQLite 关闭重开、版本和工作区隔离、断网回放及新帧覆盖 | 使用合成标记帧。另有独立进程重启和坏库恢复测试。诊断 GET 不写场景快照 |
| D5 场景 | 注册顺序、版本、候选过滤和 371 条绑定的实际适配与校验器负例。151 条含凭据探测的绑定验证了有密钥和无密钥的工作区互不干扰，140 条参数过滤均测正例，68 条另测拒绝反例 | 路由正例用标记帧。未逐条证明每一种合法业务载荷都通过全部适配器 |
| D6 选源 | 236 个场景、371 条绑定，重建后检查 742 个首帧。139 个单候选场景强刷失败只读一次，97 个多候选场景自动回退。缺配置与不覆盖参数分开报告 | 设置和选源是真实实现，业务数据为替身。详见[逐绑定选源复测](DATASET-ROUTING.md) |
| D7 浏览器 | 真实 Chrome 逐批重开，371 条绑定与 290 个按需入口均从 IndexedDB 回读，222 条验证换源覆盖。测试迟到帧、缺失或阻塞的存储、旧形状及过期 | 该矩阵验证共用 store。页面级行为另测，币安下单票据拒用旧价 |
| D8 页面 | 首页、行情、日历、东财分时、币安票据共 190 项定向测试。世界与产业链共 45 项，包含断线、重试、切换和缓存检查 | 共享组件和代表页面用例不等于逐一渲染 236 个场景。自定义卡片仍需自行验证内容 |
| D9 联调 | 隔离 DSH 0.4.0-rc.1 与真实 Chrome 复测东财四卡冷开、重开及限流重试。两项通过，无跳过或重跑 | Chrome 用例的上游响应为本地夹具。[匿名联网验收](DATASET-LIVE.md)覆盖接口读取，未逐源验证页面 |

逐项 CSV 中的通过只适用于所列证据范围。无直绑的 290 个接口按已确认用途记录，有 9 个宿主专用路径、281 个仅见通用按需入口。没有为它们新建业务场景。**没有将所有接口标为 D1–D9 完整通过。**

## 如何复测

在仓库根目录使用 Node.js 25.9，安装工作区依赖并完成相关包构建。浏览器用本机 Chrome 和隔离 profile。下列脚本分别检查凭据、读路径、选源及缓存。

```sh
node --experimental-transform-types scripts/tools/dataset-credentials.mjs
node --experimental-transform-types scripts/tools/dataset-offline.mjs
node --experimental-transform-types scripts/tools/dataset-routing.mjs --details
node --experimental-transform-types scripts/tools/dataset-replay.mjs
```

[读路径脚本](../scripts/tools/dataset-offline.mjs)也支持在末尾加 provider 短名选择范围。其 JSON 中 `raw` 统计裸端口新增调用，`extraPorts` 统计装配宿主后新增端口调用，`recovered` 是推进时钟后重新放行的模拟传输数。后两者均不包含真实上游请求。[回放脚本](../scripts/tools/dataset-replay.mjs)用可通过过滤的参数，按候选序号分批，不把来源写进场景身份。

## D2 的两个测量位置

初审（`1b20dccfe`）将替身接在 `DatasetReader` 传给 provider 的端口。原来的 290 个「再次出站」指再次调用该端口，不能推断为生产环境再次拨号。生产路径的[设置运行时](../packages/dsh-invest/src/host/settings/runtime.ts)早已接入进程共享的[主机闸门](../packages/dsh-invest/src/host/feed/host-gate.ts)、工作区并发队列和端点退避。本轮保留两个计数。对 141 个仍进入宿主的接口，各取一个实测主机地址，由宿主模拟两个工作区同时发 36 个不同参数的请求。固定时钟下 10 个准入、24 个排队、2 个拒绝，取消后排队清零，没有新增拨号。

1. **裸端口**。用隔离的 provider 实例、假凭据和 CSV 中的测试参数，让替身直接返回 429，再同参数 `force: true`。393 个接口未再调用端口，141 个仍调用。某接口未调用端口只证明本次冷却窗口的表现。
2. **实际拨号位置**。每个接口用独立的 [DatasetPort](../packages/dsh-invest/src/host/invest/datasets/port.ts) 装配 [createFetchJson](../packages/dsh-invest/src/host/feed/index.ts) 与真实主机闸门、端点退避、并发队列，只替换最内层网络传输。首次和强刷共用该组限流状态。534 个接口的强刷均未新增拨号。首次请求仍能看到原始 429，全部请求被本地闸门拒绝时保留限流分类和建议等待时间。

[出站回归](../packages/dsh-invest/tests/host/feed/host-gate-wiring.spec.ts)还覆盖响应头到达即退避、晚到成功不清除当前冷却、排队取消、队满及超时、重拨扣额度、不同工作区与接口共享限额。主机默认突发 10 次、每秒补 5 次、最多等 2 秒、24 个排队。工作区默认并发 6，轮询读取另限制并发队列。Retry-After 的秒数和 HTTP 日期均受冷却上限约束。按主机保护无法代替按账户、套餐、业务码及跨域的额度管理。

| provider | 既有策略及上轮处理 | 上轮定向证据 |
|---|---|---|
| OpenFIGI、TuShare、Infoway | 匿名 25 次/分钟且 4 在途。TuShare 按 Token 串行、保守 50 次/分钟。Infoway 同 Key 共享客户端、默认间隔 1100ms，金银 7.5 秒预算内遇 429 不重试 | `a9d5347c0`，17 个文件 202 项 |
| 东财 | 主机调度、5 在途、16 排队。修正 429、股东数据全段失败及缺容器处理 | `e1118d3b4`，7 个文件 226 项 |
| Finnhub、同花顺 | Finnhub 按 Key 管理秒、分钟及并发额度。同花顺分官方与公开入口，分别默认 6 和 4 次/秒，区分秒限与日限 | `126399a20`，24 个文件 161 项 |
| 新浪、腾讯、SEC、国证、币安 | 纠正错码、跨主机回退和坏载荷。SEC 跨域 10 次/秒，币安公开接口分组调度 | `a93a2d2f1`，22 个文件 301 项 |
| CoinGlass、Massive、BaoStock | CoinGlass 30 次/分钟。Massive 免费档按资产桶 5 次/分钟。BaoStock 串行、滚动 24h 计 5 万帧，盘后截面同工作区共享，最后一位消费者退出才取消 | `62cdf4ba4`、`91a85b81e` 和[共享会话端口](../packages/dsh-invest/src/host/invest/datasets/port.ts)，16 个文件 177 项 |
| 核心 | HTTP 读取按工作区选端口，传递读取消信号，TCP 共享会话由 provider 管理消费者 | `1bf8a8cd4`，6 个文件 85 项 |

这些数值是实现的保护策略，不能作为供应商给某一账户的承诺。各插件实例或进程的本地计数不会自动在多机间合并。

## D3–D6 逐组回归

下表统计本轮各组定向测试，不累计跨组重跑或后续补测。各组同时复用了现有正常响应、合法空值、未发布和参数夹具。例数包含共用解析和调度测试。

| 范围 | 接口数 | 定向用例 | 复核位置和主要修复 |
|---|---:|---:|---|
| Finnhub | 107 | 622 | `ffac8b84d`、`4dff403ae`。按响应容器、行标识、列长度校验，修正逐笔及新闻封装。89 个接口测合法空，101 个有参接口测非法参数零出站 |
| 同花顺 | 117 | 311 | `d14e29d42`。109 个官方端点、3 个聚合日历、5 个公开端点。修正 97 个接口接受 `[null]` 的问题，拒绝损坏或重复的续页 |
| 东财 | 54 | 485 | `a7db329d0`。54 项空样例分为 39 个空成功、5 个无覆盖和 10 个源错误。47 项有参接口覆盖 86 个参数类型反例 |
| Massive、CoinGlass、BaoStock | 103 | 288 | `c50c59f1c`、`1edd76c7a`。测试注册集合与夹具一致性、97 个有参接口、认证、分页和额度耗尽。修正 Massive 货币代码和合约样例 |
| OpenFIGI、Infoway、FMP、TuShare、理杏仁 | 43 | 495 | `0d634a851`。覆盖逐日回看、多表调用、跨接口额度、工作区授权、401 与 429 |
| 新浪、Blockchain.com、郑商所、人民银行 | 33 | 295 | `1feaf44d1`。区分坏响应和无覆盖，续页异常不缓存半份名单 |
| Yahoo、腾讯、World Bank、币安、国证、SEC | 48 | 236 | `757b08b0f`。拒绝全坏行，限流或取消后停止后续出站，检查页码、总页数和行数。`bf1df79e5` 补核 35 个有约束接口的 67 次参数反例，均零出站，其余 13 个为固定参数接口 |
| 境内交易所和文件类等 14 包 | 31 | 453 | `1ddafbc9b`。错日回看、重复分页、损坏公告、无效时刻以及深市历史 XLSX |
| 公开数据等 16 包 | 25 | 380 | `88585e6d1`。24 个 HTTP 及 1 个静态目录。17 个有参接口测试非法参数出站计数，静态目录核对 177 个实体 |

另对 371 条真实绑定输入无关对象，检查 `adapt` 和 `validate` 组合。初测 6 包 20 个接口的 31 条绑定把坏对象映射成合法空值。东财、Forex Factory、新浪、上交所、同花顺及 TuShare 已修正，复测接受数为 0。该探测与传输层 534 条坏响应分别计数。回归提交为 `5430ec9f4`、`308de4708`、`40f9b7fbc`、`0430aafc4` 和 `b0823575c`。

- `7d24bd6f7` 修复强刷失败掩盖、跨代在飞请求、工作区失效和旧帧续期。子进程真实写入 SQLite，进程退出后重建、阻断上游并恢复。Reader 单条上限 6 MiB、总预算 8 MiB。快照与 dataset 下行多留 16 KiB，SQLite 和 IndexedDB 总预算分别为 24、32 MiB。
- `b3d074d0c` 让可用性检查、指定源、读取和诊断使用同一工作区。区分 `unconfigured` 与 `not-covered`，修正 Windows 上损坏 SQLite 文件无法重建。
- `441560ed4` 覆盖场景复用在飞请求、缓存和旧帧时的独立校验。迟到的凭据预检不再覆盖已经交付的帧或通知已退订的消费者。

## D7–D9 页面与实机

`5cbfa8585` 补齐慢加载、过期记录、版本和参数错误、连接重建、IndexedDB 被禁用或阻塞的检查。`c3a5c941d` 修复首页、行情、日历、分时与票据，`7b005a218` 覆盖世界和产业链的缓存、切换与重试。

[东财实机用例](../e2e/packages/market/13-offline-supply.spec.ts)使用独立 DSH_HOME 和 Chrome，替换最外侧的上游响应，禁用公网。先构建核心、首页、行情和东财。在 PowerShell 中把 `$env:DSH_E2E_MARKET_OFFLINE` 分别设为 `'1'`、`'429'`，各执行一次 `node scripts/e2e/run.mjs`，完成后移除临时变量。

| 模式 | 观测 |
|---|---|
| 完整冷启动 | 目录预热和海外榜单曾占满东财同主机额度，四卡在本地排队超时。现在共享限额不变，连续优先调度最多四次大盘摘要后交还常规队首。保留后台订阅，四卡首轮均成功 |
| 429 后重试 | 仅在本模式隔离其他订阅。首次无缓存，点击重试，至少间隔 10 秒后第二次成功，状态顺序为 429、200。切页及重开后涨跌家数未重复请求 |
| 数据和来源 | IndexedDB 核对 `eastmoney:breadth` 2671 涨、2140 跌、85 平，`eastmoney:distribution` 剔除停牌后 13 档合计 14 只，`eastmoney:index-quotes` 和 `eastmoney:size-style` 各四条。各卡的夹具相互独立 |

上一轮 `f89c4499b` 另有腾讯公网指数 4 条、东财分时本地上游 240 点、日历与快讯延迟场景帧的证据。此前沪深涨跌分布限流的问题已在离线环境复现并验证修复，未验证其公网可用性。

合并后复测核心 12 个定向文件共 187 项，源码及测试类型检查、构建、双端产物验证通过。构建脚本未定位 DSH 的原生资源目录，跳过主题令牌扫描。另用已安装的 DSH 主题包核对核心 client 和 shared 中的 40 个令牌名，均有声明。本轮未跑全仓测试。

## 逐包清单

每列按接口去重。裸端再调为 429 后强刷仍会调用裸端口的接口数。新增拨号为接入主机保护后仍会触发传输的接口数。透传为无关形状返回成功，大帧为声明上限超过原 2 MiB，页面回归为上轮三个入口的 13 项加本轮东财四卡涉及的接口数。破折号表示无 HTTP 样本。

最后一列保留上轮 50 组并发取消样本，记录 local 名与约 30ms 后的首批拨号数。每组挂起 26 个同参数、不同工作区的读，OpenFIGI 用同工作区不同查询。共享相同的模拟凭据和主机闸门。取消后释放首批，再观察是否出站。各组均无新增拨号，短时间观测不能代替完整窗口测试。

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
| [eastmoney](dsh-invest-provider-eastmoney/src/index.ts) | 54 | 44 | 10 | 54 | 0 | 0 | 0 | 0 | 9 | hot-stocks / 3 |
| [ecb](dsh-invest-provider-ecb/src/index.ts) | 3 | 0 | 3 | 3 | 3 | 0 | 0 | 0 | 0 | yield-curve / 10 |
| [federal-reserve](dsh-invest-provider-federal-reserve/src/index.ts) | 2 | 1 | 1 | 2 | 2 | 0 | 0 | 0 | 0 | h15 / 10 |
| [finnhub](dsh-invest-provider-finnhub/src/index.ts) | 107 | 2 | 105 | 107 | 0 | 0 | 0 | 0 | 0 | market-status / 6 |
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
| **合计，含可选 RSS** | **561** | **271** | **290** | **534** | **141** | **0** | **0** | **136** | **17** | 50 组 |

### 无 dataset 注册的 35 个包

D1–D9 对本次 dataset 审查不适用，未评价其 venue、图表、交易或其他功能。

`alpaca`、`ccxt`、`chief`、`emquant`、`emt`、`etrade`、`fubon`、`futu`、`ibkr`、`jpx`、`kabu`、`kis`、`klineshare`、`krx`、`longbridge`、`moomoo`、`nse`、`polygon`、`robinhood`、`saxo`、`shioaji`、`tickdb`、`tiger`、`tiingo`、`tradestation`、`tradier`、`trading212`、`twelvedata`、`twse`、`usmart`、`vbkr`、`viben`、`webull`、`xtp`、`xtquant`。
