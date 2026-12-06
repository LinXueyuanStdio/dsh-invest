# 标的串解析收口 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 把 `parseInstrumentRef` 收回到输入边界，业务层只消费 `ChartInstrument` / `InstrumentParts` 等结构化字段，不再从 `VENUE[:MARKET]:TICKER` 反解身份。

**Architecture:** 身份在边界解析一次：HTTP/agent 入参、Vela/第三方字符串、provider 上游符号、旧数据迁移。进入业务层后只有结构字段，持久化与 wire 上的 id 作为**不透明键**保留，任何代码都不再读取它来恢复 venue/ticker/market。旧格式的读时兜底全部删除，旧文档由 `migrate-chart-instrument` 迁移。

**Tech Stack:** TypeScript、React、Vela、Vitest、pnpm workspace。

**Spec:** [`docs/superpowers/specs/2026-12-05-instrument-identity-parsing-survey.md`](../specs/2026-12-05-instrument-identity-parsing-survey.md)

## Global Constraints

- 从 id 字符串反解结构化身份是禁止项；`parseInstrumentRef` 只能出现在本计划的边界文件里。
- 不保留旧格式兼容：旧 `instrument` 串、旧 chart workspace cell、旧 watchlist 条目都按迁移脚本或直接拒绝处理。
- 不写防御性测试：只钉当前行为，不为「以后有人加回来」写断言。
- 只改自己任务涉及的文件；每个任务结束 commit，只 `git add` 自己的路径。
- 每个任务只跑本任务涉及的测试；推送前才跑根 `check:all`。
- 注释只写代码与文档都表达不了的约束。

## Review Focus

- Vela 串里带市场段、ccxt 结算段（`BTC/USDT:USDT`）时，边界解析一次后不再回流。
- HTTP/agent 入参缺 `venue/ticker` 时给出 400/bad-args，不回落拼串。
- provider 的旧 `intent.instrumentId` 不再被拆；`intent.instrument` 缺失就是坏参数。
- 画布卡片、订单迷你图、叠加指标持久化的是结构字段，不是串。
- 迁移脚本是唯一处理旧 `chart.json` 的地方。

---

### Task 1: 定义解析边界与门禁

**Files:**
- Create: `packages/dsh-invest/src/host/invest/http-input.ts`
- Modify: `scripts/identity-parsing.mjs`
- Modify: `scripts/identity-parsing-baseline.json`
- Test: `packages/dsh-invest/tests/build/instrument-identity.spec.ts`

**Interfaces:**
- `http-input.ts` 导出：
  - `parseQuoteQuery(params: URLSearchParams): { venue: string; ticker: string; market?: string } | undefined`
  - `parseSeriesQuery(params: URLSearchParams): { venue: string; ticker: string; market?: string; type?: string; timeframe: string; ... } | undefined`
- 这个任务只新增边界文件并保证**没有新增违规**；`PARSER_ALLOW` 里已有的存量条目由后续任务逐项删除，最终由 Task 10 收紧。
- 最终允许的解析文件见 Task 10。

- [ ] **Step 1: 写失败测试**：`http-input` 对 `venue/ticker/market` 与 `instrument` 两种查询都产出同一结构；缺 venue 或 ticker 时返回 undefined。
- [ ] **Step 2: 跑测试确认失败**：`pnpm --filter dsh-invest exec vitest run tests/build/instrument-identity.spec.ts`
- [ ] **Step 3: 实现边界**：把 `host/invest/routes.ts` 与 `host/catalog/routes.ts` 的 `instrument` 查询解析移进 `http-input.ts`；在 `PARSER_ALLOW` 里新增 `http-input.ts` 的具体行，保留尚未清理的存量条目。
- [ ] **Step 4: 跑门禁**：`node scripts/identity-parsing.mjs` 必须只报 0 个新增违规。
- [ ] **Step 5: 跑测试**：`pnpm --filter dsh-invest exec vitest run tests/build/instrument-identity.spec.ts`，PASS。
- [ ] **Step 6: Commit**：`git add ... && git commit -m "chore(identity): 收口标的串解析边界"`

