# 标的详情 Provider 全覆盖 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 把「标的详情」面板的 `资讯 / 简况 / 盘口` 从沪深 A 股扩到 ETF、港股/美股、加密、指数/期货/期权；每个市场一个 provider，不改核心、面板、路由或契约。

**Architecture:** 每个任务只改一个 provider 包：实现 `DetailProvider`（`accepts` + `news/profile/depth`），在 `src/shared/register.ts` 里动态注入 `investDetails`，用 `ports.fetchJson` 出站，加固定 JSON 夹具测试与一条 e2e 点击故事。契约与交接单见 `docs/superpowers/specs/2026-11-06-stock-detail-provider-handoff.md`。

**Tech Stack:** TypeScript、vitest、Playwright；不新增网络依赖。

**Spec:** `docs/superpowers/specs/2026-11-06-stock-detail-panel-design.md` + `docs/superpowers/specs/2026-11-06-stock-detail-provider-handoff.md`

## Global Constraints

- 不改 `packages/dsh-invest/src/shared/detail.ts` 的类型；缺字段先提契约问题。
- 不改核心/面板/路由；只改自己的 provider 包（+ 测试/README/CHANGELOG）。
- 只 `import type` 核心；只用 `ports.fetchJson`，不许裸 `fetch` 或 SDK 网络层。
- 没有数据就 `not-covered` 或空数组 + `note`；不许编造五档/F10。
- 需要 API Key 的源走宿主凭据缝；值不进代码、配置、日志。
- 每个市场至少一条 e2e 点击故事 + 一张截图；不绑价格/标题。
- 每个任务独立提交；不要回滚其他 agent 的改动。

## Review Focus

1. **`accepts()` 把不该接的标的说成自己的**：返回错票的数据比空态更糟。测试：正例 + 反例 + 大小写/前缀。
2. **凭据泄漏**：FMP/长桥需要 Key；确认值只在启动环境/凭据缝，不出现在配置文件与日志。测试：缺 Key 时 `unavailable`/`credentials-missing`，不抛。
3. **限速/并发**：加密交易所与东财都有限速；provider 自己串行/退避，不要把 429 变成重试风暴。测试：假时钟下请求间隔。
4. **把「没有这个 section」做成 error**：加密没有公司 F10 是正常；返回 `not-covered`/空，不抛。
5. **市场时钟错**：`DepthSnapshot.timezone` 错会让用户看错行情时间。测试：每个市场至少一个时间断言。

---

## Task 1: ETF（场内基金）

**Files:**
- Modify: `integrations/dsh-invest-provider-eastmoney/src/host/detail.ts`
- Modify: `integrations/dsh-invest-provider-eastmoney/tests/detail.spec.ts`
- Modify: `integrations/dsh-invest-provider-eastmoney/README.md` / `CHANGELOG.md`
- Create: `e2e/stock_detail/10-etf.spec.ts`

**Interfaces:**
- Consumes: `DetailProvider`, `DetailPorts`.
- Produces: `eastmoneyDetailProvider()` 的 `depth` + `profile`（基金资料）扩到 ETF 代码（5/15/16/18）。

- [ ] **Step 1: 写失败测试**

- `accepts({venue:'eastmoney',ticker:'510300'})` true；`600519` 仍由 A 股 provider 负责（同一 provider 可两段都认，但用不同 `base` 段）。
- ETF `profile` 段：基金全称、跟踪指数、管理费率、托管费率、基金规模、上市日期、折溢价；没有公司 F10 字段。
- ETF `depth`：复用东财/交易所五档；缺档不补 0。
- 非 ETF `not-covered`。

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest-provider-eastmoney exec vitest run tests/detail.spec.ts -t ETF`
Expected: FAIL。

- [ ] **Step 3: 实现 ETF section + 注册 + e2e**

- 端点先用东财基金 F10/行情公开页；核实后写进 provider 注释与 README。
- e2e：注入 ETF 的 profile/depth fixture，打开 510300，断言 tab ready，截图 `s10-etf-profile` / `s10-etf-depth`。

- [ ] **Step 4: 跑测试 / e2e**

Run:
```bash
pnpm --filter dsh-invest-provider-eastmoney exec vitest run tests/detail.spec.ts
DSH_E2E_PATH=e2e/stock_detail/10-etf.spec.ts node scripts/e2e.mjs
```
Expected: PASS。

- [ ] **Step 5: 提交**

```bash
git add integrations/dsh-invest-provider-eastmoney e2e/stock_detail/10-etf.spec.ts e2e/stock_detail/screenshots
git commit -m "feat(eastmoney): cover ETF depth and fund profile"
```

---

## Task 2: 港股 / 美股（长桥）

**Files:**
- Create: `integrations/dsh-invest-provider-longbridge/src/host/detail.ts`
- Modify: `integrations/dsh-invest-provider-longbridge/src/index.ts`（或它现有的注册 helper）
- Create: `integrations/dsh-invest-provider-longbridge/tests/detail.spec.ts`
- Create: `e2e/stock_detail/11-longbridge.spec.ts`

**Interfaces:**
- Produces: `longbridgeDetailProvider(): DetailProvider` with `id:'longbridge:stock'`, `depth`/`news`/`profile`（能拿到哪个就实现哪个）。

- [ ] **Step 1: 写失败测试**

- `accepts` 认 `700.HK` / `AAPL.US`，不认 `600519`。
- 五档/最新价/昨收/时间；`timezone` 分别是 `Asia/Hong_Kong` / `America/New_York`。
- 新闻标题/时间；profile 字段（公司名、行业、上市日）。
- 缺 OAuth/Key → `unavailable` 或 `credentials-missing`，不抛。
- 429 → `rate-limited,retryable:true`。

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest-provider-longbridge exec vitest run tests/detail.spec.ts`
Expected: FAIL。

