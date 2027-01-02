---
title: 配置数据源
description: 选择适合当前市场的行情源，区分公开行情、密钥配置与交易账户连接。按提示排查标的无法解析、历史图表空白、实时推送中断和代理故障。
search:
  keywords: [数据源, 行情源, 代理, API Key, 行情缺失, 空白图表]
  boost: 2
---

先用公开行情确认图表可用。比如在 **图表** 搜索 `TENCENT:600519`，选择日线。能看到 K 线就可以开始看盘，只有换用需要授权的服务时才要填密钥。

## 选对来源

完整标的代码里的冒号左边是来源，右边是该来源使用的代码。例如 `TENCENT:510300` 和 `BINANCE:BTCUSDT`。搜索时可以只输入名称或代码，从结果里选定来源和市场。手动填写完整标的时要带上前缀。

| 想看什么 | 可以先试 | 还要核对什么 |
| --- | --- | --- |
| A 股和 ETF | [<img class="package-icon" src="/blume-assets/content/_/7845d0fb2d122ee3.svg" alt="" width="20" height="20" />腾讯行情](https://github.com/LinXueyuanStdio/dsh-invest/tree/main/integrations/dsh-invest-provider-tencent-finance) | 代码、证券类别和周期 |
| 港股或美股 | [<img class="package-icon" src="/blume-assets/content/_/71dd4a4bcbafcc7d.svg" alt="" width="20" height="20" />Yahoo 港股与美股](https://github.com/LinXueyuanStdio/dsh-invest/tree/main/integrations/dsh-invest-provider-yahoo) | 上市市场和交易时段 |
| 加密资产 | [<img class="package-icon" src="/blume-assets/content/_/e5b16a4641e3cdf0.svg" alt="" width="20" height="20" />Binance](https://github.com/LinXueyuanStdio/dsh-invest/tree/main/integrations/dsh-invest-provider-binance) | 现货、永续等合约类型 |
| 公司公告 | [<img class="package-icon" src="/blume-assets/content/_/9d6859a1a213ec40.svg" alt="" width="20" height="20" />巨潮资讯](https://github.com/LinXueyuanStdio/dsh-invest/tree/main/integrations/dsh-invest-provider-cninfo) | 从相应股票的详情页查看 |

[数据源清单](/venues)列出各来源由哪个插件提供、能提供哪些数据。要确认是否安装，到 **DSH → 插件** 查看组件。**提供商配置只列出有配置表单的服务**，公开源没有出现在这里也可以正常工作。

## 填写行情凭据

> **只看行情时无需开通交易权限**
>
> 不要把密钥发到对话、日志或代码仓库。分享截图前请确认密钥已遮住。

打开 **图表 → 右上角设置 → 提供商配置**，搜索提供商，按表单填写并保存。重新打开，核对配置状态和掩码，再回到图表或详情页请求一次实际数据。

![提供商选择器和密钥输入框](/blume-assets/content/content/_screenshots/02-data-sources.png)

在提供商配置中搜索服务，选中后填写它要求的字段。

常用的申请入口有 [<img class="package-icon" src="/blume-assets/content/_/560dd6d1ab37cc93.svg" alt="" width="20" height="20" />理杏仁](https://www.lixinger.com/open/api/token)、[<img class="package-icon" src="/blume-assets/content/_/93f78311516ce43e.svg" alt="" width="20" height="20" />TuShare](https://tushare.pro/user/token)、[<img class="package-icon" src="/blume-assets/content/_/1bea358f14add51b.svg" alt="" width="20" height="20" />长桥](https://open.longbridge.com/)、[<img class="package-icon" src="/blume-assets/content/_/0b2ef1666c84967b.svg" alt="" width="20" height="20" />Infoway](https://docs.infoway.io/getting-started/api-key-application)、[<img class="package-icon" src="/blume-assets/content/_/344159283b202d62.svg" alt="" width="20" height="20" />FMP](https://site.financialmodelingprep.com/developer/docs)、[<img class="package-icon" src="/blume-assets/content/_/80d904604f40c41b.svg" alt="" width="20" height="20" />Finnhub](https://finnhub.io/register) 和 [<img class="package-icon" src="/blume-assets/content/_/c24905566123b265.svg" alt="" width="20" height="20" />Alpaca](https://app.alpaca.markets/signup)。同一服务可能按市场、接口或时间范围分别授权。

要接入交易所账户，去 **设置 → 交易账户** 管理连接。连接探测成功后，支持的行情能力也可能出现在数据源列表里。

### 没有表单但提示缺少密钥

按下表把变量提供给启动 DSH 的进程，修改后重启该进程。在另一台机器或另一个终端设置变量，不会改变正在运行的服务。

| 服务 | 变量名 | 用途 |
| --- | --- | --- |
| [<img class="package-icon" src="/blume-assets/content/_/3ce2984dee3c0e3d.svg" alt="" width="20" height="20" />Polygon](https://polygon.io/dashboard/api-keys) | `POLYGON_API_KEY` | 美股行情 |
| [<img class="package-icon" src="/blume-assets/content/_/f7491d8c5465dae7.svg" alt="" width="20" height="20" />Twelve Data](https://twelvedata.com/account/api-keys) | `TWELVEDATA_API_KEY` | 美股和外汇 |
| [<img class="package-icon" src="/blume-assets/content/_/b4dfc5ff1ec985ef.svg" alt="" width="20" height="20" />Tiingo](https://www.tiingo.com/account/api/token) | `TIINGO_API_KEY` | 美股和外汇 |
| [<img class="package-icon" src="/blume-assets/content/_/607f5f1d0c90cc90.svg" alt="" width="20" height="20" />J-Quants](https://jpx.gitbook.io/j-quants-ja) | `JQUANTS_API_KEY` | 日股日线，JPX 目录可单独使用 |
| [<img class="package-icon" src="/blume-assets/content/_/947968fb59def468.svg" alt="" width="20" height="20" />data.go.kr](https://www.data.go.kr) | `DATA_GO_KR_KEY` | 韩股日线，使用 Decoding 格式的服务密钥 |

通过工作区凭据读取的字段会先查工作区 `.env`，再查启动环境，最后查全局凭据。更新表单后仍提示密钥失效，可以检查前两处有没有旧值。按交易账户单独保存的凭据另有记录。

## 测试代理

在 **图表 → 右上角设置 → 代理** 填写 `http://` 开头的地址，启用后点 **测试代理**。宿主会实际请求测试端点。测试成功后还要重试目标数据源，两个站点的连通性可能不同。

代理作用于 DSH 宿主发出的请求，浏览器本身的网络设置独立。远程部署时，`127.0.0.1` 指向运行 DSH 的机器。不要填 SOCKS 地址，宿主可能回退到直连。

## 按现象排查行情 [#troubleshoot]

| 现象 | 先检查 | 接着做 |
| --- | --- | --- |
| 找不到标的或无法解析 | 来源、市场和代码是否匹配 | 从搜索结果重新选择，检查对应组件是否启用 |
| 能搜到却没有 K 线 | 该源是否提供历史和当前周期 | 换日线，核对历史数据权限 |
| 提示暂时没有数据 | 日期范围、凭据和代理 | 等待自动重试，遇到限流时减少刷新，必要时换源 |
| 有历史图，实时不可用 | 交易时段、最后更新时间和推送连接 | 等待恢复，检查数据源是否提供实时行情 |
| 只有公告或简况为空 | 该来源是否覆盖这个市场和栏目 | 换一只同市场标的对照，再检查相应资料源 |

如果每个来源都无法加载，先回到[常见问题](/faq)检查插件状态。使用数据前请了解[数据来源与使用限制](/compliance)。
