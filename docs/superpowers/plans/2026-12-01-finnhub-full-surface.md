# Finnhub 全接口接入 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 把 Finnhub 的 117 个 REST 端点与 3 个 WebSocket 频道全部落到 dsh-invest 的面：3 个 venue、107 个 dataset、1 个动作、`trades` 推送。

**Architecture:** 在现有 `integrations/dsh-invest-provider-finnhub` 包内分三层。共享层放 `ENDPOINTS` 覆盖表（path → 面/id/档位）与三份 manifest；host 层的 venue 切面沿用现有 `catalog/history/quote/detail`，新增 `forex` / `crypto` / `stream`；dataset 由 `datasets/factory.ts` 的 `createDataset` 按声明式表生成，按领域拆成九个文件。每个 dataset id 对应一个上游端点，参数即身份。

**Tech Stack:** TypeScript / esbuild / vitest / Cordis 插件面、`dsh-invest` 的 manifest / dataset / action 契约、`@deepseek-ai/schemastery`（新增 `Config`）。

**Spec:** [2026-12-01-finnhub-full-surface-design.md](../specs/2026-12-01-finnhub-full-surface-design.md)

## Global Constraints

- 一个包、三个 venue（`finnhub` / `finnhub.forex` / `finnhub.crypto`），按供应方建包。
- 运行期依赖为零；`dsh-invest` 与 `@deepseek-ai/schemastery` 只做 peer（前者 `workspace:^`）。
- 值导入只允许 `dsh-invest/identity` 与 `dsh-invest/testing`；其余 `import type`。
- 出站只走 `EgressPort` / `ctx.invest.fetchBytes`；不自建 `fetch`、不解析网页。
- dataset：单份载荷 ≤ 512 KiB（例外按 spec §4），参数 ≤ 2048 B，单次读 ≤ 8s；默认窗口与行数收窄。
- 限流：`Config.plan` = `free` / `basic` / `premium` → 60 / 150 / 300 次/分，注册期读取；所有扇出串行。
- Key 只走 `X-Finnhub-Token`；WebSocket 的 token 在 query（上游要求）。不记 Key、不写进错误消息。
- 不新增 execution / orderbook / snapshot / lake；不写没有消费者的 `detail.live`。
- 已发布四个 dataset 的 id 与载荷形状保持不变：`finnhub:earnings-surprises` / `recommendation` / `insider-transactions` / `company-metrics`。
- 测试只跑本包；`pnpm --filter dsh-invest-provider-finnhub exec vitest run tests/<file>.spec.ts`。
- 直接在 `main` 提交；只 `git add` 本任务的文件，别人的 WIP 原地不动。
- UI 文案不写实现说明；provider 配置只留标题、字段标签、状态。

## Review Focus

- **超大响应**：`/stock/financials-reported`、`/stock/transcripts`、`/stock/tick` 的响应可能超过 512 KiB 或 8s；Task 1（工厂 `take`/`maxBytes`）与 Task 8 / Task 11 的用例各钉一条超限输入。
- **POST 端点**：`/ai-chat`、`/global-filings/search`、`/global-filings/search-in-filing` 走 JSON body；Task 1 的工厂用例与 Task 9 / Task 13 的端点用例必须断言 `method`、`body`、`content-type`。
- **付费 403**：免费 Key 打付费端点会回 403；Task 1 的归一用例与每个领域任务都断言 403 → `not-covered`、429 → `rate-limited`、缺 Key → `unconfigured`。
- **带冒号的 ticker**：`OANDA:EUR_USD`、`BINANCE:BTCUSDT` 必须能穿过 `VENUE:TICKER` 的解析（第一个冒号切 venue）；Task 3 的 venue 用例与 Task 5 的 dataset 用例各钉一条。
- **WebSocket 心跳与退订**：连接空闲会被上游断开，退订帧不发会累积订阅；Task 4 的驱动用例断言 30 秒心跳、`unsubscribe` 帧、`close()` 后不再产帧。

---

## File Structure