---

### Task 2: Vela 串适配器与图表控制器

**Files:**
- Create: `packages/dsh-invest/src/client/chart/vela-symbol.ts`
- Modify: `packages/dsh-invest/src/client/chart/vela-controller.ts`
- Modify: `packages/dsh-invest/src/client/chart/extensions.ts`
- Modify: `packages/dsh-invest/src/client/chart/prediction-view.ts`
- Test: `packages/dsh-invest/tests/client/chart/mount.spec.tsx`
- Test: `packages/dsh-invest/tests/client/chart/prediction-view.spec.ts`

**Interfaces:**
- `vela-symbol.ts`：
  - `instrumentOfVelaSymbol(symbol: string, known?: ReadonlyMap<string, ChartInstrument>): ChartInstrument | undefined`
  - `tickerOfVelaSymbol(symbol: string): string`
  - 只在这里调用 `parseInstrumentRef`。
- `prediction-view.tickerOfChartSymbol` 改为接收 `ChartInstrument`，直接返回 `instrument.ticker`。

- [ ] **Step 1: 写失败测试**：`mock` 一个带 `BINANCE:linear-usdt:BTC/USDT:USDT` 的 Vela 串，断言控制器注册的 provider 事实与 `knownInstruments` 拿到 `{venue:'binance',market:'linear-usdt',ticker:'BTC/USDT:USDT'}`；断言 `tickerOfChartSymbol` 不再接受串。
- [ ] **Step 2: 跑测试确认失败**：`pnpm --filter dsh-invest exec vitest run tests/client/chart/mount.spec.tsx tests/client/chart/prediction-view.spec.ts`
- [ ] **Step 3: 实现适配器**：`instrumentOfText` 改调 `instrumentOfVelaSymbol`；`isActiveSymbolFailure` 用适配器比较；`extensions.ts:1360` 改读 `api.instrument?.venue`；`prediction-view` 改结构化。
- [ ] **Step 4: 跑测试**：同上，PASS。
- [ ] **Step 5: Commit**：`git commit -m "refactor(chart): Vela 串只在适配器解析"`

---

### Task 3: 详情链只收结构化目标

**Files:**
- Modify: `packages/dsh-invest/src/client/detail-model.ts`
- Modify: `packages/dsh-invest/src/client/components/instrument-detail-chart.tsx`
- Modify: `packages/dsh-invest/src/client/chart/stock-detail-panel.ts`
- Modify: `packages/dsh-invest/src/client/instrument/builtin/chart.tsx`
- Modify: `packages/dsh-invest/src/client/invest/service.ts`
- Modify: `packages/dsh-invest/src/client/instrument/global.ts`
- Modify: `packages/dsh-invest/src/client/executor-session-page.tsx`
- Test: `packages/dsh-invest/tests/client/detail-model.spec.ts`
- Test: `packages/dsh-invest/tests/client/invest-service.spec.ts`
- Test: `packages/dsh-invest/tests/client/instrument-builtin.spec.tsx`

**Interfaces:**
- `InstrumentOpenTarget` 删除 `instrumentId`：入参只有 `{ venue: string; ticker: string; market?: string; name?: string }`。
- `InstrumentDetailTarget` 用 `id: string` 作为页面栈键，由 `openInstrument` 生成；`id` 不参与身份判定，也不从任何标的串派生。
- `detailIdentityOf(target: InstrumentDetailTarget | undefined)` 只读 `target.venue/ticker`。
- `InstrumentDetailChart` 的选项改为 `target: InstrumentDetailTarget`；Vela 串由 `velaSymbolOf(target)` 生成。
- `stock-detail-panel` 从 `knownInstruments` 拿目标，删除 `targetOfSymbol`。
- `nextSymbolFor` 只用 `target.venue` / `target.market`，不再读 `target.instrumentId`。

