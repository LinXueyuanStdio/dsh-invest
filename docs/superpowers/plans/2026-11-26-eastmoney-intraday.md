# 东财分钟线补口实现计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 让现有 `dsh-invest-provider-eastmoney` 提供港股 5/15/30/60 分钟 K 线，以及 A 股 / 港股 / 美股的 1 分钟分时（`trends2`）。

**Architecture:** 不新增包。`stock-history.ts` 扩一套 `klt` 映射（港股），新增一个
`src/host/trends-bars.ts` 把 `trends2` 的 8 列转成 `Bar[]`（交易所本地时间 → epoch ms），
再把它接进 A 股/ETF、港股、美股三个 history 切面的 `1m` 分支。

**Tech Stack:** TypeScript、vitest、`HistoryFacet`。

**Spec:** [2026-11-26-intraday-provider-coverage-design.md](../specs/2026-11-26-intraday-provider-coverage-design.md)

## Global Constraints

- 一页规则、日线零点、空页合法、错误分类与 spec §5 一致。
- 港股 caps：`['1m','5m','15m','30m','60m','1d','1w','1M']`；美股 caps：`['1m','1d','1w','1M']`
  （上游对美股只有 `trends2` 的 1 分钟，akshare 也没有美股 5–60m 函数）。
- `trends2` 固定 `ndays=5`、`iscr=0`、`fields2=f51..f58`；列序是
  `时间,开,收,高,低,量,额,均价`。
- 分钟线不复权：1m 分支**忽略** `q.series.adjust`，与 tencent 的既有写法一致（代码里写注释说明）。
- 不新增请求循环：一次 `fetch` 只打一次上游；429 抛 `rate-limited`。
- 测试只跑本包：`pnpm --filter dsh-invest-provider-eastmoney exec vitest run tests/<file>.spec.ts`。

## Review Focus

- 美股 secid 必须走现成的 `US_MARKET_OF` 探测缓存（105/106/107 依次试），别写死 105。
- `trends2` 的时间是交易所本地裸串：美股要按 `America/New_York` 处理，不能 `Date.parse`。
- 1m 的历史只有 5 个交易日；超出窗口要空页，不能返回别的日子。
- 港股 `5m` 必须带 `fqt=1` 与 `beg/end`，否则窗口过滤会把整页裁空。

---

### Task 1: 港股 5/15/30/60 分钟

**Files:**
- Modify: `integrations/dsh-invest-provider-eastmoney/src/host/stock-history.ts`
- Test: `tests/stock-history.spec.ts`（新建）

**Interfaces:**
- Consumes: 现有 `eastmoneyOverseasHistoryFacet(kind)` 与 `US_MARKET_OF` 缓存。
- Produces: `const KLT: Record<string, number>` 增加 `'5m':5,'15m':15,'30m':30,'60m':60`；`caps.timeframes` 按 kind 分支（hk 五档 + 日周月，us 只有 `1m` 之外的日周月，见 Task 3）。

- [ ] **Step 1: 写失败测试**