```
integrations/dsh-invest-provider-finnhub/
  package.json                       + @deepseek-ai/schemastery；version 0.2.0
  src/
    config.ts                        新增：Config（plan）
    shared/
      descriptor.ts                  扩展：PLAN_BUDGET、端点 origin 已有
      endpoints.ts                   新增：ENDPOINTS（117 行）与 STREAMS
      manifest.ts                    扩展：三份 venue manifest
      calendar.ts                    不变
    host/
      auth.ts gate.ts http.ts parse.ts symbol.ts url.ts   扩展
      catalog.ts history.ts quote.ts detail.ts            扩展
      forex.ts crypto.ts stream.ts actions.ts              新增
      provider-config.ts                                   不变（只放 Key）
      datasets/
        factory.ts       新增
        index.ts         新增（汇总）
        market.ts news.ts company.ts financials.ts ownership.ts
        funds.ts microstructure.ts macro.ts filings.ts     新增
  tests/
    endpoints.spec.ts config.spec.ts datasets-factory.spec.ts
    forex.spec.ts crypto.spec.ts stream.spec.ts actions.spec.ts
    datasets-market.spec.ts datasets-news.spec.ts datasets-company.spec.ts
    datasets-financials.spec.ts datasets-ownership.spec.ts datasets-funds.spec.ts
    datasets-microstructure.spec.ts datasets-macro.spec.ts datasets-filings.spec.ts
    detail.spec.ts manifest.spec.ts conformance.spec.ts 扩展
    datasets.spec.ts                删除（拆进各领域）
```

`src/host/datasets.ts` 拆进 `src/host/datasets/`；四个既有 dataset 的 id 与载荷形状保持不变。

## Execution Order

| Task | 内容 | 依赖 | 端点 |
|---|---|---|---|
| 1 | 覆盖表 + dataset 工厂 + 迁移既有四个 dataset | — | 0 |
| 2 | `Config.plan` 与限流预算 | 1 | 0 |
| 3 | 外汇 / 加密 venue（目录 + K 线） | 1 | 4 |
| 4 | `trades` 推送驱动 | 3 | WS |
| 5 | 行情与标的 dataset | 1, 3 | 10 |
| 6 | 新闻与舆情 dataset | 1 | 5 |
| 7 | 公司档案与基本面 dataset + 简况合并 | 1 | 17 |
| 8 | 财报、预期与日历 dataset | 1 | 23 |
| 9 | 股东、内部人与披露 dataset + 下载动作 | 1 | 13 + 1 |
| 10 | 基金、指数与债券 dataset | 1 | 16 |
| 11 | 微观结构与技术指标 dataset | 1 | 7 |
| 12 | 宏观与另类数据 dataset | 1 | 11 |
| 13 | 公告、电话会与 AI dataset | 1 | 5 |
| 14 | 全量验收、文档、e2e、版本号 | 1–13 | 全量 |

每个任务结束都跑 `pnpm --filter dsh-invest-provider-finnhub run check:all`。Task 14 才把覆盖测试从「表内自洽」收紧为「表 = 已注册」。

---

### Task 1: 覆盖表与 dataset 工厂

**Files:**
- Create: `src/shared/endpoints.ts`
- Create: `src/host/datasets/factory.ts`
- Create: `src/host/datasets/{index,company,financials,ownership}.ts`
- Delete: `src/host/datasets.ts`
- Modify: `src/host/http.ts`（`requestJson` 支持 `method` / `body`）、`src/index.ts`（import 与注册调用）
- Test: `tests/endpoints.spec.ts`, `tests/datasets-factory.spec.ts`; rewrite `tests/datasets.spec.ts` → `tests/datasets-company.spec.ts` / `datasets-financials.spec.ts` / `datasets-ownership.spec.ts` 的既有四个用例

**Interfaces:**
- Produces: `ENDPOINTS: readonly EndpointSpec[]`（117 行）、`STREAMS`、`EndpointSpec`、`EndpointSurfaceRef`、`EndpointTier`
- Produces: `createDataset(spec: JsonDatasetSpec, options: DatasetOptions): DatasetProvider`；`createDatasets(...)`；参数助手 `symbolParam` / `limitParam` / `dateParam` / `textParam`
- Consumes: 现有 `auth/gate/http/url/parse/symbol` 与 `DatasetProvider` 契约

- [ ] **Step 1: 写覆盖表测试**

`tests/endpoints.spec.ts`：

```ts
import { ENDPOINTS, STREAMS } from '../src/shared/endpoints.ts';

it('117 个 REST 端点，面计数固定', () => {
  expect(ENDPOINTS).toHaveLength(117);
  expect(ENDPOINTS.filter((e) => e.surfaces.some((s) => s.kind === 'dataset'))).toHaveLength(107);
  expect(ENDPOINTS.filter((e) => e.surfaces.some((s) => s.kind === 'venue'))).toHaveLength(7);
  expect(ENDPOINTS.filter((e) => e.surfaces.some((s) => s.kind === 'detail'))).toHaveLength(4);
  expect(ENDPOINTS.filter((e) => e.surfaces.some((s) => s.kind === 'action'))).toHaveLength(1);
  expect(new Set(ENDPOINTS.flatMap((e) => e.surfaces.filter((s) => s.kind === 'dataset').map((s) => s.id))).size).toBe(107);
  expect(new Set(ENDPOINTS.map((e) => `${e.method} ${e.path}`)).size).toBe(117);
  expect(STREAMS.map((s) => s.channel)).toEqual(['trades', 'trades', 'trades']);
});
```

