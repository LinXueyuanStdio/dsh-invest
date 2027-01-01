<p align="center">
  <img src="https://raw.githubusercontent.com/LinXueyuanStdio/dsh-invest/main/packages/dsh-invest-market/icon.svg" width="80" height="80" alt="">
</p>

<h1 align="center">dsh-invest-market</h1>

<p align="center">
  <a href="https://www.npmjs.com/package/dsh-invest-market"><img alt="npm" src="https://img.shields.io/npm/v/dsh-invest-market?label=npm&amp;color=4d6bfe"></a>
  <a href="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml/badge.svg"></a>
  <a href="https://github.com/LinXueyuanStdio/dsh-invest/blob/main/packages/dsh-invest-market/LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-2f6f4f.svg"></a>
</p>

把**行情页**挂进核心 `dsh-invest` 的导航组（一级页面）：页头 + 粘滞分类条 + 十二个分类
页（全球 / A 股 / 港股 / 美股 / 加密货币 / 预测 / 基金 / 期货 / 期权 / 黄金 / 可转债 / 全部分类），
左右滑动或点分类切换。首次打开时，按投资画像中的顺序选中第一个匹配的市场。
还没有画像时沿用首次引导的勾选顺序，没有匹配项时展示全球。

全球页含 26 个指数、11 个股指期货及港美涨跌榜。
在页底「自定义布局」可以分别排序和开关 39 张卡片。港股和美股的涨幅榜、跌幅榜各占一张。
黄金非商业净持仓、跨境 ETF 资金动向、美元隔夜利率、SHIBOR、中美 10 年利差、主流币报价、
加密市场概览、CFTC 商品持仓和上期所库存也可单独调整。已有布局会在原位置展开组合卡，并沿用其显隐设置。
市场时钟按已注册交易所的常规交易时段和节假日估算，不含临时停市或特殊半日市。
国债变化按基点显示，欧元区采用 AAA 国债即期收益率。日历由日历插件提供，按北京时间筛选。
快照可能延迟，缺报标的显示空位，只有具备详情映射的标的可点击。
点击城市可展开当地交易时段。汇率和商品报价支持悬停查看开高低及前收，点击进入标的详情。
汇率详情的报价与列表共用 `market:world-fx`，图表使用 `yahoo.fx`，首次优先显示小时线。
点击美债曲线下方的期限可查看当日收益率和变动。点击币价打开对应交易对，点击市场统计切到加密货币分类。
部分补充指数、罗素 2000 期货和加密统计依赖工作区网络能够访问 Yahoo Finance 和 CoinGecko。

**详情页**：A 股指数用腾讯指数 venue（`tencent.index`，K 线稳定）；
恒生/国企/恒生科技/道指/纳指/标普走腾讯的 `tencent.index.world`（仅日 / 周 / 月），
日经/富时/DAX/CAC 走东财的
`eastmoney.index.world`；港美股个股走东财的 `eastmoney.hk.stock` /
`eastmoney.us.stock`，期货与贵金属走 `sina.futures`，可转债走东财股票 venue，
点开也都是图；ETF 用腾讯 venue + `market:etf` 模板（行情页自己的 ETF hero
与持仓 tab；核心 tab 只留 news/profile）。指数页与个股页共用
同一套 StandardLayout（header / 价格 / facts / 图表 / tabs），指数 facts 由
`tencent:index-quotes` 补上今开/最高/最低/昨收/成交额。

页头正中是**标的搜索**（与首页头部同一份 symbol search：宽屏弹窗、窄屏整页），
选中一个标的即打开详情。每个分类页底部有**「自定义布局」**：按分类列出模块（A 股按
当前分段），可以开关、上下排序、恢复默认；隐藏的模块连数据订阅都不发。设置存在浏览器
本地（`dsh-invest-market:modules:v1`），刷新后仍生效。

A 股页内分「大盘 / 板块 / 个股」三段（指数含分时、涨跌家数、两市成交额、涨跌分布、大小盘、涨跌停、
昨日涨停表现、资金、涨停、龙虎榜、排行、板块热力与热点）；港股/美股是分组报价板 + 涨跌榜（指数与个股点开都有 K 线），期货/黄金是分组报价板（同样有 K 线）；ETF 有份额看板和行情榜
（读数带 + 成交额/涨幅/跌幅切换，宽栏并排），可转债画三张榜，加密货币是总览 +
四张榜单 + 一组「加密衍生品」卡（CoinGlass，需 Key），点一行打开 Binance 详情（有 K 线）。配了理杏仁
Token 时，A 股、港股和美股页可查看指数估值（PE/PB/股息率 + 十年分位），ETF 页多
一段「ETF 概况」（类型 / 成立日 / 最新净值）。港股和美股各有独立的涨幅榜、跌幅榜及两张指数估值卡。
调整任一页的布局不会改变其他页。每个市场的涨跌榜共用行情，两张都隐藏才停止该页的订阅。