```ts
const facet = eastmoneyOverseasHistoryFacet('hk');
expect(facet.caps.timeframes).toEqual(['1m', '5m', '15m', '30m', '60m', '1d', '1w', '1M']);

const port = fakePort();
await facet.fetch({ series: { venue: 'eastmoney.hk.stock', family: 'stock', symbol: '00700', timeframe: '5m' }, from, to, limit: 10 }, port);
const url = new URL(port.calls[0]!);
expect(url.pathname).toBe('/api/qt/stock/kline/get');
expect(url.searchParams.get('secid')).toBe('116.00700');
expect(url.searchParams.get('klt')).toBe('5');
expect(url.searchParams.get('fqt')).toBe('1');
expect(url.searchParams.get('beg')).toMatch(/^\d{8}$/);
```

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest-provider-eastmoney exec vitest run tests/stock-history.spec.ts`
Expected: FAIL（caps 里没有 5m）。

- [ ] **Step 3: 实现**

`MARKETS.hk` 加 `klt` 映射；`fetch` 里按 `timeframe` 决定 `klt`：分钟档用
`KLT_INTRADAY`，日/周/月仍用原 `KLT`。返回前裁窗口、去重、留尾部（与现有日线分支同一套）。

- [ ] **Step 4: 跑测试确认通过**

Run: `pnpm --filter dsh-invest-provider-eastmoney exec vitest run tests/stock-history.spec.ts`
Expected: PASS。

- [ ] **Step 5: Commit**

```bash
git add integrations/dsh-invest-provider-eastmoney/src/host/stock-history.ts integrations/dsh-invest-provider-eastmoney/tests/stock-history.spec.ts
git commit -m "feat(provider-eastmoney): 港股 5-60 分钟 K 线"
```

---

### Task 2: `trends2` → 1 分钟 Bar

**Files:**
- Create: `src/host/trends-bars.ts`
- Test: `tests/trends-bars.spec.ts`、`tests/fixtures/trends-00700.json`

**Interfaces:**
- Produces: `export function barsOfTrends(body: unknown, timeZone: string): Bar[]`；`export function zonedMsOf(local: string, timeZone: string): number`。

- [ ] **Step 1: 录制 fixture**

```bash
curl -s 'https://push2.eastmoney.com/api/qt/stock/trends2/get?secid=116.00700&fields1=f1,f2,f3,f4&fields2=f51,f52,f53,f54,f55,f56,f57,f58&iscr=0&ndays=5' -o tests/fixtures/trends-00700.json
```

- [ ] **Step 2: 写失败测试**

```ts
const bars = barsOfTrends(readFixture('trends-00700.json'), 'Asia/Hong_Kong');
expect(bars.length).toBeGreaterThan(100);
expect(bars[0]!.eventTime % 60_000).toBe(0);
expect(bars[0]!.high).toBeGreaterThanOrEqual(bars[0]!.low);

// 本地裸串必须按市场时区折：HK 09:30 = 01:30Z
expect(zonedMsOf('2026-11-25 09:30', 'Asia/Hong_Kong')).toBe(Date.UTC(2026, 10, 25, 1, 30));
expect(zonedMsOf('2026-11-25 09:30', 'America/New_York')).toBe(Date.UTC(2026, 10, 25, 14, 30));

expect(barsOfTrends({ data: { trends: [] } }, 'Asia/Shanghai')).toEqual([]);
```

- [ ] **Step 3: 跑测试确认失败**

Run: `pnpm --filter dsh-invest-provider-eastmoney exec vitest run tests/trends-bars.spec.ts`
Expected: FAIL。

- [ ] **Step 4: 实现**

`zonedMsOf`：把 `YYYY-MM-DD HH:mm` 拆成分量，先按 `Date.UTC` 猜一个时刻，再用
`Intl.DateTimeFormat('en-CA', { timeZone })` 回读该时刻在目标时区的本地分量，用差值校正一次
（一次校正足以覆盖固定偏移与 DST 的切换，不引入库）。
`barsOfTrends`：`data.trends` 每行 `split(',')`，第 1/2/3/4 列是开/收/高/低，第 5 列量、
第 6 列额、第 7 列均价（丢弃）；任一价非数或 ≤0 丢行；`eventTime` 用 `zonedMsOf`，
按 `eventTime` 升序去重（留最后）。

- [ ] **Step 5: 跑测试确认通过**

Run: `pnpm --filter dsh-invest-provider-eastmoney exec vitest run tests/trends-bars.spec.ts`
Expected: PASS。

- [ ] **Step 6: Commit**

```bash
git add integrations/dsh-invest-provider-eastmoney/src/host/trends-bars.ts integrations/dsh-invest-provider-eastmoney/tests
git commit -m "feat(provider-eastmoney): trends2 转 1 分钟 Bar"
```

---

### Task 3: 接进三个 history 切面的 `1m`

**Files:**
- Modify: `src/host/facets.ts`（A 股 / ETF：1m 改走 trends2）
- Modify: `src/host/stock-history.ts`（港股 + 美股 1m）
- Test: `tests/facets.spec.ts`、`tests/stock-history.spec.ts`

**Interfaces:**
- Consumes: `barsOfTrends`、`zonedMsOf`。
- Produces: A 股/ETF caps 不变（已是 `1m–60m`+日周月）；hk caps 见 Task 1；us caps `['1m','1d','1w','1M']`。

- [ ] **Step 1: 写失败测试**

```ts
// A 股 1m 走 trends2，不再打 kline
await eastmoneyHistoryFacet('eastmoney.sh.stock').fetch({ series: { …, symbol: '600519', timeframe: '1m' }, from, to, limit: 5 }, port);
expect(new URL(port.calls[0]!).pathname).toBe('/api/qt/stock/trends2/get');
expect(new URL(port.calls[0]!).searchParams.get('secid')).toBe('1.600519');

