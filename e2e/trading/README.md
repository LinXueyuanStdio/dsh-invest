# 真实 DSH 用户故事点击验证 —— 交易

这里存的是**在真实 DSH Web 页面上点出来**的交易回归轨迹，不是组件测试。
`scripts/e2e.mjs` 会：

1. 建一个**临时 DSH_HOME**，默认工作区也落在临时目录里；
2. 把 `packages/dsh-invest` 与 `packages/dsh-invest-watchlist` 注册进 `web` profile；
3. 起一个本地确定性行情服务，把临时工作区的 `settings.json` 指向它 ——
   仍然走 `settings → HostFeed → /api/v3/klines` 的真实链路；
4. `dsh web --no-open`，把带 token 的 URL 交给 Playwright；
5. 按下面的用户故事逐条点击，截图存到 `artifacts/e2e/`。

临时工作区**每次从没有交易账户开始**。账户的创建、编辑、测试连接和密钥都在
「设置 → 交易账户」（右侧栏「投资」→ 图表右上角设置 → `交易账户` tab）里；交易页
只保留只读的账户选择与创建 Strategy / Executor Session / 下单入口。所以交易故事的真实轨迹都比
过去多两步：**先进设置建账户，关掉设置后再从点导航「策略」进交易**。

## 用户故事与行为轨迹