「预测」概览每分钟刷新各平台首批市场。Polymarket 按 24 小时成交额、42.space 按累计成交量、
Kalshi 按非组合合约的上游顺序取数。平台页滚动时提前加载下一批，按市场 ID 去重。
搜索、排序和统计针对已加载的市场。滚动追加时保留已读顺序，重新选择排序可对已加载的市场重排。
续页按加载时的快照展示，读取失败可在列表末尾重试。
Polymarket 和 Kalshi 展示隐含概率，42.space 展示 USDT 价格。点「全部市场」进入平台页，可搜索问题和选项、
按时间或概率筛选，再点结果进入标的详情。逐层返回会保留筛选和排序。

Polymarket 的市场脉搏与概率异动跟随所选类别。每个未截止市场只取首个结果，
按 24 小时概率变化的绝对值排序，变化以百分点计，缺失时不计入升降统计。
主动成交单独统计全平台最近最多 500 笔成交，列出实际时间段与买卖金额。
不同结果都能被主动买入，买入金额占比无法说明资金净流入或某个结果的看涨程度。
平台页按主类别展示样本成交额最高的五类，点类别可筛选市场。
在「自定义布局」中可调整平台顺序，隐藏平台会停止订阅。

装上它，投资 tab 的导航组里多一项「行情」；卸掉它，这一项消失，其它页面不受影响。

## A 股大盘趋势

大盘默认从市场全貌进入板块和个股，再看涨停表现、资金和外围环境。沪深涨跌家数和两市成交额可以分别排序和隐藏。两张卡沿用原「市场脉搏」的位置和显隐设置。要采用以下顺序，可在「自定义布局」中恢复默认。

1. A 股指数 → 沪深涨跌家数 → 两市成交额 → 涨跌分布 → 大小盘对比
2. 板块领涨 → 市场热力图 → 停板异动 → 个股异动
3. 涨跌停 → 昨日涨停表现 → 市场情绪
4. 资金流向 → 主力资金 → 两融 → 限售解禁
5. 市场估值 → 全球市场联动 → 货币风向 → 债市风向

在「行情 → A 股 → 大盘」切换每张卡的指标。按住或移动指针查看日期和数值，键盘可用方向键、Home 和 End。卡片右上角显示本次场景实际供数方，底部「自定义布局」可调整位置或隐藏。涨跌配色跟随宿主。默认显示历史数据，缓存和过期帧有提示。

选择「当日」后通过 `market:signal-minutes` 订阅新浪最近交易时段的分钟数据，切回历史即退订分时，滚出预加载范围后暂停刷新。图表读数包含北京时间和实际日期，休市期间保留最近时段，跨午夜的报价按时间先后显示。ETF 份额与净值、港交所北向成交、银行间定盘利率及指数估值仍按原发布频率展示。

| 卡片 | 数据与口径 | scene 和供数方 |
|---|---|---|
| 资金流向 | 非货币 ETF 份额变化乘净值的日估计，与上证指数按日期对齐。冷启动时逐步回填，覆盖数量可变。北向及两市只展示成交额，买卖总额无法推算净买入。两市分时按上证指数和深证综指各自累计的成交额在共同分钟相加 | `market:etf-flow` 沿用基金页，`market:northbound-turnover` 取港交所每日统计，`market:turnover` 与两市成交额卡共用 |
| 市场情绪 | 上证指数、上证 50、创成长。近 14 个交易日上涨点数除以涨跌点数绝对值之和，乘 100。全平取 50，指数线独立缩放。分时用每分钟点位和此前 14 个交易日的日收盘价估算 | `market:index-closes` 同花顺、腾讯、东财 |
| 全球市场联动 | 富时 A50、道指期货分时与日收盘价，按各自市场交易日 | `market:futures-closes` 新浪 |
| 货币风向 | 银行间 FR001 与 FR007 定盘利率、沪市 GC001 国债逆回购分时与日线。美元兑人民币分时取在岸即期报价，历史取参考汇率 | `market:repo-fixing` 中国货币网，`market:usd-cny-reference` 欧洲央行，`market:reverse-repo-closes` 新浪 |
| 市场估值 | 保留宽基概览，可切到上证指数和深证成指。选中 TuShare 时可看近五年 PE-TTM、PB，色带按可用样本的 20% 和 80% 分位划分。只有当前值时显示对应来源的估值口径 | `market:index-valuation` 理杏仁、TuShare、中证 |
| 债市风向 | 10 年和 2 年国债期货主连。分时和 20 日图从首个共同分钟或交易日起计算与上证指数的涨跌幅，长窗口显示期货价格。主连换月可能跳空 | `market:futures-closes` 新浪，`market:index-closes` 沿用指数场景 |

