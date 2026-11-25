# Yahoo Finance 分钟线 provider 实现计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 新增 `dsh-invest-provider-yahoo`，零 key 给 A 股 / 港股 / 美股提供分钟 K 线与日线。

**Architecture:** 一个包、三个 history-only venue（`yahoo.us` / `yahoo.hk` / `yahoo.cn`），
每个 venue = 一个市场时钟 + 一个符号谓词 + 同一个 `history` 切面。上游是
`GET /v8/finance/chart/{symbol}`，无鉴权、要浏览器 UA；按 `period1/period2` 取窗口，
按 interval 的上限夹取起点，返回前裁窗口并留尾部。

**Tech Stack:** TypeScript、esbuild、vitest、`dsh-invest` 的 `VenueManifest` / `HistoryFacet` 契约。

**Spec:** [2026-11-26-intraday-provider-coverage-design.md](../specs/2026-11-26-intraday-provider-coverage-design.md)

## Global Constraints

- 包内无运行期 `dependencies`；`dsh-invest` 只做 `peerDependencies`（`workspace:^`）。
- 出站只走 `EgressPort.fetchJson`；值导入只允许 `dsh-invest/identity`。
- `caps.timeframes = ['1m','5m','15m','30m','60m','1d']`，`adjust: ['none']`，`pageSize: 5000`。
- 一页：升序 → 去重留最后 → 裁 `[from,to]` → 多则 `slice(len - limit)`。
- 日线 `eventTime` = 交易日 `00:00 UTC`；分钟 = 上游 epoch 秒 × 1000。
- 空页是合法页：`{ bars: [] }`。
- 请求必须带 `User-Agent`（无 UA 实测直接 429）；`429` 必须分类成 `rate-limited`。
- 上游保留期（写死成常量，进 README）：`1m` 7 天，`5m/15m/30m/60m` 60 天，`1d` 无限。
- 测试只跑本包：`pnpm --filter dsh-invest-provider-yahoo exec vitest run tests/<file>.spec.ts`。

## Review Focus

- 请求窗口超出保留期时**不能**返回别的时间段：要么空页，要么夹到保留期内。
- 日线时间戳落在交易所开盘时刻（美股 14:30 UTC），必须折到 UTC 零点。
- 停牌/非交易时段上游给 `null` 槽位，必须丢行而不是补 0。
- `from` 很老、`to` 也很老（超出保留期）时不该发请求。
- caps 里不许出现 Yahoo 返回不了的行（`2m`/`90m` 不声明）。

---

### Task 1: 脚手架与三处接线

**Files:**
- Create: `integrations/dsh-invest-provider-yahoo/`（整包，抄模板）
- Modify: 根 `package.json`（`build:all` 与 `check:all` 各加一条 `pnpm --filter dsh-invest-provider-yahoo run …`）
- Modify: `apps/dsh-invest-workbench/package.json` 与 `apps/dsh-invest-workbench/cordis.patch.yml`
- Test: `integrations/dsh-invest-provider-yahoo/tests/conformance.spec.ts`

**Interfaces:**
- Produces: `src/shared/manifest.ts` 的 `yahooManifests(): readonly VenueManifest[]`（先只返回 `yahoo.us`，`history.fetch` 返回空页）。

- [ ] **Step 1: 复制模板并改名**

```bash
mkdir -p integrations/dsh-invest-provider-yahoo
cp -R .dsh/skills/writing-dsh-invest-provider/templates/provider/. integrations/dsh-invest-provider-yahoo/
cd integrations/dsh-invest-provider-yahoo
grep -rln '__slug__\|__display_zh__\|__display_en__' . | xargs sed -i '' \
  -e 's/__slug__/yahoo/g' -e 's/__display_zh__/Yahoo Finance/g' -e 's/__display_en__/Yahoo Finance/g'
rm src/index.guarded.ts
```

- [ ] **Step 2: 填 `MARKERS`（`scripts/build.mjs`）**

`finance.yahoo.com`、`/v8/finance/chart/`、`indicators`、`adjclose` 四个字符串都放进去。

- [ ] **Step 3: 抄四份包文档**

