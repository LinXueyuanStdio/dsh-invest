# dsh-invest-provider-kalshi

把 **Kalshi 预测市场（事件合约）** 注册进核心 `dsh-invest`。

装上它，宿主多出一个行情源：

```text
venue:  kalshi   （catalog + history + quote + detail + stream + execution；图表里写 kalshi:KXBTCD-26NOV2817-T58999.99）
```

五个行情切面包括**目录**（活跃、非组合市场）、**概率 K 线**（1h 原生 / 1d 本地聚合）、
**批量报价**（买一 / 卖一 / 最近成交）、**简况**（结算规则、结算时间、行权价）和**盘口与逐笔成交**。

卸掉它，图表里就没有 `Kalshi` 这个源，自选里它的行没有价；其它界面不受影响。

## 三条必须先知道的事

1. **公开行情、不需要 key。** 目录、K 线、单市场详情、盘口都在
   `https://api.elections.kalshi.com/trade-api/v2` 下免认证可读（2026-11-28 实测 200）。
   本包**只带一个 UA**，不读凭据、不碰 `KALSHI-ACCESS-*`。
2. **仅支持本地模拟盘。** 实盘交易要 `RSA-PSS(SHA256)` 签 `ts + METHOD + path` 并带
   `KALSHI-ACCESS-KEY-ID` / `-TIMESTAMP` / `-SIGNATURE` 三个头（ROADMAP §5.1 记了形状）。
   `paper:kalshi:prediction` 按美元模拟买卖 YES 合约，只盯市，不自动兑付。
   线上每 3 秒轮询盘口与最近 1000 笔场内成交，按同价前方数量估计排位。超出窗口的成交可能遗漏。
3. **价格就是概率。** `yes_bid_dollars` / `yes_ask_dollars` / `last_price_dollars` 都是
   **美元字符串**（`"0.9100"`），0–1 之间的这个数既是价格也是概率。不要把它当币价做
   缩放：`1.0` 表示市场认为「一定发生」，`0` 表示「一定不发生」。

## 它接什么