// 美股 1m 用探测到的市场号
const us = eastmoneyOverseasHistoryFacet('us');
expect(us.caps.timeframes).toEqual(['1m', '1d', '1w', '1M']);
await us.fetch({ series: { …, symbol: 'AAPL', timeframe: '1m' }, from, to, limit: 5 }, port);
expect(new URL(port.calls[0]!).searchParams.get('secid')).toMatch(/^(105|106|107)\.AAPL$/);
```

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest-provider-eastmoney exec vitest run tests/facets.spec.ts tests/stock-history.spec.ts`
Expected: FAIL。

- [ ] **Step 3: 实现**

A 股：`fetch` 里 `timeframe === '1m'` 时走 `trends2`（时区 `Asia/Shanghai`），并**不再**把
`1m` 映射到 `klt=1`；5–60m 仍走 kline。
港股/美股：`1m` 走 `trends2`（时区 `Asia/Hong_Kong` / `America/New_York`，secid 走现有
`US_MARKET_OF` 探测）；港股的 5–60m 走 Task 1 的 kline 分支。
所有分支：裁窗口、去重、留尾部。

- [ ] **Step 4: 跑测试确认通过**

Run: `pnpm --filter dsh-invest-provider-eastmoney exec vitest run tests/facets.spec.ts tests/stock-history.spec.ts`
Expected: PASS。

- [ ] **Step 5: Commit**

```bash
git add integrations/dsh-invest-provider-eastmoney/src/host integrations/dsh-invest-provider-eastmoney/tests
git commit -m "feat(provider-eastmoney): A/H/US 1 分钟分时"
```

---

### Task 4: 指数与全球指数的 1 分钟

**Files:**
- Modify: `src/host/index-history.ts`
- Test: `tests/index-history.spec.ts`（新建）

**Interfaces:**
- Produces: `eastmoneyIndexHistoryFacet(kind)` 的 caps 增加 `'1m'`（`index` / `board` / `world`），1m 走 `trends2`。

- [ ] **Step 1: 写失败测试**

```ts
const facet = eastmoneyIndexHistoryFacet('index');
expect(facet.caps.timeframes).toContain('1m');
await facet.fetch({ series: { …, symbol: '000001', timeframe: '1m' }, from, to, limit: 5 }, port);
expect(new URL(port.calls[0]!).searchParams.get('secid')).toBe('1.000001');
```

- [ ] **Step 2: 跑测试确认失败 → 实现 → 通过**

Run: `pnpm --filter dsh-invest-provider-eastmoney exec vitest run tests/index-history.spec.ts`
Expected: 先 FAIL（无 1m），实现后 PASS。

- [ ] **Step 3: Commit**

```bash
git add integrations/dsh-invest-provider-eastmoney/src/host/index-history.ts integrations/dsh-invest-provider-eastmoney/tests/index-history.spec.ts
git commit -m "feat(provider-eastmoney): 指数 1 分钟分时"
```

---

### Task 5: 真实 e2e 与文档

**Files:**
- Modify: `e2e/providers/04-eastmoney.spec.ts`
- Modify: `integrations/dsh-invest-provider-eastmoney/README.md`

- [ ] **Step 1: 加故事**

同一只港股（`EASTMONEY.HK:00700`）切 `5m` 与 `1m`，A 股（`EASTMONEY:600519`）切 `1m`，
断言 `bars.length > 1`，并断言两次读到的窗口都落在最近 5 个交易日内。

- [ ] **Step 2: 跑 e2e**

Run: `DSH_E2E_PATH=e2e/providers/04-eastmoney.spec.ts pnpm run e2e`
Expected: PASS。

- [ ] **Step 3: README 补限制段**

写清：港股 5–60m、三市场 1m（5 个交易日）、分钟不复权、上游按 IP 限流（本次探测 6 次后被断连）、
美股没有 5–60m。

- [ ] **Step 4: 跑整链并提交**

Run: `pnpm --filter dsh-invest-provider-eastmoney run check:all`
Expected: PASS。

```bash
git add e2e/providers/04-eastmoney.spec.ts integrations/dsh-invest-provider-eastmoney/README.md
git commit -m "feat(provider-eastmoney): 分钟线 e2e 与文档"
```
