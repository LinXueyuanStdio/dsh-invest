# 全球行情供数记录

下表均为全球页 v1 轮询场景。卡片保留带缓存或过期标记的上一次快照，缺项显示空值。上游独立额度未公布时沿用各包出站限制及宿主按主机的并发与退避，不单独重试。

| 责任包与数据 | 场景与参数 | 消费位置和刷新 |
| --- | --- | --- |
| Yahoo，沿用 spark 报价与历史的共享出站 | market:world-extra、market:world-fx、market:world-contracts，均无参数 | 指数、热力图、外汇、人民币、股指期货、商品，每组一次批量请求，60 秒 |
| 新浪，复用现有批量报价 | market:world-fx 首选 sina:world-fx，market:world-extra 备选 sina:world-extra，market:world-contracts 备选 sina:futures | 外汇与人民币共用一组报价，补充指数和期货可分别回退 |
| 行情应用按标的拆分，复用 yahoo:world-extra、yahoo:world-contracts 和 sina:futures | market:regional-indices、market:russell-future、market:asia-futures，均无参数 | 7 个区域指数、罗素 2000 期货、7 个亚太股指期货与铁矿石。共享上述批量请求，普通场景轮换到覆盖较少的来源时保留独有报价 |
| Federal Reserve，fed:h15 默认期限，同份 CSV | market:us-curve、market:cross-asset:us10y，均无参数 | 曲线、全球国债、跨资产，小时刷新日值 |
| ECB，ecb:yield-curve 默认 AAA 10Y；ChinaMoney，chinamoney:ccpr | market:euro-yield、market:cny-fixing，无参数 | 全球国债和人民币，日值，分别 1 小时和 6 小时 |
| 中债、新浪、CoinGecko、Binance、日历应用 | market:yield-curves (curve=all)、market:futures、market:crypto-global、market:crypto-top (sort=volume,limit=50)、calendar:macro (limit=200) | 沿用原卡消费参数与频率，复用宿主缓存和订阅 |
| 行情应用，已注册的股票市场交易时段 | market:world-hours，无参数 | 时钟，本地元数据，无网络额度，客户端按分钟推进 |

## 验证范围

- D1–D2 沿用现有 provider 和出站策略。没有引入新凭据或新的服务商，未独立确认上游额度和再分发许可。
- D3–D5 新浪、Yahoo、Fed 的解析和绑定有定向测试，行情端覆盖交易时段、场景校验和注销。实机通过宿主订阅获取快照，未另测 SQLite 冷启动。
- D6–D7 全球页联调用例检查补充场景的 mux 帧、价格和实际来源。关闭所有共用卡片后停止对应订阅。已测布局开关、缓存状态和重试，并从 IndexedDB 读回上述三个补充场景和加密统计的来源。未单独验证清空内存后恢复或逐源禁用。
- D8–D9 浏览器用例覆盖八张卡片、窄屏溢出和三区布局。实测 Yahoo 返回 403 时新浪可补部分指数和期货。CoinGecko 统计超时不影响 Binance 成交额榜中的币价，界面按来源区分 USD 和 USDT。缺报不以零值填充。

## 详情与联调

- 全球页的人民币和其他外汇共用一份 `market:world-fx`。详情按同一场景和标的读取最新价、前收、涨跌和区间，历史 K 线走 `yahoo.fx` 的 history。USD/CNH 在本次实测的日线窗口只返回一条数据，近一个月小时线返回 551 条。已保存的图表周期优先。
- 工作区已有代理时，隔离测试通过 `HTTP_PROXY` 显式传入相同配置。实测非过期帧分别来自 `sina:futures`、`yahoo:world-extra`、`yahoo:world-contracts` 与 `coingecko:global-stats`。网络设置由部署方管理，应用不自行更改。

## 全球分析与日历