板块热力当日视图优先使用东方财富，备选的新浪板块按成交额分配面积。多日和地区查询跳过新浪。板块领涨按涨跌幅排序，条形长度按本组显示的最大绝对涨跌幅缩放。板块领涨、热力、热点和热门板块统一打开板块标的详情。东方财富的 BK 代码使用东财行情和成分股。新浪行业和概念保留原始代码，显示板块均价、涨跌幅、成交额、领涨股和可搜索的成分股。从领涨股或成分股进入个股详情后，可返回原板块。

## A 股盘中异动

在「行情 → A 股 → 大盘」可分别调整三张卡片的位置和显隐。

- **停板异动**把同花顺涨停揭秘的题材和东财涨停四池的行业、封板时间标在同一交易日的上证指数分时上。周末、休市日和开盘集合竞价结束前，东财涨停四池默认取上一交易日。分时和异动日期不一致时不叠加。每 40 个交易分钟选一个题材，点击可查看对应个股。开板股标的是首次封板时间。回封只展示最后一次。图上不推断开板时间或板块涨跌原因。
  - 指数点位、涨跌点数、涨跌幅和报价时间跟随上证分时。鼠标悬停预览，点击或横拖固定，方向键逐分钟查看，Home / End 跳到首尾。点「最新」或按 Esc 回到最新报价。点「上证指数」可打开指数详情。
  - 固定分钟后，上方显示截至该分钟最近一条异动。点击题材则直接定位该事件及对应的指数分钟。异动行显示实际事件时间，个股价格和涨跌幅仍是榜单快照。下方按来源展示昨收、该分钟开盘、最高、最低点和均价。缓存仅有点位时省略缺失字段。
- **个股异动**按封板时间倒序展示，点「更多」展开本次取得的记录。「临近涨跌停」从涨跌幅榜各取前 50 只，按腾讯批量报价的实际限价筛选距离不超过 2% 且当前未封板的股票，按距离排序。「资金」按净额绝对值排列，东财为主力口径，新浪为全单口径。榜单时间是快照时间。「解读」需要同花顺官方 API Key。
- **板块领涨**可切换概念和行业，展示涨幅靠前的六个板块及来源提供的领涨股。点「更多」进入板块页。

## 竞价机会和基金研究

配置同花顺官方 API Key 后，进入「A 股 → 短线复盘 → 竞价机会」。默认显示最近可用交易日，可前后切日、
按板块筛选、排除 ST 并翻页。点击股票可查看详情。时间为北京时间，同一股票可能出现多条机会。

在「基金 → 业绩与风险」输入场外基金代码或搜索名称。RSI 走势可选 30、90 或 180 天。
回撤对比可再加入最多 9 只基金，横条按周最大回撤原值的绝对大小显示。基金诊断按年限列出当前基金和同类分组评分，
展开可查看业绩能力、基本面、公司与经理评分。缺少的评分显示为横线。

## 阶段涨跌和成分股年报

在 A 股大盘指数卡下方、基金页 ETF 成交额榜上方展开「阶段涨跌」，可对照最近 5、20 或 60 个交易日的走势。
指数按收盘点位计算，ETF 取成交额榜前十只的前复权收盘价。区间从起始收盘日算到结束收盘日，缺失交易日不补价。

指数成分股和境内 ETF 持仓列表提供年报入口。先按名称或代码搜索，再展开查看匹配的前十只 A 股。
利润表、资产负债表和现金流量表按需加载，各行保留各自的报告期与币种。当前由配置了 API Key 的同花顺数据源提供。

## ETF 份额与资金流向

行情插件通过核心 `investSchedule.define` 注册 `market:etf-flow`，可在「自动化任务」查看。
宿主启动时按工作区检查本地完成记录，缺数据时一次列出五年内需要的日期和基金，
通过 `investReads.dataset` 读取已安装的 provider，每项完成即落盘。任务结束后不再检查。
日常更新由统一调度器在北京时间交易日 10:00 触发，校准前一交易日。休市日取腾讯市场日历。
中断或上游失败保留进度，下次宿主启动、交易日更新或手动执行时补缺。
ETF 页只订阅 `market:etf-flow-panel` 推送，关闭页面不影响任务。计算所用的份额、净值、
季报、推算份额和指数价格缓存在 `$DSH_HOME/invest/cache/etf-flow.sqlite`，重启后续算。

净流入（亿元）按区间份额差（亿份）乘期末单位净值估算。起点按 510300 净值披露日回溯，
跨年取周年日或此前最近交易日。区间含拆分或折算时，用当日可比收益率和
前后净值还原折算比例，依次调整期初份额后再计算申赎。部分早期合并无事件文字，
仅在可比涨跌幅非零且绝对值低于 20%、单位净值超过可比净值 1.5 倍时推定反向折算。
上交所提供历史份额。深交所最新表不可用时，以同批腾讯行情中至少两只、且九成以上可比
沪市基金的总份额与交易所对齐来确定披露日。腾讯前一日净值经 510300 披露值核对后用于
当日补齐，历史单位净值由东财提供，理杏仁可补近期。