从 `integrations/dsh-invest-provider-fmp/` 拷 `LICENSE` 与 `THIRD-PARTY-NOTICES.md` 的骨架，
`README.md` 先写一句话（源、市场、周期、无凭据），`CHANGELOG.md` 写 `0.1.0`。

- [ ] **Step 4: 三处接线**

根 `package.json` 的 `build:all`、`check:all` 各加一条；核心 `packages/dsh-invest/src/client/provider-catalog.ts`
的 `PROVIDER_CATALOG` 加一行（`group: 'global-equity'`，`chips: ['quote']`）；workbench 的 `dependencies` 加
`"dsh-invest-provider-yahoo": "workspace:^"`，`cordis.patch.yml` 加 `- id: …` / `name: …` 两行。

- [ ] **Step 5: 装依赖并跑包内全链路**

Run: `pnpm install && pnpm --filter dsh-invest-provider-yahoo run check:all`
Expected: PASS（模板自带的 conformance 用例通过）。

- [ ] **Step 6: Commit**

```bash
git add integrations/dsh-invest-provider-yahoo package.json apps/dsh-invest-workbench pnpm-lock.yaml
git commit -m "feat(provider-yahoo): 脚手架与接线"
```

---

### Task 2: 符号归一化

**Files:**
- Create: `integrations/dsh-invest-provider-yahoo/src/host/symbol.ts`
- Test: `tests/symbol.spec.ts`

**Interfaces:**
- Produces: `type YahooMarket = 'us' | 'hk' | 'cn'`；`yahooSymbolOf(market, raw): string | undefined`；`yahooAccepts(market): (ticker: string) => boolean`。

- [ ] **Step 1: 写失败测试**

```ts
expect(yahooSymbolOf('us', 'AAPL')).toBe('AAPL');
expect(yahooSymbolOf('us', 'YAHOO:AAPL')).toBe('AAPL');
expect(yahooSymbolOf('us', 'AAPL.US')).toBe('AAPL');
expect(yahooSymbolOf('hk', 'hk00700')).toBe('0700.HK');
expect(yahooSymbolOf('hk', '0700.HK')).toBe('0700.HK');
expect(yahooSymbolOf('hk', '0700')).toBeUndefined();
expect(yahooSymbolOf('cn', 'sh600519')).toBe('600519.SS');
expect(yahooSymbolOf('cn', 'sz000001')).toBe('000001.SZ');
expect(yahooSymbolOf('cn', '600519')).toBeUndefined();
expect(yahooSymbolOf('cn', 'bj920982')).toBeUndefined();
```

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest-provider-yahoo exec vitest run tests/symbol.spec.ts`
Expected: FAIL（模块不存在）。

- [ ] **Step 3: 实现**

港股：剥 `hk` 前缀后补齐到 4 位再拼 `.HK`（Yahoo 用 `0700.HK`，不是 `00700.HK`）；
A 股：`sh` → `.SS`、`sz` → `.SZ`，北交所不认；美股：剥 `YAHOO:` 与 `.US`，只收
`/^[A-Z][A-Z0-9.-]{0,9}$/`。任何无法唯一确定交易所的写法返回 `undefined`（不猜）。

- [ ] **Step 4: 跑测试确认通过**

Run: `pnpm --filter dsh-invest-provider-yahoo exec vitest run tests/symbol.spec.ts`
Expected: PASS。

- [ ] **Step 5: Commit**

```bash
git add integrations/dsh-invest-provider-yahoo/src/host/symbol.ts integrations/dsh-invest-provider-yahoo/tests/symbol.spec.ts
git commit -m "feat(provider-yahoo): 符号归一化"
```

---

### Task 3: 请求 URL 与保留期夹取

**Files:**
- Create: `src/host/url.ts`
- Test: `tests/url.spec.ts`

**Interfaces:**
- Produces: `retentionMsOf(timeframe: string): number | undefined`；`chartUrl(input: { symbol: string; timeframe: string; from: number; to: number; base?: string }): string`。

- [ ] **Step 1: 写失败测试**

```ts
const to = Date.UTC(2026, 10, 25, 12);
const url = new URL(chartUrl({ symbol: '600519.SS', timeframe: '1m', from: to - 30 * DAY, to }));
expect(url.pathname).toBe('/v8/finance/chart/600519.SS');
expect(url.searchParams.get('interval')).toBe('1m');
expect(Number(url.searchParams.get('period1'))).toBe(Math.floor((to - 7 * DAY) / 1000));
expect(Number(url.searchParams.get('period2'))).toBe(Math.floor((to + 1000) / 1000));
expect(url.searchParams.get('includePrePost')).toBe('false');
expect(retentionMsOf('5m')).toBe(60 * DAY);
expect(retentionMsOf('1d')).toBeUndefined();
```

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest-provider-yahoo exec vitest run tests/url.spec.ts`
Expected: FAIL。