再断言每行 `tier` 属于闭集、`path` 以 `/` 开头、`surfaces` 非空。

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest-provider-finnhub exec vitest run tests/endpoints.spec.ts`
Expected: FAIL（`src/shared/endpoints.ts` 不存在）

- [ ] **Step 3: 写覆盖表**

`src/shared/endpoints.ts` 按 spec §2.2 的九张表逐行落表：

```ts
export type EndpointTier = 'free' | 'paid' | 'subscription' | 'case-by-case';
export interface EndpointSurfaceRef {
  readonly kind: 'venue' | 'detail' | 'dataset' | 'action';
  readonly id: string;   // 'finnhub:peers' / 'finnhub:catalog' / 'finnhub:detail.news'
}
export interface EndpointSpec {
  readonly method: 'GET' | 'POST';
  readonly path: string;
  readonly surfaces: readonly EndpointSurfaceRef[];
  readonly tier: EndpointTier;
  readonly required: readonly string[];
}
export const ENDPOINTS: readonly EndpointSpec[] = [ /* 117 行 */ ];
export const STREAMS: readonly { venue: string; channel: 'trades'; upstream: string }[] = [
  { venue: 'finnhub', channel: 'trades', upstream: 'wss://ws.finnhub.io' },
  { venue: 'finnhub.forex', channel: 'trades', upstream: 'wss://ws.finnhub.io' },
  { venue: 'finnhub.crypto', channel: 'trades', upstream: 'wss://ws.finnhub.io' },
];
```

`/forex/symbol` 与 `/crypto/symbol` 的 `surfaces` 各含两条（venue catalog + dataset）。
`/stock/profile` 与 `/stock/profile2` 共用 `finnhub:detail.profile`。

- [ ] **Step 4: 写工厂测试并确认失败**

`tests/datasets-factory.spec.ts` 用假 `EgressPort` 覆盖：
- GET：URL、`X-Finnhub-Token`、`ticker` 回显、`limit` 裁行。
- POST：`method: 'POST'`、`body` 是 JSON 字符串、`content-type: application/json`。
- 错误：缺 Key → `unconfigured`；401 → `unconfigured`；403 → `not-covered`；429 → `rate-limited`。
- `take` 抛错 → `upstream-error`。

Run: `pnpm --filter dsh-invest-provider-finnhub exec vitest run tests/datasets-factory.spec.ts`
Expected: FAIL（`createDataset` 不存在）

- [ ] **Step 5: 实现工厂与迁移**

`factory.ts` 的签名见 spec §3.1。实现要点：
- `DatasetOptions = { auth, gate?, base? }`，`auth` 复用 `FinnhubAuthOptions`。
- 请求复用 `callFinnhub`（GET）与新增的 `requestJson` 的 `method/body` 路径；POST 带 `content-type: application/json`。
- `symbolParam` 按 `spec.symbol` 选 `finnhubSymbolOf` / `forexSymbolOf` / `cryptoSymbolOf`（后两个 Task 3 实现，先写 stock 分支，forex/crypto 分支留到 Task 3 再补）。
- `take` 的输出必须可 JSON 序列化；`ticker` 回显由工厂加，`take` 不再重复。

把现有四个 dataset 搬进 `datasets/{company,financials,ownership}.ts`，载荷与 id 不变；`datasets/index.ts` 汇总并导出 `finnhubDatasets(options)`。`src/index.ts` 改 import。

- [ ] **Step 6: 跑测试与包内 check**

Run: `pnpm --filter dsh-invest-provider-finnhub exec vitest run tests/endpoints.spec.ts tests/datasets-factory.spec.ts tests/datasets-*.spec.ts`
Expected: PASS

Run: `pnpm --filter dsh-invest-provider-finnhub run check:all`
Expected: 全绿

- [ ] **Step 7: 提交**

```bash
git add integrations/dsh-invest-provider-finnhub/src/shared/endpoints.ts \
  integrations/dsh-invest-provider-finnhub/src/host/datasets \
  integrations/dsh-invest-provider-finnhub/src/index.ts \
  integrations/dsh-invest-provider-finnhub/tests/endpoints.spec.ts \
  integrations/dsh-invest-provider-finnhub/tests/datasets-factory.spec.ts \
  integrations/dsh-invest-provider-finnhub/tests/datasets-*.spec.ts
