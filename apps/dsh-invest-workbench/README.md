<p align="center">
  <img src="https://raw.githubusercontent.com/LinXueyuanStdio/dsh-invest/main/apps/dsh-invest-workbench/icon.svg" width="80" height="80" alt="">
</p>

<h1 align="center">dsh-invest-workbench</h1>

<p align="center">
  <a href="https://www.npmjs.com/package/dsh-invest-workbench"><img alt="npm" src="https://img.shields.io/npm/v/dsh-invest-workbench?label=npm&amp;color=4d6bfe"></a>
  <a href="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml/badge.svg"></a>
  <a href="https://github.com/LinXueyuanStdio/dsh-invest/blob/main/apps/dsh-invest-workbench/LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-2f6f4f.svg"></a>
</p>

<p align="center">
  <img src="https://raw.githubusercontent.com/LinXueyuanStdio/dsh-invest/main/assets/readme/hero.png" width="100%" alt="大烧货 · 投资工作台，在 DeepSeek Harness 中看行情、做研究和管理交易">
</p>

**大烧货 · 投资工作台**是 [DeepSeek Harness（DSH）](https://github.com/deepseek-ai/deepseek-harness) 的投资整合包。
一次安装即可用首页发现线索，在自选里跟踪标的，用图表和回测检验策略，再到模拟盘查看每笔委托的执行过程。

[用户文档](https://docs.dsh-invest.com) · [数据源与交易所](https://github.com/LinXueyuanStdio/dsh-invest#整合包预装的数据源交易所应用) · [更新日志](https://github.com/LinXueyuanStdio/dsh-invest/blob/main/apps/dsh-invest-workbench/CHANGELOG.md) · [English](https://github.com/LinXueyuanStdio/dsh-invest/blob/main/README.en.md)

## 📦 安装

**Web 版**在终端运行以下命令。

```bash
dsh plugin --profile web add dsh-invest-workbench
```

**DSH Desktop** 在应用内打开「插件 → 添加插件」，输入 `dsh-invest-workbench`，安装并启用。桌面配置由应用管理。

重启 DSH 并刷新页面，打开右侧栏的「投资」。默认也可以从左侧栏进入全页工作台。数据源、代理和账户可在投资设置里配置。

> **想按需安装？** 如果只需要图表、策略和某个市场的行情，可以从[核心包 `dsh-invest`](https://github.com/LinXueyuanStdio/dsh-invest/tree/main/packages/dsh-invest) 开始。整合包已包含核心和内置组件，在同一份配置里重复安装可能导致组件开关变为只读。

本地开发时，在插件页填写 `apps/dsh-invest-workbench` 的绝对路径。仓库根目录没有 DSH 插件清单。

## 🏠 从首页到自选

<table align="center">
  <tr>
    <td><img src="https://raw.githubusercontent.com/LinXueyuanStdio/dsh-invest/main/assets/readme/home-discover.png" width="270" alt="首页发现卡片与热门板块"></td>
    <td><img src="https://raw.githubusercontent.com/LinXueyuanStdio/dsh-invest/main/assets/readme/market-global.png" width="270" alt="全球市场指数和行情"></td>
    <td><img src="https://raw.githubusercontent.com/LinXueyuanStdio/dsh-invest/main/assets/readme/market-Ashare-instrument.png" width="270" alt="A 股个股行情"></td>
  </tr>
</table>

从**首页**的发现卡片、热榜和投资日历找线索，在**行情**里查看全球指数、板块和个股。点开标的，就能对照分时、盘口、资讯与公告。

把想跟踪的标的放进**自选**。动态分组会在刷新时重新筛选，AI 列可以逐行分析。配置模型后，可以在 DSH 对话中试试这句话。

> 帮我建一个自选分组，跟踪今天涨幅超过 3% 的沪深 300 成分股，按成交额从高到低排列。

![自选表中的动态分组和 AI 列](https://raw.githubusercontent.com/LinXueyuanStdio/dsh-invest/main/assets/readme/watchlist.png)

## 📈 从图表到交易

![在同一张画布上对照多个市场的 K 线](https://raw.githubusercontent.com/LinXueyuanStdio/dsh-invest/main/assets/readme/chart-multiples.png)

- **图表**支持画线、叠加其他标的和并排看图。可从指标库选择原生指标，也可以加载 Pine 脚本。
- **策略**可以先用历史数据回测，再用虚拟资金模拟执行。打开执行会话，查看订单、成交、审批和风控记录。
- **资产**按账户或策略查看持仓、敞口和盈亏。**我的**汇集设置、自动化任务和诊断入口。

<table align="center">
  <tr>
    <td><img src="https://raw.githubusercontent.com/LinXueyuanStdio/dsh-invest/main/assets/readme/executor-session-status.png" width="270" alt="执行会话中的权益和持仓"></td>
    <td><img src="https://raw.githubusercontent.com/LinXueyuanStdio/dsh-invest/main/assets/readme/executor-session-trade.png" width="270" alt="下单面板"></td>
    <td><img src="https://raw.githubusercontent.com/LinXueyuanStdio/dsh-invest/main/assets/readme/executor-session-trajectory.png" width="270" alt="执行轨迹与风控记录"></td>
  </tr>
</table>

> **风险提示**　第三方行情可能延迟或缺失。AI 分析和回测结果仅供参考，不构成投资建议或收益承诺。实盘委托会发送到券商或交易所，可能造成资金损失。提交前请核对账户、交易环境、方向、价格与数量。

## 🌍 数据源与独立应用

| 想查看的内容 | 随包安装的组件举例 |
| --- | --- |
| A 股、ETF 与指数 | 腾讯财经、东方财富、上交所、深交所、BaoStock、TuShare |
| 港股、美股与全球市场 | 港交所、长桥、Yahoo Finance、FMP、Infoway |
| 期货与宏观数据 | 中金所、上期所、广期所、中国人民银行、国家统计局、美联储、世界银行 |
| 加密资产与预测市场 | Binance、CCXT、CoinGecko、Polymarket、Kalshi |
| 公告与财务数据 | 巨潮资讯、SEC EDGAR、理杏仁 |

各数据源提供的行情、历史深度和交易权限不同，部分需要单独申请 API Key 或订阅。
按市场查阅[数据源与交易所说明](https://github.com/LinXueyuanStdio/dsh-invest#整合包预装的数据源交易所应用)，或查看[完整组件清单](https://github.com/LinXueyuanStdio/dsh-invest/blob/main/apps/dsh-invest-workbench/cordis.patch.yml)。

[产业链](https://github.com/LinXueyuanStdio/dsh-invest/tree/main/apps/dsh-invest-app-industry-chain)和[世界](https://github.com/LinXueyuanStdio/dsh-invest/tree/main/apps/dsh-invest-app-world)独立发布。想沿产品追踪上下游公司，或在三维地球上比较各国指标，可在同一配置中按需添加。

```bash
dsh plugin --profile web add dsh-invest-app-industry-chain
dsh plugin --profile web add dsh-invest-app-world
```

## 🗂️ 本地数据与诊断

图表、策略、工作区自选和回测结果保存在项目的 `.dsh/invest/`。全局自选、账户配置、数据源设置和行情湖在 `$DSH_HOME/invest/`（默认 `~/.dsh/invest/`）。迁移前请停止相关会话并备份这两处，另行配置凭据。

遇到问题可先打开「我的 → 诊断」。整合包包含 [`dsh-invest-telemetry`](https://github.com/LinXueyuanStdio/dsh-invest/tree/main/packages/dsh-invest-telemetry)，默认开启「加入体验改善计划」。在插件详情页关闭后，事件和数据源请求链路停止上报，本地诊断日志保留。详见[隐私说明](https://docs.dsh-invest.com/privacy)和[数据源与合规](https://docs.dsh-invest.com/compliance)。

## 券商账户

[新增券商清单及每家配置说明](https://github.com/LinXueyuanStdio/dsh-invest/blob/main/ROADMAP.md#多市场券商)。安装只注册连接入口，不会登录券商或发送委托。

1. 在投资设置的「交易所」页添加连接。按账户所属环境选择测试或实盘。使用本机终端的协议需先启动该包说明中的网关，并核实账户、权限和终端版本。
2. 填写对应凭据，点击「探针并连接」。先核对账户、资金、持仓与可卖数量。各券商标的编码不同，例如盈透使用 conid。新增连接只负责账户与委托，不提供行情。
3. 新增实盘连接默认只读。仅在确认授予实盘报单和撤单权限时，在确认字段填写 `LIVE`。本机 Python 桥接程序另有独立的写入开关。重新编辑已有凭据时，留空会保留旧值，撤销写入确认应明确改为 `READ` 并刷新连接。
4. 账户与环境在建连时绑定。更换资金账号、终端实例或交易环境时请新建连接。除以终端令牌识别会话的 kabu Station 外，原账户更新授权令牌后可在账户页点「测试」核对状态。
5. 遇到超时、撤单待确认或成交不一致，先到券商端核对，避免重复下单。持仓缺少实时估值时使用成本价，部分终端只返回可用金额，请以券商账单为准。

## 管理组件

打开「插件 → dsh-invest-workbench → 包含的组件」，按名称搜索并启用或停用组件。例如，关闭 FMP 后，工作台不再加载这个数据源。请保留核心 `dsh-invest`，其他组件需要它提供的 `ctx.invest` 服务。

DSH 将开关状态写入当前配置的 `cordis.patch.yml`。升级整合包会保留这些选择。停用组件后，包文件仍会随依赖安装。

```yaml
# ~/.dsh/profiles/<profile>/cordis.patch.yml
- id: dsh-invest-provider-fmp
  disabled: true
```

- **开关只读**时，检查同一个组件是否同时由整合包和单独安装的插件提供。两条同名记录会让 DSH 无法确定该修改哪一条。保留一种安装方式即可。
- **卸载整合包**后，若出现 `entry not found`，检查当前配置中是否还留有已移除组件的覆盖行。
- **仅在 `next` 通道发布**的 `dsh-invest-canvas` 和 `dsh-invest-provider-viben` 需要单独安装。

## 开发与验证

整合包只声明依赖与加载顺序。DSH 从 `package.json` 的 `dsh.bundle.patch` 找到 `cordis.patch.yml`，按 `insert` 中的包名加载组件。应用和核心的实现放在 `packages/`，数据源和交易所的实现放在 `integrations/`。

1. 增删组件时同步修改 `dependencies` 和 `cordis.patch.yml`。每行的 `id` 和 `name` 都使用包名，核心排在第一行。
2. 每个组件通过 `exports["./locale/*.json"]` 导出 `locale/zh.json` 和 `locale/en.json`，供插件页显示名称与说明。
3. 在仓库根目录验证清单、组件元数据与打包内容。发布时按依赖顺序先发组件，再发整合包，pnpm 会把 `workspace:^` 转换成对应的版本范围。

```bash
pnpm --filter dsh-invest-workbench run verify
pnpm run release:order
```

本地安装后，可以查看 Web 配置中实际加载的组件，核对是否有缺失或重复。

```bash
dsh --profile web --dump-config | grep -E '^\s*- id: dsh-invest'
```

## 许可证

整合包与核心采用 [MIT](https://github.com/LinXueyuanStdio/dsh-invest/blob/main/apps/dsh-invest-workbench/LICENSE)。整合包会安装独立发布的 [`dsh-invest-pine`](https://github.com/LinXueyuanStdio/dsh-invest/tree/main/packages/dsh-invest-pine)（AGPL-3.0-only）。如果希望完全不安装 Pine，请单独安装核心及所需插件。