- [ ] **Step 3: 实现**

`timeframe → interval` 恒等映射（`1m/5m/15m/30m/60m/1d`）。起点按 `retentionMsOf` 夹：
`start = max(from, to - retention)`；`period2 = to + 1000`（上游右开）。
`base` 缺省 `https://query1.finance.yahoo.com`。

- [ ] **Step 4: 跑测试确认通过**

Run: `pnpm --filter dsh-invest-provider-yahoo exec vitest run tests/url.spec.ts`
Expected: PASS。

- [ ] **Step 5: Commit**

```bash
git add integrations/dsh-invest-provider-yahoo/src/host/url.ts integrations/dsh-invest-provider-yahoo/tests/url.spec.ts
git commit -m "feat(provider-yahoo): 请求 URL 与保留期夹取"
```

---

### Task 4: 响应解析

**Files:**
- Create: `src/host/parse.ts`、`tests/fixtures/chart-aapl-1m.json`、`tests/fixtures/chart-600519-1d.json`
- Test: `tests/parse.spec.ts`

**Interfaces:**
- Produces: `class YahooError extends Error { readonly kind: 'not-covered' | 'upstream-error' }`；`barsOf(body: unknown, timeframe: string): Bar[]`。

- [ ] **Step 1: 录制 fixture（一次即可）**

```bash
curl -s -H 'User-Agent: Mozilla/5.0' 'https://query1.finance.yahoo.com/v8/finance/chart/AAPL?interval=1m&period1=0&period2=9999999999' -o tests/fixtures/chart-aapl-1m.json
curl -s -H 'User-Agent: Mozilla/5.0' 'https://query1.finance.yahoo.com/v8/finance/chart/600519.SS?interval=1d&period1=0&period2=9999999999' -o tests/fixtures/chart-600519-1d.json
```

把 `period1` 改成一个近 7 天里的时间点再录，否则 1m 会回 `chart.error`。

- [ ] **Step 2: 写失败测试**

```ts
const body = readFixture('chart-aapl-1m.json');
const bars = barsOf(body, '1m');
expect(bars.length).toBeGreaterThan(10);
expect(bars[0]!.eventTime % 60_000).toBe(0);
expect(bars.every((b) => b.high >= b.low)).toBe(true);

const daily = barsOf(readFixture('chart-600519-1d.json'), '1d');
expect(daily[0]!.eventTime % 86_400_000).toBe(0);

const withNulls = structuredClone(body);
withNulls.chart.result[0].indicators.quote[0].open[0] = null;
expect(barsOf(withNulls, '1m')[0]!.open).not.toBeNull();

expect(() => barsOf({ chart: { result: null, error: { code: 'Not Found', description: 'x' } } }, '1m'))
  .toThrow(YahooError);
expect(barsOf({ chart: { result: [{ timestamp: [], indicators: { quote: [{}] } }] } }, '1m')).toEqual([]);
```

- [ ] **Step 3: 跑测试确认失败**

Run: `pnpm --filter dsh-invest-provider-yahoo exec vitest run tests/parse.spec.ts`
Expected: FAIL。

- [ ] **Step 4: 实现**

取 `chart.result[0]`：`timestamp[]` × `indicators.quote[0]` 的 `open/high/low/close/volume`。
任一行任一价 `null` 就丢该行；`volume` 是 `null` 时留 `undefined`；`1d` 的
`eventTime` 用 `Math.floor(t * 1000 / 86_400_000) * 86_400_000`，其余 `t * 1000`。
`chart.error`：`code === 'Not Found'` → `YahooError('not-covered')`，其余抛 `upstream-error`。
`result` 为空数组或 `timestamp` 为空 → 返回 `[]`。