深市历史优先用 `szse:etf-share-history` 取深交所 ETF 基金规模日表。按自然月合并缺失日期，
每个披露日独立落盘。日表缺少的个券不填零、不插值。整日缺表时先查已校准的快照，再用 `eastmoney:fund-units` 季报存量匹配季末最后一个交易日。
其余日期用 `tencent:etf-history` 的成交手数除以换手率百分数再除以 10000，推算前一交易日
的亿份数。换手率低于 1% 时跳过。舍入可能放大短期波动。明细、CSV 和图上均标明推算样本。

沪深合并趋势覆盖当前非货币 ETF。近 1 / 3 月按交易日，近 1 / 3 / 5 年可选季度或每 5 个交易日，
并保留最新一期。默认每 5 个交易日，季度须手动选择。排除推算份额不改变采样周期。
深市分母为两端都有净值或已计入流量的基金数，分子为其中参与计算的基金数。样本随披露和回填
进度变化，缺测断线，累计仅加总有值区间。实线为资金流，虚线为以区间首个有效值为 100 的
指数或大类价格。大类价格按期初规模加权，跳过折算后净值变化超过 25% 的样本。

点击热力图联动大类和明细。图例可多选，悬停查看同日读数，单击固定，方向键逐期移动，
Esc 取消固定。表头切换排序，CSV 导出当前筛选的所有页。分类依据简称，份额变动幅度
达到 20% 标为异动。下方行情榜独立更新。

## 为什么是一级页面，不是第二个右侧栏 tab

核心的右侧栏 `invest` tab 里已经有一套导航组（首页/图表/自选/策略），子插件只需
`ctx.invest.nav.register` 加一项 —— 形状照宿主的 `sidebar.panellist`。给行情再开
一个固定 tab 会多出一层 tab 条，而且页面之间互相切走后没有常驻入口。所以它与
自选、资产同形。

行情页是「投资 tab 里的一个页面」，打开投资 tab 后点「行情」即可。要变成独立 tab
是另一个产品决定，不是这个包能偷偷加的。

## 数据从哪来

页面**不抓取任何上游**，只订阅 `ctx.invest.data.scene` 的场景推送（单源槽位也走
场景，选源、熔断、降级由核心记账）；每个场景由已安装的 provider 自荐，下表是它
当前的首选候选 dataset：