- [ ] **Step 1: 写失败测试**：详情图拿到 `{venue:'tencent',ticker:'600519',market:'stock'}` 时，发起 bars 的 venue/ticker 正确；`nextSymbolFor` 在目标缺 venue 时返回 `ticker` 作为显示键、不补 venue。
- [ ] **Step 2: 跑测试确认失败**：`pnpm --filter dsh-invest exec vitest run tests/client/detail-model.spec.ts tests/client/instrument-builtin.spec.tsx`
- [ ] **Step 3: 实现结构化详情链**：删除 `parseDetailSymbol` 与 `targetOfSymbol`；`instrument-detail-chart` 不再解析 `symbol`。
- [ ] **Step 4: 跑测试**：同上，PASS。
- [ ] **Step 5: Commit**：`git commit -m "refactor(detail): 详情链只消费结构化目标"`

---

### Task 4: 叠加 K 线输入结构化

**Files:**
- Modify: `packages/dsh-invest/src/client/chart/candle-overlay.ts`
- Modify: `packages/dsh-invest/tests/client/chart/candle-overlay.spec.ts`
- Modify: `packages/dsh-invest/src/client/chart/extensions.ts`

**Interfaces:**
- `CANDLE_OVERLAY` 的 native inputs 改为 `{ venue: string; ticker: string; market?: string }`。
- `overlayInstrumentKey(parts: { venue: string; ticker: string }): string`。
- `addOverlay` 写 `inputs: { venue: candidate.venue, ticker: candidate.ticker, ...(candidate.market) }`。

- [ ] **Step 1: 写失败测试**：叠加行用结构化输入画图；同一 ticker 不同市场产生两个键；旧 `{symbol}` 输入不再被接受。
- [ ] **Step 2: 跑测试确认失败**：`pnpm --filter dsh-invest exec vitest run tests/client/chart/candle-overlay.spec.ts`
- [ ] **Step 3: 实现结构化输入**：删除 `overlayInstrumentKey(symbol)` 的解析路径；`chartIsPriceCandle` 读结构。
- [ ] **Step 4: 跑测试**：同上，PASS。
- [ ] **Step 5: Commit**：`git commit -m "refactor(chart): 叠加 K 线输入结构化"`

---

### Task 5: 画布卡片存结构化目标

**Files:**
- Modify: `packages/dsh-invest-canvas/src/client/card-contract.ts`
- Modify: `packages/dsh-invest-canvas/src/client/cards/builtin.tsx`
- Test: `packages/dsh-invest-canvas/tests/client/cards.spec.tsx`

**Interfaces:**
- `CanvasOpenTarget` 删除 `instrumentId`，字段为 `{ venue: string; ticker: string; market?: string }`。
- K 线卡片 config 改为 `{ target?: CanvasOpenTarget; timeframe: string }`。
- 编辑框的用户手输仍是边界：唯一的 `targetFromText` 在保存时解析一次，写入的是 `target` 对象；打开与展示路径不再解析。

- [ ] **Step 1: 写失败测试**：卡片 config 写 `{ venue:'tencent', ticker:'600519', market:'stock' }` 后打开详情；旧 `{ instrumentId }` config 不再解析出标的。
- [ ] **Step 2: 跑测试确认失败**：`pnpm --filter dsh-invest-canvas exec vitest run tests/client/cards.spec.tsx`
- [ ] **Step 3: 实现结构化卡片目标**。
- [ ] **Step 4: 跑测试**：同上，PASS。
- [ ] **Step 5: Commit**：`git commit -m "refactor(canvas): 卡片存结构化标的"`

---

### Task 6: 订单迷你图 subject 结构化