| 面 | 上游 |
|---|---|
| 目录 | `GET /markets?status=open&mve_filter=exclude&limit=100&cursor=…` |
| 历史 | `GET /series/{series}/markets/{ticker}/candlesticks?start_ts&end_ts&period_interval=60` |
| 报价 | `GET /markets/{ticker}`（每只一次） |
| 盘口 | [GET /markets/{ticker}/orderbook](https://docs.kalshi.com/api-reference/market/get-market-orderbook) |
| 逐笔成交 | [GET /markets/trades](https://docs.kalshi.com/api-reference/market/get-trades)，排除大宗交易 |
| 简况 | 同一个 `GET /markets/{ticker}` |

`series` 从 market 详情的 `event_ticker` 推：`KXBTCD-26NOV2817` → `KXBTCD`（第一个 `-`
之前的段）。market 详情里**没有** series 字段，这是上游的形状，不是我们的近似。

### 目录为什么带 `mve_filter=exclude`

上游把「多条合约拼成一个组合」的 multivariate 市场也列在 `/markets` 里，ticker 以
`KXMVE` 开头，title 是一长串拼接条件。**2026-11-28 实测：不带 `mve_filter=exclude` 时，
`status=open` 的前 1000 个市场全部是 `KXMVE…`（100/100、1000/1000 都是）** ——
只做本地前缀过滤，目录会是空的。所以请求带上游的过滤参数，本地再过一遍
`KXMVE` 前缀与 `status !== 'active'`（上游若忽略参数，契约仍成立）。

目录读 **3 页 × 100**，短页/无 cursor 就停。不在目录里的市场仍可按 ticker 画图 ——
历史只按标的自己回数，不依赖目录。

### 为什么没有日线 `period_interval=1440`

`period_interval=1440` 实测**恒回空数组**；`1` 与 `60` 可用。所以：

- `1h` = 上游原生 60 分钟桶，`eventTime` = `end_period_ts − 1 小时`（上游给的是**区间
  结束**时刻，bar 的契约时刻是**开盘**）；
- `1d` = 本地由 1h 聚：open = 当天第一根的开盘、high/low = 全天极值、close = 最后一根
  的收盘、volume 求和、openInterest 取当天最后一个已知值，`eventTime` = **`00:00 UTC`**
  （核心对所有市场的日线都用这个口径）。

不声明 `1m`：预测市场是阶梯价，分钟级只剩噪音与请求量。

### 空桶不造零振幅假 K 线

上游对「这一小时没有成交」的桶会给 `price: { previous_dollars }`，**没有 OHLC**。
本包**跳过**这种桶（记进 `CandlePage.empty`），而不是把四个价格都填成
`previous_dollars`：零振幅的蜡烛 Vela 什么都不画，却会污染日线聚合出来的开收盘。
跳过之后 1h 图上会出现空洞 —— 那是「这一小时没有成交」的事实。

## 价格口径（报价）

| 字段 | 取值 |
|---|---|
| `price` | 买一/卖一**中间价**（两侧都 > 0 且卖一 ≥ 买一时）；否则退 `last_price`（> 0）；再退 `previous_price`（> 0）；都没有 → 放 `missing` |
| `prevClose` | 只在 `previous_price > 0` 时给（上游的 `0.0000` 是「还没成交过」，当昨收会让核心算出 +∞%） |
| `cells.bid` / `.ask` / `.last` | 三个美元价，原样 |
| `cells.trade-volume` / `.open-interest` | 合约张数（不是美元成交额） |

`cells.volume` **不能**叫 `volume`：它在核心的 `BASE_QUOTE_FIELDS` 里，会被 `cells` 的
过滤丢掉（列在菜单里、永远显示 `—`）。

批量报价**没有**上游批量端点：每只标的一次 `/markets/{ticker}`，一次最多 10 个并发。
所以 `caps.batch` 刻意不声明 —— 上游没有「单次最多 N 只」这回事，写一个数就是撒谎。
未覆盖的 id（404 / 写不对）放 `missing`，不抛整批错；429 / 5xx 才抛（那批的共同条件，
吞掉会让自选少一行而没有可重试的说明）。

## 标的形式

ticker 就是上游的 market ticker 原文，**允许小数点**（行权价写进代码）：

```text
KXBTCD-26NOV2817-T58999.99      （BTC 日线，行权价 58999.99）
KXNBATOTAL-26NOV27NOPLAC-198    （一场比赛的总分盘）
KXESOCCERGAME-26NOV280219TRINGIGI-TRIN
```

语法是 `^[A-Z0-9][A-Z0-9.-]*$`，大小写不敏感（读的时候折成大写）。**不要**用
`event_ticker` 当 ticker：一个 event 下几十个合约（不同行权价 / outcome）必须能分开画图。

## 分页与错误

上游单次 candlesticks 请求**最多 5000 根**（400 的正文：`max candlesticks: 5000`；
实测 5000 小时可、5001 回 400）。所以窗口按 5000 根切段，从 `to` 往过去走：

1. 解析 → 升序；
2. 按 `eventTime` 去重，保留**最后**一条（段边界可能共享同一根）；
3. `1d` 时先聚成日线；
4. 裁到 `[from, to]` 闭区间；
5. 还多于 `limit` 时取**尾部** `limit` 根（离 `to` 最近的那一页）。

取头部会让图表第二页什么都没加；忽略 `to` 会让「往左拖」永远停在一页上。
窗口里一根都没有是**合法的一页**（`{ bars: [] }`），不是错误。

| 情况 | 折成 |
|---|---|
| 404（市场 / series 不存在） | `not-covered` |
| 429 | `rate-limited` |
| 5xx / 400 / 形状不认识 | `upstream-error` |
| 200 但窗口内没有 K 线 | 空页（不抛） |
| 报表里的 404（quote） | 该 id 进 `missing` |

`from > to` 是 `bad-args`，`classifyError` 把它折成 `not-covered`（用户写错了，不重试）。

## 它不接什么

- **不发实盘订单**。未接入的切面有
  `lake`（合约几天就结算，回填价值低）、`snapshot`（全市场快照要翻很多页，自选走
  `quote` 已经够）。
- **不碰 `KXMVECROSSCATEGORY-*`**：组合市场没有可交易的单一问题，已在目录剔掉；
  直接按 ticker 读它们会走 `not-covered`/空页（上游的组合市场 ticker 有时 404）。
- **不缓存 bar**：内存 LRU、单飞、落盘回退、湖热读都在宿主。只缓存
  `ticker → series` 这条推导（它不随行情变）。

## 验证

```bash
pnpm --filter dsh-invest-provider-kalshi exec vitest run tests/conformance.spec.ts
pnpm --filter dsh-invest-provider-kalshi run check:all
```

2026-11-28 的真实读取（`to` 按核心的算法取到当前 bar 的末尾）：

- 目录 **300 行**（3 页 × 100，组合市场 0 条；不带 `mve_filter=exclude` 时首批
  100 条全是组合）；
- `KXBTCD-26NOV2817-T58999.99` 的 1h **8 根**（11-27 21:00 → 11-28 04:00 开盘，
  合约前一天 21:00 才开的盘）；最后一根是形成中的 `O/H/L/C = 0.90/0.91/0.90/0.90`、
  `volume 4638.30`（不取到当前 bar 末尾时它不出现 —— 上游按 `end_period_ts` 给桶）；
- 同一合约的报价：`yes_bid 0.9000` / `yes_ask 0.9100` / `last 0.9000` →
  `price 0.905`、`prevClose` 缺席（`previous_price` 是 `0.0000`）；
- `1d` 由同一批 1h 聚出两天：11-27 `O/H/L/C = 0.82/0.86/0.77/0.86`、
  `volume 33613.61`；11-28 `0.87/0.94/0.87/0.90`、`volume 26908.37`；
- 简况：标题 `Bitcoin price on Nov 28, 2026?`、行权价 `≥ 58999.99`、结算时间
  `2026年11月28日 22:00 UTC`、规则段就是上游 `rules_primary` 原文。

## 与核心的许可边界

核心 `dsh-invest` 是 MIT，本包也是 MIT。`dsh-invest` 只作为 `peerDependencies` 引用，
不随本包分发；本包零运行期依赖。

`Kalshi` 是 Kalshi 的商标。本包只是引用这些名字来标识数据，与 Kalshi 没有隶属、代理或
背书关系。上游没有对本包的 SLA；请低频读取，不要抓取后再分发。