- [ ] **Step 3: 实现 provider + 注册 + e2e**

- 端点先核实长桥 OpenAPI；只走 `ports.fetchJson`；凭据走宿主凭据缝。
- e2e：没有 token 时 skip 并写原因；有 token 时注入/真实二选一，截图 `s11-hk` / `s11-us`。

- [ ] **Step 4: 跑测试 / e2e**

Run:
```bash
pnpm --filter dsh-invest-provider-longbridge exec vitest run tests/detail.spec.ts
DSH_E2E_PATH=e2e/stock_detail/11-longbridge.spec.ts node scripts/e2e.mjs
```
Expected: PASS 或明确 skip。

- [ ] **Step 5: 提交**

```bash
git add integrations/dsh-invest-provider-longbridge e2e/stock_detail/11-longbridge.spec.ts e2e/stock_detail/screenshots
git commit -m "feat(longbridge): cover HK/US detail sections"
```

---

## Task 3: 美股（FMP）

**Files:**
- Create: `integrations/dsh-invest-provider-fmp/src/host/detail.ts`
- Modify: `integrations/dsh-invest-provider-fmp/src/index.ts`
- Create: `integrations/dsh-invest-provider-fmp/tests/detail.spec.ts`
- Create: `e2e/stock_detail/12-fmp.spec.ts`

**Interfaces:**
- Produces: `fmpDetailProvider(): DetailProvider` with `id:'fmp:stock'`, `profile`/`news`（depth 可选）。

- [ ] **Step 1: 写失败测试**

- 缺 Key → `unavailable`，message 指路凭据缝；不抛。
- profile：公司名、行业、CEO、官网、描述、上市日、市值。
- news：标题/来源/时间/url；只留 http(s)。
- `accepts` 只认 `AAPL` 这类美股 ticker（与现有 FMP venue 规则一致）。

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest-provider-fmp exec vitest run tests/detail.spec.ts`
Expected: FAIL。

- [ ] **Step 3: 实现 + e2e**

- 端点用 FMP stable profile/news；Key 走宿主凭据缝；e2e 无 Key skip，截图 `s12-fmp-profile` / `s12-fmp-news`。

- [ ] **Step 4: 跑测试 / e2e**

Run:
```bash
pnpm --filter dsh-invest-provider-fmp exec vitest run tests/detail.spec.ts
DSH_E2E_PATH=e2e/stock_detail/12-fmp.spec.ts node scripts/e2e.mjs
```
Expected: PASS 或明确 skip。

- [ ] **Step 5: 提交**

```bash
git add integrations/dsh-invest-provider-fmp e2e/stock_detail/12-fmp.spec.ts e2e/stock_detail/screenshots
git commit -m "feat(fmp): cover US profile and news"
```

---

## Task 4: 加密（Binance）

**Files:**
- Create: `integrations/dsh-invest-provider-binance/src/host/detail.ts`
- Modify: `integrations/dsh-invest-provider-binance/src/index.ts`
- Create: `integrations/dsh-invest-provider-binance/tests/detail.spec.ts`
- Create: `e2e/stock_detail/13-binance.spec.ts`

**Interfaces:**
- Produces: `binanceDetailProvider(): DetailProvider` with `id:'binance:market'`, `depth` + `profile`（从 Binance 资产目录取币种资料，不套公司 F10）+ `news`（Binance CMS 公告按资产过滤）。

- [ ] **Step 1: 写失败测试**

- `BTCUSDT` 五档/最新价/时间；`timezone:'UTC'`。
- 0 档不补；429 → `rate-limited`。
- `accepts` 只认 Binance 交易对；`AAPL` false。
- `profile` 用 Binance 公开资产目录；没有资产行才 `not-covered`，别返回假公司资料。
- `news` 用 Binance CMS 公告；标题按资产代码/全名过滤，空命中是 ok 空列表。

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest-provider-binance exec vitest run tests/detail.spec.ts`
Expected: FAIL。