**Files:**
- Modify: `packages/client/dsh-invest-executor-session-ui/src/views.tsx`
- Modify: `packages/dsh-invest/src/client/chart/order-chart-model.ts`
- Modify: `packages/dsh-invest/src/client/components/executor-order-chart.tsx`
- Test: `packages/dsh-invest/tests/client/chart/order-chart-model.spec.ts`

**Interfaces:**
- `OrderChartSubject` 增加 `instrumentRef: { venue: string; ticker: string; market?: string }`，`instrument` 串只留展示。
- `orderChartRef(subject)` 直接返回 `subject.instrumentRef`；删除 `parseInstrumentRef` 与 `VENUE_PREFIX`。

- [ ] **Step 1: 写失败测试**：subject 带 `instrumentRef` 时不再解析 `instrument`；缺 `instrumentRef` 时返回 undefined。
- [ ] **Step 2: 跑测试确认失败**：`pnpm --filter dsh-invest exec vitest run tests/client/chart/order-chart-model.spec.ts`
- [ ] **Step 3: 实现 subject 结构化**：`views.tsx` 从执行器能力投影写 `instrumentRef`。
- [ ] **Step 4: 跑测试**：同上，PASS。
- [ ] **Step 5: Commit**：`git commit -m "refactor(trading): 订单迷你图读结构化 subject"`

---

### Task 7: 报价与交易账本键结构化

**Files:**
- Modify: `packages/dsh-invest/src/shared/invest/quote.ts`
- Modify: `packages/dsh-invest/src/shared/trading/portfolio.ts`
- Modify: `packages/dsh-invest/src/shared/trading/types.ts`
- Modify: `packages/dsh-invest/src/host/trading/executor-adapter.ts`
- Test: `packages/dsh-invest/tests/shared/quote-row.spec.ts`
- Test: `packages/dsh-invest/tests/shared/portfolio.spec.ts`
- Test: `packages/dsh-invest/tests/shared/trading-instrument-key.spec.ts`
- Test: `packages/dsh-invest/tests/host/trading/executor-adapter.spec.ts`

**Interfaces:**
- `QuoteRowInput` 改为 `{ venue: string; ticker: string; market?: string; id?: string }`，`quoteRowOf` 不再解析 `id`。
- `PortfolioFill` 增加 `instrument: { venue: string; ticker: string; market?: string }`；`applyFill` 用结构化键。
- `instrumentKeyOf(instrument: { venue: string; ticker: string; market?: string }): string`。
- `executor-adapter` 用 `intent.instrument`；缺它按 bad-args。

- [ ] **Step 1: 写失败测试**：`quoteRowOf` 缺 venue 返回 undefined、不再从 id 拆；`bookFromFills` 按结构化键合并；`instrumentKeyOf` 不再接受串。
- [ ] **Step 2: 跑测试确认失败**：四个测试文件。
- [ ] **Step 3: 实现结构化键**。
- [ ] **Step 4: 跑测试**：同上，PASS。
- [ ] **Step 5: Commit**：`git commit -m "refactor(trading): 报价与账本键结构化"`

---

### Task 8: provider paper 用 `intent.instrument`

**Files:**
- Modify: `integrations/dsh-invest-provider-szse/src/host/szse-paper.ts`
- Modify: `integrations/dsh-invest-provider-sse/src/host/sse-paper.ts`
- Modify: `integrations/dsh-invest-provider-tencent-finance/src/host/tencent-paper.ts`
- Modify: `integrations/dsh-invest-provider-eastmoney/src/host/eastmoney-paper.ts`
- Modify: `integrations/dsh-invest-provider-fmp/src/host/fmp-paper.ts`
- Test: 各 provider 的 paper 测试

**Interfaces:**
- 各 `paper` 的 `tickerOf(intent)` 改读 `intent.instrument.ticker`；`intent.instrument` 缺失时抛 `bad-args`。
- 删除 provider 内 `parseInstrumentRef` import。