- [ ] **Step 5: 跑测试确认通过**

Run: `pnpm --filter dsh-invest-provider-yahoo exec vitest run tests/parse.spec.ts`
Expected: PASS。

- [ ] **Step 6: Commit**

```bash
git add integrations/dsh-invest-provider-yahoo/src/host/parse.ts integrations/dsh-invest-provider-yahoo/tests
git commit -m "feat(provider-yahoo): 响应解析"
```

---

### Task 5: history 切面与三个 venue

**Files:**
- Create: `src/host/venue.ts`、`src/shared/descriptor.ts`、`src/shared/manifest.ts`
- Test: `tests/venue.spec.ts`、`tests/manifest.spec.ts`

**Interfaces:**
- Consumes: `yahooSymbolOf`、`chartUrl`、`barsOf`、`YahooError`。
- Produces: `yahooHistoryFacet(market: YahooMarket, options?: { base?: string; now?: () => number }): HistoryFacet`；`yahooManifests(): readonly VenueManifest[]`（三个 venue：`yahoo.us` / `yahoo.hk` / `yahoo.cn`）。

- [ ] **Step 1: 写失败的 venue 测试**

```ts
const now = Date.UTC(2026, 10, 25, 12);
const facet = yahooHistoryFacet('us', { now: () => now });
const port = fakePort((url) => ({ status: 200, body: bodyWith(3) }));

const page = await facet.fetch({ series: { venue: 'yahoo.us', family: 'stock', symbol: 'AAPL', timeframe: '1m' }, from: now - DAY, to: now, limit: 2 }, port);
expect(page.bars.length).toBe(2);
expect(page.bars[1]!.eventTime).toBeGreaterThan(page.bars[0]!.eventTime);

const stale = await facet.fetch({ series: { …, timeframe: '1m' }, from: now - 30 * DAY, to: now - 20 * DAY, limit: 2 }, port);
expect(stale.bars).toEqual([]);
expect(port.calls).toHaveLength(1);   // 只发了一次，且第二次没发

expect(facet.classifyError(new Error('HTTP 429'))).toBe('rate-limited');
expect(facet.classifyError(new YahooError('x', 'not-covered'))).toBe('not-covered');
```

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest-provider-yahoo exec vitest run tests/venue.spec.ts`
Expected: FAIL。

- [ ] **Step 3: 实现 `yahooHistoryFacet`**

`fetch` 顺序：符号归一化（失败抛 `not-covered`）→ 若 `to < now - retention` 直接返回
`{ bars: [] }`（不发请求）→ `chartUrl` → `port.fetchJson(url, { headers: { 'User-Agent': UA } })`
→ 非 2xx 映射（429 抛可判定的错）→ `barsOf` → 裁 `[from,to]` → 去重 → 留尾部。
`classifyError`：消息含 `429` → `rate-limited`；`YahooError` 按 `kind`；其余 `undefined`。

- [ ] **Step 4: 实现 manifest 与 descriptor**

三个 venue 各带：`display`（双语）、`assetClass: 'equity'`、`marketType: 'stock'`、
`markets: [{ family: 'stock', display, symbols: { matches: yahooAccepts(market) }, clock }]`。
时钟：US `America/New_York` 09:30–16:00；HK `Asia/Hong_Kong` 09:30–12:00 / 13:00–16:00；
CN `Asia/Shanghai` 09:30–11:30 / 13:00–15:00。假期表用各 manifest 现有 provider 的同一套
（US 抄 fmp、HK/CN 抄 tencent）——直接 import 不行（跨包），复制常量并在注释里写来源。

- [ ] **Step 5: 写 manifest 测试并跑**

```ts
const manifests = yahooManifests();
expect(manifests.map((m) => m.id)).toEqual(['yahoo.us', 'yahoo.hk', 'yahoo.cn']);
for (const m of manifests) expect(m.facets.history!.caps).toEqual({
  timeframes: ['1m', '5m', '15m', '30m', '60m', '1d'], pageSize: 5000, adjust: ['none'],
});
```

Run: `pnpm --filter dsh-invest-provider-yahoo exec vitest run tests/venue.spec.ts tests/manifest.spec.ts`
Expected: PASS。

- [ ] **Step 6: Commit**

```bash
git add integrations/dsh-invest-provider-yahoo/src integrations/dsh-invest-provider-yahoo/tests
git commit -m "feat(provider-yahoo): history 切面与三个 venue"
```

---

### Task 6: 插件入口与一致性套件

**Files:**
- Modify: `src/index.ts`
- Create: `tests/index.spec.ts`；Modify: `tests/conformance.spec.ts`

**Interfaces:**
- Produces: `apply(ctx)` 里 `ctx.invest.provideVenues(yahooManifests().map((m) => ({ ...m, plugin: PLUGIN_NAME })))`，注册在 `ctx.effect` 内。

- [ ] **Step 1: 写失败测试**

```ts
const registered: VenueManifest[][] = [];
const ctx = { invest: { provideVenues: (v: VenueManifest[]) => { registered.push(v); return () => {}; } }, effect: (cb: () => void) => cb() };
apply(ctx as never);
expect(registered[0]!.map((m) => m.plugin)).toEqual(['dsh-invest-provider-yahoo', 'dsh-invest-provider-yahoo', 'dsh-invest-provider-yahoo']);
```

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest-provider-yahoo exec vitest run tests/index.spec.ts`
Expected: FAIL。