| 故事 | 用户行为轨迹 | 关键断言 / 证据 |
|---|---|---|
| **US-1 从投资进入交易并选择执行器** | 新会话 → 右侧栏「投资」→ 图表右上角设置 → tab「交易账户」→ 看到 Binance / Paper 提供商卡 → 点 Binance「添加 Key」→ 跳到「提供商配置」页下方看 API Key/Secret 与探针按钮 → 关闭设置 → 图表钱包 → 交易页 | tab `aria-selected=true`；Binance、Paper 两张提供商卡都在；点 Binance 后停在提供商配置页，`API Key`/`API Secret` 可见，API Key 占位符提示会读 `BINANCE_API_KEY`（留空也可探针）；关闭后交易页有「设置 → 交易账户」说明、没有 `account-create`/`account-id`，仍有创建 Strategy/Executor Session；`us1-providers.png`、`us1-exchange-key.png`、`us1-trading.png` |
| **US-2 paper Executor Session 下单闭环** | 设置 → 交易账户建 paper 账户 → 打开编辑账户弹窗并取消（标的白名单填 `BTC/USDT`）→ 关闭设置 → 点导航「策略」进交易 → 建 Strategy → 挂会话 → 建 Executor Session（在弹窗里选执行账户）→ 启动 → 下多单 → 右栏「日志」页签 | 账户出现在设置列表里（label + id）；Executor Session 事实出现成交数、持仓有 `BTC/USDT 0.001`；日志时间线有本 Executor Session 的 `session.created` 与手动订单（kind `manual`）；右栏没有第三个「活动」页签；`us2-paper-order.png` |
| **US-3 人工审批** | 设置 → 交易账户建 paper 账户 → 关闭设置 → 进交易 → 建 human-approval Executor Session → 启动 → 下单 → 看到「等待确认」→ 批准 | 下单先暂停在待确认区；批准后变成已提交/成交；面包屑 inbox 的审计里有 `approval.*`；`us3-approval.png` |
| **US-5 图表底部交易面板** | 进入投资 tab 图表 → 看底部余额/持仓/当前订单/算法/交易历史/订单历史/投资组合 tab → 点连接 Binance | 面板真实挂在图表底部；空态显示连接文案；点击连接直接打开设置里的交易账户页；`us5-chart-trading-panel.png` |
| **US-4 只看行情的 Key** | 设置 → 提供商配置 → 下方「交易所连接」填一把没有账户权限的 Key/Secret → 探针 | 四项能力逐项显示；现货行情可用、账户能力不可用；连接仍保存且状态是「仅行情」；只生成两张数据源卡、不生成账户卡；移除连接可干净回收；`us4-data-only.png` |
| **US-15 交易所 Key 派生只读卡片**（需真实 Key） | 设置 → 代理页填并测试代理 → 保存 → 提供商配置页下方填真实 Key/Secret → 探针并连接 → 看四项能力、账户卡、数据源卡 → 数据源页看只读卡 → 交易账户页看「由交易所 Key 管理」→ 尝试移除连接 | 现货行情能力可用；连接卡出现；两张账户卡与两张数据源卡都是 Read-only；`accounts.json` 不含 secret，工作区里没有 `credentials.json`（密钥在 DSH 官方凭据域）；仓位/运行中 Executor Session 存在时移除被拒绝并给出可读原因；`us15-proxy-test.png`、`us15-probe-result.png`、`us15-exchange-connected.png`、`us15-derived-source.png`、`us15-managed-account.png`、`us15-remove-refused.png` |
| **US-7 策略列表版式与按钮** | 建 paper 账户 → 管理工作区建 Strategy/Executor Session → 返回策略列表 → Filter / Columns / Export / Auto / Refresh / Executor Session / 展开 / 打开 Executor Session → 打开「更多」→ Esc 关闭 | 标题与工具条中心线对齐（差 <3px）；行尾 Executor Session 按钮贴右（与动作单元格右边缘差 <24px）；Filter 选 Stopped 行消失、选回 All 恢复；Columns 取消账户列后表头消失、勾回恢复；Export 真实触发 `strategies.csv` 下载；Auto 是 `aria-pressed` 开关；Refresh 重读后行仍在；Executor Session 打开弹窗且 Esc 关闭；展开后能进 Executor Session 页；「更多」可开可关；`us7-strategy-list-default.png`、`us7-strategy-list-more.png` |
| **US-8 创建策略向导** | 策略列表 → 新建策略 → 免责确认 → 提示词 → 名称 → 第 3 步只有数据源（账户在执行时随 Executor Session 指定）→ 「添加数据源」打开设置的数据页 → 风控（Autonomous 标红、上限）→ 确认创建 | 步骤条五步、footer 的禁用原因可见；提示词步骤显示预览路径；设置对话框停在数据页，关掉后向导不丢状态；900×560 下「创建策略」仍在视口内；创建后列表出现该策略；`us8-1-source.png`、`us8-1-prompt.png`、`us8-2-name.png`、`us8-3-settings.png`、`us8-3-bindings.png`、`us8-4-risk.png`、`us8-5-confirm.png`、`us8-5-small.png`、`us8-strategy-wizard.png` |
| **US-9 图表/自选/策略是同一个投资 tab 的三个页面** | 右侧栏「投资」→ 左侧导航点「策略」→ 再点「图表」 | 导航组三项且顺序为图表/自选/策略；宽屏竖排左侧、图标上文字下；点策略后交易页可见、图表不可见、策略项 `aria-current=page`；点图表回来；两次切换 tab 条始终只有「投资」一个；`us9-chart.png`、`us9-strategy-page.png`、`us9-back-to-chart.png` |
| **US-10 活动 / 待审批与审计的归属** | 设置建 paper 账户 → 进交易 → 建 Strategy/Executor Session → 打开 Executor Session → 右栏切「日志」→ 点面包屑末尾 inbox | Executor Session 右栏只有决策/日志两档（活动是日志的一部分，没有第三个页签）；日志时间线出现 `session.created`（本 Executor Session 的 journal）；inbox 在面包屑末尾、对话框里有「待审批」「审计」与 `account.created` 审计记录；关掉对话框后策略导航项仍 `aria-current=page`，「投资」tab 仍停在策略页；`us10-run-activity.png`、`us10-inbox.png`、`us10-back-to-chart.png` |
| **US-12 策略详情版式与窄屏** | 建 paper 账户 → 管理工作区建 Strategy/Executor Session → 返回列表 → 点策略名 → 看 Executor Sessions/文件/About → 切排序、日期范围、列、导出、刷新、更多 → 把插件根节点依次压到 480 / 390 / 360 再截图 | 第一行是 Executor Sessions 表，且与策略列表同款单卡（卡片头+表格拼成一张，无内嵌圆角表格）；工具条贴右且每个按钮都做事；strategy.md 卡片与文件表也贴边（无内嵌圆角代码卡/表格卡）；About 里有 Configuration 与 Hard limits（不是独立卡片）；文件表头 Name/Size/Updated；面包屑段按钮不压 inbox；默认 647 面板 GitHub 两栏退回单栏；480/390/360 下没有横向溢出、主行动不被裁掉、表格只留 Executor Session/状态/账户、配置行改成上下两行；矮视口里根节点是纵向滚动容器，真实滚轮能滚到 About；`us12-strategy-detail.png`、`us12-strategy-detail-480.png`、`us12-strategy-detail-390.png`、`us12-strategy-detail-360.png` |
| **US-13 Executor Session 详情版式与窄屏** | 建 paper 账户 → 进交易 → 建 Strategy/Executor Session → 启动 → 手下一笔单 → 看身份条/持仓/日志 → 把右侧栏拖到约 390 再截图 → 全屏看两栏 | 默认 650 面板下单列（右栏落到左栏下方）；身份条 Engine 是执行器名字；Executor Session files 的 Updated 是真实 mtime；右栏两档且日志有 `session.created` 与 kind `manual`；窄栏无横向溢出、能纵向滚动（滚轮后看到页面下半段）、Header 动作/四个明细页签都在、KPI 两列、持仓只留 Symbol/Side/Qty/uPnL/Notional；全屏恢复「左事实 / 右决策」两栏；`us13-run-default.png`、`us13-run-log.png`、`us13-run-narrow.png`、`us13-run-narrow-scrolled.png`、`us13-run-narrow-log.png`、`us13-run-wide.png` |
| **US-14 一句话让 agent 自己把交易配起来**（需真实模型） | 新会话里只说「帮我交易…」→ agent 调 `list_actions`（`auto_open_path=strategy`）→ 右侧栏打开并停在「投资策略」→ 读 `account.list`/`strategy.list`/`settings.get`/`source.list` → 缺配置时用 `ask_user_question` 问（用例自动作答）→ 建策略（含 `document`）、建 paper 账户、建 Executor Session、启动、`trade.place` 下第一笔 → 一次价格观察让信号把 agent 叫醒 | 右侧栏停在「投资策略」且 `.dsh-invest-strategy-list` 可见；`strategies.json` 里有本用例 uuid 前缀的策略，`strategy.md` 里写着 `BTC/USDT`；`accounts.json` 里是 `mode: "paper"`、白名单与单笔上限就是话里给的值；`strategies/<slug>/sessions/**/checkpoint.json` 的 `execution.kind` 是 paper、`transaction.csv` 里有 BTC/USDT 成交行；`us14-agent-trading.png` |
| **US-16 下单面板对照参考图** | 深色 1440×1100 → 收起图表底部交易面板 → 打开右侧栏「订单」→ 面板拉到 590px → 建 paper 账户看现货 → 切市价 / 条件委托 / 止盈止损 → 用 host 路由建一个没有 Key 的永续账户并选中 → 看保证金/杠杆胶囊 → 打开「调整杠杆」→ +2 → 确认 → 切平仓 | 现货有 Spot 胶囊、买入/卖出、限价/市价/条件委托、可用、价格/数量卡、菱形刻度滑杆、GTC、双动作按钮、强平/保证金/可开与手续费；永续多出全仓/20x 与开仓/平仓，动作按钮变开多/开空（平仓后是平多/平空）；杠杆弹层从 20x 改到 22x 并写回账户；没有 Key 的永续账户读余额失败时落在「可用」那一行的可重试说明里，不挡表单；`impl-spot-limit.png`、`impl-spot-market.png`、`impl-advanced-menu.png`、`impl-spot-tpsl.png`、`impl-perp-limit.png`、`impl-perp-leverage.png`、`impl-perp-leverage-22x.png`、`impl-perp-close.png` |
| **US-17 面包屑下拉的长列表** | 用 host 路由种 21 个策略与 21 条 Executor Session → 返回策略列表 → 打开目标策略 → 点策略段 → 看搜索框与滚动 → 过滤并选中 → 打开 Executor Session → 点 Executor Session 段 → 同样的搜索/滚动/过滤 | 超过 20 个才出现搜索框且打开即聚焦；菜单卡片高 ≤420px，列表在卡片内部滚动；滚到底后搜索框仍贴住卡片顶部；过滤 `Long Strategy 20` / `Executor Session 20` 后各只剩 1 行，选中后菜单关闭；`us17-strategy-menu.png`、`us17-strategy-menu-scrolled.png`、`us17-strategy-menu-filtered.png`、`us17-run-menu.png`、`us17-run-menu-scrolled.png`、`us17-run-menu-filtered.png` |
| **US-29 Executor Session 是页面栈上的一页** | 建 Strategy/Executor Session → 返回策略列表 → 展开并点 Executor Session → 整页盖住工作台 → 点返回键回列表 → 从策略详情再进一次 → Esc 退栈 | 整页层 `[data-dsh-invest-page-stack]` 可见、底页 `.dsh-invest-page-shell` 带 `aria-hidden=true`、返回键在执行会话标题行开头、没有额外 PageHeader、正文是 `[data-session-shell]`、整页内没有工作区面包屑/策略与执行会话菜单/待处理徽标；tablist 首字与返回键左缘同线，标题工具与暂停/停止右缘同线；返回后整页层消失、列表还在；从详情进入时 Esc 回到策略详情（不是列表）；`us29-executor-page.png`、`us29-back-to-list.png` |

