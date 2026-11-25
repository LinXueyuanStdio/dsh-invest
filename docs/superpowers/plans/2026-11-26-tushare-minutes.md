# Tushare 分钟线补口实现计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 给现有 `dsh-invest-provider-tushare` 加 `stk_mins`，让 A 股有 `1m/5m/15m/30m/60m` 的长历史分钟线。

**Architecture:** 不加包。`shared/descriptor.ts` 加分钟周期表与 `freq` 映射；
`host/history.ts` 增加一个分钟分支（同一个 `POST /` 客户端、同一个 token 解析），
按 `start_date/end_date` 翻页，`pageSize` 沿用现有最小值 4500（保守）。

**Tech Stack:** TypeScript、vitest、TuShare HTTP API（`api_name: 'stk_mins'`）。

**Spec:** [2026-11-26-intraday-provider-coverage-design.md](../specs/2026-11-26-intraday-provider-coverage-design.md)

## Global Constraints

- 上游：`stk_mins`，`freq ∈ {1min,5min,15min,30min,60min}`，单次最多 **8000 行**，
  500 次/分钟，30 万次/天；数据起始 2010-01-01；**需单独开通「A股历史分钟」权限**。
- 字段：`ts_code, trade_time, open, close, high, low, vol(股), amount(元)`；**返回是倒序**，必须升序。
- `trade_time` 是 `Asia/Shanghai` 本地裸串，中国无 DST，按 `+08:00` 固定偏移折 epoch ms。
- 分钟线不复权；`caps.adjust` 保持现状不动（`qfq`/`hfq` 只对日周月生效），代码里注释说明。
- 空页合法；权限错误单独可操作（README 写清申请路径）。
- 测试只跑本包：`pnpm --filter dsh-invest-provider-tushare exec vitest run tests/<file>.spec.ts`。

## Review Focus

- 倒序响应直接当升序用，会让图表「最后一根是最旧」。
- `vol` 是**股**不是手，`amount` 是元；与日线的单位不同，别复用日线的换算。
- 权限没开时上游回 `code 40203` + 「没有接口访问权限」，必须给可操作的错误，不是空图。
- 分钟窗口跨夜时必须按本地时间拼 `start_date/end_date`，不能传 epoch。

---

### Task 1: descriptor 与周期映射

**Files:**
- Modify: `integrations/dsh-invest-provider-tushare/src/shared/descriptor.ts`
- Test: `tests/descriptor.spec.ts`（新建，或补进现有 manifest 用例）

**Interfaces:**
- Produces: `export const MINUTE_TIMEFRAMES = ['1m','5m','15m','30m','60m'] as const;`、
  `export const MINUTE_FREQ: Readonly<Record<string, string>>`（`1m→1min` …）、
  `export const MINUTE_PAGE_SIZE = 4500;`

- [ ] **Step 1: 写失败测试**

```ts
expect(MINUTE_TIMEFRAMES).toEqual(['1m', '5m', '15m', '30m', '60m']);
expect(MINUTE_FREQ['1m']).toBe('1min');
expect(MINUTE_FREQ['60m']).toBe('60min');
expect(MINUTE_PAGE_SIZE).toBeLessThanOrEqual(4500);
```

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest-provider-tushare exec vitest run tests/descriptor.spec.ts`
Expected: FAIL。

- [ ] **Step 3: 实现三个常量**（带上游文档出处注释：单次 8000 行、500 次/分）

- [ ] **Step 4: 跑测试确认通过**

Run: `pnpm --filter dsh-invest-provider-tushare exec vitest run tests/descriptor.spec.ts`
Expected: PASS。

- [ ] **Step 5: Commit**

```bash
git add integrations/dsh-invest-provider-tushare/src/shared/descriptor.ts integrations/dsh-invest-provider-tushare/tests
git commit -m "feat(provider-tushare): 分钟周期常量"
```

---

### Task 2: `stk_mins` 解析

**Files:**
- Create: `src/host/minutes.ts`
- Test: `tests/minutes.spec.ts`、`tests/fixtures/stk-mins-600000-1min.json`

**Interfaces:**
- Produces: `export function minuteBarsOf(payload: unknown): Bar[]`（升序，`vol → volume`、`amount → amount`）；
  `export function zonedStampOf(ms: number): string`（`YYYY-MM-DD HH:mm:ss`，+08:00）。

- [ ] **Step 1: 录制 fixture（有权限的机器上）**

```bash
curl -s -X POST https://api.tushare.pro -H 'Content-Type: application/json' \
  -d '{"api_name":"stk_mins","token":"'$TUSHARE_TOKEN'","params":{"ts_code":"600000.SH","freq":"1min","start_date":"2026-11-25 09:30:00","end_date":"2026-11-25 10:00:00"},"fields":"ts_code,trade_time,open,close,high,low,vol,amount"}' \
  -o tests/fixtures/stk-mins-600000-1min.json
