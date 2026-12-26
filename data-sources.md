---
title: 数据源
description: 配置行情源、填凭据、设置代理，以及读不到数据时的排查顺序。
---

![图表页右上角设置 → 提供商配置：选择 provider 并填写 API Key。](/blume-assets/content/content/_screenshots/02-data-sources.png)

图表页右上角设置 → 提供商配置：选择 provider 并填写 API Key。

## 先分清两类源

| 类型 | 怎么来 | 要不要配 |
| --- | --- | --- |
| 插件源 | 装了 `dsh-invest-provider-*` 就自动可用 | 公开源不用配；要 Key 的见下一节 |
| Key 派生的源 | 在「交易账户」连交易所后，探针通过的能力生成数据源卡 | 去「交易账户」连交易所（图表页右上角设置 → 交易账户） |

插件源装了就注册，没有单独的开关。关掉一个源的正确做法是在插件页关掉对应 provider 组件，或卸载它。

Key 派生的源跟着交易所连接走；要改它的 Key 或代理，改对应连接。

## 配凭据

凭据有两个入口：有配置表单的 provider 在「提供商配置」里填；只认环境变量的 provider 写在启动环境或工作区 `.env` 里。

### 在「提供商配置」里填

打开 `图表页右上角设置 → 提供商配置`。顶部的选择器能搜到所有有配置表单的 provider（包括 CCXT 的长尾交易所）；下面列已配置的项。保存过的 secret 只显示掩码，留空保存不会覆盖原值。

- 值写入 DSH 官方凭据域（默认 `~/.dsh/.credentials.yaml`，权限 `0600`），接口永远不返回它。
- 界面上只看得到「已配置 / 未配置」和掩码；看不到明文。

读取按下面的顺序取第一个有值的，保存只写全局凭据域：

```mermaid
flowchart TB
  R["读取一个字段"] --> A["工作区 .env"]
  A -->|"有值"| V["采用这个值"]
  A -->|"没有"| B["启动环境变量"]
  B -->|"有值"| V
  B -->|"没有"| C["全局凭据域<br/>~/.dsh/.credentials.yaml"]
  C -->|"有值"| V
  C -->|"没有"| N["未配置"]
  S["提供商配置表单"] -->|"保存"| C
```

需要 Key、并且有配置表单的源：

