# Provider dataset 接入审查

按 [D1–D9](../.agents/skills/writing-dsh-invest-provider/references/10-checklists/06-dataset-and-config.md) 检查 86 个 provider。初审基线 `e40a0c5ca`，覆盖 `integrations`、行情、首页、日历、世界和产业链应用。已在核心修复 D6 单源重复请求并复测，其余项目沿用初审证据。

[逐接口 CSV](dataset-audit.csv) 每个 dataset 一行，可筛选 provider、发现项、场景和 D1–D9 状态。含测试参数、超时、缓存声明、注册位置、调用栈与复核入口。CSV 内注册位置省略 `integrations/dsh-invest-provider-` 前缀，应用绑定保留仓库相对路径。

| 口径 | 结果 |
|---|---|
| 包 | 51 个有 dataset 注册，35 个不注册。未把 venue 的行情、详情、执行切面算成 dataset |
| 接口 | 560 个默认注册，另有 1 个须设置 `DSH_INVEST_YAHOO_PRIVATE_RSS=1` 的 `yahoo:finance-news`。只对进程内替身启用该分支 |
| 业务场景 | 有 271 个不同 dataset 作为 236 个 scene 的候选，共 371 个绑定。包含选装的世界和产业链，11 个 dataset 仅在这些选装应用中匹配 |
| 无直接绑定 | 289 个默认接口及 1 个可选接口。已找到 6 个宿主间接调用，其余 284 个先确认用途。不能据此判定遗漏 |
| 验收边界 | 未使用真实凭据、未连接上游、未启动真实页面。D1 许可与发布周期、D9 实机联调均未验证。此清单不能用于宣告生产验收通过 |

## D1–D9 汇总

按接口去重，**315 个接口至少有一项未通过**，其中 7 个仅来自前端静态检查。一个共用组件或核心选源问题可影响多个接口，修复时应按根因合并。其余 246 个也有待验证项。每项按完整清单判定，部分用例成功仍记为「未验证」，本次没有完整通过某一整项的记录。

| 项目 | 未通过 | 未验证 | 不适用 | 主要责任方与判定依据 |
|---|---:|---:|---:|---|
| D1 上游 | 0 | 561 | 0 | provider 核对许可、配额与业务语义 |
| D2 主动限流 | 295 | 265 | 1 | provider。290 个强读再发，另有东财 3 个错码、1 个全段失败报成功和 Infoway 超时。静态数据不需出站 |
| D3 数据契约 | 38 | 523 | 0 | provider 与核心。20 个错码、17 个异常形状进入场景、1 个超时 |
| D4 宿主缓存 | 0 | 561 | 0 | 核心负责 Reader 和 Hub 落盘，provider 负责缓存声明与载荷。仍需验证真实数据与宿主重启 |
| D5 场景 | 17 | 538 | 6 | 应用与 provider。异常形状能通过适配与校验 |
| D6 选源 | 0 | 555 | 6 | 核心强刷回归通过。待核对真实配置、诊断与页面选源 |
| D7 浏览器缓存 | 13 | 541 | 7 | 核心提供 store，页面负责回读。另有币安票据要求新鲜价格 |
| D8 页面 | 4 | 551 | 6 | 首页快讯和东财分时的旧值处理 |
| D9 联调 | 0 | 561 | 0 | 接入者补定向构建、类型检查及实机证据 |

D5–D8 中有 6 个接口仅查到宿主直接读取，按当前用途列为不适用。CSV 的消费侧复核入口包括共用 hook，具体页面还需结合 scene 查找。D7–D8 的未通过项依据组件源码判断，尚未在浏览器复现。

## 建议先处理的四项

