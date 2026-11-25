# Twelve Data provider 实现计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 新增 `dsh-invest-provider-twelvedata`，一个 Key 覆盖美股（默认）并可按订阅档位开启港股 / A 股。

**Architecture:** 一个 venue（`twelvedata`），市场范围由**注册期**配置 `markets` 决定
（`'us' | 'hk' | 'cn'` 的逗号分隔，默认 `us`），caps 只声明被开启的市场能兑现的周期。
上游 `GET /time_series`，`outputsize ≤ 5000`，`end_date` 翻页；包内 8 次/60 秒的令牌闸。

**Tech Stack:** TypeScript、vitest、Twelve Data REST。

**Spec:** [2026-11-26-intraday-provider-coverage-design.md](../specs/2026-11-26-intraday-provider-coverage-design.md)

## Global Constraints

- 免费 Basic：**8 credits/分钟、800/天**；HKEX 与 A 股交易所属 **Pro 及以上**档位。
  所以默认只开 `us`，README 写清各档位能开的市场。
- 周期：上游 `1min/5min/15min/30min/1h/1day`；caps 用 `['1m','5m','15m','30m','60m','1d']`，
  `pageSize: 5000`，`adjust: ['none']`。
- `1min` 数据只从 **2020-02-10** 开始；intraday 一般只有几年。
- 时间：请求带 `timezone=UTC`，`values[].datetime` 解析成 UTC；`1day` 再折到 `00:00 UTC`。
- 符号：美股 `AAPL`；港股 `0700` + `exchange=HKEX`；A 股 `600519` + `exchange=SSE` / `000001` + `SZSE`。
- 包内闸：8 次/60 秒，满时最多等 5 秒，然后抛 `rate-limited`。
- 测试只跑本包：`pnpm --filter dsh-invest-provider-twelvedata exec vitest run tests/<file>.spec.ts`。

## Review Focus

- 默认配置下不能声明港股/A 股市场：用户点了会拿到 403，而 caps 不该预先撒谎。
- `time_series` 在错误时 **HTTP 200 + `{code, message, status:'error'}`**，光看状态码会当成成功。
- `end_date` 的语义是「截止到这个时间」，翻页必须用 `to - 1ms`，否则同一根会重复出现。
- 港股/A 股的交换名写错（`HKEX`/`SSE`/`SZSE`）上游回空 `values`，不能当成空页放过去。

---

### Task 1: 脚手架与三处接线

**Files:**
- Create: `integrations/dsh-invest-provider-twelvedata/`（抄模板）
- Modify: 根 `package.json` 两条脚本；workbench 的 `package.json` 与 `cordis.patch.yml`
- Test: `tests/conformance.spec.ts`

**Interfaces:**
- Produces: `src/shared/manifest.ts` 的 `twelveDataManifests(options): readonly VenueManifest[]`（先返回 `twelvedata`，`history.fetch` 返回空页）。

- [ ] **Step 1: 复制模板、改 5 处占位符；`MARKERS` 写 `api.twelvedata.com`、`/time_series`、`exchange_timezone`、`values`**
- [ ] **Step 2: 三处接线 + `pnpm install`**
- [ ] **Step 3: 包内整链**

Run: `pnpm --filter dsh-invest-provider-twelvedata run check:all`
Expected: PASS。

- [ ] **Step 4: Commit**

```bash
git add integrations/dsh-invest-provider-twelvedata package.json apps/dsh-invest-workbench pnpm-lock.yaml
git commit -m "feat(provider-twelvedata): 脚手架与接线"
```

---

### Task 2: 配置、凭据与市场范围

**Files:**
- Create: `src/config.ts`、`src/host/auth.ts`
- Test: `tests/config.spec.ts`

**Interfaces:**
- Produces: `readConfig(input?): { apiKey: string; apiKeyEnv: string; markets: readonly TwelveMarket[] }`；
  `type TwelveMarket = 'us' | 'hk' | 'cn'`；`parseMarkets(raw: string): readonly TwelveMarket[]`。