| 分区 | dataset | provider |
|---|---|---|
| 全球指数和热力图 | `market:world-indices`、`market:world-extra`、`market:hk-quotes` | 新浪、东财、Yahoo、腾讯 |
| 汇率及中间价 | `market:world-fx`、`market:cny-fixing` | 新浪、Yahoo、中国货币网 |
| 全球国债及美债曲线 | `market:yield-curves`、`market:us-curve`、`market:euro-yield` | 中债、Fed、ECB |
| 海外期货补充 | `market:world-contracts` | Yahoo、新浪 |
| 股指期货（八格） | `sina:futures` | `dsh-invest-provider-sina` |
| A 股指数（4 个）与交易状态 | `tencent:index-quotes` | `dsh-invest-provider-tencent-finance` |
| 涨跌家数 | `eastmoney:breadth` | `dsh-invest-provider-eastmoney` |
| 两市成交额 | `market:turnover` | 腾讯财经 / 东方财富 |
| 指数分时（画进指数卡） | `eastmoney:trends` | `dsh-invest-provider-eastmoney` |
| 个股排行 | `eastmoney:a-share-movers` | `dsh-invest-provider-eastmoney` |
| 板块热点 / 热门板块 | `eastmoney:hotspots` / `hot-sectors` | `dsh-invest-provider-eastmoney` |
| 主力资金 / 涨停池 | `eastmoney:capital-flow` / `limit-up` | `dsh-invest-provider-eastmoney` |
| 涨跌停情绪（涨停 / 跌停 / 炸板率 / 连板梯队 / 晋级率） | `eastmoney:limit-pools` | `dsh-invest-provider-eastmoney` |
| 全市场涨跌分布（13 档） | `eastmoney:distribution` | `dsh-invest-provider-eastmoney` |
| 大小盘对比（四个规模指数） | `tencent:size-style` / `eastmoney:size-style` | 腾讯 / 东财 |
| 昨日涨停表现（均值 / 中位数 / 晋级率） | `eastmoney:limit-pools`（昨日段） | `dsh-invest-provider-eastmoney` |
| 跨资产条（VIX / 美元指数 / 美债 10Y / WTI / 布伦特 / 黄金） | `cboe:vix` / `sina:cross-asset` / `fed:h15` | Cboe / 新浪 / 美联储 |
| A 股市场热力图 | `eastmoney:a-share-heat` | `dsh-invest-provider-eastmoney` |
| 新浪板块报价 | `instrument:board-quote` → `sina:board-quote` | `dsh-invest-provider-sina` |
| 板块成分股 | `instrument:board-members` → `eastmoney:board-members` 或 `sina:board-members` | 按板块代码选源 |
| 板块热力（行业 × 涨跌幅 × 主力净额） | `eastmoney:board-flow` | `dsh-invest-provider-eastmoney` |
| 两融（沪市官方，多源契约） | `market:a-share-margin` 场景：`sse:margin-trading` | `dsh-invest-provider-sse` |
| 龙虎榜（多源） | `market:a-share-lhb` 场景：`eastmoney:lhb` / `sse:dragon-tiger` / `tushare:top-list` | 东财 / 上交所 / TuShare |
| 港股（三指数 + 7 蓝筹 + 5 科技） | `sina:hk` | `dsh-invest-provider-sina` |
| 美股（三指数 + 7 龙头 + 5 中概） | `sina:us` | `dsh-invest-provider-sina` |
| 主力合约排行、增减仓、期权综合 | `market:derivatives-daily` 汇总同一收盘日的 `futures-daily` / `option-daily`，只计已成交、昨结算有效的合约 | 中金所、上期所、能源中心、郑商所、广期所。主力按持仓量选取，商品期权选沪锡、沪铜、原油、甲醇和碳酸锂 |
| 期货综合、国内行情、国外行情（按交易所或板块分组） | `market:futures` → `sina:futures`、`yahoo:futures`（部分外盘） | `dsh-invest-provider-sina`、`dsh-invest-provider-yahoo` |
| 黄金（伦敦/纽约/上海金银 + 黄金/白银 ETF） | `sina:metals` | `dsh-invest-provider-sina` |
| 可转债（成交额 / 涨幅 / 跌幅） | `sina:convertibles` | `dsh-invest-provider-sina` |
| 场内 ETF（成交额前 100 供明细，三榜各展示前 10） | `market:etf-ranking` | 东财 / 新浪 |
| ETF 资金流和趋势 | `market:etf-flow` | 行情插件组合沪深交易所、腾讯、东财及可选的理杏仁 dataset |
| ETF 份额及交易日历 | `market:etf-shares-sh` / `market:etf-shares-sz` / `market:trading-calendar` | 上交所 / 深交所 |
| 加密货币（市值 / 成交额 / 24h 涨跌） | `coingecko:top-coins` | `dsh-invest-provider-coingecko` |
| 加密市场总览（总市值 / 24h 成交额 / BTC 占比） | `coingecko:global-stats` | `dsh-invest-provider-coingecko` |
| 加密衍生品（清算榜 / 交易所排行 / BTC 永续 / 多空比 / ETF 流量 / 最大痛点 / 交易所余额 / 基差） | 8 个 `market:crypto-*` 场景 → `coinglass:*` | `dsh-invest-provider-coinglass`（需 API Key） |
| 指数成分股（详情页 tab） | `eastmoney:index-constituents` | `dsh-invest-provider-eastmoney` |
| 指数估值（A 股 / 港股 / 美股，需 Token） | `lixinger:index-fundamental` | `dsh-invest-provider-lixinger` |
| ETF 概况（类型 / 成立 / 最新净值，需 Token） | `lixinger:fund-profile` / `fund-net-value` | `dsh-invest-provider-lixinger` |
| 指数 K 线（A 股指数） | venue `tencent.index` | `dsh-invest-provider-tencent-finance` |
| 指数 K 线（港股 / 美股指数，仅日周月） | venue `tencent.index.world` | `dsh-invest-provider-tencent-finance` |
| 指数 K 线（日经 / 富时 / DAX / CAC） | venue `eastmoney.index.world` | `dsh-invest-provider-eastmoney` |
| 期货 / 贵金属 K 线（中金所、商品主连、外盘） | venue `sina.futures` | `dsh-invest-provider-sina` |
| 可转债 K 线 | venue `eastmoney.sh.stock` / `eastmoney.sz.stock` | `dsh-invest-provider-eastmoney` |
| 港美股个股 K 线 | venue `eastmoney.hk.stock` / `eastmoney.us.stock` | `dsh-invest-provider-eastmoney` |
| 港股 / 美股涨跌榜 | `eastmoney:hk-movers` / `us-movers` | `dsh-invest-provider-eastmoney` |

没装某个 provider 时，对应分区显示可重试的失败说明（不会永远转圈）；页面其余
分区照常。重开页面时分区先画上次的缓存帧（标「上次数据」），不先闪骨架。