- [ ] **Step 1: 写失败测试**：旧 `instrumentId` + 无 `instrument` 的 intent 被拒；带 `instrument` 时不再触发解析。
- [ ] **Step 2: 跑测试确认失败**：各 provider 的 paper spec。
- [ ] **Step 3: 实现结构化 ticker 读取**。
- [ ] **Step 4: 跑测试**：同上，PASS。
- [ ] **Step 5: Commit**：`git commit -m "refactor(providers): paper 只读结构化 intent"`

---

### Task 9: 删除旧持久化兼容

**Files:**
- Modify: `packages/dsh-invest/src/client/components/chart-page.tsx`
- Modify: `packages/dsh-invest/src/host/watchlist/shape.ts`
- Modify: `packages/dsh-invest/src/client/chart/extensions.ts`
- Test: `packages/dsh-invest/tests/client/chart/page.spec.tsx`
- Test: `packages/dsh-invest/tests/host/watchlist/shape.spec.ts`

**Interfaces:**
- `prepareWorkspace` 只读 `workspaceInstruments`；旧 cell 缺 map 时丢弃该 cell，不再从 `symbol` 解析。
- `watchlist.shape` 要求 `provider`/`ticker`；缺字段直接 invalid。
- `readWatchlistSymbols` 只收带 `provider`/`ticker` 的条目。

- [ ] **Step 1: 写失败测试**：旧 workspace cell 无 `workspaceInstruments` 时不再被解析；旧 watchlist 条目缺 `provider`/`ticker` 报 invalid。
- [ ] **Step 2: 跑测试确认失败**：`pnpm --filter dsh-invest exec vitest run tests/client/chart/page.spec.tsx tests/host/watchlist/shape.spec.ts`
- [ ] **Step 3: 删除读时解析与可选字段兜底**；更新 `scripts/migrate-chart-instrument.mjs` 作为唯一迁移路径。
- [ ] **Step 4: 跑测试**：同上，PASS。
- [ ] **Step 5: Commit**：`git commit -m "refactor(invest): 删除旧格式读时兼容"`

---

### Task 10: 最终收口与审计

**Files:**
- Modify: `scripts/identity-parsing-baseline.json`
- Modify: `scripts/identity-parsing.mjs`
- Test: `packages/dsh-invest/tests/build/instrument-identity.spec.ts`

- [ ] **Step 1: 跑扫描**：`node scripts/identity-parsing.mjs --json`
- [ ] **Step 2: 收紧 baseline**：`node scripts/identity-parsing.mjs --write`；确认只剩允许的边界。
- [ ] **Step 3: 跑门禁**：`pnpm --filter dsh-invest exec vitest run tests/build/instrument-identity.spec.ts`
- [ ] **Step 4: 跑相关包测试**：`pnpm --filter dsh-invest exec vitest run tests/client/chart tests/client/instrument tests/host/invest tests/host/trading tests/shared`；canvas 用 `pnpm --filter dsh-invest-canvas exec vitest run tests/client`
- [ ] **Step 5: 推送前跑**：`pnpm run check:all`（只在 commit 后、push 前）。
- [ ] **Step 6: Commit**：`git commit -m "chore(identity): 收紧解析门禁"`

---

## 最终验收

- `rg "parseInstrumentRef" packages/dsh-invest/src integrations` 只剩：
  - `shared/invest/identity.ts`（语法实现）
  - `client/chart/vela-symbol.ts`（Vela 字符串边界）
  - `host/invest/http-input.ts`（HTTP 查询边界）
  - `host/charts/actions.ts`（agent 动作入参）
  - `dsh-invest-canvas/src/client/cards/builtin.tsx`（用户手输卡片配置）
  - `host/trading/routes.ts`（HTTP `/trading/instrument` 入参）
  - `scripts/migrate-chart-instrument.mjs`（一次性迁移）
- 业务层没有从 id 反解 venue/ticker/market。
- 旧 `chart.json` / `watchlist.json` 由 `migrate-chart-instrument` 与一次性迁移处理，不在运行期兼容。