- 默认：`apiKeyEnv='TWELVEDATA_API_KEY'`、`markets='us'`。

- [ ] **Step 1: 写失败测试**

```ts
expect(readConfig().markets).toEqual(['us']);
expect(parseMarkets('us,hk')).toEqual(['us', 'hk']);
expect(parseMarkets('us,xx,cn')).toEqual(['us', 'cn']);   // 未知项忽略
expect(parseMarkets('')).toEqual(['us']);                 // 空回默认
```

- [ ] **Step 2: 跑测试确认失败 → 实现 → 通过**

Run: `pnpm --filter dsh-invest-provider-twelvedata exec vitest run tests/config.spec.ts`
Expected: 先 FAIL 后 PASS。

- [ ] **Step 3: Commit**

```bash
git add integrations/dsh-invest-provider-twelvedata/src
git commit -m "feat(provider-twelvedata): 配置与市场范围"
```

---

### Task 3: 符号、URL、解析、闸

**Files:**
- Create: `src/host/symbol.ts`、`src/host/url.ts`、`src/host/parse.ts`、`src/host/gate.ts`
- Test: `tests/symbol.spec.ts`、`tests/url.spec.ts`、`tests/parse.spec.ts`、`tests/gate.spec.ts`、`tests/fixtures/time-series-aapl-5m.json`

**Interfaces:**
- Produces: `twelveSymbolOf(market, raw): { symbol: string; exchange?: string } | undefined`；
  `seriesUrl({ market, symbol, timeframe, from, to, limit, apiKey }): string`；
  `barsOf(body: unknown, timeframe: string): Bar[]`；`createTokenGate({ limit, windowMs, now, waitMs })`。
- 周期映射：`1m→1min`、`5m→5min`、`15m→15min`、`30m→30min`、`60m→1h`、`1d→1day`。

- [ ] **Step 1: 写失败测试**

```ts
expect(twelveSymbolOf('us', 'TWELVEDATA:AAPL')).toEqual({ symbol: 'AAPL' });
expect(twelveSymbolOf('hk', 'hk00700')).toEqual({ symbol: '0700', exchange: 'HKEX' });
expect(twelveSymbolOf('cn', 'sh600519')).toEqual({ symbol: '600519', exchange: 'SSE' });

const url = new URL(seriesUrl({ market: 'us', symbol: 'AAPL', timeframe: '5m', from, to, limit: 500, apiKey: 'k' }));
expect(url.searchParams.get('interval')).toBe('5min');
expect(url.searchParams.get('timezone')).toBe('UTC');
expect(url.searchParams.get('outputsize')).toBe('500');
expect(url.searchParams.get('end_date')).toBe('2026-11-25T00:00:00Z');
```

- [ ] **Step 2: 写失败的解析测试**

```ts
const bars = barsOf(readFixture('time-series-aapl-5m.json'), '5m');
expect(bars.length).toBeGreaterThan(10);
expect(bars[0]!.eventTime % 300_000).toBe(0);

// 200 + status:'error' 必须抛，不是空页
expect(() => barsOf({ status: 'error', code: 401, message: 'bad key' }, '5m')).toThrow(/401/);
// 合法的空
expect(barsOf({ status: 'ok', values: [] }, '5m')).toEqual([]);
```

- [ ] **Step 3: 跑测试确认失败 → 实现**

`barsOf`：`body.status === 'error'` → 按 `code` 抛（401/403 → 配置类、429 → 限流）；
`values[]` 的 `datetime` 按 `timezone=UTC` 解析；`1d` 折 `00:00 UTC`；
缺 `volume` 留 `undefined`；升序、去重、丢空行。
`gate.take`：与 Polygon 同构（滑窗计数、`waitMs` 上限后抛）。

- [ ] **Step 4: 跑测试确认通过**

Run: `pnpm --filter dsh-invest-provider-twelvedata exec vitest run tests/symbol.spec.ts tests/url.spec.ts tests/parse.spec.ts tests/gate.spec.ts`
Expected: PASS。

- [ ] **Step 5: Commit**