| 源 | 申请入口 | 备注 |
| --- | --- | --- |
| 理杏仁 | [申请 API KEY](https://www.lixinger.com/open/api/token) | 指数与个股估值、财务、公告等 15 张数据表 |
| TuShare | [申请 API KEY](https://tushare.pro/user/token) | 行情与财务数据表，需 2000 积分 |
| 长桥 | [申请 API KEY](https://open.longbridge.com/) | 港股与美股行情、盘口、账户与交易 |
| Infoway | [申请 API KEY](https://docs.infoway.io/getting-started/api-key-application) | 九个市场的行情、盘口与模拟盘 |
| FMP | [申请 API KEY](https://site.financialmodelingprep.com/developer/docs) | 美股日线、目录、简况、资讯、ETF 持仓、指数成分与涨跌榜 |
| Finnhub | [申请 API KEY](https://finnhub.io/register) | 美股、外汇与加密行情，107 张数据表，免费档不含 K 线 |
| Alpaca | [申请 API KEY](https://app.alpaca.markets/signup) | 分钟～日线，免费档走 IEX、最近 15 分钟受限 |
| [KlineShare](https://klineshare.cn) | 申请 API KEY | A 股与 ETF 的目录、K 线、报价与个股 Tick |
| [TickDB](https://tickdb.ai) | 申请 API KEY | A 股目录、K 线、报价与 Tick |

Alpaca 的实盘与 Paper 各有一张表单；CoinGecko 的公共端点免 Key，申请 Demo Key 后可在「提供商配置」里填 `coingecko`，用来缓解限流。

### 没有配置表单的源

下面几个源没有配置表单，Key 写在启动环境或工作区 `.env`：

| 源 | 环境变量 | 申请入口 | 备注 |
| --- | --- | --- | --- |
| Polygon | `POLYGON_API_KEY` | [申请 API KEY](https://polygon.io/dashboard/api-keys) | 美股分钟～日线，免费档 5 次/分、2 年历史 |
| Twelve Data | `TWELVEDATA_API_KEY` | [申请 API KEY](https://twelvedata.com/account/api-keys) | 美股与外汇分钟～日线，免费档 8 次/分 |
| Tiingo | `TIINGO_API_KEY` | [申请 API KEY](https://www.tiingo.com/account/api/token) | 美股与外汇，免费档 500 标的/月 |
| J-Quants | `JQUANTS_API_KEY` | [申请 API KEY](https://jpx.gitbook.io/j-quants-ja) | 日股日线；JPX 名录免 Key |
| data.go.kr（KRX 日线） | `DATA_GO_KR_KEY` | [申请服务密钥](https://www.data.go.kr) | 韩股日线；KRX 名录免 Key，密钥用「일반 인증키(Decoding)」 |

其余公开源不需要 Key：腾讯财经、东方财富、同花顺、Yahoo Finance、上交所、深交所、中证 / 国证、Cboe、商品期货交易所、宏观、资讯与加密数据等。Futu 不需要 Key，但要求本机运行并登录 FutuOpenD；原生交易还要求先在 OpenD 里解锁交易。CCXT 接入的多数交易所公开行情不需要 Key，只有账户与交易才需要交易所签发的 Key。

完整清单与每个源的覆盖范围见 [Venue 清单](/venues)；上游条款见 [数据源与合规](/compliance)。

## 配代理

`图表页右上角设置 → 代理` 只作用于宿主侧出站请求：行情、目录、详情、数据集、湖的下载、交易所探针与下单、出口 IP 探测都走它。浏览器自身流量不受影响。

只支持 `http://` 代理；SOCKS 会回退直连并告警。点「测试代理」会真的走一遍 CONNECT → TLS → HTTP，端口开着不等于代理可用。

## 读不到数据时

按这个顺序排查：

1. **标的写法**：必须写成 `VENUE:TICKER`，例如 `BINANCE:BTCUSDT`、`TENCENT:600519`；多市场规模下可以再带市场段。裸 ticker 不会被解析，手动输入在客户端就会报格式错误。
2. **源有没有注册**：`图表页右上角设置 → 提供商配置` 里能看到它；插件页里对应组件是开着的。
3. **凭据**：需要 Key 的源显示「未配置」就先填；填过仍失败时确认工作区 `.env` 里没有一条过期值覆盖它。
4. **代理**：关掉全局代理再试一次。
5. **上游**：`/dsh-invest/health` 与图表卡片会给出最近一次失败；限流会过一会儿恢复，`not-covered` 表示这个源确实没有这个标的。

图表状态的四种结论：

| 状态 | 含义 | 下一步 |
| --- | --- | --- |
| `就绪` | 最近一次读取成功 | 无 |
| `加载中` | 请求还没回来 | 等；重复失败看卡片详情 |
| `暂时没有数据` | 上游、代理或闭市导致这一段窗口为空 | 页面会自己退避重试；持续失败再换源 |
| `找不到 {symbol}` | venue 或 ticker 不认识 | 换写法，或换一个已安装的源 |

## 数据落在哪

工作区里的投资数据都在 `<workspace>/.dsh/invest/`：图表、策略、工作区自选、回测结果、客户端诊断 `client.log`，以及只放代理的 `settings.json`。

跨工作区共用的在 `~/.dsh/invest/`：设置（代理除外）、账户、全局自选、行情湖 `lake/`、派生缓存 `cache/` 与诊断日志 `logs/`。行情湖只有全机一份，不随工作区切换。

备份和迁移就是拷这两个目录，再加上 DSH 官方凭据域；交易所密钥不在工作区里。

读路径、订阅与各层缓存的分工见[数据链路](/data-flow)。