| 场景（均为 v1） | host 数据与节奏 | 使用范围 |
| --- | --- | --- |
| `market:world-returns` | Yahoo spark 按交易地收盘日分两批，腾讯 `tencent:etf-history` 取沪深 300 和恒生科技 360 日，宿主每 5 分钟合并，底层腾讯日线缓存一小时 | 资产、风险、股指排行共用。日排行沿用指数报价板，其他周期以各自最新交易日计算价格涨跌，7 日与 30 日向前取最近交易日，年初至今以去年末收盘为基准。超过 10 天的基准缺口不填充 |
| `market:policy-rates` | BIS 官方 WS_CBPOL 批量档，只读日频，小时缓存 | 变动日为新利率首次出现的观测日，非会议日。美国按目标区间中点，地区利率口径以 BIS 为准 |
| `market:us-overnight`、`market:shibor` | `fed:sofr` 的 sofr / effr 各两期，`chinamoney:shibor` 全期限 | 复用美债曲线与中债国债 10 年点，优先同日，中减美。两端日期不同时显示各自日期 |
| `market:us-quotes` | 复用美股页批量报价和分组 | 7 只科技股和 5 只中概股共用一次订阅 |
| `market:csi-valuation`、`market:index-valuation` | 沪深 300、上证使用 `cnindex:index-valuation` 的 `percentiles: true`，中证日报和分位同取滚动 PE。日报缺失时保留指标文件的 PE2 / PE1 | 中证历史滚动 PE 与各指数交易日表相交，取最近十年中小于等于当日 PE 的比例。缺交易日或当日值不符则不算分位。港美沿用理杏仁 |
| `instrument:constituent-quotes`、`market:cross-border` | 腾讯五只沪市 ETF 报价，东财或理杏仁最近三次披露的净值，上交所同日份额，披露数据缓存 15 分钟 | 溢价按价格相对最新已披露净值估算，附净值日期，不等于盘中 IOPV。申赎估算为相邻披露日份额变化乘期末净值，折算日或缺日不算。权重只取五只共同披露日，以份额乘净值计规模 |
| `market:gold-positions` | `cftc:cot` 的 GOLD、legacy，取 088691 的非商业多空及周变动 | 单位为合约手数。ETF 与黄金持仓分别展示，不相加 |
| `calendar:macro` | 沿用日历应用场景，limit 200 | 按北京时间当天筛选。未给时间的事件列在定时事件之后，重要度至少 4 可筛选。没有预期或实际值的事件不填零 |

- D1–D5 使用现有 provider 和出站端口。BIS 单序列接口实测 503，批量档可用，设有解压上限和校验。沿用提供方凭据与限额，未独立审查商业授权、完整历史存储或各服务商配额。
- D6–D7 客户端只订阅 scene。独立卡片在视口之外暂停订阅，跨卡共享状态由最后一个消费者的开关控制。测试覆盖缺历史、限流、净值与份额日期、开关和交互。隔离工作台检查 11 个场景的非过期帧并读回 IndexedDB。
- D8–D9 用 `DSH_E2E_MARKET_LIVE=1`、`DSH_E2E_PATH=e2e/packages/market/18-global-insights.spec.ts` 跑真实工作台用例。需要可用网络及港美估值权限。实测日、7 日、30 日、年初至今均为 26 项。Yahoo 的 TASI 日线只有单点时，排行与详情日 K 复用同一套小时线聚合逻辑，按利雅得交易日取首开、最高、最低、末价，历史末价可能不含收盘竞价。移动端宽 390px。未逐一检查全部提供方禁用或无凭据组合。

## 全球研究卡片

以下场景均为 v1。卡片沿用行情设置中的排序、隐藏与选源。共享数据按可见卡片的场景合集订阅，滚出视野暂停轮询并保留最后一帧，关闭全部消费卡片后停止读取缓存。

| 卡片 | 场景与来源 | 口径和交互 |
| --- | --- | --- |
| 全球行业 | `market:world-sectors` 绑定 `yahoo:world-sectors`，一分钟缓存 | 11 只美股上市全球行业 ETF 作代理，按日涨跌幅排序。悬停看价格，点击打开 ETF |
| 市场宽度 | `market:breadth`、`market:hk-quotes`、`market:us-quotes` | A 股按市场宽度统计，港美按报价板非指数分组中有涨跌幅的标的计数。点击切换分类 |
| 主要经济体 | `market:world-macro` 绑定 `worldbank:snapshot`，按 indicator 切换，6 小时缓存 | 8 个经济体的最新 GDP 增速、通胀或失业率。按各自观测年份标注，前次差值为百分点 |
| 相关性矩阵 | `market:world-returns` | 先对齐六项资产共同交易日，再取 30 或 90 期简单收益的 Pearson 相关系数。样本不足或零方差时留空 |
| 商品比价 | 同一份 `market:world-returns` | 每对按共同收盘日计算，美元期货报价。金银用盎司，WTI 用桶，铜用磅，铜金比放大一千倍。比较 1、5、20 个共同交易日 |
| 持仓与库存 | `market:gold-positions`、`market:metal-positions` 绑定 `cftc:cot`，`market:metal-stock` 绑定 `shfe:weekly-stock` | CFTC legacy 报告按 GOLD、SILVER、COPPER 切换，限定 COMEX 合约代码。上期所周报取铜铝锌库存与金银仓单，分别标记时间、单位和周变动 |
| 休市 | 沿用 `market:world-hours` | 仅列五地交易时钟已登记的工作日休市，按当地日期合并，可切换城市和查看过去休市 |
| 财报 | `market:company-earnings` 绑定 `finnhub:earnings-calendar`，沿用 Finnhub 凭据 | 按美东日期传 from、to，两段各 21 个自然日。跟踪重点美股上市公司及 ADR 的预期日期与预估值，支持进入标的详情 |

D1–D9 验证沿用上文边界。用本地工作台检查非过期场景来源、IndexedDB 回读、筛选、展开、详情和窄屏布局。上期所库存使用交易所自行发布的周报表格，未引入新服务商。未单独复核数据再分发许可、商业额度、SQLite 冷启动或所有来源逐一禁用。历史休市日期和未来覆盖期取决于 provider 的交易日历。
