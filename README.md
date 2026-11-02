<p align="center"><strong>简体中文</strong> | <a href="./README.en.md">English</a></p>

<p align="center">
  <img src="./assets/readme/hero.png" width="100%"
       alt="dsh-invest（大烧货投资）：左边是项目名、中文名与一句话说明，右边是 DSH 右侧栏里的真实图表 —— BTC/USDT 1h，叠加 BB 通道、BOP 与 MACD 三个指标">
</p>

<p align="center">
  <a href="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml/badge.svg"></a>
  <a href="https://www.npmjs.com/package/dsh-invest"><img alt="npm" src="https://img.shields.io/npm/v/dsh-invest?label=npm&color=4d6bfe"></a>
  <a href="./packages/dsh-invest/LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-4d6bfe.svg"></a>
</p>

<p align="center"><strong>看盘一句话，交易一句话。</strong></p>

**dsh-invest（大烧货投资）** 是 [DSH（DeepSeek Harness）](https://github.com/deepseek-ai/deepseek-harness) 的插件：**看盘、研究、交易**，都在右侧栏里。

dsh-invest 就是一个完整的交易台，面向个人交易用户，数据存本地，模型自己选，插件可选配，图表和策略都是可分享的文件，可随时备份与迁移。

希望大烧货投资能辅助你，持续迭代你的个人交易策略，让每一次交易都更智能、更高效。

> 🛡️ 对数据的存储、策略的执行以及交易的安全都有严格的设计与保障。长期针对内存占用和性能瓶颈进行优化，确保策略长时运行，挂在后台甚至不影响到玩游戏。

> ⚠️ 行情、图表、账户与交易接的都是真实数据与真实接口。这不是投资建议。

## 📈 看盘：画指标、画线、看多图

- **指标**：一段 Pine 脚本就能挂到图上。上面那张图的 BB / BOP / MACD 就是这么来的 —— 一句话让 agent 写，它调 `chart.apply_script` 挂上去。
- **线、通道、形态与标注**：趋势线、斐波那契、矩形、文字标注用画图工具画，全部落在 `chart.json` 的 `drawings` 里 —— 备份、迁移就是拷文件；脚本画出来的线与指标一起渲染。
- **多图**：一份 `chart.json` 一张图，想开多少张开多少张；能导入别人分享的 `chart.json`，关掉 tab 文件还在，误删也能从回收站捞回来。

## 🔎 研究：从一句话到一组票

<p align="center">
  <img src="./assets/readme/watchlist.png" width="640"
       alt="自选：BTC / ETH / SOL / BNB / XRP 五行的最新价、24 小时成交额、涨跌幅与迷你走势">
</p>

- **一句话选股**：描述条件（比如「24 小时成交额前 20、涨幅超过 2%」），自选调用你配置的模型，从真实标的池里挑，把结果直接落成一个分组。
- **动态分组**：分组可以设周期自动刷新 —— 到点重跑一次模型，组里的票跟着变，不用你手动维护。
- **普通分组照常**：手动加、批量勾选、表头排序、列显隐、点开看概览与分时；一万行也能高性能渲染。

## ⚡ 交易：从一句话到成交

**一句话自动交易。** 新开一个会话说「帮我交易」。它会问清缺的配置，然后把账户、策略、Run、第一笔单一次建好 ——
设置、新建策略向导、下单抽屉，你一个都不用点。

**它提议，你点头。** 风控模式设成 `human-approval`，下单先停在待确认队列 —— 「批准」这一下永远由你来点。也可以设成 `full-access`，让它完全自动执行 —— 你仍然可以随时插话、打断、撤销。

<p align="center">
  <img src="./assets/readme/approval-strip.png" width="320"
       alt="Run 页的待审批卡片（等待确认：buy 0.001 BTC/USDT @ 10000，批准 / 拒绝），下面是日志里同一笔单的「等待批准」记录">
</p>

**每次运行都留得下。** 一个 Run 就是 `runs/<slug>/` 一个目录：检查点、逐笔成交、结果报告都在里面，随时可查、可备份、可重跑。
回测跑历史数据，模拟盘跑实时行情配虚拟账本，实盘接真实交易所 —— 同一份策略、同一套契约，区别只在撮合与账本。

<p align="center">
  <img src="./assets/readme/strategy.png" width="100%"
       alt="投资策略页：BTC 动量策略的两个模拟盘 Run（已中断、已停止），状态、盈亏 +$17.42 与 +$23.89、订单与成交数；下面是 strategy.md 正文与「关于」里的硬性上限">
</p>

**盯盘。** 给 Run 加价格触发器（穿越某个价、涨跌幅超过多少），到点它会自己醒来干活 —— 页面关着也不耽误。

**你也可以自己点。** 设置里建账户 → 向导建策略 → 下单抽屉，走的是同一批动作。

<p align="center">
  <img src="./assets/readme/order-ticket.png" width="240"
       alt="下单面板：BTC/USDT 现货、买入/卖出、限价与市价/条件委托、可用余额、委托价格与数量、滑杆、止盈止损、GTC，以及强平价格、保证金与可开统计">
</p>

## 🧩 功能清单

| 能力 | 你怎么用 |
|---|---|
| 金融图表 | K 线、Pine 指标、多图与布局；一份 `chart.json` 一张图 |
| 自选股 | 实时价 / 成交额 / 走势 / 详情；批量、排序、列、万行 |
| 一句话画图 | 说一句，指标脚本写好并挂到图上 |
| 一句话选股 | 描述条件 → 动态分组 → 周期自动刷新 |
| 一句话自动交易 | 建账户 / 策略 / Run / 下单，全由 `invest_action` 完成 |
| 人机协同 | 策略挂到会话上，它提议、你批准；`熔断开关` 随时停掉 Run |
| 回测 | 同一策略跑历史，结果写 `result.json`；外部回测引擎可注册 |
| 盯盘 | 价格 / 涨跌幅触发器叫醒 Run |
| 多市场 · 多账户 · 多策略 | 一个工作区里并存；一个 Run 绑多个市场、多个账户 |
| 第三方数据源 / 交易所 / 执行器 | 七个注册面，腾讯 A 股是现成示例 |


## 📦 安装

```bash
# npm 包名就是无 scope 的 dsh-invest
dsh plugin --profile web add dsh-invest

# 本地开发：装的是包目录，不是仓库根（根没有 dsh 元数据）
dsh plugin --profile web add /path/to/dsh-invest/packages/dsh-invest
```

装完**重启 DSH 并硬刷新页面**（Node 那一半不随页面刷新重新加载），右侧栏会出现 `invest` tab。
数据源、代理、账户与偏好都在界面里配，不需要手改文件。

> 🖥️ **DSH Desktop**：`desktop` profile 由 Electron 应用独占管理，命令行改不了。
> 用应用内的**插件**页 → 添加插件 → 填 `dsh-invest` 或本**包目录的绝对路径**。

交易所接入是应用插件:Binance(行情 / 执行器 / 交易所适配器)由 `dsh-invest-provider-binance` 提供。腾讯 A 股、Pine 指标与自选主表在另外几个包里
（`dsh-invest-provider-binance`、`dsh-invest-provider-ccxt`、`dsh-invest-provider-tencent-finance`、`dsh-invest-pine`、`dsh-invest-watchlist`），装在同一个 profile 里即可。

**要求 DSH ≥ 0.2.0-rc.2。** 更低版本上本插件会**静默不加载**（宿主跳过整个 bundle，界面上没有任何提示）——
理由与残余风险见 [COMPATIBILITY.md](./COMPATIBILITY.md) §1。

## 🗂️ 你的数据在哪

- 图表、自选、设置、账户、策略、Run 都在工作区的 `.dsh-invest/` 里；跨工作区共用的自选在 `~/.dsh-invest/`。
  备份、迁移、删除都是普通的文件操作。
- 落盘是原子的：写到一半断电也不会留下半份文件；主文件坏了**不会被覆盖**，会先回退到上一份备份，等你修好。
- 密钥只存在工作区的 `credentials.json`（`0600`），接口**永远不返回**它。它是本地文件而不是系统钥匙串 ——
  **能读你工作区文件的人就能读它**，界面里也这么写。
- 这些接口只对**本机**开放，非本机一律 `403`。

## 🏗️ 架构：核心很小，能力都是注册进来的

<p align="center">
  <img src="./assets/readme/layers.svg" width="100%"
       alt="分层图：DSH 宿主提供右侧栏与 invest_action；dsh-invest 核心分 host 半与 client 半；三个子插件通过 ctx.invest 服务面接入">
</p>

核心只做两件事：**数据基础架构**（host 半：路由、行情、存储、订单门、执行器）与**窗口管理器**（client 半：窗口、图表、工作台）。
其余能力都是插件挂到注册面上的：

| 注册面 | 挂什么 | 现成示例 |
|---|---|---|
| `investSources` | 数据源 | 腾讯 A 股（`dsh-invest-provider-tencent-finance`）、FMP 美股（`dsh-invest-provider-fmp`） |
| `investExchanges` | 交易所适配器 | Binance 现货 / 永续 |
| `investExecutors` | 执行器 | paper / testnet / live  / dsh 插件可注册新的执行器 |
| `investRiskRules` | 风控规则 | `full-access` / `human-approval` / dsh 插件自定义风控规则 |
| `investIndicatorEngines` | 指标引擎 | Pine（`dsh-invest-pine`） |
| `investBacktestEngines` | 回测引擎 | 核心内置的确定性引擎，dsh 插件可注册新的回测引擎 |
| `investWatchlist` | 自选视图 | 自选主表（`dsh-invest-watchlist`） |

账户不是单独一类东西，而是「执行器 × 交易所」：一次交易所连接会同时派生出只读的账户卡与数据源卡，密钥只进 `credentials.json`。

多市场、多标的、多账户、多策略不是七套开关，而是同一份工作区文件上的几组目录：`accounts.json`、`strategies/<slug>/`、`charts/<slug>/`、`watchlist.json`。
动态分组也不是内置规则引擎 —— 它调用你配置的模型，周期到点就重跑一次。

这个仓库里一共四个包：

| 包 | 角色 | 许可证 |
|---|---|---|
| [`dsh-invest`](./packages/dsh-invest) | 核心：路由 / 行情 / 存储 / 订单门 / 执行器 + 窗口管理器 / 图表 / 工作台 | MIT |
| [`dsh-invest-watchlist`](./packages/dsh-invest-watchlist) | 自选主表、分组与动态分组 | MIT |
| [`dsh-invest-pine`](./packages/dsh-invest-pine) | Pine 脚本引擎，分开分发 | AGPL-3.0-only |
| [`dsh-invest-provider-binance`](./integrations/dsh-invest-provider-binance) | Binance 行情 / 执行器 / 交易所适配器 / 湖驱动 / 图表 provider | MIT |
| [`dsh-invest-provider-ccxt`](./integrations/dsh-invest-provider-ccxt) | CCXT 全部交易所(curated 5 + 运行时发现)公开 K 线 | MIT |
| [`dsh-invest-provider-tencent-finance`](./integrations/dsh-invest-provider-tencent-finance) | 腾讯 A 股 / 指数 K 线 | MIT |
| [`dsh-invest-provider-fmp`](./integrations/dsh-invest-provider-fmp) | FMP 美股 EOD（需 API Key；周/月由日线聚合） | MIT |
| [`dsh-invest-provider-longbridge`](./integrations/dsh-invest-provider-longbridge) | 长桥港股 / 美股行情、账户与交易执行器 | MIT |

## ❓ 常见问题

<details>
<summary>1. 它和别的看盘软件有什么不一样？</summary>
它是一个装在 DSH 里的插件，不是又一个独立 App —— 所以 agent 就在同一个界面里：它看见的是你看见的，
它点的是你能点的，你们改的是同一份工作区文件。
</details>

<details>
<summary>2. 不用模型能用吗？</summary>
能。建账户、建策略、画图、下单都是普通界面操作；只有「一句话选股」和「一句话自动交易」走模型。
</details>

<details>
<summary>3. 我的钱会被动吗？</summary>
新建账户默认是 paper（虚拟账本）。实盘要你自己在设置里连交易所 Key；风控设成 `human-approval` 时每笔单都要你点「批准」，
再叠上单笔 / 单日 / 白名单的硬上限。
</details>

<details>
<summary>4. 密钥存在哪？</summary>
工作区的 `credentials.json`，权限 `0600`，接口永远不返回它。它是本地文件而不是系统钥匙串 ——
能读你工作区文件的人就能读它，界面里也这么写。
</details>

<details>
<summary>5. 数据会丢吗？能迁移吗？</summary>
不会因为一次失败的写入坏掉：落盘是原子的，主文件读不出来会回退到上一份备份，而不是覆盖它。迁移就是拷 `.dsh-invest/` 整个目录。
</details>

<details>
<summary>6. 支持哪些市场？</summary>
Binance 由 `dsh-invest-provider-binance` 提供（现货 / 永续 / 执行器 / 交易所适配器），CCXT 多交易所由 `dsh-invest-provider-ccxt`，腾讯 A 股 / 指数由 `dsh-invest-provider-tencent-finance`，长桥港股 / 美股行情与交易由 `dsh-invest-provider-longbridge`。核心是微内核：再加一个市场，就是往 `investSources` 等注册表注册一个数据源（或执行器 / 适配器 / 湖驱动），不改核心。
</details>

## 🛠️ 开发

```bash
pnpm install
pnpm run build:all      # 四个包 + 五条预构建自检
pnpm run check:all      # build:all → 核心 check:all → 各子包
pnpm run dev:watch      # 监听两半，并说明「该重启 dsh」还是「刷新页面」
pnpm run dev:web        # 重启 dsh web（先杀旧实例），打印带 token 的 URL
pnpm run dev:register   # 把 packages/dsh-invest 注册进 profile（不是仓库根）
pnpm run e2e            # Playwright 端到端
```


## 🤝 参与贡献

- 行为不对、或者想要的新能力：[开一个 issue](https://github.com/LinXueyuanStdio/dsh-invest/issues/new/choose)，缺陷与功能各有一份模板。
- 想改代码：先读 [CONTRIBUTING.md](./CONTRIBUTING.md)（环境、三条容易踩的约定、闸门与退出码），再读 [AGENTS.md](./AGENTS.md)。
- 安全漏洞请走[私密报告](https://github.com/LinXueyuanStdio/dsh-invest/security/advisories/new)，不要开公开 issue。

## 🙏 致谢

- 图表与指标：`@luxalgo/vela`（Apache-2.0）与 `PineTS`（打包在 `dsh-invest-pine` 里）。
- 行情缓存：`hyparquet`。

## ⚖️ 许可证

核心 `dsh-invest` 是 MIT，`dsh-invest-pine` 是 AGPL-3.0-only —— 两个包**分开分发**，许可证不同。

- **MIT 核心从不打包 AGPL 代码。** 核心产物 = MIT 源码 + Apache-2.0 的 `@luxalgo/vela` + 它的 MIT 依赖；
  逐项声明见 [`THIRD-PARTY-NOTICES.md`](./packages/dsh-invest/THIRD-PARTY-NOTICES.md)。
- **AGPL 只随 pine 走。** `dsh-invest-pine` 打包了同样 AGPL 的 `pinets` 与 `@luxalgo/vela-pinets`；
  逐项声明见 [`THIRD-PARTY-NOTICES.md`](./packages/dsh-invest-pine/THIRD-PARTY-NOTICES.md)。
- **两个包只通过服务面连接。** pine 通过 `investIndicatorEngines` 注册指标引擎，核心不 import 它，pine 只
  `import type` 核心的契约类型。不装 pine 的 profile 里核心照常工作，只是没有 Pine 指标。

<p align="center">
  <a href="https://github.com/LinXueyuanStdio/dsh-invest"><strong>⭐ 如果它对你的看盘或交易流程有用，点个 star 是最好的鼓励。</strong></a>
</p>

