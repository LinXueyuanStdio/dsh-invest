---
name: dsh-invest
description: "Read the dsh-invest 文档 docs instead of answering from memory. 在 DeepSeek Harness 中查看行情、管理自选、设置预警、回测策略，或开发自己的投资插件。 Use when a task involves dsh-invest 文档: how it works, how to set it up or configure it, or its API."
---

# dsh-invest 文档

在 DeepSeek Harness 中查看行情、管理自选、设置预警、回测策略，或开发自己的投资插件。

This skill points you at the dsh-invest 文档 docs, at https://docs.dsh-invest.com/. When a task involves dsh-invest 文档, read the relevant page before relying on what you remember: the docs are the source of truth, and they change.

## Reading the docs

- Any page as Markdown: add `.md` to its URL (the home page is https://docs.dsh-invest.com/index.md). Every page link below already points at the Markdown.
- [llms.txt](https://docs.dsh-invest.com/llms.txt): every page with a one-line summary.
- [llms-full.txt](https://docs.dsh-invest.com/llms-full.txt): every page in one file, for when you need all of it.
- [JSON API](https://docs.dsh-invest.com/api/docs/pages.json): the page index, with each page as JSON and Markdown.

## Pages

### 开始使用

- [安装与快速开始](https://docs.dsh-invest.com/index.md): 在 DeepSeek Harness（DSH）安装投资工作台，打开贵州茅台的日线图，再把它加入自选。这个例子不用模型、API Key 或交易账户。
- [工作台与行情](https://docs.dsh-invest.com/workspace.md): 从首页热榜或市场概览进入个股详情，查看分时、盘口和公告。按使用习惯调整导航和卡片布局，再到账户与策略视图核对权益和持仓。
- [包目录](https://docs.dsh-invest.com/packages.md): 按功能查找工作台应用、插件、数据源和内部包的说明、源码及 npm 发布版本。
- [常见问题](https://docs.dsh-invest.com/faq.md): 排查安装后找不到投资入口、工作台页面消失、有报价却没有 K 线等问题，了解哪些操作需要模型、如何找回工作区数据以及怎样检查更新。

### 看盘与研究

- [配置数据源](https://docs.dsh-invest.com/data-sources.md): 选择适合当前市场的行情源，区分公开行情、密钥配置与交易账户连接。按提示排查标的无法解析、历史图表空白、实时推送中断和代理故障。
- [数据源清单](https://docs.dsh-invest.com/venues.md): 按名称或来源 ID 查找数据源和对应插件，查看各市场是否提供目录、历史 K 线、报价、快照、实时订阅、历史回填或标的详情。
- [自选与条件筛选](https://docs.dsh-invest.com/watchlist.md): 创建手动分组，或用自然语言筛选满足成交额和涨幅条件的标的。了解名单何时刷新，如何保留入选标的、添加 AI 列和判断行情是否过期。
- [K 线图表与历史回放](https://docs.dsh-invest.com/charts.md): 在同一张图上切换标的和周期，添加均线、画线并叠加其他标的。用历史回放逐根查看 K 线，区分图表保存失败和实时行情中断。

### 提醒与交易

- [价格预警与事件提醒](https://docs.dsh-invest.com/automation.md): 根据已收盘 K 线设置价格突破预警，用关键词和模型跟踪公司公告。未收到提醒时，从最近收盘、命中记录和任务历史检查消息投递。
- [回测、模拟盘与实盘](https://docs.dsh-invest.com/trading.md): 从同一份策略创建历史回测或本地模拟会话，核对委托审批、挂单与成交。预演自动交易，了解暂停、停止、撤单的区别及实盘结果未知时的处理方式。

### 数据与隐私

- [数据存储与隐私](https://docs.dsh-invest.com/privacy.md): 查找本机或远程 DSH 上的工作区文件、全局数据和凭据，备份迁移图表与自选，了解行情、交易、模型与故障诊断的数据去向及退出方式。
- [数据来源与使用限制](https://docs.dsh-invest.com/compliance.md): 辨别交易所发布的原始数据、第三方行情和转载资讯。比较报价时核对时段和复权方式，在导出、分享数据或连接交易所前检查授权范围。

### 开发插件

- [选择插件扩展点](https://docs.dsh-invest.com/extend.md): 为工作台页面、图表工具、数据集和交易执行器选择注册接口。用仓库里的真实插件运行离线测试，了解宿主端和浏览器端分别需要实现什么。
- [从模板创建插件](https://docs.dsh-invest.com/starters.md): 用 dsh-invest 编程技能自带的模板，在自己的项目里创建市场情绪应用、带日线的离线行情源或月度数据集。在本地构建、加载并验证插件，再用 AI 编程技能扩展功能。
- [工作台页面与页签](https://docs.dsh-invest.com/page-tabs.md): 在投资工作台注册一级导航页面，为首页或标的详情添加页签。参考世界应用处理页面返回、语言切换、工作区参数和插件卸载时的订阅清理。
- [图表周期与扩展](https://docs.dsh-invest.com/chart-provider.md): 区分行情接口、图表周期表与图表工具的注册方式。参考长桥插件在浏览器登记周期，核对分钟和月份的写法，排查菜单与实际行情不一致的问题。
- [数据读取与订阅](https://docs.dsh-invest.com/data-flow.md): 追踪从图表发起的一次 K 线请求，了解宿主如何选源和读取缓存。区分页面订阅与上游连接，定位卡片没有数据或行情停止更新的原因。

### 接入数据源

- [注册数据源](https://docs.dsh-invest.com/provider-manifest.md): 用一个不依赖网络的股票目录示例，定义数据源标识、市场和可搜索的标的。通过宿主服务注册插件，运行契约检查并验证卸载后能清理注册。
- [标的目录与历史 K 线](https://docs.dsh-invest.com/provider-catalog-history.md): 让搜索结果与历史行情使用一致的标的代码，声明真实可用的周期和复权方式，处理请求窗口、成交量缺失、上市前的空数据和上游限流。
- [快照、报价与标的详情](https://docs.dsh-invest.com/provider-snapshot-detail.md): 区分市场快照、自选批量报价与单个标的的详情请求。参考巨潮资讯的实现为已有股票补充公告，处理部分缺行、空列表、分页和多来源回退。
- [实时订阅与断线恢复](https://docs.dsh-invest.com/provider-streams.md): 为行情源实现实时订阅驱动，按连接键复用上游连接，按订阅键正确分发消息。验证首次建连、增量退订、断线恢复和消息积压时的行为。
- [历史回填与行情湖](https://docs.dsh-invest.com/provider-lake.md): 为已有行情源提供历史下载，声明交易日历、品种、周期和请求预算。检查分页游标和错误分类，排查下载完成后图表仍读不到本地数据的原因。
- [模拟与实盘执行器](https://docs.dsh-invest.com/provider-execution.md): 从单市场模拟盘开始实现交易执行器，声明订单和账户能力。接入多市场、测试网或实盘时，核对凭据、连接探测、执行器标识及订单超时处理。

### 测试与发布

- [测试与验收](https://docs.dsh-invest.com/testing.md): 从仓库现有的定向测试入手，验证数据源声明、上游响应解析、页面注册和插件卸载。使用固定输入重现异常，并在发布前检查构建产物与安装包。
- [发布插件](https://docs.dsh-invest.com/publishing.md): 选择正式版或候选版通道，按依赖顺序打包并验证安装和镜像。了解如何检查发布计划、处理同版本内容冲突，以及将已验证的候选版本晋升为正式版。

### 接口参考

- [VenueManifest 字段](https://docs.dsh-invest.com/provider-manifest-fields.md): 查阅 VenueManifest 的必填项和可选字段，核对来源标识、市场键、默认标的、资产类别和能力声明，了解仓库契约测试的额外要求。
- [用 invest_action 查询投资数据](https://docs.dsh-invest.com/invest-action.md): 在 DSH 对话里查贵州茅台的报价和日线。用 list_actions 和 view_action 核对参数，按来源和市场选标的，区分查询翻页与大结果续读。
- [动作索引与 API 参考](https://docs.dsh-invest.com/actions.md): 按功能查询 invest_action 的每个动作、调用示例、参数和成功返回 schema，了解执行位置、状态变化与相关动作。
- [HTTP 路由](https://docs.dsh-invest.com/http-routes.md): 按功能查阅 DSH 宿主的 HTTP 方法和路由路径，了解如何替换参数、查询历史行情、读取动作目录，以及哪些动作调用需要 CLI 令牌。
- [核心配置字段](https://docs.dsh-invest.com/config.md): 查找核心插件的配置字段、取值和默认值，区分可在线修改的用户偏好与仅在 cordis.yml 中设置的日志、场景选源和执行会话恢复参数。
