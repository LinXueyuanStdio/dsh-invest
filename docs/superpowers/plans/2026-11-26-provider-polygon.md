# Polygon 美股分钟线 provider 实现计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 新增 `dsh-invest-provider-polygon`，用 API Key 给美股提供 `1m/5m/15m/30m/60m/1d`。

**Architecture:** 一个 history-only venue（`polygon`，美股）。上游是
`GET /v2/aggs/ticker/{ticker}/range/{multiplier}/{timespan}/{from}/{to}`，`apiKey` 走 query；
包内自带一个 5 次/60 秒的令牌闸（免费档），闸满时**最多等 5 秒**再抛 `rate-limited`。

**Tech Stack:** TypeScript、vitest、Polygon REST（`/v2/aggs`）。

**Spec:** [2026-11-26-intraday-provider-coverage-design.md](../specs/2026-11-26-intraday-provider-coverage-design.md)

## Global Constraints

- 免费档 **Basic**：5 调用/分钟、2 年历史、无实时；分钟聚合可用。这些写进 README。
- caps：`timeframes: ['1m','5m','15m','30m','60m','1d']`、`pageSize: 5000`、`adjust: ['none']`
  （请求 `adjusted=false`，不复权）。
- 单页上限 `limit=5000`（上游 50000，但核心最多 5000）；按窗口翻页，不用 `next_url`。
- 时间：`results[].t` 是 epoch **毫秒**（不用换算）；日线要折到 `00:00 UTC`。
- 鉴权：`apiKey` 只走 query，不写进日志/错误消息。
- 测试只跑本包：`pnpm --filter dsh-invest-provider-polygon exec vitest run tests/<file>.spec.ts`。

## Review Focus

- 免费档只有 2 年：更早的窗口上游回 `resultsCount: 0`，必须空页而不是报错。
- `results` 缺字段/为 `null` 时不能补 0；`vw` 不是价格，别当收盘。
- 429 与 403（Key 无效/无权限）要分开：429 可重试，403 是配置问题、文案要指向 Key。
- 闸满后立刻抛错会让翻页失败；等 5 秒是上限，超过就 `rate-limited`。

---

### Task 1: 脚手架与三处接线

**Files:**
- Create: `integrations/dsh-invest-provider-polygon/`（抄模板）
- Modify: 根 `package.json` 两个列表；`apps/dsh-invest-workbench/{package.json,cordis.patch.yml}`
- Test: `tests/conformance.spec.ts`

**Interfaces:**
- Produces: `src/shared/manifest.ts` 的 `polygonManifests(): readonly VenueManifest[]`（先只含 `polygon`，`history.fetch` 返回空页）。

- [ ] **Step 1: 复制模板、改 5 处占位符、`MARKERS` 写 `api.polygon.io`、`/v2/aggs/ticker/`、`resultsCount`、`vw`**
- [ ] **Step 2: 三处接线（根两条脚本、workbench 依赖 + patch 行）+ `pnpm install`**
- [ ] **Step 3: 跑包内整链**

Run: `pnpm --filter dsh-invest-provider-polygon run check:all`
Expected: PASS。

- [ ] **Step 4: Commit**

```bash
git add integrations/dsh-invest-provider-polygon package.json apps/dsh-invest-workbench pnpm-lock.yaml
git commit -m "feat(provider-polygon): 脚手架与接线"
```

---

### Task 2: 配置与凭据

**Files:**
- Create: `src/config.ts`、`src/host/auth.ts`、`src/host/provider-config.ts`
- Modify: `src/index.ts`（注册配置面）
- Test: `tests/config.spec.ts`、`tests/auth.spec.ts`

**Interfaces:**
- Produces: `readConfig(input?: ConfigInput): { apiKey: string; apiKeyEnv: string }`；
  `createPolygonAuth({ options, credentials, environment })` 的 `resolve(q.credentials?): Promise<string | undefined>`。
- 配置字段：`apiKey`（明文逃生口，`role('secret')`）、`apiKeyEnv`（默认 `POLYGON_API_KEY`），两者 `.volatile().loose()`。