- [ ] **Step 3: 实现入口**

`export const name = PLUGIN_NAME; export const inject = ['invest'];`，`apply` 里只做一次
`provideVenues`，无配置、无凭据。

- [ ] **Step 4: conformance 覆盖三个 venue**

```ts
for (const manifest of yahooManifests()) for (const check of describeVenue(manifest)) it(check.name, check.run);
```

- [ ] **Step 5: 跑测试 + 整链**

Run: `pnpm --filter dsh-invest-provider-yahoo exec vitest run && pnpm --filter dsh-invest-provider-yahoo run check:all`
Expected: PASS。

- [ ] **Step 6: Commit**

```bash
git add integrations/dsh-invest-provider-yahoo/src/index.ts integrations/dsh-invest-provider-yahoo/tests
git commit -m "feat(provider-yahoo): 插件入口与一致性套件"
```

---

### Task 7: 真实 e2e 与文档

**Files:**
- Modify: `scripts/e2e.mjs`（`YAHOO_DIR` + 安装 + 断言）
- Create: `e2e/providers/15-yahoo.spec.ts`
- Modify: `integrations/dsh-invest-provider-yahoo/README.md`、`CHANGELOG.md`

- [ ] **Step 1: 加 e2e 故事**

照 `e2e/providers/03-tencent.spec.ts`：打开图表，切 `YAHOO:AAPL` 与 `YAHOO:0700.HK`，
依次选 `1m/5m/1d`，断言 `bars.length > 1`（只断言 200 会放过「1 根 K 线」）。
零 key，故事必须自动跑；上游不可达时**失败**而不是 skip（这是零 key 源的验收）。

- [ ] **Step 2: 跑 e2e**

Run: `DSH_E2E_PATH=e2e/providers/15-yahoo.spec.ts pnpm run e2e`
Expected: PASS，截图中三档周期都有 >1 根。

- [ ] **Step 3: 写 README 的「限制」段**

必须写：无鉴权、需 UA、按 IP 限流；保留期 1m 7 天 / 5–60m 60 天；不复权；
北交所不支持；港股代码 4 位；这是非官方接口，ToS 自担。

- [ ] **Step 4: 跑整链并提交**

Run: `pnpm --filter dsh-invest-provider-yahoo run check:all`
Expected: PASS。

```bash
git add scripts/e2e.mjs e2e/providers/15-yahoo.spec.ts integrations/dsh-invest-provider-yahoo/README.md integrations/dsh-invest-provider-yahoo/CHANGELOG.md
git commit -m "feat(provider-yahoo): 真实 e2e 与文档"
```
