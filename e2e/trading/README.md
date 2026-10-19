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
只保留只读的账户选择与创建 Portfolio / Run / 下单入口。所以交易故事的真实轨迹都比
过去多两步：**先进设置建账户，关掉设置后再从图表钱包进交易**。

## 用户故事与行为轨迹

| 故事 | 用户行为轨迹 | 关键断言 / 证据 |
|---|---|---|
| **US-1 从投资进入交易并选择执行器** | 新会话 → 右侧栏「投资」→ 图表右上角设置 → tab「交易账户」→ 看到 Binance / Paper 提供商卡 → 点 Binance「连接」→ 看 testnet 与密钥字段 → 关闭设置 → 图表钱包 → 交易页 | tab `aria-selected=true`；Binance、Paper 两张提供商卡都在；点 Binance 后连接弹窗默认 testnet，`API Key`/`API Secret` 可见；关闭后交易页有「设置 → 交易账户」说明、没有 `account-create`/`account-id`，仍有创建 Portfolio/Run；`us1-providers.png`、`us1-settings-testnet.png`、`us1-trading.png` |
| **US-2 paper Run 下单闭环** | 设置 → 交易账户建 paper 账户 → 打开编辑账户弹窗并取消（标的白名单填 `BTC/USDT`）→ 关闭设置 → 图表钱包进交易 → 建 Portfolio → 加账户 → 挂会话 → 建 Run → 启动 → 下多单 → 活动页 | 账户出现在设置列表里（label + id）；Run 事实出现成交数、持仓有 `BTC/USDT 0.001`；活动页有 `order/fill` 证据；`us2-paper-order.png` |
| **US-3 人工审批** | 设置 → 交易账户建 paper 账户 → 关闭设置 → 进交易 → 建 human-approval Run → 启动 → 下单 → 看到「等待确认」→ 批准 | 下单先暂停在待确认区；批准后变成已提交/成交；活动页有审批记录；`us3-approval.png` |
| **US-5 图表底部交易面板** | 进入投资 tab 图表 → 看底部余额/持仓/当前订单/算法/交易历史/订单历史/投资组合 tab → 点连接 Binance | 面板真实挂在图表底部；空态显示连接文案；点击连接直接打开设置里的交易账户页；`us5-chart-trading-panel.png` |
| **US-4 testnet 账户与密钥** | 设置 → 交易账户 → testnet / binance → 填 API Key/Secret → 创建 → 打开编辑弹窗 → 改名保存 → 移除 | `accounts.json` 不含密钥；`credentials.json` 权限 0600 且含密钥；编辑弹窗显示出口 IP；保存后 label 更新而 id 不变；移除后密钥被清理；`us4-edit-credentials.png` |

US-5 的文件编号是 `00`：它要求临时工作区还是空的（没有前序故事创建的账户）。

每个故事用唯一 id（`unique()` 带时间戳后缀），互不依赖执行顺序；Playwright
`workers: 1` 因为 DSH 是单进程、单工作区，故事顺序共享同一份 profile/布局。

## 本地运行

前置：`dsh` 在 PATH（`npm i -g @deepseek-ai/dsh@next`）、本机有 Chrome。

```bash
pnpm run e2e                                  # 构建 core/watchlist/pine，然后跑 e2e/ 下全部故事（含自选）
DSH_E2E_PATH=e2e/trading pnpm run e2e:run     # 已构建过时，只跑这 3 个交易故事
DSH_E2E_GREP='US-1' pnpm run e2e:run          # 只跑一个故事
```

保留现场（临时 DSH_HOME / 工作区路径会打印出来）：

```bash
DSH_E2E_KEEP=1 pnpm run e2e:run
```

截图和 HTML 报告在 `artifacts/e2e/`（已 gitignore；CI 作为 artifact 上传）。
本地失败时会保留 Playwright trace；截图与 HTML 报告同在 `artifacts/e2e/`。
