# e2e/packages/market —— 行情页

| 故事 | 用户轨迹 | 关键断言 | 截图 |
|---|---|---|---|
| US-17 | 打开投资 tab → 点导航「行情」 | 十二个分类 tab、无市场偏好时默认「全球」，没有独立资讯分类；跨资产条六格 + 26 个指数（三区域）+ 11 个股指期货，至少一条真实报价；已挂载页都离开 loading；`data-scrolled=false` | `market-global.png` |
| `20-preferred-market` | 首次引导依次选择 A 股、美股，返回后打开行情 | A 股标签选中且大盘可见，仍可手动切换到美股 | `preferred-a-share.png` |
| 全球报价与汇率详情 | `17-global-details.spec.ts` 悬停、点击 EUR/USD 和 USD/CNH，核对标的、报价并返回 | 默认用汇率夹具。设置 `DSH_E2E_GLOBAL_LIVE=1` 后使用真实工作台和行情，检查 26 个指数、11 个股指期货、加密统计、四个场景的实际来源和 IndexedDB 快照，以及汇率小时线。按需用 `HTTP_PROXY` 指定网络配置 | `fx-hover.png`、`fx-detail.png`、`cny-detail.png`、`crypto.png` |
| US-17（页头） | 看行情页页头，点搜索按钮；滚到全球页底部点「自定义布局」 | 头像打开账号弹窗，消息按钮打开消息页；中间搜索框轮播搜索提示与 A 股时段，点击打开核心 symbol search 弹窗；每个有模块的分类页底部只有一个「自定义布局」，打开本页设置 | `market-hero-search.png`、`market-search-dialog.png`、`market-layout-footer.png`、`market-layout-dialog.png` |
| US-17（A 股） | 点「A 股」→ 依次点「大盘/板块/个股」 | 共有六个分段，重点检查其中三段：大盘（指数/涨跌家数/两市成交额/涨跌分布 13 档/大小盘四格/涨跌停/昨日涨停/资金）、板块（板块热力/热点/热门板块）、个股（涨停池/龙虎榜/排行）。指数价有数字，涨跌分布、大小盘和昨日涨停分别核对内容或可重试状态 | `market-a-share.png`、`market-limit-review.png`、`market-capital.png`、`market-sectors.png`、`market-limit-up.png`、`market-movers.png` |
| US-17（手势） | 在翻页区拖拽 / 触控板横滑 / 键盘 Home | 三种手势都能切 tab；触控板一次手势只翻一页 | — |
| US-17（粘滞视差） | 520px 矮视口 → A 股「个股」段滚动 | 分类条贴根顶（≤1px）；`data-scrolled=true`；页头 `transform≠none` 且 `opacity<0.2` | `market-scrolled.png` |
| US-17h | 打开全球页：侧栏 → 全屏 → 1920 → 900 → 390 | 「全球指数」三区域铺满，侧栏每行三格且右边缘到报价板边缘；按卡片实测宽度判断何时三块区域并排成三栏、栏内横排；超宽仍是三栏；中宽回到上下叠；手机上仍是一行三格且价格不被省略号截断；每种宽度都无横向溢出 | `global-indices-sidebar.png`、`global-indices-wide.png`、`global-wide.png`、`global-ultra-wide.png`、`global-medium.png`、`global-phone.png` |
| US-17b | 点港股 / 美股 / 期货 / 黄金 | 每页自己的分组报价板（指数 + 蓝筹 / 科技龙头 / 国内商品 + 外盘 / 现货 + 期货）；至少一格有真实报价；页脚写明覆盖范围 | `market-hk.png`、`market-us.png`、`market-futures.png`、`market-gold.png` |
| US-17b | 期货 → 国内行情、国外行情 → 交易所、板块 | 核对新浪真实帧、分组展开与收起、中文深色下的触控区域与价格宽度 | `domestic-390.png`、`overseas-390.png`、`sectors-390.png` |
| US-17b | 期货 → 主力合约排行 → 点收盘价、返回、在合约名上按回车 | 使用固定日报，依次打开工业硅主连和沪铜主连详情 | `futures-rank.png` |
| US-17b | 点 ETF / 可转债 / 加密货币 | ETF 页是一张行情板（读数带 + 成交额/涨幅/跌幅切换，宽栏三列并排），可转债/币页仍是三张榜与总览条；都有真实行，页脚点名数据源与刷新节奏 | `market-etf.png`、`market-convertible.png`、`market-crypto.png` |
| US-17b | 点加密货币的一行 | 打开 Binance 标的详情（stock 模板），K 线 `data-status=ready`；返回后页面栈关掉 | `market-crypto-detail.png` |
| US-17b | 点 ETF 榜单的一行 | ETF 详情用 `market:etf` 模板：基金报价带、持仓 tab 默认选中、K 线 ready；返回后页面栈关掉 | `market-etf-detail.png` |
| US-17b | 点全球指数的恒生 / 日经 | 恒生有 K 线 + 报价 tab（新浪快照、腾讯 K 线）；日经 quote-only、明确写没有可用 K 线 | `market-global-index-detail.png`、`market-global-index-quote-only.png` |
| US-17b | 点 A 股指数卡 | 详情页 K 线 ready、facts 行（今开/最高/最低/昨收/成交额）可见 | `market-index-detail.png` |
| US-17b | 在分类页底部点「自定义布局」，关掉「全球指数」 | 分区消失；刷新后仍生效；恢复默认后回来 | `market-settings.png` |
| 预测 | 行情 → 预测 → 全部市场 → 势均力敌 → 点击结果 | 真实主动成交来源与持久化或受限重试，固定样本验证异动排序、页面栈返回及窄屏布局 | `taker-live.png`、`wide.png`、`prediction-390.png`、`polymarket-page.png`、`polymarket-390.png` |
| 预测连续加载 | 在 Polymarket 平台页滚动到第三页，打开末项后返回并搜索 | 验证提前取页、重复行去重、返回原位和末页停取 | `prediction-scroll.png` |
| 预测详情 | 在 Polymarket、Kalshi、42.space 分别点开结果 | 核对历史响应、图例、简况与结算信息，检查 Polymarket 画布叠加开关、切结果和日线 | `polymarket-overlay.png`、`polymarket-detail.png`、`kalshi-detail.png`、`fortytwo-detail.png` |
| 预测多候选 | 从单个合约进入三候选事件，在盘口页切换候选和周期 | 暂停历史响应时标题与图例先显示，检查面板收放、报价与叠加联动，让响应逆序返回，旧响应不能覆盖当前选择，返回旧候选时沿用当前周期 | `prediction-vela.png` |
| US-17b | 点「全部分类」 | 十一行索引、完整 / 部分两档覆盖度徽标；点一行切过去 | `market-all.png` |
| US-17c | A 股点指数卡 → 详情 → 返回 | 详情是面板内整页（无窗口级 overlay）；返回仍停在 A 股 | `market-index-detail.png` |
| US-17c | 整页刷新后再开 A 股 | 核对 IndexedDB 场景来源、时间与报价，第一帧先画缓存（无骨架），指数价立刻有数字 | `market-reload.png` |
| US-17c | 相关 ETF（需要 `LIXINGER_TOKEN`） | 真实 Lixinger 返回 ETF 列表；无 token 跳过 | `market-related-etfs.png` |
| US-17i | 全屏（约 1380px）打开 A 股指数详情（核心标准布局）并拖动分隔条；缩回 840；再打开恒生指数（行情插件模板） | 等报价和 facts 的值落定再测两栏布局。图表在左且铺到页底，tab 条在右，分隔条可见、把手垂直居中；header 收紧、价格进 header、facts 成一条横带；拖动后图表变窄且占比写入 `dsh-invest:detail-split:v1`；缩窄后分隔条隐藏、tab 条回到图表下方；行情插件的 market:index 模板同一套两栏与同一份落盘键 | `market-detail-wide.png`、`market-detail-narrow-again.png`、`market-detail-wide-plugin-template.png` |
| US-17d | 深色主题 | 全球页与 A 股页都还分得清 | `market-dark-global.png`、`market-dark-a-share.png`、`market-dark-turnover.png` |
| US-17d | 720px / 390px | 分类条横滑（390 时 `scrollWidth>clientWidth`）；页面不被撑宽；搜索按钮在视口内 | `market-narrow.png`、`market-phone.png` |
| US-17e | 打开行情页后读 `/dsh-invest/scenes`；排除 A 股指数主源再读 | 场景包含 `market:global` / `market:a-share-indices` / `detail:news:stock:cn` / `detail:news:crypto:spot` / `bars:history*`；`mode=auto`；排除后该候选 `excluded=true` 且 `next` 换人；结束时还原 | — |
| `16-source-menu` · `@ui` | 卡片进入订阅视口后点击、右键、长按选源 | 核对当前场景、恢复自动与缺 Key 入口 | `source-menu.png`、`source-menu-mobile.png`、`source-provider.png` |
| `06-etf-flow` | 后台回填、重试、趋势下钻与导出 | 真实份额缺失时有重试入口，各处披露日期一致 | `etf-market.png`、`etf-flow.png`、`etf-hover.png`、`etf-mobile-chart.png`、`etf-compact.png` |
| `14-activity` | A 股大盘点选封板题材、展开个股、切换资金与板块 | 固定场景帧核对上下午时间、三张卡片宽度及跳转 | `timeline-390.png`、`activity-390.png`、`leaders-390.png`、`flows.png` |
| `08-responsive` | 切分类、A 股分段和容器宽度 | 报价可读，加载及切换后卡片不重叠 | `<category>-<width>.png`、`a-share-<segment>.png` |
| `09-bond-curves` | 同屏查看转债榜和中债曲线，选期限看历史 | 核对图表联动与切榜后保留的曲线选项 | — |
| `18-global-insights` 全球布局 | 设 `DSH_E2E_MARKET_LIVE=1`，在 1440 桌面与 390 触屏打开全球页并滚到财经日历 | 39 张卡片阅读顺序符合方案 A，首屏与日历有行情，卡片不重叠且无横向溢出 | `overview-1440.png`、`agenda-1440.png`、`overview-390.png`、`agenda-390.png` |
| `19-card-drag` | 拖动全球卡片，刷新后从把手打开布局，触屏横拖加密榜单、点按 ETF 榜单把手 | 悬停和键盘聚焦高亮边框，松手保存、刷新保留、键盘恢复默认，横拖不翻页 | `hover.png`、`drag.png`、`narrow.png`、`touch.png`、`funds.png` |
| `21-layout-settings` | 在全球页切换持仓品种，在港股页拖动估值、关闭跌幅榜和单个估值，再切到美股和全球 | 固定场景帧验证全球 13 张独立卡，港股的操作不影响其他页 | `hk-cards.png`、`us-cards.png`、各全球卡片截图 |
| `21-layout-settings` | A 股总览中拖动成交额到涨跌家数之前，分别关闭再开启两张卡 | 只隐藏所选卡，窄栏保留调整后的顺序 | `a-share-wide.png`、`a-share-narrow.png` |
| `21-layout-settings` | 在行情设置中拖动、置顶、搜索和筛选，从卡片把手定位设置 | 隐藏状态随卡片移动，窄屏可操作，关闭全部 ETF 榜单后仍能恢复 | `layout-wide.png`、`layout-narrow.png`、`layout-move.png`、`layout-zh.png`、`layout-etf.png` |
| `23-card-frames` | 查看全球股指排行、展开财经日历、查看涨跌家数，再切到 ETF | 中文宽窄屏下分区只保留一层外框，正文对齐且无横向溢出 | `rank-*.png`、`events-*.png`、`breadth-*.png`、`etf-*.png` |