git commit -m "refactor(provider-finnhub): 抽出 dataset 工厂与 117 端点覆盖表"
```

---

### Task 2: `Config.plan` 与限流预算

**Files:**
- Create: `src/config.ts`
- Modify: `package.json`（`@deepseek-ai/schemastery`：peer `^3.18.2`、dev `^3.18.4`）、`src/shared/descriptor.ts`（`PLAN_BUDGET`）、`src/index.ts`（`apply(ctx, config?)`、`export { Config, readPlan }`、按 plan 建闸、日志）
- Test: `tests/config.spec.ts`

**Interfaces:**
- Produces: `Config`（schemastery）、`ConfigInput`、`readPlan(input): 'free' | 'basic' | 'premium'`
- Produces: `PLAN_BUDGET = { free: 60, basic: 150, premium: 300 } as const`
- Consumes: Task 1 的 `apply` 结构

- [ ] **Step 1: 写测试**

```ts
expect(readPlan(undefined)).toBe('free');
expect(readPlan({ plan: 'premium' })).toBe('premium');
expect(readPlan({ plan: 'nope' })).toBe('free');
expect(PLAN_BUDGET.free).toBe(60);
```

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest-provider-finnhub exec vitest run tests/config.spec.ts`
Expected: FAIL

- [ ] **Step 3: 实现**

`src/config.ts`：

```ts
export const Config = z.object({ plan: z.string().default('free').loose() });
export function readPlan(input: ConfigInput | undefined): 'free' | 'basic' | 'premium';
```

`apply` 里 `const plan = readPlan(config)`，`createTokenGate({ limit: PLAN_BUDGET[plan], ... })`；日志只报档位名与预算，不回显 Key。

- [ ] **Step 4: 跑测试与 check**

Run: `pnpm --filter dsh-invest-provider-finnhub exec vitest run tests/config.spec.ts`
Expected: PASS

Run: `pnpm --filter dsh-invest-provider-finnhub run check:all`
Expected: 全绿

- [ ] **Step 5: 提交**

```bash
git add integrations/dsh-invest-provider-finnhub/src/config.ts \
  integrations/dsh-invest-provider-finnhub/src/index.ts \
  integrations/dsh-invest-provider-finnhub/src/shared/descriptor.ts \
  integrations/dsh-invest-provider-finnhub/package.json \
  integrations/dsh-invest-provider-finnhub/tests/config.spec.ts
git commit -m "feat(provider-finnhub): 配额档 free/basic/premium"
```

---

### Task 3: 外汇与加密 venue

**Files:**
- Create: `src/host/forex.ts`, `src/host/crypto.ts`
- Modify: `src/host/symbol.ts`（`forexSymbolOf` / `cryptoSymbolOf`）、`src/host/url.ts`（`forexSymbolsUrl`、`cryptoExchangesUrl`、`cryptoSymbolsUrl`、`forexCandleUrl`、`cryptoCandleUrl`）、`src/shared/manifest.ts`（三份 manifest）、`src/index.ts`
- Test: `tests/forex.spec.ts`, `tests/crypto.spec.ts`; extend `tests/manifest.spec.ts`, `tests/conformance.spec.ts`

**Interfaces:**
- Produces: `forexManifest(options)`、`cryptoManifest(options)`；`forexCatalogFacet`、`cryptoSymbolsUrl` 等
- Produces: `forexSymbolOf(raw): string | undefined`（裸 `EUR_USD` → `OANDA:EUR_USD`）；`cryptoSymbolOf(raw)`（裸 `BTCUSDT` → `BINANCE:BTCUSDT`）
- Consumes: Task 1 的 `ENDPOINTS`、现有 `candle` 解析与 `barsOf` / `aggregateBars`

- [ ] **Step 1: 写测试**

`tests/forex.spec.ts`：
- 目录：`/forex/exchange` 回 `['OANDA','FXCM']`，随后两家的 `/forex/symbol?exchange=`；断言 3 次请求、行数与 `OANDA:EUR_USD` 写法。
- K 线：`forex/candle` 的 `resolution=D`、`eventTime` 为 00:00 UTC；`1w` 由日线聚合。
- 语法：`EUR_USD` 与 `OANDA:EUR_USD` 都接受；`BTC/USDT` 拒绝。

