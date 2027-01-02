<p align="center">
  <img src="https://raw.githubusercontent.com/LinXueyuanStdio/dsh-invest/main/integrations/dsh-invest-provider-sina/icon.svg" width="80" height="80" alt="">
</p>

<h1 align="center">dsh-invest-provider-sina</h1>

<p align="center">
  <a href="https://www.npmjs.com/package/dsh-invest-provider-sina"><img alt="npm" src="https://img.shields.io/npm/v/dsh-invest-provider-sina?label=npm&amp;color=4d6bfe"></a>
  <a href="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml/badge.svg"></a>
  <a href="https://github.com/LinXueyuanStdio/dsh-invest/blob/main/integrations/dsh-invest-provider-sina/LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-2f6f4f.svg"></a>
</p>

把**新浪财经的全球行情快照**注册进核心 `dsh-invest` 的发现页数据面。

装上它后，可通过 `market:global` 场景订阅以下快照。

```text
dataset:  sina:global   （上证 / 恒生 / 纳指 / 韩综 / 日经 / 布伦特 / 纽约金）
```

以下历史行情通过 K 线 venue 提供。

```text
venue:    sina.futures   （期货 / 贵金属的日线；id 与 sina:futures / sina:metals 的资产 id 一致）
venue:    sina.index.world （美元指数 DINIW，读取新浪外汇日线，按日线合成周线和月线）
```

另有三个新浪行情 venue，复用同一套 `getKLineData` 的 1 分钟到周线：

- `sina.cn`：沪深 A 股（目录 `hs_a`）
- `sina.cn.etf`：沪深场内基金（目录 `etf_hq_fund`，按 ETF 代码段过滤）
- `sina.cn.index`：沪深常见指数（静态种子；新浪没有稳定的全量指数节点）

`sina.cn` 的 1 分钟线带成交额；ETF 与指数 venue 的 `history` 分别声明
`etf:cn` / `index:cn` 平面。

`sina.futures` 提供 `catalog` 与 `history` 两个切面：目录是 `src/shared/futures.ts` 里那张
显式认过的连续合约表（不联网）；K 线中金所与国内商品走
`InnerFuturesNewService.getDailyKLine`，外盘走
`GlobalFuturesService.getGlobalFuturesDailyKLine`；上游只有日线，周/月由本包从
日线聚合。行情页的期货/黄金详情靠它画图，快照仍走 dataset。

A 股大盘的 `market:futures-closes` 通过 `sina:futures-closes` 复用期货日线。传 `symbol` 为 `a50`、`ym`、`t` 或 `ts`，返回最近最多 270 个交易日的日期和收盘价。最短更新间隔和缓存均为一小时，与详情日线共用出站主机。

`market:signal-minutes` 对应 `sina:signal-minutes`。例如 `{"symbol":"a50"}` 返回 `symbol` 和最新交易时段的 `points`，每点有北京时间 `date`（YYYY-MM-DD HH:mm）与数值 `value`。支持上述四个期货、`USDCNY`、`GC001`、`000001`、`000016`、`399296` 和 `turnover`。两市成交额以元累计，沪深两路按分钟取交集。海外期货沿用上游单场时段，人民币凌晨报价归入前一交易时段。缓存与轮询下限均为 60 秒。

`market:reverse-repo-closes` 绑定 `sina:reverse-repo-closes`，无参数，返回沪市隔夜逆回购 GC001 最近 120 个交易日的收盘利率，缓存和轮询下限为一小时。以上三个数据集在插件内按主机共享请求预算，每 5 秒最多 8 次、最多 5 个在途，超限直接返回限流，遇 HTTP 429 后该主机冷却 60 秒。

行情页的 `market:futures` 场景优先使用 `sina:futures`。快照与目录共用代码表，
一次请求包含 79 个国内主连和 30 个海外品种。伦敦金银现货只进贵金属快照。
`gsi` 是广期所工业硅，`si` 是纽约银。纽约铜按新浪原值显示，单位为美分/磅。
快照缺行时，`unavailable` 保留缺失品种的 id。