- [ ] **Step 1: 写失败测试**

```ts
expect(readConfig().apiKeyEnv).toBe('POLYGON_API_KEY');
expect(await auth.resolve({ POLYGON_API_KEY: 'k' })).toBe('k');   // 工作区凭据优先
expect(await auth.resolve(undefined)).toBeUndefined();            // 没配就是 undefined，不是空串
```

- [ ] **Step 2: 跑测试确认失败 → 实现 → 通过**

Run: `pnpm --filter dsh-invest-provider-polygon exec vitest run tests/config.spec.ts tests/auth.spec.ts`
Expected: 先 FAIL 后 PASS。

- [ ] **Step 3: Commit**

```bash
git add integrations/dsh-invest-provider-polygon/src
git commit -m "feat(provider-polygon): 配置与凭据"
```

---

### Task 3: URL、解析与限流闸

**Files:**
- Create: `src/host/url.ts`、`src/host/parse.ts`、`src/host/gate.ts`
- Test: `tests/url.spec.ts`、`tests/parse.spec.ts`、`tests/gate.spec.ts`、`tests/fixtures/aggs-aapl-5m.json`

**Interfaces:**
- Produces: `aggsUrl({ ticker, timeframe, from, to, limit, apiKey, base? }): string`；
  `barsOf(body: unknown, timeframe: string): Bar[]`；`createTokenGate({ limit, windowMs, now, waitMs }): { take(): Promise<void> }`。
- 周期映射：`1m→1/minute`、`5m→5/minute`、`15m→15/minute`、`30m→30/minute`、`60m→1/hour`、`1d→1/day`。

- [ ] **Step 1: 写失败的 URL 测试**

```ts
const url = new URL(aggsUrl({ ticker: 'AAPL', timeframe: '5m', from: Date.UTC(2026, 10, 20), to: Date.UTC(2026, 10, 25), limit: 5000, apiKey: 'k' }));
expect(url.pathname).toBe('/v2/aggs/ticker/AAPL/range/5/minute/2026-11-20/2026-11-25');
expect(url.searchParams.get('adjusted')).toBe('false');
expect(url.searchParams.get('sort')).toBe('asc');
expect(url.searchParams.get('limit')).toBe('5000');
```

- [ ] **Step 2: 写失败的解析与闸测试**

```ts
const bars = barsOf(readFixture('aggs-aapl-5m.json'), '5m');
expect(bars.length).toBeGreaterThan(10);
expect(bars[0]!.eventTime % 300_000).toBe(0);
expect(barsOf({ resultsCount: 0, results: [] }, '1m')).toEqual([]);
expect(barsOf(readFixture('aggs-aapl-5m.json'), '1d')[0]!.eventTime % 86_400_000).toBe(0);

let t = 0;
const gate = createTokenGate({ limit: 2, windowMs: 60_000, now: () => t, waitMs: 0 });
await gate.take(); await gate.take();
await expect(gate.take()).rejects.toThrow(/rate-limited/);
t += 60_000; await expect(gate.take()).resolves.toBeUndefined();
```

- [ ] **Step 3: 跑测试确认失败 → 实现**

`barsOf`：`results[]` 取 `o/h/l/c/v/t`（`v` 缺失留 `undefined`）；`t` 已是毫秒；
`1d` 折 `Math.floor(t / 86_400_000) * 86_400_000`；升序、去重、丢空行。
`gate.take`：滑窗计数；满时如果 `waitMs === 0` 立刻抛，否则最多等 `waitMs` 再抛。

- [ ] **Step 4: 跑测试确认通过**

Run: `pnpm --filter dsh-invest-provider-polygon exec vitest run tests/url.spec.ts tests/parse.spec.ts tests/gate.spec.ts`
Expected: PASS。

- [ ] **Step 5: Commit**

```bash
git add integrations/dsh-invest-provider-polygon/src/host integrations/dsh-invest-provider-polygon/tests
git commit -m "feat(provider-polygon): URL、解析与限流闸"
```

---

### Task 4: history 切面