`tests/crypto.spec.ts`：目录聚合上限 40 家；超过 40 家时第 41 家不出现在行里；K 线与语法同上。

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest-provider-finnhub exec vitest run tests/forex.spec.ts tests/crypto.spec.ts`
Expected: FAIL

- [ ] **Step 3: 实现**

- `finnhub.forex`：`family: 'fx'`、`assetClass: 'fx'`、`marketType: 'fx'`、时钟 24×5（UTC）、catalog + history。
- `finnhub.crypto`：`family: 'spot'`、`assetClass: 'crypto'`、`marketType: 'spot'`、无时钟、catalog + history。
- 目录：先读交易所列表，再逐家读 symbol，串行过闸；外汇全量，加密取前 40 家（按名称排序）。
- 历史：复用 `barsOf` + `aggregateBars`；`1w` / `1M` 由日线聚合。
- 在 `createDataset` 的 `symbolParam` 里补 forex/crypto 分支（Task 1 留的口子）。

- [ ] **Step 4: 跑测试与 check**

Run: `pnpm --filter dsh-invest-provider-finnhub exec vitest run tests/forex.spec.ts tests/crypto.spec.ts tests/manifest.spec.ts tests/conformance.spec.ts`
Expected: PASS

Run: `pnpm --filter dsh-invest-provider-finnhub run check:all`
Expected: 全绿

- [ ] **Step 5: 提交**

```bash
git add integrations/dsh-invest-provider-finnhub/src/host/forex.ts \
  integrations/dsh-invest-provider-finnhub/src/host/crypto.ts \
  integrations/dsh-invest-provider-finnhub/src/host/symbol.ts \
  integrations/dsh-invest-provider-finnhub/src/host/url.ts \
  integrations/dsh-invest-provider-finnhub/src/shared/manifest.ts \
  integrations/dsh-invest-provider-finnhub/src/index.ts \
  integrations/dsh-invest-provider-finnhub/tests/forex.spec.ts \
  integrations/dsh-invest-provider-finnhub/tests/crypto.spec.ts \
  integrations/dsh-invest-provider-finnhub/tests/manifest.spec.ts \
  integrations/dsh-invest-provider-finnhub/tests/conformance.spec.ts
git commit -m "feat(provider-finnhub): 外汇与加密 venue"
```

---

### Task 4: `trades` 推送驱动

**Files:**
- Create: `src/host/stream.ts`
- Modify: `src/shared/manifest.ts`（三个 venue 的 `facets.stream`）、`src/index.ts`
- Test: `tests/stream.spec.ts`

**Interfaces:**
- Produces: `finnhubTradesFacet(options): StreamFacet`
- Caps：`channels: ['trades']`、`markets` 按 venue、`unwatch: true`、`push: true`、`connKey: () => 'finnhub#trades'`
- Consumes: `ConnectionInit.openSocket` / `ConnectionSocket`（核心提供）

- [ ] **Step 1: 写测试**

用假 socket：
- 建连 URL 含 `wss://ws.finnhub.io?token=<key>`；
- `init.specs` 每个 symbol 发一帧 `{"type":"subscribe","symbol":"…"}`；
- 收到 `{type:'trade', data:[{s,p,t,v}]}` → 帧 `{kind:'frame', key, payload:{price, amount, timestamp}}`；
- `unsubscribe` 发 `{"type":"unsubscribe","symbol":"…"}`；
- 30 秒心跳发 `{"type":"ping"}`（用假定时器）；
- `close()` 后不再产帧、socket 关闭。

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest-provider-finnhub exec vitest run tests/stream.spec.ts`
Expected: FAIL

- [ ] **Step 3: 实现**

`connect(init)` 解析 Key（缺 Key 时抛可读错误）、`openSocket(url)`、按 `init.specs` 建 symbol → key 映射、发送订阅、起心跳、返回 `{ ready, subscribe, unsubscribe, frames, close }`。上游 `s` 字段是 symbol，用它反查 key；未知 symbol 丢帧。

- [ ] **Step 4: 跑测试与 check**

Run: `pnpm --filter dsh-invest-provider-finnhub exec vitest run tests/stream.spec.ts tests/conformance.spec.ts`
Expected: PASS

Run: `pnpm --filter dsh-invest-provider-finnhub run check:all`
Expected: 全绿

- [ ] **Step 5: 提交**

```bash
git add integrations/dsh-invest-provider-finnhub/src/host/stream.ts \
  integrations/dsh-invest-provider-finnhub/src/shared/manifest.ts \
  integrations/dsh-invest-provider-finnhub/src/index.ts \
  integrations/dsh-invest-provider-finnhub/tests/stream.spec.ts
git commit -m "feat(provider-finnhub): trades 推送通道"
```

---

### Task 5: 行情与标的 dataset（10）

**Files:**
- Create: `src/host/datasets/market.ts`
- Modify: `src/host/datasets/index.ts`
- Test: `tests/datasets-market.spec.ts`

**Interfaces:**
- Produces: `marketDatasets(): readonly JsonDatasetSpec[]`
- ids：`finnhub:symbol-search`、`market-status`、`market-holiday`、`symbol-changes`、`isin-changes`、`forex-exchanges`、`forex-symbols`、`forex-rates`、`crypto-exchanges`、`crypto-symbols`

- [ ] **Step 1: 写测试**

表驱动断言 10 个 id、每个 id 的 `path` / 参数 / 缺省窗口；`/forex/symbol` 与 `/crypto/symbol` 用 `exchange` 参数；`symbol-search` 的 `q` 必填；`market-status` / `market-holiday` 的 `exchange` 必填。再各给一份载荷 fixture，断言 rows 数组与 `ticker` 回显。

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest-provider-finnhub exec vitest run tests/datasets-market.spec.ts`
Expected: FAIL