真实数据来自腾讯（A 股指数/成交额）、新浪（全球七资产、港股、美股、期货、黄金、
可转债）、东财（A 股横截面、资讯、ETF 榜单、港美股涨跌榜）、CoinGecko（币种市值榜）
与 Binance（点币种开的 K 线）。`skipUnavailableBoards` 会逐板核对并重试。
仍不可用时，要核对可读的上游错误和重试入口，保留受限截图。单独的首帧等待超时无法证明上游故障，
也不能据此跳过用例。详见[上游判定](../../README.md)。

无凭据、固定来源与写入测试 Token 的故事独立运行，见[估值套件](../valuation/README.md)。

## 离线供数和限流恢复

在仓库根目录运行 `DSH_E2E_MARKET_OFFLINE=1 pnpm run e2e:run`，单独执行 `13-offline-supply.spec.ts`。
核对涨跌家数、13 档涨跌分布、指数和大小盘四张卡的价格或数量及各自的 IndexedDB 来源。切换分类再重开时核对快照，确认涨跌家数没有重复请求。改用 `DSH_E2E_MARKET_OFFLINE=429`
可验证首次 429 没有写入缓存，手动重试至少间隔 10 秒后收到 200。对照 `breadth-cold.png` 或 `breadth-limited.png`、`breadth-recovered.png`，
再看 `distribution.png` 与 `breadth-reopened.png`。离线和真实联调分开运行。

