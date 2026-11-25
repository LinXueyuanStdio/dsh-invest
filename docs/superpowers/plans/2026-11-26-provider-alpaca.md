# Alpaca 美股分钟线 provider 实现计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 新增 `dsh-invest-provider-alpaca`，用 Key 给美股提供 `1m/5m/15m/30m/60m/1d`（免费档走 IEX）。

**Architecture:** 一个 history-only venue（`alpaca`，美股）。上游
`GET https://data.alpaca.markets/v2/stocks/{symbol}/bars`，双 header 鉴权
（`APCA-API-KEY-ID` / `APCA-API-SECRET-KEY`），`feed` 由注册期配置决定（`iex` 默认 / `sip`），
时间窗由 `start/end` 决定、`limit ≤ 5000`，核心用 `to` 往回翻页。

**Tech Stack:** TypeScript、vitest、Alpaca Market Data v2。

**Spec:** [2026-11-26-intraday-provider-coverage-design.md](../specs/2026-11-26-intraday-provider-coverage-design.md)

## Global Constraints

- 免费档：IEX 实时、历史自 2016、**200 请求/分钟**、最近 15 分钟受限；SIP 需付费。
- caps：`timeframes: ['1m','5m','15m','30m','60m','1d']`、`pageSize: 5000`、`adjust: ['none']`
  （请求 `adjustment=raw`）。
- 周期映射：`1m→1Min`、`5m→5Min`、`15m→15Min`、`30m→30Min`、`60m→1Hour`、`1d→1Day`。
- 时间：`bars[].t` 是 RFC3339（带 `Z`）；`start/end` 也传 RFC3339；日线折 `00:00 UTC`。
- 鉴权字段名：`APCA_API_KEY_ID` / `APCA_API_SECRET_KEY`，都走 `apiKeyEnv` 引用名。
- 空 `bars` 是合法页；`403` 是 feed 权限/Key 问题，文案要指向配置。
- 测试只跑本包：`pnpm --filter dsh-invest-provider-alpaca exec vitest run tests/<file>.spec.ts`。

## Review Focus

- 免费档只给 IEX：`feed=sip` 会 403，不能默认 sip。
- `end` 传 epoch 或本地串会 400；必须是 RFC3339（`toISOString()`）。
- 最近 15 分钟在免费档拿不到：窗口尾部可能少几根，**不能**因此报错或放宽窗口。
- `bars` 为空但 `symbol` 存在，是「这段没有交易」，不是标的不存在。

---

### Task 1: 脚手架与三处接线

**Files:**
- Create: `integrations/dsh-invest-provider-alpaca/`（抄模板）
- Modify: 根 `package.json` 两条脚本；workbench 的 `package.json` 与 `cordis.patch.yml`
- Test: `tests/conformance.spec.ts`

**Interfaces:**
- Produces: `alpacaManifests(options): readonly VenueManifest[]`（先返回空页的 `alpaca`）。

- [ ] **Step 1: 复制模板、改占位符；`MARKERS` 写 `data.alpaca.markets`、`/v2/stocks/`、`next_page_token`、`adjustment`**
- [ ] **Step 2: 三处接线 + `pnpm install`**
- [ ] **Step 3: 包内整链**

Run: `pnpm --filter dsh-invest-provider-alpaca run check:all`
Expected: PASS。

- [ ] **Step 4: Commit**

```bash
git add integrations/dsh-invest-provider-alpaca package.json apps/dsh-invest-workbench pnpm-lock.yaml
git commit -m "feat(provider-alpaca): 脚手架与接线"
```

---

### Task 2: 配置与双凭据

**Files:**
- Create: `src/config.ts`、`src/host/auth.ts`
- Test: `tests/config.spec.ts`、`tests/auth.spec.ts`

**Interfaces:**
- Produces: `readConfig(input?): { keyIdEnv: string; secretEnv: string; feed: 'iex' | 'sip' }`
  （默认 `APCA_API_KEY_ID` / `APCA_API_SECRET_KEY` / `iex`）；
  `resolveCredentials(port, q): Promise<{ keyId: string; secret: string } | undefined>`。
- 明文逃生口：`keyId`、`secret` 两个 `role('secret')` 字段（`.volatile().loose()`）。

- [ ] **Step 1: 写失败测试**

```ts
expect(readConfig()).toMatchObject({ keyIdEnv: 'APCA_API_KEY_ID', secretEnv: 'APCA_API_SECRET_KEY', feed: 'iex' });
expect(readConfig({ feed: 'sip' }).feed).toBe('sip');
expect(readConfig({ feed: 'x' }).feed).toBe('iex');   // 未知回默认
```

- [ ] **Step 2: 跑测试确认失败 → 实现 → 通过**

Run: `pnpm --filter dsh-invest-provider-alpaca exec vitest run tests/config.spec.ts tests/auth.spec.ts`
Expected: 先 FAIL 后 PASS。

- [ ] **Step 3: Commit**

```bash
git add integrations/dsh-invest-provider-alpaca/src
git commit -m "feat(provider-alpaca): 配置与双凭据"
```

---

### Task 3: 符号、URL、解析

**Files:**
- Create: `src/host/symbol.ts`、`src/host/url.ts`、`src/host/parse.ts`
- Test: `tests/symbol.spec.ts`、`tests/url.spec.ts`、`tests/parse.spec.ts`、`tests/fixtures/bars-aapl-5m.json`