| **US-18 提供商配置写入工作区设置** | 图表右上角设置 → tab「提供商配置」→ 在选择器里选 `Kraken`（CCXT 几百个交易所都在选择器里）→ 填 API Key/Secret → 保存 | 选择器选项数 > 50；保存后出现已配置卡片、表单只剩掩码占位且该字段**立刻变为成功色高亮 + Configured 徽标**；值出现在临时工作区 `.dsh-invest/provider-credentials.json`（0600），不覆盖全局凭据域；下方工作区 `.env` 的 `LIXINGER_TOKEN` 优先于启动环境/全局凭据；`us18-provider-config-saved-form.png`、`us18-provider-config-configured.png`、`us18-provider-config-connections.png` |
| **US-23 单个执行器的数据就绪台账** | 进交易页 → 右上角「模拟交易」→ 管理页的「插件 → 市场 → 品种」行 → 点该行的数据动作（`data-action="open-data"`，本次是 `补齐数据`）→ 停在「准备历史数据」台账 | 数据是湖里真的：先用 `POST /lake/downloads/static` 给 `binance · coinm` 种 10 条 static Intent（三只标的：一只两段窗口中间留 2 天真缺口、一只连续、一只只有 1h），由湖调度器自己去 Binance 公开 K 线接口取数并结算；管理页那行是 3 标的 / 66% / 需准备（最近两天的口径）；台账里覆盖环 57%、KPI `3`/`4 / 7`/`3 处`/`76.2 KB`/日期，矩阵 8 格全是真百分比（1h 67%、4h/1d 50%、小计 57%），缺口表 3 行（4h 50%、1d 50%、1h 67%，各 1 标的 / 1 段），「当前方案」7 条序列 / 4 / 7 / binance；`us23-manager-row.png`、`us23-data-ledger.png`、`us23-data-ledger-wide.png`、`us23-data-ledger-panel.png`、`us23-data-ledger-panel-wide.png` |
| **US-24 添加交易所 Key 卡片上的出口 IP** | 设置 → 提供商配置 → 添加交易所 API Key → 看到当前出口 IP（IPv4 / IPv6 分行）→ 复制 IPv6 → 出站代理改「不使用」→ 改「专用代理」并填地址 | IPv4 与 IPv6 分开显示、分开复制（点 IPv6 的复制后剪贴板里就是 IPv6）；默认跟随全局代理是 GET；「不使用代理」发出 POST `{proxy:{mode:'none'}}`；专用代理未填地址时不探测、填好后带 URL 重探；`us24-egress-ip.png`、`us24-egress-direct.png`、`us24-egress-custom.png` |
| **US-EXEC-RECORDS 执行会话记录页的分页与过滤** | 建 paper 执行会话 → 打开「订单历史」→ 首屏 20 笔 → 下滑自动加载 → 按方向过滤 → 清除 → 切「成交历史」→ 按标的过滤 | 首屏只渲染一页且显示「已加载 20」；滚到底自动追加；补到 45 笔后是「已加载全部 45 笔」；方向过滤后 22 笔、行都含「卖出」、清除回到 45 笔；成交按 `ETH/USDT` 过滤后 15 笔；快照替身只换 orders/fills，executor/action 目录仍是真的；`us-records-orders-top.png`、`us-records-orders-end.png`、`us-records-orders-filtered.png`、`us-records-fills-filtered.png` |
| **US-EXEC-TRAJECTORY 轨迹 tab 的诊断内容** | 建 paper 执行会话（只读快照用确定性替身）→ 打开会话 → 看 tab 间距/文字对齐 → 切「轨迹」看折叠 dock 自动展开 → 看轮次分组/活动概览 → 搜价格 → 按「交易」收窄 → 只看「异常」→ 全部折叠 → 展开一条动作 | tab 间距 20px、tab 与暂停按钮文字上缘对齐；切页签后 dock 从折叠变展开且 inner 有 transform 过渡；10 条可见事件、1 异常；轮次头有「第 1 轮」「正常完成」；动作行摘要含标的/方向/价格；展开后有字段与原始 JSON；搜索 `68420` 命中 3 条、交易族 2 条、异常 1 条；折叠后只剩 3 个分组头；`us-exec-trajectory.png`、`us-exec-trajectory-dark.png` |
| **US-EXEC-INVENTORY 每个 provider 的每个 executor 都注册** | 打开宿主 → `GET /dsh-invest/trading/executors` → 按 provider 分组核对 | Binance `paper:binance:spot`/`usdm`；Longbridge `testnet`/`live`；CCXT 六个 curated venue 各至少一个；Eastmoney 五个；Infoway 九个；FMP 两个；SSE/SZSE 各一个；Tencent 七个；Polymarket 一个；缺任何一个 executor id 即失败；`34-executor-inventory.spec.ts` |
| **US-STRATEGY-OPEN 策略 tab 秒开** | 右侧栏「投资」→「策略」→ 有/无上一份缓存 → 恢复一个真实的 JSONL Executor Session → 在会话页里等正文 → 切走再切回 | 200 ms 内出现确定的界面（缓存列表或骨架），1 s 内列表/会话正文；保存的 JSONL 会话视图会真正打开整页（不静默退回策略详情，不出现「一开一关」）；会话 `view` 请求被延迟 30 s 时 5 s 内出现可重试错误；空投影不再烧 18.05 s；用时与 build hash 写入 `strategy-open-timing.json`；见 `38-strategy-tab-fast-open.story.md` |
| **US-EXEC-DOCK 下单与持仓面板** | 建 paper 执行会话（快照替身为合约）→ 展开「下单」→ 看到价格/数量/快捷金额/只减仓/盘口 → 切「持仓」→ 账户条与五格持仓卡片 → 点「平仓」把只减仓市价单带回下单面板 | 价格字段在数量上方；快捷金额是 `$25`；盘口五行买卖；持仓卡片有均价/标记/市值/盈亏/占仓、平仓与保护单；平仓后自动切回下单并预填 `0.05`、`reduceOnly`、`卖出 / 做空 BTC/USDT`；`us-dock-order.png`、`us-dock-positions.png`、`us-dock-close-seeded.png` |

