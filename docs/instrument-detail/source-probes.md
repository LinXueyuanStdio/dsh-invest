# 详情数据来源探针（2026-11-20）

这份表只记录**实测**结果；没测过的写「待探」，不写成「支持」。
所有命令都是 `curl -sL --max-time 30` + `file`/`xxd`/行数统计，不贴大文件。

## 依赖决定

- 用户已于 2026-11-20 **批准**在 `dsh-invest-provider-cnindex` 新增 `xlsx`（SheetJS），
  并钉住版本、核对已知漏洞、写 `THIRD-PARTY-NOTICES.md`。
- 若以后撤回：CSI/CNI 官方文件整体不接，返回 `not-covered`；不引入 `fflate` 等替代依赖。

## 指数成分

| 来源 | 端点 | 实测 | 决定 |
|---|---|---|---|
| 东方财富 | `push2.eastmoney.com/api/qt/slist/get?secid=1.000001&spt=11&pz=6000&fields=f12,f13,f14` | HTTP 200；上证 2233、深成 500、创业板 100、科创综指 585、沪深300 300；板块 `90.BK0475` 42 | **已接** `eastmoney:index-constituents` / `eastmoney:board-members` |
| 中证官方 | `https://oss-ch.csindex.com.cn/static/html/csindex/public/uploads/file/autofile/cons/{code}cons.xls` | HTTP 200；`file` = **CDFV2 Microsoft Excel**（BIFF8，含 `D0CF11E0` 头） | Task 5；需要 `xlsx` |
| 国证官方 | `https://www.cnindex.com.cn/sample-detail/download-history?indexcode={code}` | HTTP 200；`file` = **Microsoft OOXML**（ZIP `504B0304`） | Task 5；需要 `xlsx` |
| 新浪 | `https://vip.stock.finance.sina.com.cn/corp/view/vII_NewestComponent.php?page=1&indexid=000300` | HTTP 200；GBK；40 行/页；沪深300 共 8 页（当前 40×8） | Task 6；最多 12 页；大指数 not-covered |
| FMP | `https://financialmodelingprep.com/stable/sp500-constituent` / `nasdaq-constituent` / `dowjones-constituent` / `etf-holdings?symbol=SPY` | 无 Key 时均 **401**（端点存在）；有 Key 待跑 | Task 7；无 Key 不接 |
| 上交所官方 | 待探（指数样本/全沪市名单） | 待探 | Task 8 |
| 深交所官方 | 待探（指数样本） | 待探 | Task 8 |
| 同花顺 | 待探（HTML/GBK） | 待探 | Task 8 条件 |

## 指数/板块 K 线

| 端点 | 实测 | 决定 |
|---|---|---|
| `push2his.eastmoney.com/api/qt/stock/kline/get?secid=1.000001&klt=101&fqt=1` | HTTP 200，`klines` 正常 | Task 19 `eastmoney.index` |
| `push2his.eastmoney.com/api/qt/stock/kline/get?secid=90.BK0475&klt=101&fqt=1` | HTTP 200，`klines` 正常（银行Ⅱ） | Task 19 `eastmoney.board` |
| `web.ifzq.gtimg.cn/appstock/app/fqkline/get?param=sh000001,...` | HTTP **501** WAF 页 | 不再作为市场页指数详情的主路径 |

## 个股 tab 数据

| 数据 | 候选端点 / reportName | 实测 | 决定 |
|---|---|---|---|
| 所属板块 | `slist spt=3` + `secid` | 待 Task 10 实测 | Task 10 |
| 资金流 | `push2his .../stock/fflow/daykline/get` | 待 Task 11 实测 | Task 11 |
| 研报 | `reportapi.eastmoney.com/report/list?qType=0&code=` | 待 Task 12 实测 | Task 12 |
| 龙虎榜/两融/股东户数/分红/大宗 | `datacenter-web` 候选 `RPT_DAILYBILLBOARD_DETAILS` / `RPT_RZRQ_DETAIL` / `RPT_HOLDERNUM_DET` / `RPT_SHAREBONUS_DET` / `RPT_BLOCKTRADE_STA` | 待 Task 13 实测 | Task 13 |
| 相关 ETF | `clist`/`slist` 待定 | 待 Task 17 实测 | Task 17 |