两市成交额卡和资金流向历史图都订阅 `market:turnover` 的近 60 个交易日。柱状图默认显示
60 日，可切换到 5 日或 20 日。悬停预览，点击或触屏拖动固定日期，方向键逐日查看，
Home / End 跳到首尾，按 Esc 或点「最新」恢复跟随最新交易日。

读数按所选日与上一交易日比较，前 5 日均额不含所选日。历史不足时显示「—」，
上一交易日成交额为零时只显示增减金额。盘中最新一柱只累计到当前时刻，与全天相比会偏低。

## 版式

与首页共享页签与翻页器，不横向依赖首页插件。根节点是唯一
纵向滚动容器，滚动只写 `--market-scroll` / `--market-fade` / `data-scrolled`（见
`src/client/scroll.ts`），页头据此做视差与淡出；分类条粘在顶部；横向翻页由
`dsh-invest-ui-primitives` 的 `SwipePager` 接管指针/触控板手势。每个分类页自己订阅 dataset，壳只额外
订阅一条指数来回答「A 股现在是什么时段」。完整结构、懒挂载与覆盖矩阵见
`docs/market/13-market-layout.md`。

十二个分类的覆盖度**按现有 provider 如实标注**：全球、A 股、黄金（伦敦/纽约/上海金银）
与加密货币（市值前 12）是完整面板；港股、美股、预测、期货、ETF、可转债是部分覆盖 ——
页面画有代表性的那一批，覆盖度只落在分类徽标上。没有数据源时不画 0、不报错、
不转圈，只给缺口说明。

分区内部仍然**按自己的内容排版**，不共用一张「标题 + 灰盒子」：

| 分区 | 版式 | 为什么 |
|---|---|---|
| 全球指数 | 按亚太 / 欧非中东 / 美洲三组（名字 / 价格 / 涨跌药丸） | 同一交易时段自然落在一起；休市与「这一帧没有它」在行内小字标出 |
| A 股指数 | 四张指数卡：名字 + 涨跌 + 大号价格 + 分时面积图 | 分时与报价本来就是同一件事，不再单独占一个分区 |
| 沪深涨跌家数 | 涨跌家数分列两端，中间用红绿比例条展示占比 | 对比上涨和下跌的股票数量 |
| 两市成交额 | 5 / 20 / 60 日柱状图，逐日查看金额、日增减额、变化率和前 5 日均额 | 对比单日与近期的成交规模 |
| 涨跌分布 | 13 档柱形（红涨绿跌，柱高按本帧最大档归一），两端是下跌/上涨家数 | 三面数字只回答「涨的多还是跌的多」，分布才看得出是普跌还是二八分化 |
| 大小盘对比 | 四格规模指数（大盘/中盘/小盘/微盘）+ 小盘减大盘的差值 | 四个规模指数同刻比较，比一句「小盘更弱」可核对 |
| 涨跌停情绪 | 四个计数（涨停 / 跌停 / 炸板率 / 最高连板）+ 一条占比条 + 连板梯队柱 | 空间板行情与首板普涨是两种市场，只看涨停总数看不出来 |
| 昨日涨停表现 | 今日均涨 / 中位数 / 晋级率 + 涨跌平占比条 + 昨涨停计数 | 昨日涨停是打板情绪的 T+1 检验，和昨日涨停的「晋级/被埋」放在一起读 |
| 跨资产 | 六格：VIX / 美元指数 / 美债 10Y / WTI / 布伦特 / 黄金 | 风险偏好与商品/利率同屏；10Y 按收益率显示，变化用百分点 |
| A 股市场热力图 | 行业面积和加权涨跌幅计入全部成分股，行业内按可用空间展示成交额居前的个股，按入选个股成交额比例分配面积 | 点击行业标题或汇总格查看完整成分股排名，点击个股查看行情 |
| 板块热力 | 主力净额绝对值越大，格子越大。颜色表示涨跌幅或主力净占比 | 预览保留涨跌两侧。详情页可切换行业、概念、地域和周期 |
| 主力资金 | 净流入榜（名次 / 名称 / 金额药丸 / 净占比） | 载荷是个股级的榜，不把榜单合计冒充全市场 |
| 涨停池 | 总数一行 + 连板池（名字带连板徽标；代码 · 封板时间 · 原因） | 涨停的关键信息是连板与封板时间，不是名次 |
| 个股排行 | 四张名次榜（涨幅/跌幅/净流入/净流出），名次徽标标方向 | 同一结构里的四种榜单，靠方向色区分 |
| 场内 ETF | 资金流、份额与成交热力图、可筛选明细、多年趋势，另有读数带（前 10 合计成交额 / 涨跌分布 / 领涨领跌）+ 四列榜单；窄栏用分段控件切换，宽栏三列并排 | 三张同样的灰卡在 640px 面板里会叠成 2000px 的重复列表，涨跌与金额也各占一行、横向对不齐 |
| 板块热点 | 两列热度带（行背景宽度 = 幅度，开方压缩） | 一眼看出「哪个板块最热」，不必逐行比百分比 |
| 热门板块 | 行业板块榜（名次 / 涨幅 / 领涨股或净流入） | 「哪个行业在涨、谁带的头」；与概念热榜并列 |

