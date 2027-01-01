<p align="center">
  <img src="https://raw.githubusercontent.com/LinXueyuanStdio/dsh-invest/main/integrations/dsh-invest-provider-finnhub/icon.svg" width="80" height="80" alt="">
</p>

<h1 align="center">dsh-invest-provider-finnhub</h1>

<p align="center">
  <a href="https://www.npmjs.com/package/dsh-invest-provider-finnhub"><img alt="npm" src="https://img.shields.io/npm/v/dsh-invest-provider-finnhub?label=npm&amp;color=4d6bfe"></a>
  <a href="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml/badge.svg"></a>
  <a href="https://github.com/LinXueyuanStdio/dsh-invest/blob/main/integrations/dsh-invest-provider-finnhub/LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-2f6f4f.svg"></a>
</p>

[Finnhub](https://finnhub.io/) 提供股票、外汇和加密货币行情，以及公司基本面、盈利预期和另类数据。本包接入三个市场、107 个数据集、公告下载和逐笔成交推送。

## 安装与配置

```bash
pnpm add dsh-invest-provider-finnhub
```

[注册 Finnhub](https://finnhub.io/register) 后，在[控制台](https://finnhub.io/dashboard)复制 API Key，粘贴到提供商设置并保存，或在工作区 `.env` 中设置 `FINNHUB_API_KEY`。可用接口以[账户权限](https://finnhub.io/docs/api)为准，调整插件的 `plan` 只能改变本地限流。

## 市场与标的

| venue | 市场 | 标的写法 | 切面 |
|---|---|---|---|
| `finnhub` | 美股 | `AAPL` / `BRK.B` | 目录 / K 线 / 报价 / 详情 / trades |
| `finnhub.forex` | 外汇 | `OANDA:EUR_USD` / `EUR_USD` | 目录 / K 线 / trades |
| `finnhub.crypto` | 加密 | `BINANCE:BTCUSDT` / `BTCUSDT` | 目录 / K 线 / 简况 / trades |

## 请求设置

| 字段 | 说明 |
|---|---|
| `FINNHUB_API_KEY` | 设置页或工作区 `.env`。认证头 `X-Finnhub-Token`，不进 URL。 |
| `plan` | `free` / `basic` / `premium`，对应 60 / 150 / 300 次/分；注册期读取，改档需重载插件。 |

## 数据面

- **行情**：全量美股目录、分钟与日线（周/月由日线聚合）、实时报价、外汇与加密目录/K 线。
- **详情**：个股新闻、公司简况（免费版 + 付费版合并）、币种简况。
- **dataset**：公司档案、财报与一致预期、股东与内部人、基金/ETF、债券、宏观、另类数据、全球公告搜索、AI Copilot 等 107 个端点。端点、参数和预估档位见 [ENDPOINTS](https://github.com/LinXueyuanStdio/dsh-invest/blob/main/integrations/dsh-invest-provider-finnhub/src/shared/endpoints.ts)。
- **动作**：`research.finnhub.download_filing` 把全球公告原文写到工作区 `.dsh/invest/filings/`。
- **推送**：`trades`，`wss://ws.finnhub.io`，30 秒心跳，支持退订。

## 请求预算和异常

同一插件实例按 API Key 共享 HTTP 预算。行情、目录、详情、dataset、公告下载及静态文件跳转都计入。
各档按上表的 60 秒滑窗限制请求，同时每秒最多 30 次、在途最多 6 次、等待最多 32 次和 5 秒。
收到 HTTP 429 或明确的限额响应后，该 Key 冷却 60 秒。强制刷新同样受限。
这些是本地保护上限，实际授权以账号为准。不同进程不共享计数，共用账号时要合并规划额度。

持仓查询（如 `finnhub:etf-holdings` 传 `{"ticker":"SPY"}`）要求 `holdings` 数组，
空数组表示没有记录。缺少数组或上游返回错误对象时报告失败。美股 ETF 详情通过
`instrument:etf-holdings` 读取，非空列表必须有可映射的代码和名称。
选源时按当前工作区和启动环境检查 Key。未配置时跳过该候选。旧核心无参探测时保留候选，
由实际读取按工作区核实，缺少 Key 返回 `unconfigured`，不会发出请求。

各接口在投影前校验响应容器、行标识或时间序列列长。原始对象保留扩展字段，数组装入 `rows`。
预期列表允许空数组，时间序列按 `no_data` 处理无数据。缺容器、行结构异常或返回错误对象时报告
`upstream-error`。逐笔按列对齐后转为行，新闻稿和新闻室分别读取 `majorDevelopment` 和 `data`。

离线用例 `tests/datasets-contracts.spec.ts` 覆盖 107 个接口的合成样本、缺字段、错误分类和适用的空表及参数。
字段依据 [Finnhub OpenAPI](https://github.com/Finnhub-Stock-API/finnhub-go/blob/master/api/openapi.yaml)
和[官方接口说明](https://finnhub.io/docs/api)。开放式指标表只检查外层对象。实际返回字段、未覆盖标的的空值形式、
各账号的可用端点和额度仍须分别用有权访问的 `FINNHUB_API_KEY` 验证。

## 限制

- 免费档 60 次/分钟；K 线、财报、预期、基金、债券、逐笔、AI 等端点需要付费档，403 会显示成
  `not-covered` 并指向套餐。
- dataset 单份载荷 ≤ 512 KiB（`finnhub:transcript`、`finnhub:financials-reported` 和 `finnhub:ai-chat` 为 1 MiB）。
  大端点限制日期窗口与行数。投影后由宿主按 UTF-8 字节数检查，超限整体失败。
- 加密目录聚合 40 家交易所、外汇全量（上限 100 家）；其余交易所用 `finnhub:crypto-symbols` /
  `finnhub:forex-symbols` 单点读。
- 新闻免费档只覆盖最近一年；财报惊人免费档最近 4 季、财报日历 1 个月。