首页「全球机会」由 `dsh-invest-home` 渲染，订阅行情插件声明的 `market:global` 场景。
新浪和腾讯都可提供整帧，实际来源见 `source`。卸载本包后，仍可选用已安装的腾讯源。

## 它接什么、不接什么

**接**：`hq.sinajs.cn` 的 `list=` 批量报价 —— 只读**数值字段**与行情时间；
另外两条期货日线端点（`stock2.finance.sina.com.cn/futures/api/jsonp.php` 的
`InnerFuturesNewService` / `GlobalFuturesService`）—— 只给 `sina.futures` 的
history 切面用，不进 dataset。

**也接**：`finance.sina.com.cn/realstock/company/<symbol>/{qfq,hfq}.js` 的复权因子
（`sina:adjust-factor`）。它不是 JSON 文件：形如 `var sh600519qfq={…}`，末尾还挂着
一段 base64 块注释。本包按 `binary: true` 取字节、自己按「第一个 `{` 到配平处」截，
所以不依赖上游把文件写成合法 JSON。

**覆盖差异**　新浪可覆盖全部七个资产，腾讯可覆盖其中五个。每帧只使用同一个源，
缺失项放在 `unavailable`，页面按资产 ID 显示相应的缺失状态。

## 行业与概念板块

`sina.board` 使用新浪原始节点代码，行业以 `new_` 开头，概念以 `gn_` 开头，保留大小写。两个场景都接收 `board` 参数。

- `instrument:board-quote` 绑定 `sina:board-quote`，从新浪行业和概念榜读取板块均价、涨跌幅、成交额和领涨股。缓存 60 秒。均价按元展示。
- `instrument:board-members` 绑定 `sina:board-members`，通过 `Market_Center.getHQNodeDataSimple` 按节点查询成分股，缓存 10 分钟。名单只代表本次查询时新浪返回的成员。

在新浪 `CN_MarketDataService.getKLineData` 上测试 `new_dzxx` 和 `gn_hwqc`，日线和 1 分钟线均返回空值。当前仅注册报价能力，详情页不绘制板块分时或 K 线。

## 复权因子（`sina:adjust-factor`）

参数：`ticker`（6 位，或带 `sh` / `sz` / `bj` 前缀）、`kind`（`qfq` 缺省 / `hfq`）。
载荷里 `mode` 说明用哪套算式，**两套不能混**：

| mode | 场景 | qfq | hfq |
|---|---|---|---|
| `stock` | 个股 | `价 ÷ factor` | `价 × factor` |
| `fund` | ETF / LOF | `价 ÷ split − dividend` | `(价 + dividend) × split` |

个股传错方向不会报错，只会把历史价格整体放大或缩小几倍。基金每行同时带
`split`（份额折算比例，`s`）与 `dividend`（每份累计分红，`u`）；`factor` 在基金口径下
恒为 1。北交所没有因子文件（404 → `not-covered`）；`data` 为空也是 `not-covered`。

## ETF 期权链（`sina:option-chain`）

参数：`underlying`（510050 / 510300 / 588000 / 510500）、`month`（`YYYY-MM`，或 `all`
取前 8 个月；缺省近月）、`count`（每侧档数 1–10，缺省 5）。

- 每行是 T 型报价的一档：`code` / `name` / `month` / `type` / `strike` / 最新价 / 持仓 / 成交量，
  以及同一合约的 `delta` / `gamma` / `theta` / `vega` / `ivPct`。
- **希腊字母的行权价必须与报价一致**：对不上时整组不返回（不贴别人的 Delta）。
- `month=all` 一次取前 8 个月；每多一个月是 3 次上游请求，所以更远的月份请点名要。
- 月份列表为空或不包含所选月份时返回 `not-covered`。月份字段缺失、类型错误或非空列表中没有可解析的月份时返回 `upstream-error`。
- `month` 写法不对时在请求前返回 `bad-args`。

