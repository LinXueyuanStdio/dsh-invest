# 21 · 预测市场数据源怎么接入

> 回答一个问题:**预测市场这一类数据源,应该落在哪一层、用哪些词汇、按什么规则
> 命名**。以 Polymarket 为第一个实现,但规则对 Kalshi / Manifold / `ccxt.prediction.*`
> 同样成立。
>
> 前置阅读:[17 数据源插件](./17-data-source-plugins.md)、[06 插件契约](./06-plugin-contract.md)、
> [`writing-dsh-invest-provider`](../../.dsh/skills/writing-dsh-invest-provider/references/02-provide-data/venue-manifest.md)。

## 0 · 一句话

预测市场**不是新的注册面**,也不是「又一个 K 线源」。它是:

- 核心词汇里的一个新**市场家族**(`family: 'prediction'`)与一个新**资产类别**
  (`assetClass: 'prediction'`);
- 数据面上沿用现有的四个数据切面(`catalog` / `history` / `snapshot` / `detail`);
  实现里另有 `stream`(CLOB 的 `orderbook` / `trades` 推送)、`lake`(概率 K 线回填)、
  `quote`(自选批量报价)与**只含 paper 的 `execution`** —— 它们都是既有切面,不是新注册面
  (`integrations/dsh-invest-provider-polymarket/src/shared/manifest.ts`)。

它真正与别的源不同的只有两处:**身份是 outcome(不是交易对)**、**价格是概率
(不是价格)**。核心补的是这两处的词汇,provider 负责传输与解析。多出来的不是接口,
是数据语义。

## 1 · 身份:outcome 是第一公民

一个预测市场里有 N 个 outcome(通常是 Yes/No,也可能有多个候选人)。可交易的
**不是市场,而是 outcome**:每个 outcome 有自己的 token 与 0–1 的成交价。

```
venue          一个预测市场平台(Polymarket / Kalshi)
market         provider 定义的「市场/事件」句柄(数字 id、conditionId、slug…)
outcome        市场里的一个结果(Yes / No / 候选人名)
```

身份 = `venue + market + outcome`,落在 `Venue:TICKER` 里的 ticker 部分。**ticker 由
provider 定义,核心不解析它** —— 与其它 venue 完全一致。但 provider 必须保证:

1. **稳定**:同一个 outcome 的 ticker 跨请求、跨版本不变(上游改 slug 时也不能变);
2. **可往返**:能从 ticker 回到 token id / 上游请求;
3. **唯一**:一 ticker 一 outcome,不靠顺序或上下文消歧。

Polymarket 的实现用 `<marketId>.<outcomeIndex>`(如 `559652` / `559652.1`):数字 id
稳定、不看 slug;可读性由 catalog 行的 `description`(问题 · outcome)提供。

### 为什么不是 `spot`

把事件合约写成 `family: 'spot'` 能跑,但身份是错的:现货/永续的市场身份会参与
自选涨跌、市场选择器、执行器市场键、湖的目录分键。预测的 outcome **没有**交易对、
没有报价币、没有复权、没有保证金 —— 它只有「概率」和「结算」。`prediction` 家族因此是
**非合约家族**(不带 `ContractSpec`):它不是衍生品,买的是当下的一份 outcome 代币。

核心因此只加了两行词汇:

- `MARKET_FAMILIES` += `prediction`;
- `NON_CONTRACT_FAMILIES` += `prediction`(于是 `marketKey('prediction') === 'prediction'`,
  `marketOfKey('prediction')` 也认)。

`marketType`(展示用的粗分组)沿用 `spot`;`assetClass: 'prediction'` 才是筛选与图标
读的那一轴。

## 2 · 数据面的各切面要兑现什么

下面四节是**数据语义**（catalog / history / snapshot / detail）；`stream` / `lake` / `quote`
与 paper 执行不改变这些语义，只是同一份 outcome 身份的其它读法。

### 2.1 catalog:一行一个 outcome

- 一行一个 outcome,`type: 'prediction'`,description = `<问题> · <outcome>`;
- **按上游成交额取 top-N,并把 N 写进 provider 的常量与 README**。预测市场的全量市场
  是几千到几万条,全量目录会让图表预注册的标的表变成几 MB;截断必须是有意为之,
  并且「不在目录里的市场仍可按已知 ticker 读历史」;
- 一次请求 = 一个上游分页;短页/空页是**合法的停止条件**,不是错误;
- 目录行不带价格也能列出来 —— 价格是 snapshot 的事。