**US-14 需要「一个 agent」**（[`16-agent-led-trading.spec.ts`](./16-agent-led-trading.spec.ts)），
默认跳过。两种跑法：

```bash
# 脚本化模型：不需要任何凭据，CI 也能跑（只替换模型那一层，agent loop / 工具 / 订单门都是真的）
DSH_E2E_SCRIPTED_MODEL=1 \
  DSH_E2E_PATH=e2e/trading/16-agent-led-trading.spec.ts pnpm run e2e:run

# 真实模型：验证的是「模型会不会照着 playbook 做」，需要凭据
DSH_E2E_REAL_MODEL=1 DSH_E2E_REUSE_CREDENTIALS=1 \
  DSH_E2E_PATH=e2e/trading/16-agent-led-trading.spec.ts pnpm run e2e:run
```

它不点设置、不点向导、不点下单抽屉：所有状态都由 agent 用 `invest_action` 造出来，
用例只断言「面板开了」与「文件真的落盘了」。脚本化模型在
[`../scripted-model.mjs`](../scripted-model.mjs)，故事与逐轮进度见
[`16-agent-led-trading.story.md`](./16-agent-led-trading.story.md)。

US-5 的文件编号是 `00`：它要求临时工作区还是空的（没有前序故事创建的账户）。

US-15 需要一把真实 Binance Key（探针要签名）；没有 `DSH_E2E_BINANCE_KEY_FILE`
时整条跳过。本地用本机凭据跑：