- [ ] **Step 3: 实现**

按 spec §2.2「行情与标的」表逐行写 `JsonDatasetSpec`；数据端点返回上游数组（`take` 裁 `limit`），交易所列表原样返回。

- [ ] **Step 4: 跑测试与 check**

Run: `pnpm --filter dsh-invest-provider-finnhub exec vitest run tests/datasets-market.spec.ts tests/endpoints.spec.ts`
Expected: PASS

Run: `pnpm --filter dsh-invest-provider-finnhub run check:all`
Expected: 全绿

- [ ] **Step 5: 提交**

```bash
git add integrations/dsh-invest-provider-finnhub/src/host/datasets/market.ts \
  integrations/dsh-invest-provider-finnhub/src/host/datasets/index.ts \
  integrations/dsh-invest-provider-finnhub/tests/datasets-market.spec.ts
git commit -m "feat(provider-finnhub): 行情与标的 dataset"
```

---

### Task 6: 新闻与舆情 dataset（5）

**Files:**
- Create: `src/host/datasets/news.ts`
- Modify: `src/host/datasets/index.ts`
- Test: `tests/datasets-news.spec.ts`

**Interfaces:**
- ids：`finnhub:market-news`、`press-releases`、`news-sentiment`、`newsroom`、`social-sentiment`
- 复用 `newsOf`（现有 `detail.ts`）或抽到 `parse.ts`；`press-releases` 用 `{ symbol, from?, to? }`，`newsroom` / `social-sentiment` 同理

- [ ] **Step 1: 写测试**

`market-news` 的 `category` 必填、`minId` 可选；其余四个 `symbol` 必填。载荷：`market-news` 裁到 `limit`，其余保留上游对象；`publishedAt` 为毫秒。

- [ ] **Step 2–5**：同 Task 5 的节奏（跑失败 → 实现 → 跑通 + check:all → 提交），提交信息 `feat(provider-finnhub): 新闻与舆情 dataset`。

---

### Task 7: 公司档案与基本面 dataset（17）+ 简况合并

**Files:**
- Create: `src/host/datasets/company.ts`
- Modify: `src/host/datasets/index.ts`、`src/host/detail.ts`（`/stock/profile` 合并）
- Test: `tests/datasets-company.spec.ts`（Task 1 已建，追加）; extend `tests/detail.spec.ts`

**Interfaces:**
- ids：`finnhub:executives`、`peers`、`company-metrics`（既有）、`price-metrics`、`similarity-index`、`revenue-breakdown`、`revenue-kpi`、`esg`、`esg-history`、`earnings-quality`、`supply-chain`、`investment-theme`、`sector-metrics`、`market-cap-history`、`employee-history`、`bank-branches`、`airline-price-index`
- 简况：`detail.profile` 先 `/stock/profile2`，再试 `/stock/profile`；后者 403 只丢追加段

- [ ] **Step 1: 写测试**

表驱动 17 个 id 的 path / 参数；`profile`：profile2 成功 + profile 403 时仍返回 `ok:true`，且 facts 含 profile2 字段；profile2 空对象 → `not-covered`。

- [ ] **Step 2–5**：跑失败 → 实现 → 跑通 + check:all → 提交，信息 `feat(provider-finnhub): 公司档案与基本面 dataset`。

---

### Task 8: 财报、预期与日历 dataset（23）

**Files:**
- Create: `src/host/datasets/financials.ts`
- Modify: `src/host/datasets/index.ts`
- Test: `tests/datasets-financials.spec.ts`（Task 1 已建，追加）; move existing earnings/recommendation cases here

**Interfaces:**
- ids：`finnhub:financials`、`financials-reported`、`earnings-surprises`（既有）、`earnings-calendar`、`ipo-calendar`、`recommendation`（既有）、`price-target`、`price-target-history`、`upgrade-downgrade`、`estimate-revenue` / `-ebitda` / `-ebit` / `-net-income` / `-pretax-income` / `-gross-income` / `-dps` / `-fcf` / `-capex` / `-ocf` / `-eps`、`dividends`、`dividends-basic`、`splits`

- [ ] **Step 1: 写测试**

