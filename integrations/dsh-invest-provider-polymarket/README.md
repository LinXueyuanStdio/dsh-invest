# dsh-invest-provider-polymarket

把 **Polymarket 预测市场**接进 [dsh-invest](../../packages/dsh-invest) 的微内核:
活跃市场的标的目录、outcome 的 0–1 概率 K 线、自选快照与「简况」详情。

只有 host 半,没有浏览器半 —— 图表通过核心的 `/sources` 自动发现它。

## 为什么是独立包(而不是 ccxt)

CCXT 4.5.90 **确实**支持 Polymarket,而且是两条线:

| ccxt 入口 | 是什么 |
|---|---|
| `ccxt.polymarket` | Polymarket 的**永续合约**站(`api.perpetuals.polymarket.com`) |
| `ccxt.prediction.polymarket` | **预测市场**站(Gamma + CLOB):`fetchMarkets` / `fetchOutcomes` / `fetchOHLCV` / `fetchOrderBook` / 下单签名 |

本仓库的 `dsh-invest-provider-ccxt` 只消费 `ccxt.exchanges`(标准交易所类),
所以它今天把 `polymarket` 当成**一个永续交易所**来发现 —— 预测市场那一套
(事件 → 市场 → outcome、概率而不是价格、CLOB token id)不会出现在界面上。

预测市场也不是「又一个 K 线源」:

- 标的是 **outcome**(`Yes` / `No` / 候选人),不是一个交易对。ccxt 的统一符号
  (`BTC/USDT`)在这里没有对应物;
- 价格是 **0–1 的概率**;K 线要从 `(t, p)` 点聚出来,没有成交量;
- 目录的粒度是「事件里的市场」,搜索要按问题文本,不按币种。

所以这里按仓库的规矩(**一个上游源一个包**)直接走 Polymarket 的公开 REST:
`gamma-api.polymarket.com`(元数据)+ `clob.polymarket.com`(概率序列),出站全部
经宿主的 `EgressPort`(代理 / 并发闸 / 计量 / 超时)。

## 市场家族

预测市场是核心的独立市场家族:`family: 'prediction'`(非合约)+ `assetClass: 'prediction'`。
它不是伪装的现货 —— outcome 没有交易对、没有复权、没有保证金;身份与概率语义见
[`docs/architecture/21-prediction-venues.md`](../../docs/architecture/21-prediction-venues.md)。

## 标的写法

```
polymarket:<marketId>            ← 第一个 outcome(通常是 Yes)
polymarket:<marketId>.<index>    ← 第 index 个 outcome(0 起)
```

`marketId` 是 Gamma 的数字 id(如 `559652`),`index` 对应 `clobTokenIds` 的数组
下标。**不用 slug**:slug 在重名时会被上游改成 `<slug>-568` 这类形式,拿它当持久
身份会让已存的图某天指向另一个市场。可读性由目录里的 `description`
(`问题 · outcome`)提供 —— 图表图例与自选读的就是它。

```ts
// 例:2028 民主党提名的 Gavin Newsom 市场
'polymarket:559652'    // Yes
'polymarket:559652.1'  // No
```

## 四个切面

| 切面 | 做什么 | 关键取舍 |
|---|---|---|
| `catalog` | 按 24h 成交额排序的前 3 页(300 个市场、约 600 个 outcome) | Gamma 单页上限 100;再多会让图表预注册的标的表变成几 MB |
| `history` | `60m` / `4h` / `1d` / `1w` / `1M` 的概率 K 线 | 上游只接受 ≤15 天窗口;按 15 天切片、从 `to` 往过去走 |
| `snapshot` | 最新概率、24h 涨跌、24h 成交额 | 与目录同一次读取;`changePct` 只给第一个 outcome |
| `detail` | 简况:结果、概率、结算时间、全部 outcome、结算规则 | 一次 `GET /markets/<id>` |

**没有** `execution`:CLOB 下单要钱包签名(L1 私钥 + L2 API Key),属于交易面,
不在这版的能力声明里。界面上因此不会出现一个点不动的下单按钮。

### K 线怎么来的

`prices-history` 给的是 `{history:[{t,p}]}`:某一刻的中间价,**没有 OHLC、没有
成交量**。所以:

- 桶内 `open` = 第一个点、`close` = 最后一个点、`high/low` = 极值;
- `fidelity` **必须比周期细**(60m → 5 分钟点、日线 → 60 分钟点 …)。按「fidelity = 周期」
  取值时一个桶只有一个点,每根 K 线都是 `O=H=L=C` 的十字星;Vela 不画零振幅蜡烛 ——
  表现是图例有 OHLC、价格轴也对,画面却是空的(2026-11-17 的实测事故);
- `volume` 不填(上游没有这个数;补 0 会被画成「零成交」);
- 日线桶是 `00:00 UTC`,周线是周一,月线是 1 日 —— 与核心的日界约定一致;
- 空页是合法页:上市前 / 还没成交 → `{ bars: [] }`,不是 502。

⚠️ 概率是**阶梯**:一个小时内价格没变时,那根蜡烛就是零振幅,Vela 不画它。所以蜡烛图
上会有一些「空档」,那是价格真的没动,不是缺数据。看连续曲线请切到 `Line` / `Step line`
(图表顶栏的样式菜单);我们不会为了让每根都画满而伪造 high/low。

## 验证

```bash
pnpm --filter dsh-invest-provider-polymarket run check:all
# 真实网络冒烟(读目录 + 读一段真实概率序列;会打印解析结果,不打网络的使用例不受影响)
pnpm --filter dsh-invest-provider-polymarket run smoke:network
```

单测用假的 `fetchJson` 端口,不触网;`check:all` 里的 `verify:pack` 检查
`pnpm pack` 的内容(源码 / 脚本 / sourcemap 不进包)。

## 许可

MIT。数据来自 Polymarket 的公开 API,与 Polymarket 没有隶属关系;详见
[THIRD-PARTY-NOTICES.md](./THIRD-PARTY-NOTICES.md)。