```bash
DSH_E2E_BINANCE_KEY_FILE=$PWD/keys.json \
  DSH_E2E_PATH=e2e/trading/17-exchange-key.spec.ts pnpm run e2e:run
```

US-23 故意用 `binance · coinm` 种数据：其它故事会读 binance spot（图表）与
binance usdm（`e2e/download-historical-data/` 里的下载故事）的行情，而「读即订阅」
会给湖建 Intent；COIN-M 没有任何故事会写，所以台账上的 7 条序列只可能来自
US-23 自己。它不依赖前序故事，跑 `DSH_E2E_PATH=e2e/trading/23-data-ledger.spec.ts`
时也会自己把湖种好（一轮 60s 的调度 tick，超时 150s）。

每个故事用唯一 id（`unique()` 带时间戳后缀），互不依赖执行顺序；Playwright
`workers: 1` 因为 DSH 是单进程、单工作区，故事顺序共享同一份 profile/布局。

## 本地运行

前置：`dsh` 在 PATH（`npm i -g @deepseek-ai/dsh@next`）、本机有 Chrome。

```bash
pnpm run e2e                                  # 构建 core/watchlist/pine，然后跑 e2e/ 下全部故事（含自选）
DSH_E2E_PATH=e2e/trading pnpm run e2e:run     # 已构建过时，只跑 e2e/trading 下的全部交易故事
DSH_E2E_GREP='US-1' pnpm run e2e:run          # 只跑一个故事
```

保留现场（临时 DSH_HOME / 工作区路径会打印出来）：

```bash
DSH_E2E_KEEP=1 pnpm run e2e:run
```

截图和 HTML 报告在 `artifacts/e2e/`（已 gitignore；CI 作为 artifact 上传）。
本地失败时会保留 Playwright trace；截图与 HTML 报告同在 `artifacts/e2e/`。
