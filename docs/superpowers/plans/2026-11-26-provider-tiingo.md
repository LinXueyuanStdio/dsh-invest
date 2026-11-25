# Tiingo 美股分钟线 provider 实现计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 新增 `dsh-invest-provider-tiingo`，用 Key 给美股提供 `1m/5m/15m/30m/60m/1d`（免费档走 IEX）。

**Architecture:** 一个 history-only venue（`tiingo`，美股）。分钟走
`GET /iex/{ticker}/prices?resampleFreq=1min|5min|15min|30min|60min`；日线走
`GET /tiingo/daily/{ticker}/prices`。鉴权 `Authorization: Token <key>`。免费档 50 次/小时、
1000 次/天、500 个标的/月，包内按 50/小时 做令牌闸。

**Tech Stack:** TypeScript、vitest、Tiingo REST v1。

**Spec:** [2026-11-26-intraday-provider-coverage-design.md](../specs/2026-11-26-intraday-provider-coverage-design.md)

## Global Constraints

- 免费档：**500 个唯一标的/月、50 次/小时、1000 次/天**；写进 README，闸按 50/小时。
- caps：`timeframes: ['1m','5m','15m','30m','60m','1d']`、`pageSize: 5000`、`adjust: ['none']`
  （用原始价，`adj*` 字段不用）。
- 端点分两条：分钟 `/iex/…`，日线 `/tiingo/daily/…`。
- 时间：响应 `date` 是带偏移的 ISO（如 `2026-11-25T09:30:00-05:00`），`Date.parse` 安全；
  日线折 `00:00 UTC`。
- 闸满最多等 5 秒再抛 `rate-limited`；`429` 同样 `rate-limited`。
- 测试只跑本包：`pnpm --filter dsh-invest-provider-tiingo exec vitest run tests/<file>.spec.ts`。

## Review Focus

- 两条端点混用（分钟打到 `/tiingo/daily`）会回日线，图表看起来「分钟线只有几根」。
- `resampleFreq` 写错（`5min` vs `5Min`）上游 400，不是空页。
- 免费档的 500 标的/月是**唯一标的**计数，翻页同一标的不会重复计，但不能拿它做批量目录。
- `adjClose` 与 `close` 混用会让不复权的声明变成谎。

---

### Task 1: 脚手架与三处接线

**Files:**
- Create: `integrations/dsh-invest-provider-tiingo/`（抄模板）
- Modify: 根 `package.json` 两条脚本；workbench 的 `package.json` 与 `cordis.patch.yml`
- Test: `tests/conformance.spec.ts`

**Interfaces:**
- Produces: `tiingoManifests(options): readonly VenueManifest[]`（先返回空页的 `tiingo`）。

- [ ] **Step 1: 复制模板、改占位符；`MARKERS` 写 `api.tiingo.com`、`/iex/`、`/tiingo/daily/`、`resampleFreq`**
- [ ] **Step 2: 三处接线 + `pnpm install`**
- [ ] **Step 3: 包内整链**

Run: `pnpm --filter dsh-invest-provider-tiingo run check:all`
Expected: PASS。

- [ ] **Step 4: Commit**

```bash
git add integrations/dsh-invest-provider-tiingo package.json apps/dsh-invest-workbench pnpm-lock.yaml
git commit -m "feat(provider-tiingo): 脚手架与接线"
```

---

### Task 2: 配置、凭据与闸

**Files:**
- Create: `src/config.ts`、`src/host/auth.ts`、`src/host/gate.ts`
- Test: `tests/config.spec.ts`、`tests/auth.spec.ts`、`tests/gate.spec.ts`

**Interfaces:**
- Produces: `readConfig(input?): { apiKey: string; apiKeyEnv: string }`（默认 `TIINGO_API_KEY`）；
  `createHourlyGate({ limit: 50, windowMs: 3_600_000, now, waitMs: 5_000 })`。
- 凭据：`Authorization: Token <key>` 在 `auth.headersOf(key)` 里统一拼。

- [ ] **Step 1: 写失败测试**

```ts
expect(readConfig().apiKeyEnv).toBe('TIINGO_API_KEY');
expect(auth.headersOf('k')).toEqual({ Authorization: 'Token k' });

let t = 0;
const gate = createHourlyGate({ limit: 2, windowMs: 3_600_000, now: () => t, waitMs: 0 });
await gate.take(); await gate.take();
await expect(gate.take()).rejects.toThrow(/rate-limited/);
t += 3_600_000; await expect(gate.take()).resolves.toBeUndefined();
```

- [ ] **Step 2: 跑测试确认失败 → 实现 → 通过**

Run: `pnpm --filter dsh-invest-provider-tiingo exec vitest run tests/config.spec.ts tests/auth.spec.ts tests/gate.spec.ts`
Expected: 先 FAIL 后 PASS。

- [ ] **Step 3: Commit**

```bash
git add integrations/dsh-invest-provider-tiingo/src
git commit -m "feat(provider-tiingo): 配置、凭据与闸"
```

---

### Task 3: 符号、URL、解析

**Files:**
- Create: `src/host/symbol.ts`、`src/host/url.ts`、`src/host/parse.ts`
- Test: `tests/symbol.spec.ts`、`tests/url.spec.ts`、`tests/parse.spec.ts`、`tests/fixtures/iex-aapl-5m.json`