| 顺序 | 现象与范围 | 责任方及处理建议 |
|---|---|---|
| 1 | 534 个 HTTP 接口中，290 个在 429 后立刻强读仍出站，分布在 45 个包。另有 20 个将 429 折成普通上游错误，两组可重叠 | provider 的共享请求入口。优先处理 OpenFIGI、TuShare、Infoway 和下列错码，补取消与冷却用例 |
| 2 | 17 个接口遇到完全无关的响应对象仍返回成功，转换后有 41 条绑定通过场景校验 | provider 先检查上游结构，应用再校验业务字段。分开测试合法空数组、缺少容器和全段失败 |
| 3 | 日历、首页快讯、东财分时共 7 个场景、13 个接口存在首屏缓存或旧值展示缺口 | 前端消费组件。补异步缓存回读、晚到旧帧保护与断线展示 |
| 4 | 136 个接口允许载荷超过两端快照单条 2 MiB 上限，其中 106 个有场景。另有 3 个恰好等于上限 | provider 与应用测量实际序列化大小，优先抽查已绑定的大表。只在确有超限时裁剪或拆分 |

## D1–D9 证据与待办

### D1 上游依据

51 个包均有 README 和第三方声明。CSV 最后一列是包内首次匹配的说明位置，仅供复核。仍要按每个接口核对准入、许可、凭据作用域、数据发布日期、时区、配额和合法空值。本次没有联网复核上游政策，文档提到额度不代表当前授权有效。既有接入按仓库既有源规则看待。

### D2 主动限流与取消

通过真实 DatasetReader 使用假凭据和替身端口。534 个 HTTP 接口各至少命中一次，另 26 个 BaoStock 接口命中 TCP 替身，Natural Earth 只读本地数据。首次 HTTP 请求返回 429，随后同参数 `force: true` 强读以隔离核心负缓存。290 个接口再次出站，243 个未再次出站，Infoway 另计超时。未再出站仅证明这一窗口的行为，不能证明窗口上限、并发、取消、不同调用者共享额度都正确。