23 个 id 的 path / 参数；`financials` 的 `statement` / `freq` 必填；`earnings-calendar` / `ipo-calendar` 的 `from` / `to` 日期；`financials-reported` 默认 `from = now-3y`、`take` 只留最近 4 份；`estimates` 的 `freq` 默认 `annual`；`dividends` 的窗口默认 2 年。

- [ ] **Step 2–5**：同上，提交信息 `feat(provider-finnhub): 财报、预期与日历 dataset`。

---

### Task 9: 股东、内部人与披露 dataset（13）+ 下载动作

**Files:**
- Create: `src/host/datasets/ownership.ts`、`src/host/actions.ts`
- Modify: `src/host/datasets/index.ts`、`src/index.ts`（注册 `investActions`）
- Test: `tests/datasets-ownership.spec.ts`（Task 1 已建，追加）、`tests/actions.spec.ts`

**Interfaces:**
- ids：`finnhub:insider-transactions`（既有）、`insider-sentiment`、`ownership`、`fund-ownership`、`institution-profile`、`institution-portfolio`、`institutional-ownership`、`filings`、`filing-sentiment`、`international-filings`、`global-filings-search`（POST）、`global-filings-search-in-filing`（POST）、`global-filings-filter`
- 动作：`finnhub.download_filing`（`documentId`、`dir?`）→ `.dsh/invest/filings/<documentId>`；`ctx.invest.fetchBytes`

- [ ] **Step 1: 写测试**

13 个 id；POST 两个端点断言 body 与 content-type；`filings` 默认 250 条上限；动作：缺 `cwd` → `bad-args`，`fetchBytes` 缺席 → `not-implemented`，PDF 魔数校验、目录穿越拒绝、成功写盘。

- [ ] **Step 2–5**：同上，提交信息 `feat(provider-finnhub): 股东披露 dataset 与 filing 下载`。

---

### Task 10: 基金、指数与债券 dataset（16）

**Files:**
- Create: `src/host/datasets/funds.ts`
- Modify: `src/host/datasets/index.ts`
- Test: `tests/datasets-funds.spec.ts`

**Interfaces:**
- ids：`finnhub:index-constituents`、`etf-profile` / `-holdings` / `-sector` / `-country` / `-allocation`、`fund-profile` / `-holdings` / `-sector` / `-country` / `-eet` / `-eet-pai`、`bond-profile` / `-price` / `-ticks` / `yield-curve`
- `etf-holdings` / `fund-holdings`：`skip` 分页、单页行数上限 500
- `bond-price` 的 `c` / `t` 平行数组 → `rows [{time, close}]`

- [ ] **Step 1: 写测试**

16 个 id；`etf` / `fund` 的 `symbol` 与 `isin` 至少一个；`bond-price` 的数组折行；`yield-curve` 的 `code` 必填；`holdings` 的 skip 透传。

- [ ] **Step 2–5**：同上，提交信息 `feat(provider-finnhub): 基金、指数与债券 dataset`。

---

### Task 11: 微观结构与技术指标 dataset（7）

**Files:**
- Create: `src/host/datasets/microstructure.ts`
- Modify: `src/host/datasets/index.ts`
- Test: `tests/datasets-microstructure.spec.ts`

**Interfaces:**
- ids：`finnhub:bid-ask`、`ticks`、`bbo`、`patterns`、`support-resistance`、`technical-indicators`、`indicator-series`
- `ticks` / `bbo`：`date` 必填，`limit` 缺省 1000 / 上限 5000，`skip` 透传
- `indicator-series`：`indicator` 必填、`from` / `to` 必填（epoch 秒）

- [ ] **Step 1: 写测试**

7 个 id；tick/bbo 的 limit 上限与 512 KiB 裁剪；指标序列的 row 合并（`c` 与 `t` 数组对齐）；`bid-ask` 的单行对象。

- [ ] **Step 2–5**：同上，提交信息 `feat(provider-finnhub): 微观结构与技术指标 dataset`。

---

### Task 12: 宏观与另类数据 dataset（11）

**Files:**
- Create: `src/host/datasets/macro.ts`
- Modify: `src/host/datasets/index.ts`
- Test: `tests/datasets-macro.spec.ts`

**Interfaces:**
- ids：`finnhub:countries`、`economic-series`、`economic-codes`、`economic-calendar`、`covid-us`、`fda-calendar`、`patents`、`visa-applications`、`lobbying`、`usa-spending`、`congressional-trading`
- `economic-series` 的 `code` 必填；`economic-calendar` 的 `from` / `to` 可选；专利 / 签证 / 游说 / 支出的 `from` / `to` 必填

- [ ] **Step 1: 写测试**

11 个 id；`countries` 与 `covid` 无参数；`economic-series` 的 code 透传；`patents` 等四类默认窗口 1 年；空数组是合法载荷。