**Interfaces:**
- Produces: `tiingoSymbolOf(raw): string | undefined`（剥 `TIINGO:`，`[A-Z][A-Z0-9.-]{0,9}`）；
  `pricesUrl({ symbol, timeframe, from, to, limit, base? }): string`；
  `barsOf(body: unknown, timeframe: string): Bar[]`。
- 周期映射：分钟 `1m→1min` … `60m→60min`；日线不分 `resampleFreq`。

- [ ] **Step 1: 写失败测试**

```ts
const minute = new URL(pricesUrl({ symbol: 'AAPL', timeframe: '5m', from, to, limit: 5000 }));
expect(minute.pathname).toBe('/iex/AAPL/prices');
expect(minute.searchParams.get('resampleFreq')).toBe('5min');
expect(minute.searchParams.get('columns')).toBe('open,high,low,close,volume');

const daily = new URL(pricesUrl({ symbol: 'AAPL', timeframe: '1d', from, to, limit: 5000 }));
expect(daily.pathname).toBe('/tiingo/daily/AAPL/prices');
expect(daily.searchParams.get('resampleFreq')).toBeNull();

const bars = barsOf(readFixture('iex-aapl-5m.json'), '5m');
expect(bars[0]!.eventTime % 300_000).toBe(0);
expect(barsOf([], '5m')).toEqual([]);
```

- [ ] **Step 2: 跑测试确认失败 → 实现**

`barsOf`：数组、每项 `date/open/high/low/close/volume`；`Date.parse(date)`；`1d` 折零点；
缺 `volume` 留 `undefined`；升序、去重、丢空行。非数组且不是 `{detail: …}` 错误体时抛解析错。

- [ ] **Step 3: 跑测试确认通过**

Run: `pnpm --filter dsh-invest-provider-tiingo exec vitest run tests/symbol.spec.ts tests/url.spec.ts tests/parse.spec.ts`
Expected: PASS。

- [ ] **Step 4: Commit**

```bash
git add integrations/dsh-invest-provider-tiingo/src/host integrations/dsh-invest-provider-tiingo/tests
git commit -m "feat(provider-tiingo): 符号、URL 与解析"
```

---

### Task 4: history 切面与 manifest

**Files:**
- Create: `src/host/venue.ts`；Modify: `src/shared/manifest.ts`
- Test: `tests/venue.spec.ts`、`tests/manifest.spec.ts`

**Interfaces:**
- Produces: `tiingoHistoryFacet(options: { auth; gate; base?; now? }): HistoryFacet`；
  `tiingoManifests(options)`（`requiresApiKey: true`，美股时钟 + NYSE 假期表）。

- [ ] **Step 1: 写失败测试**

```ts
const page = await facet.fetch({ series: { …, symbol: 'AAPL', timeframe: '5m' }, from, to, limit: 2 }, port);
expect(page.bars).toHaveLength(2);
expect(new URL(port.calls[0]!).searchParams.get('startDate')).toBe(new Date(from).toISOString());
await expect(facet.fetch({ series: { …, symbol: 'AAPL', timeframe: '1m' }, from, to, limit: 2 }, limitedPort))
  .rejects.toThrow(/rate-limited/);
```

- [ ] **Step 2: 跑测试确认失败 → 实现**

顺序：符号 → Key（缺失抛带字段名的错）→ `gate.take()` → URL → `fetchJson`（`Authorization`）→
非 2xx 映射（401/403 `not-covered`、429 `rate-limited`）→ `barsOf` → 裁窗口 → 去重 → 留尾部。
分钟窗口跨多天时上游会一次给全段，`limit` 由我们裁。

- [ ] **Step 3: 跑测试确认通过**

Run: `pnpm --filter dsh-invest-provider-tiingo exec vitest run tests/venue.spec.ts tests/manifest.spec.ts`
Expected: PASS。

- [ ] **Step 4: Commit**

```bash
git add integrations/dsh-invest-provider-tiingo/src integrations/dsh-invest-provider-tiingo/tests
git commit -m "feat(provider-tiingo): history 与 manifest"
```

---

### Task 5: 入口、一致性、文档与 manual e2e

**Files:**
- Modify: `src/index.ts`；Create: `tests/index.spec.ts`；Modify: `tests/conformance.spec.ts`、`README.md`、`CHANGELOG.md`
- Create: `e2e/providers/19-tiingo.spec.ts`

- [ ] **Step 1: 入口测试**
- [ ] **Step 2: conformance**
- [ ] **Step 3: README**：免费档 500 标的/月、50/小时、1000/天；IEX 实时但不是 SIP；不复权；只有美股
- [ ] **Step 4: e2e（manual）**：有 `TIINGO_API_KEY` 时跑 `TIINGO:AAPL` 的 `5m`（`bars.length > 1`），否则 `test.skip`
- [ ] **Step 5: 整链**

Run: `pnpm --filter dsh-invest-provider-tiingo run check:all`
Expected: PASS。

```bash
git add integrations/dsh-invest-provider-tiingo e2e/providers/19-tiingo.spec.ts scripts/e2e.mjs
git commit -m "feat(provider-tiingo): 入口、一致性、文档与 e2e"
```