## 载荷

```json
{
  "quotes": [
    {
      "id": "sse",
      "price": 3587.8317,
      "previousClose": 3584.5794,
      "open": 3596.5501,
      "high": 3596.5501,
      "low": 3560.4494,
      "change": 3.2523,
      "changePct": 0.09073,
      "marketTime": "2026-11-18 15:35:59"
    }
  ],
  "unavailable": []
}
```

| 字段 | 说明 |
|---|---|
| `id` | `sse` / `hangSeng` / `nasdaq` / `kospi` / `nikkei` / `brent` / `newYorkGold` |
| `price` | 最新价；上游给不出正数时整行进 `unavailable` |
| `previousClose` / `open` / `high` / `low` | 上游没有这一格时 `null`，**不补 0** |
| `change` / `changePct` | 涨跌额 / 百分数（`-0.91` = −0.91%） |
| `marketTime` | 上游的日期 + 时间原样拼接；恒生/纳指没有这一格时省略 |
| `unavailable` | 这次没解析出有效行情的资产 id；界面画灰行，不把整张卡说成失败 |

**没有中文名**：上游是 GBK，中文名会乱码；标签由界面按 `id` 自己写。

## 参数

没有参数。任何 `params` 都会得到 `bad-args` —— 这个 dataset 的身份就是
「七个固定资产」，让调用方传 `symbols` 会把它变成第二个报价接口。

订阅 `market:global` 时传空参数 `{}`。

## 失败语义

| 情况 | 结果 |
|---|---|
| 响应里没有 `hq_str_` 行 | `upstream-error`（**不**当空表） |
| 有行但**所有**资产都解析失败 | `upstream-error`（接口结构变了） |
| 部分资产缺失/坏行 | `quotes` + `unavailable`（200，部分可用） |
| HTTP 429 | `rate-limited`，指数成分 JSON 接口被限流时不再尝试分页入口 |
| 其它 HTTP 非 2xx / 网络失败 | `upstream-error` |
| 带任何参数 | `bad-args` |

## 数据完整性

- 上证用 A 股格式（`name, open, prevClose, price, high, low, …, date, time`）；
- 恒生/纳指用 `name, price, change, changePct`，昨收由 `price - change` 推出；
- 韩综/日经用 `name, price, change, changePct, …, date, time, open, prevClose, high, low`；
- 国际期货用 `price, …, high, low, time, prevClose, open, …, date, name`；
- 数值统一保留 6 位小数；`0` 不是「缺失」，但价格/昨收为 0 视为不可用。

四条列序来自 2026-11-18 的真实响应，`tests/` 用 fixture 钉住；上游改列序时先红。

## 轮询

`minIntervalMs` / `cacheTtlMs` 都是 10s（全球行情卡按 10s 刷新）。
核心地板是 5s，这里显式声明是为了让 `/datasets` 的投影可读，而不是靠默认值。

## 安装

```bash
pnpm add dsh-invest-provider-sina
```

## 许可

MIT。上游端点是公开接口，没有 SLA；使用前请自行确认服务条款。


## 指数成分

`Market_Center.getHQNodeDataSimple?node=zhishu_<code>&num=5000` 优先（JSON，一次全量；
上证 2221 行）；空数组/结构不认时回退 `vII_NewestComponent.php` 的 GBK 分页，最多
12 页，绝不截断。分页入口返回 404、410 或明确标注共 0 页时返回 `not-covered`。
分页响应成功却没有可解析的成分行时，整次读取返回 `upstream-error`，避免缓存残缺名单。

不同页出现同一成分代码时，保留第一次出现的行，返回 `partial: true` 和跨页去掉的行数
`duplicateCount`。用这份数据计算指数权重前需要核实覆盖范围。2026 年 12 月 31 日
复核沪深 300（`000300`）时，JSON 入口返回空数组，分页入口的 8 页共 300 行中有
10 行跨页重复，去重后保留 290 个代码。