分时失败只让指数卡少一条曲线（卡片上写「分时不可用」，标题行给重试），
指数报价照常显示 —— 两条 dataset 各自独立。

## 数据态

每个分类页的每条 dataset 各自独立，且都有**可断言的完整状态面**：

| 状态 | 界面 |
|---|---|
| loading | 骨架行 + 可读的「正在加载」（屏幕阅读器可见）；只在该分区从未有过任何数据时出现 |
| live | 正常数据；交易中的分区不挂状态条，页头写着「交易中」 |
| cached | 「上次数据」—— 重开页面时先画上次的帧，WS 的新帧到了就覆盖 |
| stale | 「旧数据」—— 断线/上游失败时保留画面，不把已有数据换成错误卡；分区标题旁给重试 |
| empty | 「暂无数据」+ 一句解释（休市时换成「休市期间没有新数据」） |
| closed | A 股非交易时段：休市 / 午间休市 / 未开盘；数据照常显示，**整页只说一次**（不是每个分区挂一条）。全球资产按各自报价日期单独判断（新浪时间戳可能是交易所当地时钟或北京时间，任一等于今天就不标休市） |
| unavailable | 某个标的这一帧不在载荷里（全球资产还会按当地日期判断「那个市场休市」） |
| error | 「加载失败」+ 可重试按钮；只在该分区还没有任何数据时出现 |

页头不再提供整页刷新；每个分区自己的重试只重订阅对应的那一条。

## 缓存（重开不闪加载）

每个分类页第一次挂载都会订阅自己的 dataset，但**第一次渲染不等网络**：

1. **浏览器 IndexedDB**（`dsh-invest:datasets`，核心的 dataset 缓存）在页面启动时读进内存，
   重开页面（含整页刷新）先画上一次的数据。
2. **宿主 SQLite**（`$DSH_HOME/invest/cache/datasets.sqlite`）在冷订阅时回放一份
   `stale` 数据，进程重启、换浏览器后仍有旧值可画。
3. 收到新帧后按 `dataset + 规范化参数 + via + 版本` 合并；版本不符的旧帧直接丢弃。
4. 缓存只存成功帧；上次是空态/失败时重开重新等第一帧，不再缓存终态标记。

缓存只回答「上次看到的那一帧是什么」，**不**替代订阅、不轮询、不参与上游调度：
读不到缓存只是分区晚一点出数；写不进去只是下一次再带上。上限与版本判据在核心的
`dataset-cache-persistence.ts` 与 `snapshot-store.ts`；provider 升版后旧数据按版本丢弃。

没有 IndexedDB 或宿主缓存时退回「等推送」，页面其余行为不变。

## 点击与详情

点任何一张卡/一行都会进**整页详情**，走核心的页面栈（D-18，与首页的卡片详情同一条路）：
详情留在投资面板里、带返回键、Esc 可退，对话区与侧栏都还在。旧宿主没有
`pages` 时退回窗口级浮层（`instrumentDetail.open`）—— 宁可整窗，也不要「点了没反应」。
左栏全局面板（`pinToSidebar`）也走浮层：页面栈只画在右侧栏 tab 里（核心 D-18 的席位
约定），导航页从 `InvestNavPageProps.seat` 知道自己在哪个席位。

- **指数卡** → `template: 'index'`，带名称与报价 hint；「成分股」tab 由本插件经
  `ctx.invest.instrumentDetail.slots` 挂进去，数据是 `eastmoney:index-constituents`
  的 dataset 推送。名单是自选列表同款的两行版式（名称 + 代码·市场、权重条、
  30 行以上带搜索、滚动加载）；当前可见块再叠 `tencent:quotes` 的现价/涨跌幅
  （一块一次请求、5s 轮询；需要 `dsh-invest-provider-tencent-finance`，缺席时价格列只有 `—`）。点一行**压进页面栈**，返回回到指数页；浮层里没有
  栈可压，退回原地换标的。
- **ETF 榜单的行** → `template: 'market:etf'`（腾讯 venue 画 K 线）：详情页用自己的
  基金报价带 —— 交易所 / 基金类型 / 最新净值与溢价折价 / 今日区间 / 今开·昨收·振幅·成交额；
  「持仓」是默认第一项，核心 tab 只留资讯与简况（场内基金没有腾讯盘口，`core:depth`
  只会是一张失败卡）。净值与折溢价要理杏仁 Token，没有时整块不画。