- [OpenFIGI](dsh-invest-provider-openfigi/README.md#L102) 文档写匿名每 IP 每分钟 25 次。在同一工作区同时提交 26 个不同的 TICKER 查询，首批即命中 26 次替身。优先在 [映射入口](dsh-invest-provider-openfigi/src/host/datasets.ts#L295) 前加共享额度。
- [TuShare](dsh-invest-provider-tushare/src/host/http.ts#L130) 的串行队列没有在出队前检查取消。26 个不同工作区读 `trade-calendar`，首个请求挂起后全部取消，再放行首个请求，仍追加 25 次出站。
- [Infoway](dsh-invest-provider-infoway/src/host/metals.ts#L71) 每次 read 创建 history，[history](dsh-invest-provider-infoway/src/host/history.ts#L49) 默认新建客户端。26 个工作区同一凭据并发首批 26 次，持续 429 时 8 秒读预算先耗尽。先共享客户端并将重试纳入读预算。
- [Finnhub](dsh-invest-provider-finnhub/src/host/gate.ts) 已有滑窗，107 个接口强读仍再次出站。[同花顺](dsh-invest-provider-ths/src/host/api-client.ts#L73) 112 个官方 API 有按 Key 冷却，仍需核对请求前的主动配额。另 5 个公开接口均会再次出站。
- [东财](dsh-invest-provider-eastmoney/src/host/pacing.ts)、[CoinGlass](dsh-invest-provider-coinglass/src/host/gate.ts)、[Massive](dsh-invest-provider-massive/src/host/gate.ts) 已有共享调度或额度窗口，分别 54、19、58 个接口未再出站。仍要验证排队取消、队长、在途并发、冷却结束后的恢复。BaoStock 另有 [TCP 串行与封禁冷却](dsh-invest-provider-baostock/src/host/client.ts#L182)。

### D3 注册与错误分类

注册的 561 个接口均通过核心注册表，plugin 与包名匹配，正常撤销后 dataset 和 scene 声明均清空。实际 429 测试中 512 个返回 `rate-limited`，20 个返回 `upstream-error`，另有下述 2 个特殊结果。

| 需改 429 分类的包 | 接口 local 名 |
|---|---|
| [eastmoney](dsh-invest-provider-eastmoney/src/index.ts) · 3 | `etf-closes`、`index-closes`、`turnover` |
| [sec](dsh-invest-provider-sec/src/index.ts) · 1 | `xbrl` |
| [sina](dsh-invest-provider-sina/src/index.ts) · 11 | `a-share-movers`、`convertibles`、`cross-asset`、`etf-quotes`、`futures`、`global`、`hk`、`metals`、`option-chain`、`us`、`world-indices` |
| [tencent-finance](dsh-invest-provider-tencent-finance/src/index.ts) · 2 | `etf-shares`、`ticks` |
| [ths](dsh-invest-provider-ths/src/index.ts) · 3 | `hot-list`、`limit-up`、`northbound` |

[SEC](dsh-invest-provider-sec/src/host/xbrl.ts#L256) 命中的是前置代码表读取，后续 XBRL 请求已有 429 分支。两个特殊结果为 `infoway:metals` 的超时，以及 `eastmoney:stock-ownership` 的三次请求均被限流却返回成功。后者通过股东户数和资金与股东两个场景，需区分部分失败与全部失败。

异常形状测试以 HTTP 200 返回 `{"__unexpected_audit_field":true}`，二进制路径另提供无效字节。181 个返回成功。对返回值直接运行绑定的 adapt 和场景的 validate，未经过 available、supports 或实际订阅。先看下列能通过校验的 17 个，再看其他通用透传接口。具体对应场景在 CSV 的“接受异常形状的场景”列。

- **binance**　`premium-index`。
- **cnindex**　`index-valuation`。
- **eastmoney**　`a-share-movers`、`board-flow`、`capital-flow`、`distribution`、`hk-movers`、`hot-sectors`、`hot-stocks`、`hotspots`、`ipo-calendar`、`limit-pools`、`limit-up`、`lockup`、`stock-ownership`、`us-movers`。
- **finnhub**　`etf-holdings`。

[Massive 工厂](dsh-invest-provider-massive/src/host/datasets/factory.ts#L186) 和 [Finnhub 工厂](dsh-invest-provider-finnhub/src/host/datasets/factory.ts#L212) 支持原始 JSON 透传。分别有 58、101 个返回成功，包含上述 Finnhub 持仓接口。对原始 JSON 接口先确认公开契约，再判断是否需要结构校验。不能把全部 181 个都算成缺陷。

### D4 宿主缓存

在原有声明上替换 read 为小载荷，561 个接口均通过同键并发、键序、工作区隔离、过期重读、失败负缓存以及保留原 asOf 的 stale 回退。371 条绑定的 Hub + 真实 SQLite 小帧测试均通过同版本重开回放、版本不符不回放、恢复后新帧覆盖。这里用合成场景端口，未逐接口验证生产载荷。

- BaoStock 26 个声明上限 4 MiB，同花顺 109 个和 TDX 1 个声明 6 MiB。另有 `eastmoney:a-share-heat`、`sws:industry-history`、`tushare:a-share-heat` 声明 2 MiB，需预留快照元数据空间。
- 167 个同时使用默认 5 秒 TTL 和默认 5 秒间隔，其中 Finnhub 107、Massive 58、Binance 2。只有 `finnhub:supply-chain` 与 `finnhub:etf-holdings` 直接绑定场景。结合业务更新频率复核，缺省值并不表示没有缓存。

### D5 场景绑定与消费去向

先加载应用和先加载 provider 两种顺序下，注册 ID、候选、候选顺序一致。371 条 provider 绑定均找到对应声明与已注册来源。另 4 条绑定来自应用自己的 ETF 资金流和产业链聚合数据，不计入 provider 的 371 条。

未直接绑定的接口中，以下 6 个已找到宿主消费者。

- [自动化事件](../packages/dsh-invest-schedule/src/host/event/sources.ts#L178) 读取 `cninfo:announcement-search` 与 `eastmoney:earnings-forecast`。
- [ETF 聚合](../packages/dsh-invest-market/src/host/etf-dataset.ts#L80) 和[深市回填](../packages/dsh-invest-market/src/host/etf-shenzhen.ts#L4) 使用 `eastmoney:fund-units`、`tencent:etf-shares`、`tencent:etf-history`、`szse:etf-share-history`。

其余 284 个未定位到明确外部消费路径，包括默认 283 个和可选 RSS。检索范围为跨包源码中的字面量 ID，会漏动态调用。应先标明仅诊断、动作、内部聚合或计划上屏，再给计划上屏的接口补场景。尤其是 Finnhub 105 个、Massive 58 个无直接绑定。配置覆盖也要另测，例如 [CoinGlass](dsh-invest-provider-coinglass/src/host/bindings.ts#L7) 有意延迟到 read 检查工作区凭据，[同花顺](dsh-invest-provider-ths/src/host/api-scenes.ts#L247) 在 supports 中检查配置，不应单凭缺少 available 判错。

### D6 核心选源

使用真实 SceneRuntime 和登记的候选 ID、版本与顺序，替换上游读取、凭据、参数过滤与业务校验。97 个多源场景均通过强制首选失败切换、degraded、预算不足不换、逐候选指定和单项排除。236 个场景均能在 declared 下选择首个候选。未用真实配置走 HTTP 诊断、持久化设置或正式页面。

**单源强刷重复请求已修复。** 在 auto 模式、未指定源、预算充足、无旧值的条件下，让唯一候选立即报 `rate-limited`。用真实 Reader 和替身 provider 复测，139 个单候选场景（133 个不同接口）的强刷调用次数均从 2 次降到 1 次，普通读仍为 1 次。这里只统计每次场景读取触发的 `provider.read` 次数。两次独立强刷之间的 429 冷却仍按 D2 单独验收。

[核心仲裁器](../packages/dsh-invest/src/host/invest/scenes/arbiter.ts#L246) 先判断用户设置是否排除了全部可用候选，再从回退候选中移除本次已尝试的源。没有备选时，[运行时](../packages/dsh-invest/src/host/invest/scenes/runtime.ts#L483) 返回首次错误。[回归测试](../packages/dsh-invest/tests/host/scenes/runtime.spec.ts#L108) 覆盖唯一绑定、备选未配置、参数不覆盖、用户排除备选，以及用户排除全部时仍可切到另一源。CSV 保留复测的场景 ID。实际加载配置、持久化设置及真实页面核对仍待验证。

### D7–D8 前端缓存与展示

371 条绑定均用真实 DatasetStore 和内存持久化替身验证重建后回放、参数隔离、scene / dataset 身份隔离与新帧覆盖。未使用真实浏览器 IndexedDB。行情 [useDataset](../packages/dsh-invest-market/src/client/use-dataset.ts#L294)、首页[卡片](../packages/dsh-invest-home/src/client/discover/use-card-data.ts#L256)及[榜单](../packages/dsh-invest-home/src/client/rankings/feed.ts#L332) 可见异步恢复路径。以下是组件级静态检查发现，需用慢加载与断网复核。

| 消费入口 | 缺口 | 建议验证 |
|---|---|---|
| [日历](../packages/dsh-invest-calendar/src/client/use-feed.ts#L47) · 5 个场景、9 个接口 | 首次 peek 未命中后没有等 ready 再查 | 冷开时延后加载缓存，切周后旧帧不得覆盖新窗口 |
| [首页快讯](../packages/dsh-invest-home/src/client/discover/feed.tsx#L110) · market:flash，3 个接口 | 直接订阅，未读首屏快照，回调仅读 data，无 stale 或 asOf 提示 | 首屏恢复、加载更多、断线时保留内容并标旧 |
| [东财分时](dsh-invest-provider-eastmoney/src/client/intraday-tab.tsx#L107) · 1 个接口 | 只同步 peek，onError 会把已有数据替换成错误态 | 延迟回放、已有帧断线、切标的防串值 |
| [币安票据](dsh-invest-provider-binance/src/client/perp-quotes.ts#L75) | 主动拒绝 stale，未按展示卡片的缓存规则判缺失 | 保持旧价不进入实时交易判断，验证新鲜帧恢复 |

### D9 验证边界

初审跑了 12 个定向测试文件，161 项通过。核心 92 项覆盖 reader、Hub、快照、scene runtime、浏览器 store 和应用订阅门禁。provider 69 项覆盖东财 pacing、OpenFIGI datasets、CoinGlass 和 Massive gate、Infoway HTTP、同花顺 API client。另做了上文的离线探测，未执行全量测试。本次 D6 修复另跑了 runtime、select、hub-scene、read-scene 四个测试文件，71 项通过（与初审有重叠）。核心源码和测试类型检查、构建通过，构建未找到 DSH 安装，跳过主题令牌检查。真实页面冷开、热开、断网、恢复、实际 source、数据时间和截图仍待补齐。

## 逐包清单

表中按接口去重，各列有重叠，不能相加。“再发”是 429 后强读仍有新出站，剔除 Infoway 超时。“错码”只计直接返回 upstream-error。“异常”统计无关响应仍被场景接收的接口。“强刷已修复”统计经单源强刷回归复测的接口，不计入未通过。“超限风险”只看声明上限大于 2 MiB。“突发”是 26 次挂起读发起约 30ms 后的端口计数，便于定位共享调度。除 OpenFIGI 使用不同查询外，其他包使用相同测试参数、相同模拟凭据、26 个工作区。扇出、单飞、配置档位都会影响计数，不能单凭该值断定违规。破折号表示该列无 HTTP 样本。

| provider | 接口 | 直绑 | 无直绑 | 再发 | 错码 | 异常 | 强刷已修复 | 超限风险 | 前端 | 突发样本 local / 次数 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|
| [alternative-me](dsh-invest-provider-alternative-me/src/index.ts) | 1 | 0 | 1 | 1 | 0 | 0 | 0 | 0 | 0 | fear-greed / 26 |
| [baostock](dsh-invest-provider-baostock/src/index.ts) | 26 | 7 | 19 | — | — | 0 | 0 | 26 | 0 | — |
| [binance](dsh-invest-provider-binance/src/index.ts) | 6 | 3 | 3 | 6 | 0 | 1 | 1 | 0 | 0 | top-tickers / 26 |
| [bis](dsh-invest-provider-bis/src/index.ts) | 4 | 0 | 4 | 4 | 0 | 0 | 0 | 0 | 0 | policy-rate / 26 |
| [blockchain-com](dsh-invest-provider-blockchain-com/src/index.ts) | 2 | 0 | 2 | 2 | 0 | 0 | 0 | 0 | 0 | chart / 26 |
| [cboe](dsh-invest-provider-cboe/src/index.ts) | 1 | 1 | 0 | 1 | 0 | 0 | 0 | 0 | 0 | vix / 78 |
| [cffex](dsh-invest-provider-cffex/src/index.ts) | 3 | 1 | 2 | 3 | 0 | 0 | 0 | 0 | 0 | futures-daily / 26 |
| [cftc](dsh-invest-provider-cftc/src/index.ts) | 1 | 0 | 1 | 1 | 0 | 0 | 0 | 0 | 0 | cot / 26 |
| [chinabond](dsh-invest-provider-chinabond/src/index.ts) | 1 | 1 | 0 | 1 | 0 | 0 | 1 | 0 | 0 | yield-curve / 26 |
| [chinamoney](dsh-invest-provider-chinamoney/src/index.ts) | 3 | 1 | 2 | 3 | 0 | 0 | 1 | 0 | 0 | ccpr / 26 |
| [cnindex](dsh-invest-provider-cnindex/src/index.ts) | 3 | 3 | 0 | 3 | 0 | 1 | 0 | 0 | 0 | csi-constituents / 26 |
| [cninfo](dsh-invest-provider-cninfo/src/index.ts) | 1 | 0 | 1 | 1 | 0 | 0 | 0 | 0 | 0 | announcement-search / 26 |
| [coindesk](dsh-invest-provider-coindesk/src/index.ts) | 1 | 1 | 0 | 1 | 0 | 0 | 1 | 0 | 0 | headlines / 26 |
| [coingecko](dsh-invest-provider-coingecko/src/index.ts) | 2 | 2 | 0 | 2 | 0 | 0 | 2 | 0 | 0 | top-coins / 26 |
| [coinglass](dsh-invest-provider-coinglass/src/index.ts) | 19 | 8 | 11 | 0 | 0 | 0 | 7 | 0 | 0 | etf-flows / 26 |
| [czce](dsh-invest-provider-czce/src/index.ts) | 3 | 1 | 2 | 3 | 0 | 0 | 0 | 0 | 0 | futures-daily / 26 |
| [defillama](dsh-invest-provider-defillama/src/index.ts) | 3 | 0 | 3 | 3 | 0 | 0 | 0 | 0 | 0 | chains / 26 |
| [dexscreener](dsh-invest-provider-dexscreener/src/index.ts) | 1 | 0 | 1 | 1 | 0 | 0 | 0 | 0 | 0 | pairs / 26 |
| [eastmoney](dsh-invest-provider-eastmoney/src/index.ts) | 54 | 44 | 10 | 0 | 3 | 14 | 12 | 0 | 5 | hot-stocks / 3 |
| [ecb](dsh-invest-provider-ecb/src/index.ts) | 3 | 0 | 3 | 3 | 0 | 0 | 0 | 0 | 0 | yield-curve / 26 |
| [federal-reserve](dsh-invest-provider-federal-reserve/src/index.ts) | 2 | 1 | 1 | 2 | 0 | 0 | 0 | 0 | 0 | h15 / 26 |
| [finnhub](dsh-invest-provider-finnhub/src/index.ts) | 107 | 2 | 105 | 107 | 0 | 1 | 1 | 0 | 0 | market-status / 26 |
| [fmp](dsh-invest-provider-fmp/src/index.ts) | 3 | 2 | 1 | 3 | 0 | 0 | 0 | 0 | 0 | etf-holdings / 26 |
| [forex-factory](dsh-invest-provider-forex-factory/src/index.ts) | 1 | 1 | 0 | 1 | 0 | 0 | 0 | 0 | 1 | calendar / 1 |
| [fortytwo](dsh-invest-provider-fortytwo/src/index.ts) | 1 | 1 | 0 | 1 | 0 | 0 | 1 | 0 | 0 | predictions / 26 |
| [gfex](dsh-invest-provider-gfex/src/index.ts) | 2 | 1 | 1 | 2 | 0 | 0 | 1 | 0 | 0 | option-daily / 26 |
| [hkex](dsh-invest-provider-hkex/src/index.ts) | 2 | 0 | 2 | 2 | 0 | 0 | 0 | 0 | 0 | northbound / 26 |
| [ine](dsh-invest-provider-ine/src/index.ts) | 3 | 1 | 2 | 3 | 0 | 0 | 0 | 0 | 0 | futures-daily / 26 |
| [infoway](dsh-invest-provider-infoway/src/index.ts) | 1 | 1 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | metals / 26 |
| [kalshi](dsh-invest-provider-kalshi/src/index.ts) | 1 | 1 | 0 | 1 | 0 | 0 | 1 | 0 | 0 | predictions / 26 |
| [lixinger](dsh-invest-provider-lixinger/src/index.ts) | 15 | 9 | 6 | 15 | 0 | 0 | 2 | 0 | 0 | tracking-fund / 26 |
| [massive](dsh-invest-provider-massive/src/index.ts) | 58 | 0 | 58 | 0 | 0 | 0 | 0 | 0 | 0 | market-status / 5 |
| [natural-earth](dsh-invest-provider-natural-earth/src/index.ts) | 1 | 1 | 0 | — | — | 0 | 1 | 0 | 0 | — |
| [nbs](dsh-invest-provider-nbs/src/index.ts) | 3 | 0 | 3 | 3 | 0 | 0 | 0 | 0 | 0 | pmi / 26 |
| [openfigi](dsh-invest-provider-openfigi/src/index.ts) | 1 | 0 | 1 | 1 | 0 | 0 | 0 | 0 | 0 | map / 26 |
| [pbc](dsh-invest-provider-pbc/src/index.ts) | 2 | 0 | 2 | 2 | 0 | 0 | 0 | 0 | 0 | social-financing / 26 |
| [polymarket](dsh-invest-provider-polymarket/src/index.ts) | 1 | 1 | 0 | 1 | 0 | 0 | 1 | 0 | 0 | predictions / 26 |
| [sec](dsh-invest-provider-sec/src/index.ts) | 1 | 0 | 1 | 1 | 1 | 0 | 0 | 0 | 0 | xbrl / 1 |
| [sge](dsh-invest-provider-sge/src/index.ts) | 1 | 0 | 1 | 1 | 0 | 0 | 0 | 0 | 0 | spot / 26 |
| [shfe](dsh-invest-provider-shfe/src/index.ts) | 3 | 1 | 2 | 3 | 0 | 0 | 1 | 0 | 0 | futures-daily / 26 |
| [sina](dsh-invest-provider-sina/src/index.ts) | 26 | 25 | 1 | 26 | 11 | 0 | 1 | 0 | 2 | global / 26 |
| [sse](dsh-invest-provider-sse/src/index.ts) | 4 | 3 | 1 | 4 | 0 | 0 | 1 | 0 | 0 | etf-shares / 26 |
| [sws](dsh-invest-provider-sws/src/index.ts) | 1 | 0 | 1 | 1 | 0 | 0 | 0 | 0 | 0 | industry-history / 26 |
| [szse](dsh-invest-provider-szse/src/index.ts) | 3 | 2 | 1 | 3 | 0 | 0 | 1 | 0 | 0 | etf-shares / 26 |
| [tdx](dsh-invest-provider-tdx/src/index.ts) | 1 | 0 | 1 | 1 | 0 | 0 | 0 | 1 | 0 | daily-package / 26 |
| [tencent-finance](dsh-invest-provider-tencent-finance/src/index.ts) | 14 | 11 | 3 | 14 | 2 | 0 | 1 | 0 | 0 | index-quotes / 26 |
| [theblock](dsh-invest-provider-theblock/src/index.ts) | 1 | 1 | 0 | 1 | 0 | 0 | 1 | 0 | 0 | headlines / 26 |
| [ths](dsh-invest-provider-ths/src/index.ts) | 117 | 106 | 11 | 5 | 3 | 0 | 88 | 109 | 5 | hot-list / 26、api-tickers / 26 |
| [tushare](dsh-invest-provider-tushare/src/index.ts) | 23 | 12 | 11 | 23 | 0 | 0 | 0 | 0 | 0 | trade-calendar / 1 |
| [worldbank](dsh-invest-provider-worldbank/src/index.ts) | 7 | 5 | 2 | 7 | 0 | 0 | 5 | 0 | 0 | indicators / 26 |
| [yahoo](dsh-invest-provider-yahoo/src/index.ts) | 17 | 10 | 7 | 17 | 0 | 0 | 1 | 0 | 0 | finance-news / 26 |
| **合计，含可选 RSS** | **561** | **271** | **290** | **290** | **20** | **17** | **133** | **136** | **13** | 50 组 |

### 无 dataset 注册的 35 个包

D1–D9 对本次 dataset 审查不适用，未评价其 venue、图表、交易或其他功能。

`alpaca`、`ccxt`、`chief`、`emquant`、`emt`、`etrade`、`fubon`、`futu`、`ibkr`、`jpx`、`kabu`、`kis`、`klineshare`、`krx`、`longbridge`、`moomoo`、`nse`、`polygon`、`robinhood`、`saxo`、`shioaji`、`tickdb`、`tiger`、`tiingo`、`tradestation`、`tradier`、`trading212`、`twelvedata`、`twse`、`usmart`、`vbkr`、`viben`、`webull`、`xtp`、`xtquant`。