## 真实上游逐源联调

先构建核心、首页、行情页和 `scripts/e2e/run.mjs` 的 `marketLive` 分支列出的 Provider。在仓库根目录运行以下 PowerShell 命令。

```powershell
$previous = $env:DSH_E2E_MARKET_LIVE
$env:DSH_E2E_MARKET_LIVE = '1'
try { node scripts/e2e/run.mjs } finally { $env:DSH_E2E_MARKET_LIVE = $previous }
```

启动器只运行 `12-live-supply.spec.ts`。临时 DSH 使用本地插件，不挂跨次缓存，不启动行情替身。需要代理时可在运行前设置 `HTTP_PROXY`。供应商凭据使用各自支持的环境变量。不要把凭据写进测试或报告。

- `artifacts/market-live/direct.json` 或 `proxied.json` 记录本次运行。进入分类和二级视图，展开阶段涨跌并搜索基金，旁听实际订阅。按 `visits` 查看入口和报错，按 `cards` 查看卡片、场景、参数及返回帧。相同订阅可供多张卡片使用。
- `datasets` 对首次选源前登记的候选分别请求原始数据，复用页面参数，按供应商串行。共享 dataset 命中宿主本次运行的缓存时不再强制回源。只有浏览器实际选中的来源经过场景适配与校验。`inputs` 另查 ETF 资金流用到的交易所份额和日历。`failures` 保留宿主记录的候选失败分类。
- `ok` 表示拿到有效非空响应，`missing` 表示该源报告的缺项数。`unconfigured` 需要补凭据。`not-opened` 表示未从界面取得详情参数，例如父列表缺凭据时没有可选合约。限流、超时、空表和旧帧分别保留。
- 默认检查注册、页面卡片与订阅、参数及传输异常。联调通过仍需查看逐源结果。设置 `DSH_E2E_MARKET_STRICT=1` 可令非 `ok` 结果也使测试失败。