- [ ] **Step 2–5**：同上，提交信息 `feat(provider-finnhub): 宏观与另类数据 dataset`。

---

### Task 13: 公告、电话会与 AI dataset（5）

**Files:**
- Create: `src/host/datasets/filings.ts`
- Modify: `src/host/datasets/index.ts`
- Test: `tests/datasets-filings.spec.ts`

**Interfaces:**
- ids：`finnhub:transcript-list`、`transcript`、`earnings-call-live`、`presentations`、`ai-chat`（POST）
- `ai-chat`：参数 `query` → body `{ messages: [{ role: 'user', content: query }] }`；`maxBytes: 1 MiB`
- `transcript`：`id` 必填；`maxBytes: 1 MiB`

- [ ] **Step 1: 写测试**

5 个 id；`ai-chat` 的 POST body；`transcript` 的 1 MiB 上限；`earnings-call-live` 的窗口；`presentations` 的 symbol 必填。

- [ ] **Step 2–5**：同上，提交信息 `feat(provider-finnhub): 公告、电话会与 AI dataset`。

---

### Task 14: 全量验收与文档

**Files:**
- Modify: `src/shared/endpoints.ts`（如实现中路径有出入，回填）、`src/host/datasets/index.ts`、`src/index.ts`
- Modify: `packages/dsh-invest/src/client/provider-catalog.ts`（chips 加 `fundamental` / `filing`，coverage 文案）、`packages/dsh-invest/tests/client/plugin-page.spec.tsx`（如有计数变化）
- Modify: `README.md`、`CHANGELOG.md`、`package.json`（0.2.0）、`docs/provider/ROADMAP.md`
- Modify: `e2e/providers/21-finnhub.spec.ts`（免费档多端点）、Create: `e2e/providers/22-finnhub-premium.spec.ts`
- Test: `tests/endpoints.spec.ts` 收紧为「表 = 已注册」

**Interfaces:** 无新接口；验收既有全部。

- [ ] **Step 1: 收紧覆盖测试**

`tests/endpoints.spec.ts` 追加：`new Set(registeredIds)` 与 `ENDPOINTS` 的 dataset id 集合完全相等；三个 venue id 与 `STREAMS` 的 venue 一致。

- [ ] **Step 2: 跑覆盖测试**

Run: `pnpm --filter dsh-invest-provider-finnhub exec vitest run tests/endpoints.spec.ts`
Expected: PASS（若不等，补齐缺失的 dataset）

- [ ] **Step 3: 更新包内文档与版本**

README 的数据面表按 spec §2 重写（venue / dataset 分组、档位、限额）；CHANGELOG 记 0.2.0；`package.json` 改 `0.2.0`；ROADMAP 的 finnhub 行指向本 spec。

- [ ] **Step 4: e2e**

`21-finnhub.spec.ts` 扩成免费档多端点：目录、报价、简况、新闻、财报惊喜、peers、metric、filings、ipo-calendar、market-status、forex-exchanges、crypto-exchanges、countries。

`22-finnhub-premium.spec.ts`：`FINNHUB_PREMIUM=1` 才跑；覆盖 candle、financials、estimate-eps、etf-holdings、global-filings-search、transcript。

Run: `DSH_E2E_PATH=e2e/providers pnpm run e2e:run`（免费档）
Expected: 21 号故事通过；22 号按环境变量跳过或通过。

- [ ] **Step 5: 包内全链路与提交**

Run: `pnpm --filter dsh-invest-provider-finnhub run check:all`
Expected: 全绿

Run: `pnpm --filter dsh-invest-workbench run check:all`
Expected: 全绿

```bash
git add integrations/dsh-invest-provider-finnhub \
  packages/dsh-invest/src/client/provider-catalog.ts \
  e2e/providers/21-finnhub.spec.ts e2e/providers/22-finnhub-premium.spec.ts \
  docs/provider/ROADMAP.md README.md
git commit -m "feat(provider-finnhub): 全量接口验收与文档"
```

---

## Self-Review

- **Spec coverage:** spec §2.2 的九张表逐行落到 Task 5–13 的 id 清单；venue 表落 Task 3；动作与推送落 Task 4 / Task 9；覆盖表与计数落 Task 1；配额落 Task 2。
- **Step scan:** 每个任务都有「写测试 → 跑失败 → 实现 → 跑通 + check:all → 提交」；id 清单可直接落表。
- **Type consistency:** `EndpointSurfaceRef` / `JsonDatasetSpec` / `createDataset` 在 Task 1 定义，后续任务只引用；`PLAN_BUDGET` 在 Task 2 定义。
- **Review Focus:** 五条各自有归属任务与用例（Task 1 / 3 / 4 / 5 / 8 / 11）。