### 2.2 history:概率序列 → bars

上游通常只给 `(t, p)` 点(没有 OHLC、没有成交量)。provider 必须:

- **采样粒度细于周期**。按「粒度 = 周期」取值时一个桶只有一个点,每根都是
  `O=H=L=C`;Vela 不画零振幅蜡烛 —— 图例有 OHLC、价格轴也对,画面却是空的
  (2026-11-17 的实现事故)。测试钉住 `fidelity * 60_000 < barMs`;
- 桶按 **UTC**:分钟/小时向下取整,日线 `00:00 UTC`,周一/月一是周/月桶起点;
- 上游有限制(例如「一个请求最多 15 天」)就**切片**:从 `to` 往过去走,单页仍然是
  「紧邻 `to` 的那一页」,tail 截断;
- 空页是空页(`{ bars: [] }`),不是 502;不为了让图好看去伪造 high/low;
- 成交量缺席就**保持 `undefined`**,补 0 会被画成「零成交」。

概率是**阶梯**:价格没变的那些小时天然是零振幅,蜡烛图上会有空档 —— 这是真实数据。
README 里写清楚,并建议用户切到 Line / Step line(图表样式菜单)。

### 2.3 snapshot:概率的 24h 涨跌

- `price` 是概率(0–1),不是价格;
- `changePct = delta / 前值`;**不要**把 YES 的 delta 套到 NO 上(方向会反) ——
  Polymarket 的实现只给第一个 outcome 的 `changePct`,其余留空;
- `quoteVolume` 有就给,没有就省略。

### 2.4 detail:问题与结算规则

预测市场没有「公司概况」,有用的是另一组事实:问题原文、各 outcome 的概率、结算
时间、结算规则、当前状态。这些放进 `profile` 的 facts / table / text 三段即可,
不需要新的 section 类型(Polymarket 的 `detail` 只声明 `profile` 一个 section)。

- `depth`:有盘口就接,但**不要伪造**。Polymarket 的盘口走 `stream` 的 `orderbook`
  通道(CLOB WS),不在 detail 里;没有推送时详情面板按 tab 过滤/模板隐藏
  (见 `docs/instrument-detail/arch.html`);
- 结算时间按 **UTC 显示并标注**,避免同一份市场在两个人的面板上显示成两个时间。

## 3 · 结算不是核心事件

预测市场会「到期 → 归 1/归 0」,但核心**不建模结算**:没有到期行权价、没有交割流程。
上游给的 resolution time/规则是**展示数据**,放 detail 与目录描述里。等真的需要
「到期提醒/结算后归档」时再加,而不是先造一个假的 `expiry` 时间戳塞进 `ContractSpec`。

**模拟盘也不模拟结算**:`paper.ts` 明确没有 resolution 数据,份额只按最后价格盯市,
不会自动按 1/0 兑付 —— 那需要先接市场的 resolution 字段。

## 4 · 命名与命名空间:聚合器必须带前缀

**规则**:一个**聚合器** provider(镜像上游全局 id 空间的那种,目前只有 ccxt)注册的
venue id 一律是 `<聚合器>.<上游 id>`;上游 id 只留在 provider 内部,用于加载客户端、拼
请求、拼凭据环境变量。

```
ccxt.coinbase    → ccxt 交易所 coinbase
ccxt.polymarket  → ccxt 交易所 polymarket(它的**永续站**)
polymarket       → 独立 provider 的预测市场(不是 ccxt 的)
```

分隔符用 **`.`**,不用 `:`:`VENUE:TICKER` 的冒号已经被符号本身用掉(ccxt 的永续
ticker 是 `SP500/USD:PUSD`),venue id 里再放冒号会让 `ccxt:coinbase:BTC/USDT` 被解析
成 venue `ccxt`;`.` 是 Vela provider 段本来就接受的字符,也是本仓库旧写法
`BINANCE` 用过的分隔符。核心的 venue id 规则因此允许 `.`。

为什么不是「撞车才加前缀」,也不是给源加 `exchangeId` / `execution` 字段:

- **venue id 是公共身份**:图表标的的 provider 段、湖的目录键、执行器 id、自选条目、
  已保存的图。它必须在**注册前**唯一确定,不能取决于「另一个插件是否先注册」;
- **例外规则会把身份变成注册顺序的函数**。一旦允许「平时用裸 id、撞车时改名」,
  同一个交易所的名字就会随安装组合变化,saved state 与文档都没法写死;