```

没权限时手抄文档样例（15:00 → 09:30 共 241 行）进 fixture，并在 README 标注「样例来自官方文档」。

- [ ] **Step 2: 写失败测试**

```ts
const bars = minuteBarsOf(readFixture('stk-mins-600000-1min.json'));
expect(bars.length).toBeGreaterThan(10);
for (let i = 1; i < bars.length; i++) expect(bars[i]!.eventTime).toBeGreaterThan(bars[i - 1]!.eventTime);
expect(bars[0]!.eventTime).toBe(Date.UTC(2026, 10, 25, 1, 30));
expect(bars[0]!.volume).toBe(103700);
expect(bars[0]!.amount).toBe(724863);
expect(minuteBarsOf({ data: { items: [] } })).toEqual([]);
```

- [ ] **Step 3: 跑测试确认失败 → 实现**

实现要点：`payload.data.items` + `payload.data.fields` 按字段名取列（不要按下标）；
`trade_time` 用 `Date.UTC(y, m-1, d, h-8, min, s)`；`vol`/`amount` 缺失时留 `undefined`；
按 `eventTime` 升序排序后去重（留最后）。

- [ ] **Step 4: 跑测试确认通过**

Run: `pnpm --filter dsh-invest-provider-tushare exec vitest run tests/minutes.spec.ts`
Expected: PASS。

- [ ] **Step 5: Commit**

```bash
git add integrations/dsh-invest-provider-tushare/src/host/minutes.ts integrations/dsh-invest-provider-tushare/tests
git commit -m "feat(provider-tushare): stk_mins 解析"
```

---

### Task 3: history 切面接分钟分支

**Files:**
- Modify: `src/host/history.ts`（分支 + caps）
- Test: `tests/history.spec.ts`（新建，或补现有用例）

**Interfaces:**
- Consumes: `MINUTE_TIMEFRAMES`、`MINUTE_FREQ`、`minuteBarsOf`、`zonedStampOf`、现有 `createTushareClient`。
- Produces: `caps.timeframes` 变成 `['1m','5m','15m','30m','60m','1d','1w','1M']`；
  `caps.pageSize` 保持现有 4500；分钟请求参数
  `{ api_name: 'stk_mins', params: { ts_code, freq, start_date, end_date }, fields: 'ts_code,trade_time,open,close,high,low,vol,amount' }`。

- [ ] **Step 1: 写失败测试**

```ts
const port = fakePort({ data: { fields: [...], items: [...] } });
await createTushareHistory({ token: 't' }).fetch({
  series: { venue: 'tushare.sh.stock', family: 'stock', symbol: '600000', timeframe: '5m', adjust: 'none' },
  from: Date.UTC(2026, 10, 25, 1, 30), to: Date.UTC(2026, 10, 25, 2, 0), limit: 10,
}, port);
const body = JSON.parse(port.calls[0]!.body);
expect(body.api_name).toBe('stk_mins');
expect(body.params.freq).toBe('5min');
expect(body.params.start_date).toBe('2026-11-25 09:30:00');
```

- [ ] **Step 2: 跑测试确认失败 → 实现**

`fetch` 顶部：`MINUTE_FREQ[timeframe]` 存在就走分钟分支（不做复权、不查 `adj_factor`），
否则走现有日线分支。分钟分支同样裁窗口、去重、留尾部；`limit` 用 `MINUTE_PAGE_SIZE` 夹。

- [ ] **Step 3: 错误分类**

上游 `code === 40203` 或 `msg` 含「没有接口访问权限」→ 抛带申请指引的错误，
`classifyError` 返回 `'not-covered'`；`429`/「每分钟」→ `'rate-limited'`；其余 `undefined`。

- [ ] **Step 4: 跑测试确认通过**

Run: `pnpm --filter dsh-invest-provider-tushare exec vitest run tests/history.spec.ts`
Expected: PASS。

- [ ] **Step 5: Commit**

```bash
git add integrations/dsh-invest-provider-tushare/src/host/history.ts integrations/dsh-invest-provider-tushare/tests/history.spec.ts
git commit -m "feat(provider-tushare): history 支持分钟周期"
```

---

### Task 4: manifest caps + 文档 + manual e2e

**Files:**
- Modify: `src/shared/manifest.ts`（caps 由 history 切面派生，确认没有第二份周期表）
- Modify: `README.md`、`CHANGELOG.md`
- Create: `e2e/providers/12-tushare.spec.ts` 里的分钟断言（有 token 时跑）

- [ ] **Step 1: manifest 测试**

```ts
expect(tushareManifests()[0]!.facets.history!.caps.timeframes).toEqual(['1m','5m','15m','30m','60m','1d','1w','1M']);
```

- [ ] **Step 2: README 写清权限**

「A 股历史分钟」是**单独权限**（不占积分）；没有权限时上游回 40203；6000 积分档的
`stk_mins` 单次 8000 行、500 次/分。

- [ ] **Step 3: e2e（手动）**

`TUSHARE_TOKEN` 存在时：`TUSHARE:600519` 切 `5m`，断言 `bars.length > 1`；
没有 token 或没权限时故事 `test.skip` 并打印原因。

- [ ] **Step 4: 跑整链**

Run: `pnpm --filter dsh-invest-provider-tushare run check:all`
Expected: PASS。

```bash
git add integrations/dsh-invest-provider-tushare
git commit -m "feat(provider-tushare): 分钟线 caps 与文档"
```