**Interfaces:**
- Produces: `alpacaSymbolOf(raw): string | undefined`（剥 `ALPACA:`，`[A-Z][A-Z0-9.-]{0,9}`，不认 `BRK.B` 以外的点号扩展）；
  `barsUrl({ symbol, timeframe, from, to, limit, feed, base? }): string`；
  `barsOf(body: unknown, timeframe: string): Bar[]`。

- [ ] **Step 1: 写失败测试**

```ts
expect(alpacaSymbolOf('ALPACA:AAPL')).toBe('AAPL');
expect(alpacaSymbolOf('aapl')).toBeUndefined();          // 上游大写，不猜
const url = new URL(barsUrl({ symbol: 'AAPL', timeframe: '5m', from, to, limit: 5000, feed: 'iex' }));
expect(url.pathname).toBe('/v2/stocks/AAPL/bars');
expect(url.searchParams.get('timeframe')).toBe('5Min');
expect(url.searchParams.get('adjustment')).toBe('raw');
expect(url.searchParams.get('feed')).toBe('iex');
expect(url.searchParams.get('start')).toMatch(/^\d{4}-\d{2}-\d{2}T/);
expect(barsOf({ bars: [], symbol: 'AAPL' }, '5m')).toEqual([]);
```

- [ ] **Step 2: 跑测试确认失败 → 实现**

`barsOf`：`bars[]` 取 `o/h/l/c/v/t`（`v` 缺失留 `undefined`）；`t` 用 `Date.parse`；
`1d` 折 `00:00 UTC`；升序、去重（留最后）、丢空行。
`barsUrl`：`start = new Date(from).toISOString()`、`end = new Date(to).toISOString()`；
`limit` 夹到 5000。

- [ ] **Step 3: 跑测试确认通过**

Run: `pnpm --filter dsh-invest-provider-alpaca exec vitest run tests/symbol.spec.ts tests/url.spec.ts tests/parse.spec.ts`
Expected: PASS。

- [ ] **Step 4: Commit**

```bash
git add integrations/dsh-invest-provider-alpaca/src/host integrations/dsh-invest-provider-alpaca/tests
git commit -m "feat(provider-alpaca): 符号、URL 与解析"
```

---

### Task 4: history 切面与 manifest

**Files:**
- Create: `src/host/venue.ts`；Modify: `src/shared/manifest.ts`
- Test: `tests/venue.spec.ts`、`tests/manifest.spec.ts`

**Interfaces:**
- Produces: `alpacaHistoryFacet(options: { auth; feed; base?; now? }): HistoryFacet`；
  `alpacaManifests(options)`（`requiresApiKey: true`，美股时钟 + NYSE 假期表，抄 fmp 并注释来源）。

- [ ] **Step 1: 写失败测试**

```ts
await expect(facet.fetch({ series: { …, symbol: 'AAPL', timeframe: '5m' }, from, to, limit: 2 }, noKeyPort))
  .rejects.toThrow(/APCA_API_KEY_ID/);
const page = await facet.fetch({ … }, port);
expect(page.bars).toHaveLength(2);
expect(facet.classifyError(new Error('HTTP 403'))).toBe('not-covered');
expect(facet.classifyError(new Error('HTTP 429'))).toBe('rate-limited');
```

- [ ] **Step 2: 跑测试确认失败 → 实现**

顺序：符号 → 凭据（没有就抛带字段名的错）→ URL → `fetchJson`（两个 header）→ 非 2xx 映射
（401/403 → `not-covered` 并带 feed 提示；429 → `rate-limited`）→ `barsOf` → 裁窗口 → 去重 → 留尾部。

- [ ] **Step 3: 跑测试确认通过**

Run: `pnpm --filter dsh-invest-provider-alpaca exec vitest run tests/venue.spec.ts tests/manifest.spec.ts`
Expected: PASS。

- [ ] **Step 4: Commit**

```bash
git add integrations/dsh-invest-provider-alpaca/src integrations/dsh-invest-provider-alpaca/tests
git commit -m "feat(provider-alpaca): history 与 manifest"
```

---

### Task 5: 入口、一致性、文档与 manual e2e

**Files:**
- Modify: `src/index.ts`；Create: `tests/index.spec.ts`；Modify: `tests/conformance.spec.ts`、`README.md`、`CHANGELOG.md`
- Create: `e2e/providers/18-alpaca.spec.ts`

- [ ] **Step 1: 入口测试**（一次 `provideVenues`、`plugin` 名、disposer 走 `ctx.effect`）
- [ ] **Step 2: conformance**
- [ ] **Step 3: README**：IEX 免费 / SIP 付费、200 次/分、最近 15 分钟限制、2016 起历史、不复权、两个 header 的来源
- [ ] **Step 4: e2e（manual）**：有 `APCA_API_KEY_ID` + `APCA_API_SECRET_KEY` 时跑 `ALPACA:AAPL` 的 `5m`（`bars.length > 1`），否则 `test.skip`
- [ ] **Step 5: 整链**

Run: `pnpm --filter dsh-invest-provider-alpaca run check:all`
Expected: PASS。

```bash
git add integrations/dsh-invest-provider-alpaca e2e/providers/18-alpaca.spec.ts scripts/e2e.mjs
git commit -m "feat(provider-alpaca): 入口、一致性、文档与 e2e"
```