**Files:**
- Create: `src/host/venue.ts`；Modify: `src/shared/manifest.ts`
- Test: `tests/venue.spec.ts`、`tests/manifest.spec.ts`

**Interfaces:**
- Consumes: `polygonSymbolOf`（`tests/symbol.spec.ts` 内的纯函数，剥 `POLYGON:` 前缀，只收 `[A-Z][A-Z0-9.-]{0,9}`）。
- Produces: `polygonHistoryFacet(options): HistoryFacet`（`options` 含 `auth`、`gate`、`base?`、`now?`）。

- [ ] **Step 1: 写失败测试**

```ts
const facet = polygonHistoryFacet({ auth: stubAuth('k'), gate: createTokenGate({ limit: 100, windowMs: 60_000, now: () => 0, waitMs: 0 }) });
const page = await facet.fetch({ series: { venue: 'polygon', family: 'stock', symbol: 'POLYGON:AAPL', timeframe: '5m' }, from, to, limit: 2 }, port);
expect(page.bars).toHaveLength(2);
expect(page.bars[1]!.eventTime).toBeGreaterThan(page.bars[0]!.eventTime);

const noKey = polygonHistoryFacet({ auth: stubAuth(undefined), gate });
await expect(noKey.fetch({ … }, port)).rejects.toThrow(/API Key/);
expect(facet.classifyError(new Error('HTTP 429'))).toBe('rate-limited');
expect(facet.classifyError(new Error('HTTP 403'))).toBe('not-covered');
```

- [ ] **Step 2: 跑测试确认失败 → 实现**

顺序：解析 Key（没有就抛带操作指引的错）→ `gate.take()` → `aggsUrl` → `fetchJson` →
非 2xx 映射（429 `rate-limited`、401/403 `not-covered`）→ `barsOf` → 裁窗口 → 去重 → 留尾部。

- [ ] **Step 3: manifest**

`id: 'polygon'`、`assetClass: 'equity'`、`marketType: 'stock'`、`requiresApiKey: true`、
`accepts` 用 symbol 谓词、时钟抄 fmp 的美股 09:30–16:00 + 同一份 NYSE 假期表（复制常量并注释来源）。

- [ ] **Step 4: 跑测试确认通过**

Run: `pnpm --filter dsh-invest-provider-polygon exec vitest run tests/venue.spec.ts tests/manifest.spec.ts`
Expected: PASS。

- [ ] **Step 5: Commit**

```bash
git add integrations/dsh-invest-provider-polygon/src integrations/dsh-invest-provider-polygon/tests
git commit -m "feat(provider-polygon): history 切面"
```

---

### Task 5: 入口、一致性、文档与 manual e2e

**Files:**
- Modify: `src/index.ts`；Create: `tests/index.spec.ts`；Modify: `tests/conformance.spec.ts`
- Modify: `README.md`、`CHANGELOG.md`
- Create: `e2e/providers/16-polygon.spec.ts`

- [ ] **Step 1: 入口测试**

`apply(ctx)` 注册一次 `provideVenues`，`plugin === PLUGIN_NAME`，且 `ctx.effect` 返回 disposer。

- [ ] **Step 2: conformance**

```ts
for (const manifest of polygonManifests()) for (const check of describeVenue(manifest)) it(check.name, check.run);
```

- [ ] **Step 3: 文档**

README 写：免费档 5 次/分、2 年历史、无实时；Key 名 `POLYGON_API_KEY`；包内闸会等 5 秒后报
`rate-limited`；分钟不复权；只有美股。

- [ ] **Step 4: e2e（manual）**

`POLYGON_API_KEY` 存在时跑：`POLYGON:AAPL` 切 `5m`，断言 `bars.length > 1`；
没有 Key 时 `test.skip('需要 POLYGON_API_KEY')`。

- [ ] **Step 5: 整链**

Run: `pnpm --filter dsh-invest-provider-polygon run check:all`
Expected: PASS。

```bash
git add integrations/dsh-invest-provider-polygon e2e/providers/16-polygon.spec.ts scripts/e2e.mjs
git commit -m "feat(provider-polygon): 入口、一致性、文档与 e2e"
```
