# 真实 DSH 用户故事点击验证 —— 交易

这里存的是**在真实 DSH Web 页面上点出来**的交易回归轨迹，不是组件测试。
`scripts/e2e/run.mjs` 会：

1. 建一个**临时 DSH_HOME**，默认工作区也落在临时目录里；
2. 把核心、自选、执行会话相关插件和 provider 注册进 `web` profile。
3. 按被测链路选择数据。界面状态用预置会话或局部替身，真实行情、盘口、归档与撮合故事按各自条件访问上游。
4. `dsh web --no-open`，把带 token 的 URL 交给 Playwright；
5. 按下面的用户故事逐条点击，截图存到 `artifacts/e2e/`。

从空工作区开始时，管理交易所连接、测试权限和保存密钥走右侧栏「投资」→ 图表设置 →「交易账户」。
测试连接管理时先建账户，再关设置进入「策略」。paper 会话在启动器选择模拟执行器和起始资金，
账户随会话落盘。只测显示的故事可以预置会话，`08` 由 agent 完成操作。

## 用户故事与行为轨迹

| 故事 | 用户行为轨迹 | 关键断言 / 证据 |
|---|---|---|
| **US-1 从投资进入交易并选择执行器** | 新会话 → 右侧栏「投资」→ 图表右上角设置 → tab「交易账户」→ 看到交易所连接表单 → 选 Binance、填 Key/Secret → 关闭设置 → 图表钱包 → 交易页 | tab `aria-selected=true`；交易账户页有交易所连接表单与已连接列表；`API Key`/`API Secret` 可见，API Key 占位符提示会读 `BINANCE_API_KEY`（留空也可探针）；关闭后交易页有「设置 → 交易账户」说明、没有 `account-create`/`account-id`，仍有创建 Strategy/Executor Session；`us1-exchange-key.png`、`us1-trading.png` |
| `02-paper-run-order` | 创建并启动 paper 会话 → 下单 | 等撮合、成交并核对日志，受理回执不足以证明成交 |
| `05-backtest` | 跑完回测，关弹窗后从策略详情重开 | 恢复同一条执行会话及结果 |
| **US-3 人工审批** | 设置 → 交易账户建 paper 账户 → 关闭设置 → 进交易 → 建 human-approval Executor Session → 启动 → 在 dock 下单 → 看到「等待确认」→ 批准 | 下单先暂停在待确认区；批准后变成已提交/成交；`us3-approval.png` |
| **US-4 只看行情的 Key** | 设置 → 交易账户 → 填一把没有账户权限的 Key/Secret → 探针 | 四项能力逐项显示；现货行情可用、账户能力不可用；连接仍保存且状态是「仅行情」；不生成账户卡；移除连接可干净回收；`us4-data-only.png` |
| **US-15 交易所 Key 派生只读卡片**（需真实 Key） | 设置 → 代理页填并测试代理 → 保存 → 交易账户页填真实 Key/Secret → 探针并连接 → 看四项能力与账户卡 → 重新探测 → 尝试移除连接 | 现货行情能力可用；连接卡出现；账户卡只读（没有编辑/删除按钮）；`accounts.json` 不含 secret，工作区里没有 `credentials.json`（密钥在 DSH 官方凭据域）；仓位/运行中 Executor Session 存在时移除被拒绝并给出可读原因；`us15-proxy-test.png`、`us15-probe-result.png`、`us15-exchange-connected.png`、`us15-derived-account.png`、`us15-remove-refused.png` |
| **US-8 创建策略向导** | 策略列表 → 新建策略 → 免责确认 → 提示词 → 名称 → 第 3 步只有数据源（账户在执行时随 Executor Session 指定）→ 「添加数据源」打开设置的数据页 → 风控（Autonomous 标红、上限）→ 确认创建 | 步骤条五步、footer 的禁用原因可见；提示词步骤显示预览路径；设置对话框停在数据页，关掉后向导不丢状态；900×560 下「创建策略」仍在视口内；创建后列表出现该策略；`us8-1-identity.png`、`us8-1-prompt.png`、`us8-3-settings.png`、`us8-3-bindings.png`、`us8-4-risk.png`、`us8-5-confirm.png`、`us8-5-small.png`、`us8-strategy-wizard.png` |
| **US-9 图表/自选/策略是同一个投资 tab 的三个页面** | 右侧栏「投资」→ 左侧导航点「策略」→ 再点「图表」 | 图表、自选、策略入口都在，当前容器下底部横排且同一行；点策略后交易页可见、图表不可见、策略项 `aria-current=page`；点图表回来；两次切换 tab 条始终只有「投资」一个；`us9-chart.png`、`us9-strategy-page.png`、`us9-back-to-chart.png` |
| **US-14 一句话让 agent 自己把交易配起来**（脚本化或真实模型） | 新会话里只说「帮我交易…」→ agent 调 `list_actions`（`autoOpenPath=strategy`）→ 右侧栏打开并停在「投资策略」→ 读 `executor.list_accounts`/`strategy.list`/`settings.get`/`settings.list_sources` → 缺配置时用 `ask_user_question` 问（用例自动作答）→ 建策略（含 `document`）、建 paper 账户、建 Executor Session、`executor.submit` 下第一笔 → 一次价格观察让信号把 agent 叫醒 | 右侧栏停在「投资策略」且 `.dsh-invest-strategy-list` 可见；`strategies.json` 里有本用例 uuid 前缀的策略，`strategy.md` 里写着 `BTC/USDT`；`accounts.json` 里是 `mode: "paper"`、白名单与单笔上限就是话里给的值；`strategies/<slug>/sessions/**/checkpoint.json` 的 `execution.kind` 是 paper、`transaction.csv` 里有 BTC/USDT 成交行；`us14-agent-trading.png` |
| **US-29 Executor Session 是页面栈上的一页** | 建 Strategy/Executor Session → 返回策略列表 → 展开并点 Executor Session → 整页盖住工作台 → 点返回键回列表 → 从策略详情再进一次 → Esc 退栈 | 整页层 `[data-dsh-invest-page-stack]` 可见、底页 `.dsh-invest-page-shell` 带 `aria-hidden=true`、返回键在执行会话标题行开头、没有额外 PageHeader、正文是 `[data-session-shell]`、整页内没有工作区面包屑/策略与执行会话菜单/待处理徽标；tablist 首字与返回键左缘同线，标题工具与暂停/停止右缘同线；返回后等整页层消失，不依赖退出动画的瞬间状态、列表还在；从详情进入时 Esc 回到策略详情（不是列表）；`us29-executor-page.png`、`us29-back-to-list.png` |
| **US-94 策略表工具栏** | 搜索 → 日期范围 → 连续切换列 → Esc → 320px 状态菜单 | 缩窄不丢焦点和查询，菜单单选关闭、多选保持，Esc 还焦，点外部关闭；`strategy-filter-320.png` |
| `10-session-restore` | 切换宿主会话再回到 A | 快速恢复原策略详情与列表，无需等待下轮轮询 |
| `12-simulator` | 进入模拟交易管理页 | 核对入口和执行会话空态 |
| `15-tencent-executors`、`16-infoway-executor` | 查看宿主注册清单与市场 | 核对腾讯六个、Infoway 九个模拟执行器 |
| **US-40 新建执行会话弹窗** | 策略列表 → 行尾「执行会话」→ 执行器清单自动补齐（无「加载更多」）→ 选一个模拟盘市场 → 点「选择标的」按它的场馆搜标的（多选）→ 风控规则单选 → 切「历史回测」把标的收成单选并读预检；另一条把一张实盘账户播进 trading state，看「实盘 + 全权」的确认闸门 | 执行器清单不需要点按钮就翻到第二页（`limit=40` 的请求 ≥2 条）；目录请求带 `venues=binance`、选中项进 chips 与「本次运行」；风控两行单选、切到完全权限后收据跟着变；回测的标的是单选 radio、预检就绪、费用不是 —；深色与 390px 下内容不重排；未勾选确认时「创建并启动」禁用且闸门与按钮同屏；`us40-live.png`、`us40-live-symbols.png`、`us40-backtest.png`、`us40-backtest-dark.png`、`us40-backtest-390.png`、`us40-live-gate.png` |
| **US-18 提供商配置写入全局凭据域** | 图表右上角设置 → tab「提供商配置」→ 在选择器里选 `Kraken`（CCXT 几百个交易所都在选择器里）→ 填 API Key/Secret → 保存 | 选择器选项数 > 50；保存后出现已配置卡片、表单只剩掩码占位且该字段**立刻变为成功色高亮 + Configured 徽标**；值出现在临时 `DSH_HOME/.credentials.yaml`，不产生工作区凭据文件；工作区 `.env` 的 `LIXINGER_TOKEN` 读取时优先于启动环境/全局凭据；`us18-provider-config-saved-form.png`、`us18-provider-config-configured.png` |
| **US-23 单个执行器的数据就绪台账** | 进交易页 → 右上角「模拟交易」→ 管理页的「插件 → 市场 → 品种」行 → 点该行的数据动作（`data-action="open-data"`，本次是 `补齐数据`）→ 停在「准备历史数据」台账 | 数据是湖里真的：给 `binance:inverse-btc` 种三只标的，七条序列中四条完整，缺口标的三个周期都应有缺口。市场总量要读实时目录，覆盖率按已完成序列除以「市场标的数 × 数据类型数 × 周期数」计算。目录未知时显示 `—`，不能用三只种子标的代替整个市场。核对矩阵、缺口表、非零体积、日期和当前方案。`us23-manager-row.png`、`us23-data-ledger.png`、`us23-data-ledger-wide.png`、`us23-data-ledger-panel.png`、`us23-data-ledger-panel-wide.png` |
| **US-24 添加交易所 Key 卡片上的出口 IP** | 设置 → 提供商配置 → 添加交易所 API Key → 看到当前出口 IP（IPv4 / IPv6 分行）→ 复制 IPv6 → 出站代理改「不使用」→ 改「专用代理」并填地址 | IPv4 与 IPv6 分开显示、分开复制（点 IPv6 的复制后剪贴板里就是 IPv6）；默认跟随全局代理是 GET；「不使用代理」发出 POST `{proxy:{mode:'none'}}`；专用代理未填地址时不探测、填好后带 URL 重探；`us24-egress-ip.png`、`us24-egress-direct.png`、`us24-egress-custom.png` |
| **US-38 交易详情把会话事实读全** | seed 一条双账户的实盘形状会话 → 打开「交易详情」→ 看四个组合 KPI、账户账本与账户市值卡 → 展开账户菜单切到永续账户 → 切 1 日区间 → 深色与窄栏 | 权益 42.39 / 未实现盈亏 +1.15 / 持仓市值 230.53 / 挂单·审批 0；市值卡从「所有账户都报过快照」的 41.61 起算（+0.78，不是 +42.39），现金 30.46、持仓 230.53、区间高低 42.39/41.61、Live 徽标、本地时区时间轴；账本的现金/持仓/浮盈是真值；切永续后曲线变成 32.39；1 日区间仍可画；曲线是 SVG 不是 canvas，有左值轴、右区间百分比轴和当前值胶囊；悬停显示时间、权益与区间回报，滚轮缩放、双击或自适应还原；900px 下卡片无横向溢出；`us38-trade-detail.png`、`us38-trade-detail-hover.png`、`us38-trade-detail-dark.png`、`us38-equity-dark.png`、`us38-trade-detail-narrow.png` |
| **US-114 会话面板里的自选** | 新会话 → 收起右侧栏 → 面板默认展示 5 条轮换自选 → 展开/收起 → hover 自选行看标的 header 与 SVG K 线或分时 → 点击行进标的页 | 7 条自选与 96 宽行内 spark（带零点虚线），默认 5 条轮换；标题尾部标出自选总数 7，底部「展开」只列 5 条、「收起」列全部并按涨幅从高到低排序且停止轮换；hover 卡有名称、代码、市场、当前价、涨跌幅、最高、最低、开盘；币图覆盖完整 24h 的原始 1m，A 股分时复用行情 spark 并按交易窗口压缩午休；图内当前价与卡片头部一致；点击行进标的页。空的自选/交易分区由 US-115 覆盖；`us114-session-panel-watch-default.png`、`us114-session-panel-watch-expanded.png`、`us114-session-panel-hover.png`、`us114-session-panel-hover-dark.png`、`us114-session-panel-hover-a-share.png` |
| **US-EXEC-RECORDS 执行会话记录页的分页与过滤** | 建 paper 执行会话 → 打开「订单历史」→ 首屏 20 笔 → 下滑自动加载 → 按方向过滤 → 清除 → 切「成交历史」→ 按标的过滤 | 首屏只渲染一页且显示「已加载 20」；滚到底自动追加；补到 45 笔后是「已加载全部 45 笔」；方向过滤后 22 笔、行都含「卖出」、清除回到 45 笔；成交按 `ETH/USDT` 过滤后 15 笔；快照替身只换 orders/fills，executor/action 目录仍是真的；`us-records-orders-top.png`、`us-records-orders-end.png`、`us-records-orders-filtered.png`、`us-records-fills-filtered.png` |
| **US-EXEC-TRAJECTORY 轨迹 tab 的诊断内容** | 建 paper 执行会话（只读快照用确定性替身）→ 打开会话 → 看 tab 间距/文字对齐 → 切「轨迹」看折叠 dock 自动展开 → 看轮次分组/活动概览 → 搜价格 → 按「交易」收窄 → 只看「异常」→ 全部折叠 → 展开一条动作 | tab 间距 20px、tab 与暂停按钮文字上缘对齐；切页签后 dock 从折叠变展开且 inner 有 transform 过渡；10 条可见事件、1 异常；轮次头有「第 1 轮」「正常完成」；动作行摘要含标的/方向/价格；展开后有字段与原始 JSON；搜索 `68420` 命中 3 条、交易族 2 条、异常 1 条；折叠后只剩 3 个分组头；`us-exec-trajectory.png`、`us-exec-trajectory-dark.png` |
| **US-EXEC-INVENTORY 每个 provider 的每个 executor 都注册** | 打开宿主 → `GET /dsh-invest/trading/executors` → 按 provider 分组核对 | Binance `paper:binance:spot`/`usdm`；Longbridge `testnet`/`live`；CCXT 六个 curated venue 各至少一个；Eastmoney 五个；Infoway 九个；FMP 两个；SSE/SZSE 各一个；Tencent 七个；Polymarket 一个；缺任何一个 executor id 即失败；`21-executor-inventory.spec.ts` |
| `19-executor-approval` | 从审批卡批准 | 请求到达 host，composer 随后折叠 |
| `22-chat-rich`、`23-chat-history` | 查看订单及成交卡、切密度、滚动加载、切换页签 | 短会话完整显示，长历史分页、折叠和恢复 |
| `24-chat-empty-turn`、`25-chat-journal-reconnect` | 空 tick 和 journal 重连 | 核对空轮次的标题、控制行与断流恢复 |
| **US-41 Chat 列表两行轮次头** | 建 paper 执行会话 → 打开 Chat → 下一笔单触发轮次 → 看轮次头 | 轮次头第一行「Trigger / 触发」，第二行「Completed / 已完成」与时间，不出现「第 1 轮」；`chat-list-header.png` |
| **US-42 待审批接管 composer 与 dock** | 建 human-approval 的 paper 执行会话 → 在 dock 票据下单 → 宿主真实审批进 Chat → 点「去底部审批」→ 批准 | Chat 审批行可见且带入口；点击后焦点在 `[data-approval-composer]` 内；审批期间 composer 覆盖、`[data-dock]` 与页签 hidden；批准后 composer 消失、dock 与 Order 页签恢复可点；下单票的标的名称为主、代码为辅，`BTC / USDT` 与 `BTC/USDT` 都可见；`ticket-symbol-name.png`、`approval-pending.png`、`approval-allowed.png` |
| **US-UI Chat 状态图册** | 用真实 ChatView 渲染 72 个状态（设计稿 11 例 + 会话/轮次/动作/订单/成交/审批/对账/风控/系统/密度）→ 逐页断言并截图 | 每个状态有可见的断言文本与稳定 id；截图在 `artifacts/e2e/executor-session-ui/<id>.png`；审批卡用真实 provider OrderCard |
| **US-42 Chat 列表 11 个用例** | 用真实 ChatView 把 main / risk / rejected / approval / reconcile / reconcileOrder / stop / external / agent / agentOffline / failed 渲染成 fixture HTML → 浏览器逐 case 截图 | 每 case 有 Session 卡、日期线、对应 kind 与关键文案；`case-<id>.png` |
| **US-EXEC-CONTROLS 下单票据控件都有反应** | 建 paper 执行会话（合约）→ 点保证金/持仓/可用+ → 点类型 info → 切市价/限价、开仓/平仓、杠杆 50x、最优价、50% 比例、TP/SL → 提交 | 保证金/持仓/可用+显示账户级说明；类型 info 显示对应帮助；杠杆 50x 后可开 500,000。按 50% 算出的数量可能不符合合约步长，验证联动后切成币单位，填入 `0.01` 才提交。核对 `leverage=50`，止盈用 last，止损用 mark；`29-controls.spec.ts` |
| `27-symbol-search` | 在下单票据搜 ETH，选中后返回票面 | 等待报价时数量控件不可交互，旧价格与盘口清空，提交禁用。见 `symbol-search-open.png`、`symbol-search-query.png` |
| `38-trade-detail` 票据与持仓 | 在窄屏、横屏查看持仓和挂单，核对币本位张数与保护单，滚动永续票据 | 等数量框和默认值就绪后输入，点价时等目标档位，单边盘口按实际可用方向核对。见 `coinm-ticket.png`、`perp-protection.png`、`perp-mobile.png` |
| **US-EXEC-MISSING 被删掉的执行会话给出退路** | 种一条 Strategy/Executor Session → 让会话读取回 404 → 从策略列表点开 → 弹窗与页内都说「不存在」→ 关掉弹窗 → 点「返回」 | 会话缺失时弹窗与页内都给「返回」、不给「重试」；返回后整页退栈、策略列表仍在；`exec-missing-dialog.png`、`exec-missing-page.png`、`exec-missing-back-to-list.png` |
| **US-43 聊天页 header 的执行会话入口** | 新会话说「先纸面盘跑一周」→ agent 建出 paper Executor Session → header 右上角出现执行会话入口 → 从自动打开的会话页返回 → 收起右侧栏 → 点入口 | 绑定前没有入口；绑定后入口只有一个 icon、可访问名称是执行方式（模拟盘/Paper）、`data-executor-session-id` 指向那条会话；侧栏收起时入口仍在；点击后侧栏重新展开并停在同一条会话整页；`us43-chip-collapsed.png`、`us43-opened.png` |
| `33-ashare-real-data` | A 股连续交易时段用真实日线驱动 paper 订单 | 核对 600022 一手成交，要求 `DSH_E2E_REAL_DATA=1`、腾讯目录和本地湖就绪 |
| **US-EXEC-TABS-DOCK 页签顺序、dock 留白阴影与底部收益配色** | 种一条 paper 执行会话 → 打开会话 → 看默认页签与页签顺序 → 量 dock 的左右留白与投影 → 把涨跌配色切到绿涨红跌 → 看底部收益数字变绿/变红 → 深色主题再看投影 → 390 窄容器收成 8px | 打开后默认选中交易详情；页签顺序是交易详情/策略/对话/轨迹/动作/订单历史/成交历史；dock 左右留白等于 `--ex-composer-side-gap` 且 `box-shadow` 不是 none、没有 1px border；正收益在绿涨红跌下是 `rgb(14, 203, 129)`、在红涨绿跌下是 `rgb(246, 70, 93)`；390 宽下 gap 是 8px 且页面不横向溢出；`exec-tabs-dock-look.png`、`exec-tabs-dock-look-dock.png`、`exec-tabs-dock-look-dark.png`、`exec-tabs-dock-look-narrow.png` |
| **US-PINE 连续盯盘与绑定隔离** | 同一个脚本分别绑定不存在的标记与 `Buy`，等待真实 1 分钟行情推进 | 缺失输出产生 `market/watch-degraded` 并提示重新绑定。有效绑定在 `bar_index >= 300` 后产生买入事件，缺失绑定没有触发记录。 |
| **US-PINE 从建策略到收到 Pine 信号** | 真实宿主里种策略 + `signal.pine` → 建 paper Executor Session（策略脚本被复制成 `strategy-signal`）→ `script.write` 写会话脚本 → `trigger.define`/`arm`（`market.pine`）→ 订 `session-signals` → 等下一次 1m 收盘，Pine 求值器 fire，agent 收到注入并回执 | `session.sqlite` 里依次出现 `script/written(strategy-signal)`、`script/written(e2e-pine)`、`trigger/defined`、`trigger/armed`、`market/watch-opened(pine:…)`、`trigger/fired`（evidence 带 scriptId/binding/state/barTime）、`inject/prepared/sent/delivered`；聊天里出现「收到 Pine 信号。」；`pine-signal.png` |