## 期权

| 端点 | 实测 | 决定 |
|---|---|---|
| `stock.finance.sina.com.cn/futures/api/openapi.php/StockOptionService.getStockName` | 待 Task 18 实测；需 Referer | Task 18 |
| `hq.sinajs.cn/list=CON_OP_*` / `CON_SO_*` | GBK；字段按 `a-stock-data` §9.1 | Task 18 |

## 备注

- 东财 `push2` 的 `clist` 在当前网络被 WAF 直接断连；`slist` 同一主机可用 —— 本计划的东财成分/板块都走 `slist`。
- 腾讯 K 线当前网络 501；指数/板块详情改用 `push2his`，这是本计划把 index/board 做成 venue 的直接原因。


## 最终结论（2026-11-20 收尾）

- 新浪新版 JSON 成分接口 `Market_Center.getHQNodeDataSimple?node=zhishu_<code>&num=5000`
  一次可取上证 2221 / 深成 500 / 创业板 100 / 上证50 50 / 中证500 500 行；000300 等
  返回空时回退旧 HTML 分页。**上证不再受 12 页上限影响。**
- 相关 ETF：Lixinger `POST /api/cn/index/tracking-fund`（`token` + `stockCode`）
  实测 000300 返回跟踪基金；按名称含 `ETF`/`交易型开放式` 且代码前缀 `15/16/5x`
  过滤，得到场内 ETF。需要 `LIXINGER_TOKEN`（用户 `.env` 已配置）。
- 已接：东财 `index-constituents` / `board-members` / `stock-sectors` /
  `stock-fund-flow` / `stock-research` / `stock-ownership` / `etf-holdings`；
  中证/国证官方文件；新浪成分回退 + 期权链；FMP 成分/ETF 持仓。
- 未接：SSE/SZSE/同花顺官方成分（公开端点未探通）、相关 ETF（无可验证端点）。
  上证由东财覆盖，深成/创业板由国证/新浪覆盖。
- 指数/板块 K 线：`eastmoney.index` / `eastmoney.board` 的 `push2his` 已实测并在
  e2e US-17d 中断言 `data-status=ready`。
- 天天基金 ETF 持仓：`fundf10.eastmoney.com/FundArchivesDatas.aspx?type=jjcc`，
  UTF-8 HTML，已验证 510050。
- 期权：`StockOptionService.getStockName` + `hq.sinajs.cn` 的 `OP_UP/OP_DOWN` 与
  `CON_OP_*`；GBK；只取近月每侧 5 档。


## Task 8 的最终口径（2026-11-20）

交易所**直连**的「指数成分」端点仍未探通；但官方指数编制机构文件已覆盖：

| 指数 | 官方文件 | 实测 |
|---|---|---|
| 上证 000001 | `oss-ch.csindex.com.cn/.../cons/000001cons.xls` | HTTP 200，470,528 B，BIFF8；`closeweight` 同样 200 |
| 上证50 000016 | 同路径 | 200，14,336 B |
| 沪深300 000300 | 同路径 | 200，67,072 B |
| 中证500 000905 | 同路径 | 200，108,544 B |
| 科创综指 000680 | 同路径 | 200，127,488 B |
| 中证1000 000852 | 同路径 | 200，213,504 B |
| 深成 399001 / 创业板 399006 | `cnindex.com.cn/sample-detail/download-history` | 200，OOXML |

因此 SSE/SZSE 指数成分的**官方来源**由 CSI（中证指数，SSE/SZSE 共同持股）与
CNI（国证）覆盖；同花顺直连不再必要。东财/新浪仍作为可用性与大名单的快速回退。