- **ETF 持仓** → A 股持仓用 `tencent:` 打开并叠同一份可见块行情，美股持仓用
  `fmp:` 打开（FMP 暂无批量报价，只画权重）；与成分股共用同一份名单。
- **个股榜的行** → `template: 'stock'`，`tencent:<ticker>`。
- **板块领涨、热力、热点和热门板块** → `market:board`，按代码使用 `eastmoney.board`（K 线和成分股）或 `sina.board`（板块报价和成分股）。
- **全球指数** → 腾讯有 K 线的六个走 `tencent.index.world:<CODE>`，日经/富时/DAX/CAC 走
  `eastmoney.index.world:<CODE>`；两者都是 `market:index` 模板（报价 + 图）。
- **港美股** → 指数是 `tencent.index.world`（`hkHSI` / `usINX` 等），个股与涨跌榜的行走
  `eastmoney.hk.stock:<5 位>` / `eastmoney.us.stock:<TICKER>`；都是 `market:index`。
- **期货 / 贵金属** → `template: 'market:index'`，venue `sina.futures:<id>`；周/月线由
  provider 从日线聚合。黄金页的两只场内基金仍走 `market:etf`（腾讯画图、东财给持仓）。
- **可转债** → `template: 'market:bond'`，venue `eastmoney.sh.stock` / `eastmoney.sz.stock`；
  不挂研报/股东/资金流 tab（那些面只对正股有意义）。
- **全球资产**（首页的 `sina-global:` 七资产）→ `template: 'market:quote'`
  （只有报价，没有 K 线；报价 tab 画关键数字 + 日内区间）。
- 沪深指数的核心 tab（资讯/简况/公告/盘口）在**这个插件提供成分股时**被 tab filter 藏掉：
  东财/巨潮的 `accepts` 会把 `sh000001` 当成个股 `000001`，不藏会画成平安银行。

## 交互

- 新闻标题有 URL 时是外链（`target="_blank"` + `rel="noreferrer noopener"`）。
- 没有下单：这是只读行情页（详情里的交易入口属于核心/执行器插件）；设置只到模块开关
  与顺序（每个分类页底部的「自定义布局」）。

## 样式与可达性

- 作用域 `.dsh-invest-market-*`；主题令牌都带 fallback；涨红跌绿与自选/K 线一致。
- 响应式走容器查询：区域网格 4 → 3 → 2 列，指数卡 4 → 2 → 1 列，排行 4 → 2 → 1 列；不用视口 media query。分类条在窄容器横滑（宽容器 ≥900px 才均分）。
- 涨跌色与卡片材质都从页根的一小组变量派生；页面之外（核心渲染的详情 tab）由同一组
  变量声明覆盖，换主题不需要逐个模块改。
- 触屏下按钮至少 40×40；所有按钮有 `aria-label`，状态与空态都有可断言文本。
- 时间/数字用 `Intl`，跟随宿主语言。

## 安装

```bash
pnpm add dsh-invest-market
```

然后把包内 `cordis.patch.yml` 插进 profile（`dsh.bundle.patch` 已声明）：

```yaml
- insert:
    - id: dsh-invest-market
      name: dsh-invest-market
```

同时需要至少装一个数据 provider（推荐 `sina` + `tencent-finance` + `eastmoney` +
`coingecko`；港股/美股/期货/黄金/可转债都来自 `sina`，ETF 来自 `eastmoney`，
加密货币来自 `coingecko`）。

## 许可

MIT。Lucide 图标随客户端产物分发，许可见 `THIRD-PARTY-NOTICES.md`。


## 详情 tab

行情页的指数/个股/ETF/板块/全球资产都能打开核心详情页。`market` 独占 tab UI，
provider 只提供 dataset：

- 指数：成分（`instrument:index-constituents` 场景：东财 / 中证 / 国证 / 新浪 / 理杏仁，由**核心**选源与回退）、估值；
- 个股：所属板块、资金流、研报、资金与股东（龙虎榜/两融/股东户数/分红/大宗）；基本面（估值 + `instrument:financials` 财务 / `instrument:dividend` 分红，理杏仁主源、TuShare 兜底）；
- ETF：持仓（天天基金 F10 / FMP，`market:etf` 模板默认第一项）、期权链（新浪近月）；
- 板块：成员；
- 全球资产：`market:quote` 模板 + 只读报价 tab。

每个 tab 共用 `src/client/detail-tabs/frame.tsx` 的四态外壳（loading / empty / error / unconfigured）。

**选源在后端**：同义源（如成分股的 5 家）由核心的场景运行时挑（打分、粘滞、熔断、
降级），客户端只订阅一个场景 id。这里以前有一个 `use-detail-sources.ts` 在浏览器里排
来源顺序 —— 那是错的位置，已删除。单源 tab 仍按 dataset 直连。
目录见本地文档 `docs/design/instrument-detail/tabs.md`。
