# paper 数据对齐：剩余四项

- 日期：2026-12-06
- 状态：P0 完成；P1 主体完成（preset + 只读连接），UI 标注与 ccxt 独立卡片待补
- 关联：[`docs/executor/replay.html`](../../executor/replay.html)、[`docs/trading/README.md`](../../trading/README.md)

## 背景

paper 与 live 的差异只应留在撮合/账本。此前已把 binance/ccxt 的公开行情（filters、
mark price、funding history）和 cash-paper 的 tick/name 对齐；剩下的四项不是同一类：

| # | 问题 | 性质 | 结论 |
|---|---|---|---|
| 1 | ccxt 反向合约按线性算 | **账算错** | 先实现 `inverse` 分支；未实现前不注册 inverse paper |
| 2 | fee tier / leverage bracket / margin tier | 账户级数据 | 默认 preset + 可选只读连接 |
| 3 | cash-paper 的 step/minQty | 静态规格，多为法定规则 | 扩 catalog 可选字段 |
| 4 | orderbook 撮合 | 撮合模型 | 保持 bar 默认；需要时先做 trade-driven |

## P0 · ccxt 反向合约

### 目标

同一张 `inverse-*` paper 订单，名义、盈亏、手续费、资金费、保证金与 binance COIN-M
paper 的公式一致；在没有 `contractSize` 时拒绝下单，不猜 1。

### 公式

- 数量单位：张；名义 USD = `|qty| × contractSize`
- 盈亏（结算币）= `qty × contractSize × (1/avgPrice − 1/price)`
- 手续费（结算币）= `名义 × bps / 10000 / price`
- 资金费（结算币）= `qty × contractSize × rate / mark`
- 保证金 = `|qty| × contractSize / mark / leverage`

线性/现货保持现有公式。

### 任务

1. `paper-public.ts` 增加 `market(symbol)`：`{ kind: 'spot'|'linear'|'inverse', contractSize?, settle? }`。
2. `paper.ts` 的账本记录 `inverse` 与 `contractSize`；`place` 时从公开数据/湖补齐。
3. `applyPerpFill`、`snapshotOf`、`settleFunding`、`readState` 按 `inverse` 分支。
4. `sizeOf` 增加 `minNotional` 校验（反向用 USD 名义）。
5. 未实现前不注册 `inverse-*` 的 paper 执行器；实现后恢复。
6. 测试：已知数字钉死名义/盈亏/手续费/资金费；线性用例不变。

### 验收

- `inverse` 的 cash/fees/funding/equity 与手算一致；
- 没有 `contractSize` 的 inverse 订单报明确错误；
- 线性/现货用例全部保持通过。

### P0 落地记录

- `paper-public.ts` 增加 `market()`：`spot` / `linear` / `inverse` + `contractSize` / `settle`。
- `paper.ts` 的永续账本按 `inverse` 分支：名义、盈亏、手续费、资金费、保证金全部按
  `contractSize` 折算；没有 `contractSize` 的 inverse 订单直接拒。
- 资金费游标在反手时重新起算；`contractSizes` 进 checkpoint。
- 测试：反向名义/手续费/资金费/缺 contractSize；ccxt 全量 286 passed。

## P1 · 账户级数据

### 决策（2026-12-06）

采用「**默认 preset + 可选只读连接**」：

- 没有只读 Key：用显式 preset（VIP0、默认杠杆/保证金档位），界面标注「按 preset 估算」。
- 有只读 Key：精确读取 fee / leverage bracket / maintenance margin，界面标注「live parity」。

**只读 Key 的落点 v1 选 venue 级 provider config**（`binance-paper-data` / `ccxt-<exchange>-paper-data`），
不引入 per-session `dataConnectionId`。理由：paper 账户是会话内部的，不需要让每个 paper 账户
再引用一条交易所连接；venue 级 key 只服务数据读取，不参与下单。后续如果用户想复用已有
live 连接，再加 `dataConnectionId`，两者并存。

### P1 落地记录

- 核心新增 `PaperAccountData`（`source: 'preset' | 'live'`）与 `paperPresetAccountData`。
- binance paper 三个执行器接 `accountData`：费率、最大杠杆、维持保证金按标的覆盖 preset；
  facet 注入 `createBinancePaperAccountData`，provider config 新增 `binance-paper-data` 卡片
  （`BINANCE_PAPER_API_KEY` / `BINANCE_PAPER_API_SECRET`）。
- ccxt paper 接 `accountData`：费率/最大杠杆按标的覆盖 preset；`executionOf` 用已有的
  provider key（`COINBASE_API_KEY` 等）做只读 `fetchTradingFee` / `fetchLeverageTiers`。
- 没有只读 Key 时全部回落到执行器内置 preset（VIP0 / 125x / 50 bps），行为不变。

### 方案

1. `CreatePaperAccountSpec` 增加 `dataConnectionId?: string`；header 记住。
2. 新增 `AccountDataPort`：`fees()` / `leverageBracket(symbol)` / `marginTier(symbol)`。
3. binance 用 `createBinanceRest` 的签名请求（`commissionRate`、`leverageBracket`、
   `positionRisk`）；ccxt 用 `fetchTradingFee`/`fetchLeverageTiers`。
4. 没有连接时用显式 preset（VIP0、默认杠杆/保证金档位），界面标注
   「preset / live parity」。
5. 只读密钥存 provider config，不参与下单；paper 执行器只读。

### 验收

- 有只读连接时 fee/leverage/margin 与 live 账户同值；
- 没有连接时 preset 可见、可覆盖，不假装精确。

## P2 · cash-paper step/minQty

1. `CatalogRow` / `VenueSymbol` 增加可选 `stepSize`/`minQty`/`contractSize`。
2. 有官方数据的 provider（腾讯/东财）填充；没有的留空。
3. `paperInstrumentOf` 继续合并：线上 tick/name/step 覆盖湖，湖补缺。
4. A 股/ETF/FMP 的法定整数手保持 provider 规则，不依赖湖。

### 验收

- 港股用线上 lot（有就）否则湖；A 股无湖也能按 100 股/手下单。

## P3 · orderbook / trade 撮合

1. 保持 `bar` 默认；策略级 `matching: 'bar' | 'trades'`。
2. `trades` 模式：市价按最近成交 VWAP，限价在成交穿价时成交；不建模队列。
3. L2 depth 撮合不在近期范围。

### 验收

- `trades` 模式可开关、可回放；bar 模式行为不变。