- **能力用切面表达,不用开关**:只读 = manifest 里没有 `facets.execution`。加一个
  `execution: false` 只是把「没有实现」写成「声明不要」,还多一份要维护的语义;
- **执行器 id 与图表身份同源**:`live:<venue>:<market>`(如 `live:ccxt.coinbase:spot`),
  客户端才能用 `mode:venue:market` 与 `POLYMARKET:…` 的 provider 段对上,账户卡也
  才指得回同一份行情。

实现上这只是一条**函数**而不是一份数据:

```ts
venueIdOfExchange(exchangeId) → `ccxt.${exchangeId}`
exchangeIdOfVenue(venueId)    → 上游 id(不在命名空间里则 undefined)
```

venue 加载、湖驱动、详情盘口、执行器工厂都从这条反解析拿上游 id;`SOURCES` 里的
`id` 就是 venue id,不再有第二个字段。

## 5 · 新增一个预测市场 provider 的检查清单

1. 在 `shared/manifest.ts` 里声明 `assetClass: 'prediction'`、单个市场
   `family: 'prediction'`、`symbols` 是纯谓词、`defaultMarket: 'prediction'`;
2. 定一条**稳定、可往返、唯一**的 ticker 语法,并在 README 里写出来;
3. catalog:一行一个 outcome,`type: 'prediction'`,description 带问题与 outcome,
   top-N 有常量、有理由;
4. history:caps 只写真能兑现的周期;采样粒度细于周期;UTC 桶;tail 分页;空页合法;
5. snapshot:概率 + 相对涨跌;NO 不套 YES 的 delta;
6. detail:问题 / 全部 outcome / 结算时间 / 规则;盘口有就接、没有就缺席;
7. execution:**只有本地模拟盘可以声明**(Polymarket 的 `modes: ['paper']`、`credential: []`);
   **live 不行** —— CLOB 下单要钱包签名,没实现就不要声明,不要用 flag 假装只读;
   能力用切面表达:只读 = manifest 里没有 `facets.execution`,而不是一个 `execution: false`;
8. 单测钉住:空页、tail 两页 tiling、fidelity < barMs、UTC 日线、ticker 往返;
9. e2e 断言 `bars.length > 1`(只断言 200 会放过「只有 1 根」)。

## 6 · 明确不做的

- **不新增注册面**(没有 `prediction` 切面/注册表)。事件口径由 `catalog` + `detail`
  表达,新的 facet 只会让核心多认识一个领域词。
- **不扩展 `SymbolRow` 的结构化 outcome 字段**(market/outcome/probability)。当前没有
  消费者:图表选择器只读 `ticker/description/type`,自选与详情已经能从 catalog 行与
  `detail` 拿到问题与概率。等真有「按事件分组 / 概率列」的界面时再加 wire 字段,
  而不是先造一个没人读的契约。
- **不把 `ccxt.prediction.*` 塞进 ccxt provider**:它是 ccxt provider 的显式非目标
  (ccxt 的 venue 命名与实时通道见 [28](./28-ccxt-realtime-channels.md));Polymarket 预测市场由独立 provider 负责。
- **不建模结算事件**:到期、归 1/归 0 只作为展示数据;没有假的 `expiry`/`strike`。

## 7 · 现在的位置

| 平台 | venue | 实现 | 说明 |
|---|---|---|---|
| Polymarket 预测市场 | `polymarket` | `integrations/dsh-invest-provider-polymarket` | Gamma + CLOB REST + CLOB WS；catalog·history·snapshot·detail·lake·stream·quote，**execution 只有 `paper`**（本地模拟盘，`credential: []`，无真实下单） |
| Polymarket 永续 | `ccxt.polymarket` | `integrations/dsh-invest-provider-ccxt` | ccxt 交易所 `polymarket`（永续站，`linear-pusd`） |
| `ccxt.prediction.*` | — | 未接入 | ccxt provider 的**显式非目标**：它只声明 `spot` / `perp` 家族（[`manifest.ts:170`、`:174`](../../integrations/dsh-invest-provider-ccxt/src/shared/manifest.ts#L170)），没有预测市场路径（命名与实时通道见 [28](./28-ccxt-realtime-channels.md)） |

将来接 `ccxt.prediction.*` 时：按 §4 的命名规则取 `ccxt.<exchange>prediction` 一类的
venue id（不占用平台的裸 id），按 §2 的语义实现四个数据切面；核心不需要再改。

> 包内 README 的「四个切面 / 没有 execution」一节写于 paper 执行器之前，
> 与 `shared/manifest.ts` 不一致；以 manifest 为准。
