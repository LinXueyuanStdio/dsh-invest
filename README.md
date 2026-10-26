<p align="center">
  <img src="./assets/readme/hero.png" width="100%"
       alt="dsh-invest：DSH 右侧栏里的投资工作台，发现 → 研究 → 交易，右侧是真实界面截图">
</p>

<p align="center">
  <a href="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml/badge.svg"></a>
  <a href="https://www.npmjs.com/package/dsh-invest"><img alt="npm" src="https://img.shields.io/npm/v/dsh-invest?label=npm&color=4d6bfe"></a>
  <a href="./packages/dsh-invest/LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-4d6bfe.svg"></a>
</p>

[DSH（DeepSeek Harness）](https://github.com/deepseek-ai/deepseek-harness) 的插件族：把**看盘、选标的、让 agent 跑策略、下单**放进右侧栏。
你点界面，agent 用 `invest_action` 动的是同一块面板 —— 而不是另外做一套只给 agent 用的界面。

> **0.1.0 预览版。** 行情、图表、自选接的都是真实数据；交易能跑 paper 账户与 testnet。
> 实盘路径存在，但**没有长期验证过**。这不是投资建议。

## 先看看它长什么样

<p align="center">
  <img src="./assets/readme/panel-in-harness.png" width="654" alt="右侧栏 invest tab 的真实截图：图表工具栏、自选表（BTC/ETH/SOL 实时报价与走势）、底部交易页">
</p>

<p align="center"><sub>真实界面，裁到侧栏本身 —— 这就是 DSH 右侧栏给你的全部宽度：图表、自选、下单面板与底部交易页挤在同一列里。</sub></p>

## 你会用它做这些事

### 盘前扫一眼：今天谁在动

打开侧边栏就是自选表：实时价、24 小时成交额、走势缩略。懒得一只只加，就用一句话描述你要什么 ——
「24 小时成交额前 20、涨幅超过 2%」—— 模型从已装数据源里挑，结果直接写成一个新的自选分组。

### 点开一只：图表、指标、下单都在同一列

Vela 图表加 Pine 指标，脚本可以自己写；图表底部就是下单面板，标的跟着当前图表走。
侧边栏只有一列宽，所以图表、自选、交易页是**叠着**放的，不是并排。

### 让 agent 跑策略，成交要你点头

一份策略，挂到一个账户，起一个 Run。回测、模拟盘、实盘是同一份策略的三种跑法，差别只在撮合与账本。
风控在下单前执行：`human-approval` 模式下，agent 发起的单会先落到待审批队列，由你放行。

<p align="center">
  <img src="./assets/readme/order-ticket.png" width="560" alt="下单面板：BTC/USDT 现货、Buy/Sell、限价/市价/条件单、数量与 Long/Short 按钮">
</p>

<p align="center"><sub>下单面板里的标的、方向、类型、数量都来自真实状态 —— 读不到就留空并禁用提交，不预填编出来的数字。</sub></p>

<p align="center">
  <img src="./assets/readme/strategy-run.png" width="620" alt="策略详情：Runs 表里是 Paper 类型与 Human approval 风险模式，下面是 strategy.md 与账户、风控配置">
</p>

<p align="center"><sub>一个策略 × 三种跑法。<code>strategy.md</code> 就在工作区里，你和 agent 读写的是同一份。</sub></p>

### agent 在后台干活，不用抢你的窗口

建账户、写策略、起 Run、下单、改图 —— 页面开着或没开着，agent 都能做。改动落在工作区文件里，
你回头打开就能看到；页面本来就开着时，它会自己刷新成最新状态。只有截图这类必须看见像素的动作，才要求页面在场。

## 装上

```bash
# npm 包名就是无 scope 的 dsh-invest
dsh plugin --profile web add dsh-invest

# 本地开发：装的是包目录，不是仓库根（根没有 dsh 元数据）
dsh plugin --profile web add /path/to/dsh-invest/packages/dsh-invest
```

装完**重启 DSH 并硬刷新页面**（Node 那一半不随页面刷新重新加载），右侧栏会出现 `invest` tab。
数据源、代理、账户与偏好都在界面里配，不需要手改文件。

> **DSH Desktop**：`desktop` profile 由 Electron 应用独占管理，命令行改不了。请用应用内的
> **插件** 页 → 添加插件 → 填 `dsh-invest` 或本**包目录的绝对路径**。

行情内置 Binance 现货 / 永续；再装 `dsh-invest-provider-tencent` 就有腾讯 A 股。
自选的富视图来自 `dsh-invest-watchlist`，Pine 脚本引擎来自 `dsh-invest-pine`（这两个是分开分发的子插件）。

**要求 DSH ≥ 0.2.0-rc.2。** 更低版本上本插件会**静默不加载**（宿主把整个 bundle 跳过，界面上没有任何提示）——
理由与残余风险见 [COMPATIBILITY.md](./COMPATIBILITY.md) §1。

## 现在能做什么、还差什么

| 你能做的 | 状态 |
|---|---|
| 看行情、画图：Binance 现货 / 永续、腾讯 A 股；Pine 指标与信号脚本 | ✅ |
| 建自选、用一句话筛出一个分组 | ✅ |
| 建账户、写策略、跑 Run、下单、风控与审批、对账 | 🟡 paper 与 testnet 可用；**实盘没有长期验证** |
| 让 agent 在后台操作同一块面板 | ✅ |
| 中文 / 英文界面（跟随 DSH 的语言设置） | ✅ |
| canvas / board / dashboard / backtest / ai-trader 这些子插件 | ❌ 计划中，还没开始 |

## 你的数据在哪

- 图表、自选、设置、账户、策略、Run 都在工作区的 `.dsh-invest/` 里；跨工作区共用的自选在 `~/.dsh-invest/`。
  备份、迁移、删除都是普通的文件操作。
- 写入是原子替换 + 备份：主文件坏了**不会被覆盖**，回退到 `.bak` 并拒绝提交，直到你修好。
- 密钥只存在工作区的 `credentials.json`（`0600`），接口**永远不返回**它。它是本地文件而不是系统钥匙串 ——
  **能读你工作区文件的人就能读它**，界面里也这么写。
- 这些接口只对**本机**开放，非本机一律 `403`。

## 它是怎么搭的

<p align="center">
  <img src="./assets/readme/layers.svg" width="100%"
       alt="分层图：DSH 宿主提供右侧栏与 invest_action；dsh-invest 核心分 host 半与 client 半；三个子插件通过 ctx.invest 服务面接入">
</p>

核心是一个**双半插件**：Node 那一半管路由、行情、存储与交易执行器，浏览器那一半管窗口、图表与工作台；
子插件通过 `ctx.invest` 服务面接进来，不各自维护第二份数据。

| 包 | 角色 | 许可证 |
|---|---|---|
| [`dsh-invest`](./packages/dsh-invest) | 核心：路由 / 行情 / 存储 / 执行器 + 窗口管理器 / 图表 / 工作台 | MIT |
| [`dsh-invest-watchlist`](./packages/dsh-invest-watchlist) | 自选主表、分组与动态分组 | MIT |
| [`dsh-invest-pine`](./packages/dsh-invest-pine) | Pine 脚本引擎，分开分发 | AGPL-3.0-only |
| [`dsh-invest-provider-tencent`](./packages/dsh-invest-provider-tencent) | 腾讯 A 股 / 指数 K 线 | MIT |

<details>
<summary>给要改代码的人：开发、验证与文档</summary>

```bash
pnpm install
pnpm run build:all      # 四个包 + 五条预构建自检
pnpm run check:all      # build:all → 核心 check:all → 各子包
pnpm run dev:watch      # 监听两半，并说明「该重启 dsh」还是「刷新页面」
pnpm run dev:web        # 重启 dsh web（先杀旧实例），打印带 token 的 URL
pnpm run dev:register   # 把 packages/dsh-invest 注册进 profile（不是仓库根）
pnpm run e2e            # Playwright 端到端
```

三条验证链分工：`test` 回答**行为对不对**（jsdom + 真 React），`verify` 用替身宿主跑 `lib/**`
回答**产物接对没有**，`verify:plugin` 用 `pnpm pack` 回答**用户装得上吗**。改代码前请读
[`AGENTS.md`](./AGENTS.md)，它写的是这几层最容易踩反的地方。

- 全部架构文档：[`docs/architecture/`](./docs/architecture/)（19 篇 + 索引）
- 要拍板的决策清单：[`09-decisions.md`](./docs/architecture/09-decisions.md)
- 生命周期与插件层级：[`11-layering.md`](./docs/architecture/11-layering.md)
- 怎么写一个子插件：[`06-plugin-contract.md`](./docs/architecture/06-plugin-contract.md)
- 包文档：[`README.md`](./packages/dsh-invest/README.md) / [`README.en.md`](./packages/dsh-invest/README.en.md)

</details>

## 许可证边界

两个可发布的包**许可证不同**，而且**分开分发**：核心 `dsh-invest` 是 MIT，`dsh-invest-pine` 是 AGPL-3.0-only。

- **MIT 核心从不打包 AGPL 代码。** 核心产物 = MIT 源码 + Apache-2.0 的 `@luxalgo/vela` + 它的 MIT 依赖；
  逐项声明见 [`THIRD-PARTY-NOTICES.md`](./packages/dsh-invest/THIRD-PARTY-NOTICES.md)。
- **AGPL 只随 pine 走。** `dsh-invest-pine` 打包了同样 AGPL 的 `pinets` 与 `@luxalgo/vela-pinets`；
  逐项声明见 [`THIRD-PARTY-NOTICES.md`](./packages/dsh-invest-pine/THIRD-PARTY-NOTICES.md)。
- **两个包只通过服务面连接。** pine 通过 `investEngines` 注册引擎，核心不 import 它，pine 只
  `import type` 核心的契约类型。不装 pine 的 profile 里核心照常工作，只是没有 Pine 指标。
