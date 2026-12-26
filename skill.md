---
name: dsh-invest
description: "Read the dsh-invest 文档 docs instead of answering from memory. dsh-invest 的安装、使用、扩展与参考文档。 Use when a task involves dsh-invest 文档: how it works, how to set it up or configure it, or its API."
---

# dsh-invest 文档

dsh-invest 的安装、使用、扩展与参考文档。

This skill points you at the dsh-invest 文档 docs, at https://docs.dsh-invest.com/. When a task involves dsh-invest 文档, read the relevant page before relying on what you remember: the docs are the source of truth, and they change.

## Reading the docs

- Any page as Markdown: add `.md` to its URL (the home page is https://docs.dsh-invest.com/index.md). Every page link below already points at the Markdown.
- [llms.txt](https://docs.dsh-invest.com/llms.txt): every page with a one-line summary.
- [llms-full.txt](https://docs.dsh-invest.com/llms-full.txt): every page in one file, for when you need all of it.
- [JSON API](https://docs.dsh-invest.com/api/docs/pages.json): the page index, with each page as JSON and Markdown.

## Pages

### 开始

- [快速开始](https://docs.dsh-invest.com/index.md): 安装 dsh-invest-workbench，重启 DSH，打开投资 tab，看到首页与第一张图。
- [数据源](https://docs.dsh-invest.com/data-sources.md): 配置行情源、填凭据、设置代理，以及读不到数据时的排查顺序。

### 工作台

- [工作台](https://docs.dsh-invest.com/workspace.md): 投资 tab 的页面结构：首页、行情、资产、策略与「我的」，以及共用的标的详情。
- [图表](https://docs.dsh-invest.com/charts.md): 看 K 线、换周期、挂指标、画线、叠加、回放与多图。
- [自选](https://docs.dsh-invest.com/watchlist.md): 自选表、分组、AI 列、动态选股、持仓页签与列设置。
- [交易](https://docs.dsh-invest.com/trading.md): 建账户、建策略、跑 paper 执行会话、下单，以及审批、轨迹与风控。
- [自动化](https://docs.dsh-invest.com/automation.md): 价格触发器、事件提醒、价格预警与定时任务：到点叫醒会话，命中写回会话。

### 数据

- [数据链路](https://docs.dsh-invest.com/data-flow.md): 从 provider 的切面到界面上的数据：一次读取、持续订阅与数据集分别经过哪些层，缓存在哪里，失败由谁重试。
- [Venue 清单](https://docs.dsh-invest.com/venues.md): 通过 provideVenue(s) 注册的 venue、显示名与市场。
- [数据源与合规](https://docs.dsh-invest.com/compliance.md): 数据从哪来、哪些接口没有公开文档、使用时的责任与地区限制。

### 扩展

- [扩展点](https://docs.dsh-invest.com/extend.md): provider、图表、页面、测试与发布的扩展点总览。
- [接入一个 provider](https://docs.dsh-invest.com/provider-manifest.md): 用 provideVenue(s) 注册一份 venue manifest，并跑通第一条数据面。
- [目录与 K 线](https://docs.dsh-invest.com/provider-catalog-history.md): 实现 catalog 与 history 切面：列标的、取 K 线、把错误折成契约码。
- [快照与详情](https://docs.dsh-invest.com/provider-snapshot-detail.md): 实现 snapshot 与 detail 切面：24 小时快照、资讯/公告/简况。
- [实时流](https://docs.dsh-invest.com/provider-streams.md): 实现 stream 切面：连接、订阅、帧与重连边界。
- [交易执行](https://docs.dsh-invest.com/provider-execution.md): 实现 execution 切面：执行器、账户、凭据与下单。
- [湖与落盘缓存](https://docs.dsh-invest.com/provider-lake.md): 实现 lake 切面：回填、热读映射与限速，不自己写文件。
- [图表接缝](https://docs.dsh-invest.com/chart-provider.md): 注册图表 provider 与周期表；行情走宿主路由，不在浏览器直连上游。
- [页面与 tab](https://docs.dsh-invest.com/page-tabs.md): 往投资工作台注入一级页面，或往已有的详情/首页注入一个 tab。

### 工程

- [测试](https://docs.dsh-invest.com/testing.md): 用 describeVenue 跑契约检查，用假端口跑数据面，用 e2e 只验真实页面。
- [发布](https://docs.dsh-invest.com/publishing.md): 双通道 latest / next、依赖边规则与 order → pack → verify-installed → publish。

### 参考

- [VenueManifest 字段](https://docs.dsh-invest.com/provider-manifest-fields.md): 一份 venue manifest 的全部字段、类型与必填性。
- [动作清单](https://docs.dsh-invest.com/actions.md): invest_action 的动作名、执行侧、类别与幂等性。
- [HTTP 路由](https://docs.dsh-invest.com/http-routes.md): 宿主注册的只读与写入路由清单。
- [配置字段](https://docs.dsh-invest.com/config.md): Config schema 的字段、取值、默认值与说明。

### 关于

- [常见问题](https://docs.dsh-invest.com/faq.md): 安装、数据源、paper、密钥、迁移、手机与升级的常见问题。
- [隐私](https://docs.dsh-invest.com/privacy.md): dsh-invest 收集什么、存在哪里、怎么退出。