- [ ] **Step 3: 实现 + e2e**

- REST `depth`（或现有 WS 扇出）；只用 `ports.fetchJson`；不要新增依赖。
- e2e：真实/注入；截图 `s13-binance-depth`。

- [ ] **Step 4: 跑测试 / e2e**

Run:
```bash
pnpm --filter dsh-invest-provider-binance exec vitest run tests/detail.spec.ts
DSH_E2E_PATH=e2e/stock_detail/13-binance.spec.ts node scripts/e2e.mjs
```
Expected: PASS。

- [ ] **Step 5: 提交**

```bash
git add integrations/dsh-invest-provider-binance e2e/stock_detail/13-binance.spec.ts e2e/stock_detail/screenshots
git commit -m "feat(binance): cover crypto depth"
```

---

## Task 5: 加密长尾（CCXT）

**Files:**
- Create: `integrations/dsh-invest-provider-ccxt/src/host/detail.ts`
- Modify: `integrations/dsh-invest-provider-ccxt/src/index.ts`
- Create: `integrations/dsh-invest-provider-ccxt/tests/detail.spec.ts`
- Create: `e2e/stock_detail/14-ccxt.spec.ts`

**Interfaces:**
- Produces: `ccxtDetailProvider(): DetailProvider` with `id:'ccxt:depth'`, `depth`。

- [ ] **Step 1: 写失败测试**

- 用 mock ccxt（现有 e2e fixture）注入 `fetchOrderBook`；五档/时间。
- 交易所 id 来自 `venue`；`accepts` 只认已发现交易所的 symbol。
- 429/限速 → `rate-limited`；没有该市场 → `not-covered`。

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest-provider-ccxt exec vitest run tests/detail.spec.ts`
Expected: FAIL。

- [ ] **Step 3: 实现 + e2e**

- 用 ccxt 的 `fetchOrderBook` 但 transport 必须可注入（现有 mock 面）；不要新增网络依赖。
- e2e 用 mock ccxt；截图 `s14-ccxt-depth`。

- [ ] **Step 4: 跑测试 / e2e**

Run:
```bash
pnpm --filter dsh-invest-provider-ccxt exec vitest run tests/detail.spec.ts
DSH_E2E_PATH=e2e/stock_detail/14-ccxt.spec.ts node scripts/e2e.mjs
```
Expected: PASS。

- [ ] **Step 5: 提交**

```bash
git add integrations/dsh-invest-provider-ccxt e2e/stock_detail/14-ccxt.spec.ts e2e/stock_detail/screenshots
git commit -m "feat(ccxt): cover long-tail crypto depth"
```

---

## Task 6: 指数 / 期货 / 期权

**Files:**
- 按市场落到对应 provider 包（`dsh-invest-provider-sse` / `szse` / `binance` / 新包），一个包一个 `src/host/detail.ts`
- Create: `e2e/stock_detail/15-index-futures.spec.ts`

**Interfaces:**
- Produces: `DetailProvider` with `depth`/`profile`，按该包已有 venue 能力。

- [ ] **Step 1: 写失败测试**

- 指数/合约的 `profile` 是规格/资料，不是公司 F10；字段按该市场真实契约。
- `depth` 没有就 `not-covered`，不要用 K 线编。
- `timezone` 正确。

- [ ] **Step 2: 实现 + e2e**

- 先选一个市场做样板（例如 SSE 指数）；如果该市场**还没有 provider 包**，按
  `packages/dsh-invest-provider-*` 的模板新建一个（package.json / cordis.patch.yml /
  build / verify-pack / README 全套），这是一条比前面几条更大的任务，单独估。
- 其余市场按同样模式；截图 `s15-index`。

- [ ] **Step 3: 跑测试 / e2e**

Run:
```bash
pnpm --filter <package> exec vitest run tests/detail.spec.ts
DSH_E2E_PATH=e2e/stock_detail/15-index-futures.spec.ts node scripts/e2e.mjs
```
Expected: PASS 或明确 skip。

- [ ] **Step 4: 提交**

```bash
git add integrations/<package> e2e/stock_detail/15-index-futures.spec.ts e2e/stock_detail/screenshots
git commit -m "feat(<package>): cover index/futures detail"
```

---

## 收尾

- [ ] 全量 e2e：`DSH_E2E_PATH=e2e/stock_detail node scripts/e2e.mjs`（含各市场 opt-in skip）。
- [ ] 更新 `e2e/stock_detail/README.md` 的市场/截图表。
- [ ] 更新每个包的 README「提供/不提供」清单。
- [ ] 不在本计划里改核心；如果发现契约缺字段，停下来写清问题，不要绕过。
