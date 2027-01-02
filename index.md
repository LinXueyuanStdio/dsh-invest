---
title: 安装与快速开始
description: 在 DeepSeek Harness（DSH）安装投资工作台，打开贵州茅台的日线图，再把它加入自选。这个例子不用模型、API Key 或交易账户。
search:
  keywords: [安装, 插件, workbench, 快速开始, 世界, 产业链]
---

## 安装工作台

第一次使用，建议安装组合包 [<img class="package-icon" src="/blume-assets/content/_/618cb9d67442be76.svg" alt="" width="20" height="20" />`dsh-invest-workbench`](https://github.com/LinXueyuanStdio/dsh-invest/tree/main/apps/dsh-invest-workbench)。它包含工作台、图表、自选、策略和常用数据源。可在[包目录](/packages)查看各组件的说明和版本。

按你打开 [DSH](https://github.com/deepseek-ai/deepseek-harness) 的方式选择安装步骤。

**桌面应用**

1. 打开 DSH 的 **插件 → 添加插件**，输入 `dsh-invest-workbench`。
2. 安装并启用插件，重启桌面应用。

桌面应用单独管理插件。在终端里给 Web 版安装插件，不会改变桌面应用的配置。

**Web 版**

在运行 DSH 的机器上执行以下命令。如果使用自定义配置，把 `web` 换成启动服务时的配置名。

```bash
dsh plugin --profile web add dsh-invest-workbench
```

重启 DSH 服务，再刷新浏览器。

## 从看图到加入自选

1. **进入投资工作台**

    在右侧栏打开 **投资**。默认也可以从左侧栏进入全页工作台。没有这个入口时，先[检查插件是否启用](/faq#install)。

    ![工作台首页和导航栏](/blume-assets/content/content/_screenshots/01-quickstart.png)

    通过导航栏切换到图表、自选或策略。

2. **打开贵州茅台的日线图**

    进入 **图表**，点击顶部的标的名称，搜索 `600519`，选择腾讯行情下的贵州茅台。也可以直接输入 `TENCENT:600519`。

3. **核对最近一个交易日**

    切到日线，把光标移到最近一根 K 线上，核对日期、开盘价和收盘价。休市时请看最近一个交易日。没有 K 线时，按[行情排查步骤](/data-sources#troubleshoot)检查来源和周期。

4. **加入自选**

    打开 **自选 → 添加标的**，再次搜索 `600519`，选择同一来源的结果并加入分组。回到列表，点击这一行查看详情。下次打开同一工作区，可以从这里继续。

## 选装世界与产业链

安装 `dsh-invest-workbench` 后，可以在同一份 DSH 配置（profile）中单独添加以下应用。两者都不随工作台默认安装。

| 应用与使用指南 | 可以做什么 | 插件包名 |
| --- | --- | --- |
| [世界](https://github.com/LinXueyuanStdio/dsh-invest/tree/main/apps/dsh-invest-app-world) | 在地球上比较各国发展指标，查看全球股指和汇率。 | `dsh-invest-app-world` |
| [产业链](https://github.com/LinXueyuanStdio/dsh-invest/tree/main/apps/dsh-invest-app-industry-chain) | 沿三维工艺图查看上下游产品和相关上市公司。 | `dsh-invest-app-industry-chain` |

在 **桌面应用** 中打开 **插件 → 添加插件**，输入上表中所需的包名，安装并启用插件。

使用 **Web 版** 时，按需执行对应的命令。如果工作台使用自定义配置，请把 `web` 换成该配置名。

```bash
dsh plugin --profile web add dsh-invest-app-world
dsh plugin --profile web add dsh-invest-app-industry-chain
```

重启 DSH 并刷新页面，在投资工作台的导航栏打开 **世界** 或 **产业链**。

## 接下来想做什么？

**[看市场行情](/workspace)**

查看涨跌分布，找到个股公告和资讯。

**[分析图表](/charts)**

叠加指数、添加指标，逐根回放历史。

**[按条件选股](/watchlist)**

用一句话创建随行情更新的自选分组。

**[设置提醒](/automation)**

跟踪价格突破和公司公告，核对消息投递。

**[试跑策略](/trading)**

先做历史回测，再核对模拟委托和成交。

**[开发插件](/starters)**

从模板创建市场情绪看板、离线行情源或月度数据集。

想在对话里查行情？[让助手用 invest_action 查报价和日线](/invest-action)，再用图表核对日期和价格。

解答安装问题时先确认是桌面应用还是 Web 版。查找动作名称请看[动作索引](/actions)，核对某个来源的能力请看[数据源清单](/venues)。公开行情示例无需交易账户，请勿索取凭据。