`35-session-binding-chip`、`39-session-panel` 以及需要模型回执的 `37-pine-signal` 使用脚本化模型
（`DSH_E2E_SCRIPTED_MODEL=1`），不需要真实凭据。

**US-PINE 需要外网（Binance public klines）与本地脚本化模型**：

```bash
DSH_E2E_SCRIPTED_MODEL=1 \
  DSH_E2E_PATH=e2e/packages/executor-session/37-pine-signal.spec.ts pnpm run e2e:run
```

没有 `DSH_E2E_SCRIPTED_MODEL=1` 时该故事跳过（需要模型回执）。

```bash
DSH_E2E_SCRIPTED_MODEL=1 \
  DSH_E2E_PATH=e2e/packages/executor-session/35-session-binding-chip.spec.ts pnpm run e2e:run
```

**US-14 需要「一个 agent」**（[`08-agent-led-trading.spec.ts`](./08-agent-led-trading.spec.ts)），
默认跳过。两种跑法：

```bash
# 脚本化模型：不需要任何凭据，CI 也能跑（只替换模型那一层，agent loop / 工具 / 订单门都是真的）
DSH_E2E_SCRIPTED_MODEL=1 \
  DSH_E2E_PATH=e2e/packages/executor-session/08-agent-led-trading.spec.ts pnpm run e2e:run

# 真实模型：验证的是「模型会不会照着 playbook 做」，需要凭据
DSH_E2E_REAL_MODEL=1 DSH_E2E_REUSE_CREDENTIALS=1 \
  DSH_E2E_PATH=e2e/packages/executor-session/08-agent-led-trading.spec.ts pnpm run e2e:run
```