```bash
git add integrations/dsh-invest-provider-twelvedata/src/host integrations/dsh-invest-provider-twelvedata/tests
git commit -m "feat(provider-twelvedata): 符号、URL、解析与闸"
```

---

### Task 4: history 切面与 manifest

**Files:**
- Create: `src/host/venue.ts`；Modify: `src/shared/manifest.ts`
- Test: `tests/venue.spec.ts`、`tests/manifest.spec.ts`

**Interfaces:**
- Consumes: Task 3 的四个函数 + Task 2 的 `markets`。
- Produces: `twelveHistoryFacet(options): HistoryFacet`；`twelveDataManifests(options)`（单个 venue，`markets` 数组按开启的市场生成）。

- [ ] **Step 1: 写失败的 manifest 测试**

```ts
const onlyUs = twelveDataManifests({ markets: ['us'] })[0]!;
expect(onlyUs.markets).toHaveLength(1);
expect(onlyUs.markets[0]!.display).toEqual({ zh: '美股', en: 'US equities' });

const hkToo = twelveDataManifests({ markets: ['us', 'hk'] })[0]!;
expect(hkToo.markets.map((m) => m.display.zh)).toEqual(['美股', '港股']);
expect(hkToo.markets.map((m) => m.clock.timezone)).toEqual(['America/New_York', 'Asia/Hong_Kong']);
```

- [ ] **Step 2: 写失败的 venue 测试**

```ts
const facet = twelveHistoryFacet({ markets: ['us'], auth: stubAuth('k'), gate: okGate });
const page = await facet.fetch({ series: { venue: 'twelvedata', family: 'stock', symbol: 'AAPL', timeframe: '5m' }, from, to, limit: 2 }, port);
expect(page.bars).toHaveLength(2);
await expect(facet.fetch({ series: { …, symbol: '0700' }, from, to, limit: 2 }, port)).rejects.toThrow(/市场/);
```

- [ ] **Step 3: 跑测试确认失败 → 实现**

`fetch`：市场未开启 → 抛 `not-covered`；Key 缺失 → 抛带操作指引的错；闸 → URL →
`fetchJson` → `barsOf` → 裁窗口 → 去重 → 留尾部。`markets` 为空时 manifest 校验会拒，
`readConfig` 保证至少 `us`。

- [ ] **Step 4: 跑测试确认通过**

Run: `pnpm --filter dsh-invest-provider-twelvedata exec vitest run tests/venue.spec.ts tests/manifest.spec.ts`
Expected: PASS。

- [ ] **Step 5: Commit**

```bash
git add integrations/dsh-invest-provider-twelvedata/src integrations/dsh-invest-provider-twelvedata/tests
git commit -m "feat(provider-twelvedata): history 与 manifest"
```

---

### Task 5: 入口、一致性、文档与 manual e2e

**Files:**
- Modify: `src/index.ts`；Create: `tests/index.spec.ts`；Modify: `tests/conformance.spec.ts`、`README.md`、`CHANGELOG.md`
- Create: `e2e/providers/17-twelvedata.spec.ts`

- [ ] **Step 1: 入口测试**（一次 `provideVenues`、`plugin` 正确、disposer 被 `ctx.effect` 接管）
- [ ] **Step 2: conformance**（`for (const check of describeVenue(manifest)) it(...)`）
- [ ] **Step 3: README**：档位表（Basic 只有美股；HKEX/A 股需 Pro）、8 credits/分、1m 从 2020-02-10 起、不复权、`markets` 配置写法
- [ ] **Step 4: e2e（manual）**：有 `TWELVEDATA_API_KEY` 时跑 `TWELVEDATA:AAPL` 的 `5m`，断言 `bars.length > 1`；无 Key 时 `test.skip`
- [ ] **Step 5: 整链**

Run: `pnpm --filter dsh-invest-provider-twelvedata run check:all`
Expected: PASS。

```bash
git add integrations/dsh-invest-provider-twelvedata e2e/providers/17-twelvedata.spec.ts scripts/e2e.mjs
git commit -m "feat(provider-twelvedata): 入口、一致性、文档与 e2e"
```