它不点设置、不点向导、不点下单抽屉：所有状态都由 agent 用 `invest_action` 造出来，
用例只断言「面板开了」与「文件真的落盘了」。脚本化模型在
[`../../fixtures/scripted-model.mjs`](../../fixtures/scripted-model.mjs)，故事与逐轮进度见
[`08-agent-led-trading.spec.ts`](./08-agent-led-trading.spec.ts)。


US-15 需要一把真实 Binance Key（探针要签名）；没有 `DSH_E2E_BINANCE_KEY_FILE`
时整条跳过。本地用本机凭据跑：

```bash
DSH_E2E_BINANCE_KEY_FILE=$PWD/keys.json \
  DSH_E2E_PATH=e2e/packages/executor-session/09-exchange-key.spec.ts pnpm run e2e:run
```

`13-data-ledger` 先探测 `inverseData`，再给 `binance:inverse-btc` 种数据。单独运行也要等湖结算，
同一帧检查台账的序列、缺口与覆盖率。下载和执行会话会复用 `lake/_state`，旧 Intent 也可能出现在台账。
需要冷启动对照时用 `DSH_E2E_NO_CACHE=1`，也可用 `DSH_E2E_CACHE_DIR` 单独指定目录。

`29-controls` 和 `38` 的 U 本位票据依赖 `linearData` 与 `linearBook`，币本位票据依赖
`inverseData` 与 `inverseBook`。探针受限时记录证据并返回，探针通过后仍须验证真实盘口和交互结果。

故事自己准备数据，需区分资源时用 `unique(prefix)`。同一宿主内单 worker 串行，共享 profile 与布局。

## 本地运行

前置：`dsh` 在 PATH（`npm i -g @deepseek-ai/dsh@next`）、本机有 Chrome。

```bash
DSH_E2E_PATH=e2e/packages/executor-session/01-open-trading.spec.ts pnpm run e2e  # 首次构建并运行
DSH_E2E_SCRIPTED_MODEL=1 DSH_E2E_PATH=e2e/packages/executor-session pnpm run e2e:run
DSH_E2E_PATH=e2e/packages/executor-session/01-open-trading.spec.ts DSH_E2E_GREP='US-1' pnpm run e2e:run
```

保留现场（临时 DSH_HOME / 工作区路径会打印出来）：

```bash
DSH_E2E_KEEP=1 DSH_E2E_PATH=e2e/packages/executor-session/01-open-trading.spec.ts pnpm run e2e:run
```

截图和 HTML 报告在 `artifacts/e2e/`（已 gitignore；CI 作为 artifact 上传）。
默认首次失败在 `artifacts/e2e/results-<RUN_ID>/` 下保留 trace。`KEEP` 只保留文件，宿主仍会退出。不要用它保留已复制的真实凭据。
