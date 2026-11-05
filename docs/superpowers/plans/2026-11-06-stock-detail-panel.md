# 标的详情侧栏面板 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在 Vela 右侧加一个「标的详情」面板，标题位置是 `资讯 / 简况 / 盘口` 三个 tab；新增 `ctx.investDetails` 数据面，先接腾讯盘口与东财新闻/F10，并用真实 DSH 点击 + 截图验证。

**Architecture:** 核心拥有面板、路由、缓存与选择逻辑；provider 包只实现 `DetailProvider` 的 `news/profile/depth`，出站一律走宿主的 `FetchJson`。面板是 React，挂在 Vela 的 `registerSidePanel` 上；tab 条 portal 到 `header.slot`；tab 选择存 `chart.json` 的 `extensions.dshInvest.detail.activeTab`。涨跌色从 Vela `renderer` 读，不在面板里写死。

**Tech Stack:** TypeScript、React 18、Vela 0.8.4、vitest/jsdom、Playwright（真实 DSH e2e）。

**Spec:** `docs/superpowers/specs/2026-11-06-stock-detail-panel-design.md`

## Global Constraints

- 包名 `dsh-invest` 不变；子插件只能 `import type` 核心，不许 value-import。
- provider 只能通过 `ports.fetchJson` 出站；不许裸 `fetch` / 新网络依赖。
- 核心不出现交易所协议知识（腾讯字段下标、东财 secid 都在 provider 里）。
- 数据态：每次读取落到「数据」或「可重试的失败说明」，不许永恒转圈；失败不缓存。
- 面板不可见时停止盘口轮询；切标的后不残留上一只票的内容。
- 涨跌色跟随 Vela 当前 `upColor/downColor`；fallback 是 Vela 默认（绿涨红跌），不写死 A 股红涨绿跌。
- 所有新增顶层 CSS 选择器以 `.dsh-invest-*` 开头；响应式只用容器查询。
- e2e 只用 `data-testid` / role 定位，不绑价格与具体新闻标题。
- 每完成一个任务提交一次；提交自己的改动，不要回滚别人的。

## Review Focus

这些是设计暗示、但没有一个现成测试自然覆盖、最容易在真实使用中咬人的输入/条件；每个都在对应任务里补一条测试。

1. **面板关闭后轮询没停**：Vela 关闭是 `hidden` 而不是卸载；如果可见性观察失效，盘口会整夜打上游。测试：`MutationObserver` 看到 `hidden` 后请求数不再增长。
2. **provider 的 `accepts()` 抛错**：一个第三方 provider 的 bug 不该让 `/detail` 500。测试：抛错的候选按 false 过滤，其余候选仍可服务。
3. **同一 `(venue,ticker)` 的不同 locale/cursor 串味**：缓存 key 少了 `locale` 或 `cursor` 会把中文 F10 当英文、第一页新闻当第二页。测试：两组 key 各自命中。
4. **F10 可选段失败拖垮整块**：`OperationsRequired`/股东/主营/分红任一失败时，公司概况仍应 ready + warning。测试：只让可选段 reject，断言 `ok:true` 且 `warnings` 有内容。
5. **tab 持久化写失败**：`chart.json` CAS 失败或 bridge 缺席时，面板不能报错或卡住。测试：`tabStore.write` reject，界面仍切到新 tab，控制台只有 warn。

---

## File Structure

**核心契约 / host**

| 文件 | 责任 |
|---|---|
| `packages/dsh-invest/src/shared/detail.ts` | 三类数据、provider、响应信封、section 常量（纯类型） |
| `packages/dsh-invest/src/host/detail/registry.ts` | provider 注册/校验/过滤/排序 |
| `packages/dsh-invest/src/host/detail/service.ts` | 选择 + 缓存 + 单飞 + 错误归一 |
| `packages/dsh-invest/src/host/detail/routes.ts` | `/detail/:venue/:ticker/:section` 解析与信封 |
| `packages/dsh-invest/src/index.ts` | 建注册表/service、`provideDetails`、`extras.detail`、路由分派、类型导出 |

**核心 client**

| 文件 | 责任 |
|---|---|
| `packages/dsh-invest/src/client/detail-api.ts` | 三个 section 的 HTTP 客户端 + `DetailClientError` |
| `packages/dsh-invest/src/client/detail-format.ts` | 价格/量/额/百分比/时间/相对时间（纯函数） |
| `packages/dsh-invest/src/client/detail-vela-colors.ts` | 从 `chart.renderer` 读 up/down + 订阅 |
| `packages/dsh-invest/src/client/components/stock-detail-panel.tsx` | 面板 React 组件（tabs/meta/四态/三段内容） |
| `packages/dsh-invest/src/client/chart/stock-detail-panel.ts` | Vela mount 适配 + tabStore |
| `packages/dsh-invest/src/client/chart/extensions.ts` | 注册面板/图标、`DshInvestExtensions.detail` |
| `packages/dsh-invest/src/client/styles.ts` | 面板样式 |

**provider**

| 文件 | 责任 |
|---|---|
| `integrations/dsh-invest-provider-tencent-finance/src/host/detail.ts` | 腾讯五档 + 名称缓存 + 量单位 |
| `.../src/shared/register.ts` / `.../src/index.ts` | 注册 `investDetails` |
| `integrations/dsh-invest-provider-eastmoney/src/host/detail.ts` | 东财新闻 + F10 五段映射 + 串行限流 |
| `.../src/shared/register.ts` / `.../src/index.ts` | 注册 `investDetails` |

**e2e**

| 文件 | 责任 |
|---|---|
| `e2e/stock_detail/helpers.ts` | open chart、seed symbol、开面板、route 注入、截图、读 chart.json |
| `e2e/stock_detail/01-open.spec.ts` … `09-theme.spec.ts` | §12.4 的故事 |
| `e2e/stock_detail/README.md` / `screenshots/` | 故事表、截图、已知缺口 |

---

## Task 1: 共享契约与 provider 注册表

**Files:**
- Create: `packages/dsh-invest/src/shared/detail.ts`
- Create: `packages/dsh-invest/src/host/detail/registry.ts`
- Create: `packages/dsh-invest/tests/host/detail-registry.spec.ts`
- Modify: `packages/dsh-invest/src/index.ts`（只加 `export type { ... } from './shared/detail.ts'`）

**Interfaces:**
- Produces:
  - `DetailSection = 'news' | 'profile' | 'depth'`
  - `DetailQuery { venue; ticker; locale; limit?; cursor? }`
  - `DetailFetchJson`, `DetailPorts`
  - `DetailResult<T>`, `DetailResponse<T>`, `DetailSource`, `DetailErrorCode`
  - `NewsItem`, `NewsFeed`, `ProfileFact`, `ProfileSection`, `ProfileDocument`, `DepthLevel`, `DepthSnapshot`
  - `DetailProvider`, `DetailProviderInfo`, `InvestDetailsRegistry`
  - `createDetailRegistry(options?: { warn?: (m: string) => void }): InvestDetailsRegistry`
- Consumes: `LocalizedText` from `src/shared/locale.ts`（type-only）。

- [ ] **Step 1: 写失败的注册表测试**

```ts
// tests/host/detail-registry.spec.ts
import { describe, expect, test, vi } from 'vitest';
import { createDetailRegistry } from '../../src/host/detail/registry.ts';
import type { DetailProvider } from '../../src/shared/detail.ts';

const news: DetailProvider = {
  id: 'alpha:news',
  label: { zh: '甲', en: 'Alpha' },
  priority: 20,
  accepts: () => true,
  news: async () => ({ ok: true, data: { items: [] }, asOf: 1 }),
};

test('只接受带命名空间、至少一个 section、双语 label 的 provider', () => {
  const registry = createDetailRegistry();
  expect(() => registry.register({ ...news, id: 'no-namespace' })).toThrow(/命名空间/);
  expect(() => registry.register({ ...news, id: 'alpha:empty', news: undefined })).toThrow(/section/);
  expect(() => registry.register({ ...news, id: 'alpha:label', label: { zh: '', en: 'x' } })).toThrow(/label/);
  expect(() => registry.register(news)).not.toThrow();
  expect(() => registry.register(news)).toThrow(/已经注册/);
});

test('providers() 过滤 accepts、按 priority + 注册序排序', () => {
  const registry = createDetailRegistry();
  registry.register({ ...news, id: 'a:high', priority: 10 });
  registry.register({ ...news, id: 'a:low', priority: 30 });
  registry.register({ ...news, id: 'a:reject', priority: 1, accepts: () => false });
  expect(registry.providers({ venue: 'tencent', ticker: '600519' }).map((p) => p.id))
    .toEqual(['a:high', 'a:low']);
});

test('accepts 抛错按 false；disposer 幂等且做身份检查', () => {
  const registry = createDetailRegistry();
  const dispose = registry.register({ ...news, id: 'a:throw', accepts: () => { throw new Error('x'); } });
  expect(registry.providers({ venue: 'tencent', ticker: '600519' })).toHaveLength(0);
  dispose();
  dispose();
  expect(registry.list()).toHaveLength(0);
});
```

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/detail-registry.spec.ts`
Expected: FAIL（模块不存在）。

- [ ] **Step 3: 实现 `src/shared/detail.ts` 与 `src/host/detail/registry.ts`**

`detail.ts` 只写类型与 `DETAIL_SECTIONS` 常量；`DetailFetchJson` 用结构重述，不 import host：
```ts
export interface DetailHttpInit { method?: string; headers?: Record<string, string>; body?: string }
export type DetailFetchJson = (url: string, init?: DetailHttpInit) => Promise<{ status: number; body: unknown }>;
```
`DetailResponse<T>` 是路由与客户端共用的信封：
```ts
export type DetailResponse<T> =
  | { ok: true; section: DetailSection; source: DetailSource; asOf: number; fetchedAt: number; stale?: boolean; data: T }
  | { ok: false; code: DetailErrorCode; message: string; retryable: boolean };
```
`registry.ts` 用 `createRegistry`（`shared/registry.ts`）的语义；`providers()` 在 `accepts` 外套 try/catch 返回 false。

- [ ] **Step 4: 跑测试确认通过**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/detail-registry.spec.ts`
Expected: PASS。

- [ ] **Step 5: 提交**

```bash
git add packages/dsh-invest/src/shared/detail.ts packages/dsh-invest/src/host/detail/registry.ts packages/dsh-invest/src/index.ts packages/dsh-invest/tests/host/detail-registry.spec.ts
git commit -m "feat(detail): add detail data contract and provider registry"
```

---

## Task 2: Detail service（选择 / 缓存 / 单飞 / 错误归一）

**Files:**
- Create: `packages/dsh-invest/src/host/detail/service.ts`
- Create: `packages/dsh-invest/tests/host/detail-service.spec.ts`

**Interfaces:**
- Consumes: `InvestDetailsRegistry`, `DetailProvider`, `DetailQuery`, `DetailSection`, `DetailFetchJson`, `DetailResponse`.
- Produces:
  - `createDetailService(deps: { registry; fetchJsonFor: (hints: WorkspaceHints) => Promise<DetailFetchJson>; now?: () => number; warn?: (m: string) => void }): DetailService`
  - `DetailService.read(section: DetailSection, query: DetailQuery, hints: WorkspaceHints): Promise<DetailResponse<unknown>>`

- [ ] **Step 1: 写失败测试**

覆盖：
- 首选成功：返回 `source` + `asOf` + `fetchedAt`。
- 首选 `not-covered` → 回退到第二个 provider。
- 全部 `not-covered` → 最后一个 `not-covered`，`retryable:false`。
- 首选 `upstream-error` → 回退；第二个成功时仍成功；全部失败时返回记住的第一个非 not-covered。
- 缓存：同一 key 两次只调用 provider 一次；`now` 推过 TTL 后再调用；失败不缓存。
- 单飞：同 key 并发两次，provider 只被调用一次。
- key 含 `locale` / `limit` / `cursor`：不同值各自调用。
- `fetchJsonFor` 拒绝 → `upstream-error, retryable:true`。
- `accepts` 抛错不阻断其他 provider。

测试用 `vi.fn` 造 provider 和 `fetchJsonFor`，用可推进的 `now`。

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/detail-service.spec.ts`
Expected: FAIL（模块不存在）。

- [ ] **Step 3: 实现 service**

要点（不贴完整实现）：
- `LRU` 容量 96，TTL 表 `{ depth: 2_000, news: 60_000, profile: 600_000 }`。
- key：`section\0venue\0ticker\0locale\0limit??''\0cursor??''`。
- `Map<string, Promise<DetailResponse<unknown>>>` 做单飞；finally 删。
- 选择：`registry.providers(query)` → 有当前 section 方法 → 顺序调用；`ok` 立即返回；非 `not-covered`/`unavailable` 记住第一个；全失败返回记住的或 `not-covered`。
- provider 抛错折成 `upstream-error`，继续下一个。
- 只缓存 `ok:true`；`fetchedAt: now()`，`asOf` 用 provider 的。
- `not-covered` 的 message 按 `query.locale` 给中/英。

- [ ] **Step 4: 跑测试确认通过**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/detail-service.spec.ts`
Expected: PASS。

- [ ] **Step 5: 提交**

```bash
git add packages/dsh-invest/src/host/detail/service.ts packages/dsh-invest/tests/host/detail-service.spec.ts
git commit -m "feat(detail): route providers with cache and single-flight"
```

---

## Task 3: HTTP 路由与宿主接线

**Files:**
- Create: `packages/dsh-invest/src/host/detail/routes.ts`
- Modify: `packages/dsh-invest/src/index.ts`
- Modify: `packages/dsh-invest/scripts/verify.mjs`
- Create: `packages/dsh-invest/tests/host/detail-routes.spec.ts`
- Modify: `packages/dsh-invest/tests/host/handler.spec.ts`（缺 service 时 503 / 404 路由清单）

**Interfaces:**
- Consumes: `DetailService`.
- Produces:
  - `InvestHandlerExtras.detail?: DetailService`
  - `handleDetailRoute(req, res, route, service, hints): Promise<boolean>`
  - `createInvestHandler` 的 `/detail/*` 分派
  - `apply` 里 `provideDetails(ctx, detailRegistry)` + `detailService`

- [ ] **Step 1: 写失败测试**

`detail-routes.spec.ts` 直接调用 `handleDetailRoute` 或 `createInvestHandler(DEFAULT_PREFS, undefined, { detail })`，覆盖：
- `GET /detail/tencent/600519/news?locale=zh&limit=2&cursor=3` → service 收到同样参数；200 信封。
- 非 GET/HEAD → 405；未知 section → 404。
- service 返回 `not-covered` → 404；`bad-args` → 400；`rate-limited` → 429；`upstream-error` → 502；`unavailable` → 503。
- service 抛错 → 502 `upstream-error`。
- `extras.detail` 缺席 → 503 `not-implemented`。
- 非 loopback → 403（沿用 handler 的门）。
- 根 404 的 `routes` 包含 `GET /dsh-invest/detail/:venue/:ticker/:section`。

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/detail-routes.spec.ts`
Expected: FAIL。

- [ ] **Step 3: 实现 routes + index 接线**

路由解析：
```
/detail/:venue/:ticker/:section
```
`decodeURIComponent` 两侧；`section` 必须在 `DETAIL_SECTIONS` 里；`locale` 只认 `zh/en`（缺省 zh，非法 400）；`limit` 1..50（非法 400）；`cursor` 最长 128。`sendError` 的信封列表加 `/detail`。

`index.ts`：
- `apply` 里 `const detailRegistry = createDetailRegistry(warn)`，`provideDetails` 与现有 `provideSources` 同形。
- `runtime` 建好后 `const detailService = createDetailService({ registry: detailRegistry, fetchJsonFor: (hints) => runtime.fetchJson(hints), warn })`。
- `extras.detail = detailService`。
- 分派放在 `/data/` 之后、`/lake/` 之前（或同层，先 `/detail/`）。
- 根 404 的 routes 数组加一行。

`verify.mjs`：路由数 `51 → 52`，并加一条 detail 断言。

- [ ] **Step 4: 跑测试与 verify**

Run:
```bash
pnpm --filter dsh-invest exec vitest run tests/host/detail-routes.spec.ts tests/host/handler.spec.ts
pnpm --filter dsh-invest run build
pnpm --filter dsh-invest run verify
```
Expected: PASS；verify 的路由断言含 detail。

- [ ] **Step 5: 提交**

```bash
git add packages/dsh-invest/src/host/detail/routes.ts packages/dsh-invest/src/index.ts packages/dsh-invest/scripts/verify.mjs packages/dsh-invest/tests/host/detail-routes.spec.ts packages/dsh-invest/tests/host/handler.spec.ts
git commit -m "feat(detail): serve /detail/:venue/:ticker/:section"
```

---

## Task 4: 客户端 API、格式化、Vela 颜色

**Files:**
- Create: `packages/dsh-invest/src/client/detail-api.ts`
- Create: `packages/dsh-invest/src/client/detail-format.ts`
- Create: `packages/dsh-invest/src/client/detail-vela-colors.ts`
- Create: `packages/dsh-invest/tests/client/detail-api.spec.ts`
- Create: `packages/dsh-invest/tests/client/detail-format.spec.ts`
- Create: `packages/dsh-invest/tests/client/detail-vela-colors.spec.ts`

**Interfaces:**
- Produces:
  - `createDetailApi(options?: { fetchImpl?: typeof fetch; locale?: () => 'zh'|'en' }): DetailApi`
  - `DetailApi.news(query: DetailClientQuery): Promise<DetailResponse<NewsFeed>>`；`profile` / `depth` 同形（`DetailClientQuery = { venue; ticker; locale; limit?; cursor?; signal? }`）
  - HTTP 非 2xx 时抛 `DetailClientError { code; retryable; message }`
  - `formatPrice(value: number | undefined): string`、`formatAmount(value: number | undefined): string`、`formatVolume(value: number | undefined): string`、`formatPercent(value: number | undefined): string`、`formatDateTime(value: number | undefined, timezone?: string): string`、`formatRelativeTime(value: number | undefined, now?: number): string`
  - `resolveDetailColors(chart: DetailColorChart | undefined): { up: string; down: string }`
  - `subscribeDetailColors(chart: DetailColorChart | undefined, cb: () => void): () => void`
  - `DetailColorChart = { readonly renderer?: { get(feature: string): unknown; getConfig?(): unknown; onConfigChanged?(cb: () => void): () => void } }`

- [ ] **Step 1: 写失败测试**

- `detail-api`：fake fetch 返回 200 信封 → 返回对象；404 信封 → 抛 `DetailClientError` 且 `code='not-covered'`；网络 reject → `retryable:true`；URL 带 `locale/limit/cursor` 且 ticker 编码。
- `detail-format`：`formatPrice(1452)` → `1452.00`；`formatAmount(1.2e8)` → `1.20亿`；`formatVolume(123400)` → `12.34万`；`formatRelativeTime` 的现在/分钟/小时/昨天/日期；非法值返回 `—`。
- `detail-vela-colors`：`renderer.get('upColor')` 返回字符串 → 用；`get` 抛/undefined → `getConfig().candles.upColor`；都没有 → `#0ecb81/#f6465d`；`onConfigChanged`/`theme:changed` 触发回调；退订调用。

- [ ] **Step 2: 跑测试确认失败**

Run:
```bash
pnpm --filter dsh-invest exec vitest run tests/client/detail-api.spec.ts tests/client/detail-format.spec.ts tests/client/detail-vela-colors.spec.ts
```
Expected: FAIL。

- [ ] **Step 3: 实现三个文件**

- `detail-api` 用 `withSessionHeader()`；`AbortSignal.any([signal, AbortSignal.timeout(15_000)])`（不支持 `any` 时用 controller 合并）；错误体解析 `{code,message,retryable}`。
- `detail-format` 纯函数；金额/量用 `万/亿`；时间用 `Intl.DateTimeFormat('zh-CN', { timeZone })`，`timeZone` 参数缺省 `Asia/Shanghai`；相对时间按绝对差。
- `detail-vela-colors` 不 import Vela 类型，用结构类型；`renderer.get` 包 try/catch；`getConfig` 只读 `candles.upColor/downColor`。

- [ ] **Step 4: 跑测试确认通过**

Run: 同上。Expected: PASS。

- [ ] **Step 5: 提交**

```bash
git add packages/dsh-invest/src/client/detail-api.ts packages/dsh-invest/src/client/detail-format.ts packages/dsh-invest/src/client/detail-vela-colors.ts packages/dsh-invest/tests/client/detail-api.spec.ts packages/dsh-invest/tests/client/detail-format.spec.ts packages/dsh-invest/tests/client/detail-vela-colors.spec.ts
git commit -m "feat(detail): client api, formatting and Vela color reader"
```

---

## Task 5: 面板壳、tab 条、持久化与 Vela 挂载

**Files:**
- Create: `packages/dsh-invest/src/client/components/stock-detail-panel.tsx`
- Create: `packages/dsh-invest/src/client/chart/stock-detail-panel.ts`
- Modify: `packages/dsh-invest/src/client/chart/extensions.ts`
- Modify: `packages/dsh-invest/src/client/styles.ts`
- Create: `packages/dsh-invest/tests/client/stock-detail-panel.spec.tsx`
- Modify: `packages/dsh-invest/tests/client/chart/extensions.spec.ts`（面板注册）
- Modify: `packages/dsh-invest/tests/client/styles.spec.ts`（新选择器命名空间）

**Interfaces:**
- Consumes: `DetailApi`, `DetailResponse`, `DetailSection`, `DetailTabStore`.
- Produces:
  - `StockDetailPanel` React 组件，props：
    ```ts
    interface StockDetailPanelProps {
      chart: StockDetailChart | undefined;
      locale: 'zh' | 'en';
      api: DetailApi;
      tabStore: DetailTabStore;
      now?: () => number;
    }
    interface DetailTabStore { read(): Promise<DetailSection | undefined>; write(tab: DetailSection): Promise<void> }
    interface StockDetailChart {
      readonly symbol: string;
      on(event: 'market:changed' | 'theme:changed', handler: () => void): () => void;
      readonly renderer?: { get(feature: string): unknown; getConfig?(): unknown; onConfigChanged?(cb: () => void): () => void };
    }
    ```
  - `mountStockDetailPanel(options: { chart: StockDetailChart | undefined; body: HTMLElement; header: { slot: HTMLElement; setTitle(title: string): void; setMaximized?(maximized: boolean): void }; locale: 'zh' | 'en'; api: DetailApi; tabStore: DetailTabStore }): StockDetailPanelHandle`
  - `StockDetailPanelHandle = { onChart(chart?: StockDetailChart): void; onOpen(): void; destroy(): void }`
  - `DshInvestExtensions.detail?: { activeTab?: DetailSection }`
  - `extensions.ts` 注册 id `dsh-invest-stock-detail`、`order:13`、`width:360`、`minWidth:320`、`maxWidth:640`、`resizable:true`、`maximizable:true`、`title: copy('标的详情','Details')`、icon `dsh-detail`。

- [ ] **Step 1: 写失败的组件/挂载测试**

组件测试（用 fake API 返回 pending/never，聚焦壳）：
- 渲染 `data-testid="stock-detail-panel"`；三个 `role=tab`，testid `stock-detail-tab-news/profile/depth`；默认 `news` 选中。
- `tabStore.read()` 返回 `'profile'` → 默认简况。
- 点击 `stock-detail-tab-depth` → 选中 depth，`data-tab='depth'`，`tabStore.write('depth')` 被调用（假定时器推进 250ms）。
- `tabStore.write` reject → 组件不抛，仍选中 depth；`tabStore.read` reject → 默认 news，不抛。
- `chart.symbol` 变 → 重新取数（fake API 记录 query）。
- `header.setTitle('')` 被调用；`header.slot` 里出现 tab 条（mount 测试）。
- `data-symbol/data-venue/data-ticker` 在根上；meta 行有 `stock-detail-source` / `stock-detail-updated` / `stock-detail-refresh`。
- 未加载的 tab 显示 `stock-detail-loading`；没有数据时显示 `stock-detail-empty`；失败时 `stock-detail-error` + `stock-detail-retry`。

- [ ] **Step 2: 跑测试确认失败**

Run:
```bash
pnpm --filter dsh-invest exec vitest run tests/client/stock-detail-panel.spec.tsx tests/client/chart/extensions.spec.ts
```
Expected: FAIL。

- [ ] **Step 3: 实现壳与挂载**

- 组件：`useState<DetailSection>` 初始 `news`；`useEffect` 读 `tabStore.read()`；`useEffect` 订阅 `chart.on('market:changed')`；tab 按钮 `role=tab`、`aria-selected`、方向键/Home/End。
- 壳只渲染 meta 行、tab 条、内容占位；三个 section 的内容在 Task 6–8 补。
- 挂载：`body` 里建 host div（`data-testid="stock-detail-panel"`），`createRoot`；`createPortal` 把 tab 条放进 `header.slot`；`header.setTitle('')`；给 `.vela-panel` 加类 `dsh-invest-stock-detail-panel`；`body` padding/overflow 归零；dispose 还原。
- `extensions.ts`：`DshInvestExtensions.detail`、`bridgeOf()` 造 `tabStore`（read/write，write 250ms 防抖在组件里做）、`createDetailApi({ locale: () => copy(...) })`、注册面板、`registerIcon('dsh-detail', iconMarkup(Newspaper))`。
- 样式：根 `container-type:inline-size`、flex column、height 100%、overflow hidden；tab 条、meta、占位；所有选择器 `.dsh-invest-*`。

- [ ] **Step 4: 跑测试确认通过**

Run: 同 Step 2 + `pnpm --filter dsh-invest run typecheck`。
Expected: PASS。

- [ ] **Step 5: 提交**

```bash
git add packages/dsh-invest/src/client/components/stock-detail-panel.tsx packages/dsh-invest/src/client/chart/stock-detail-panel.ts packages/dsh-invest/src/client/chart/extensions.ts packages/dsh-invest/src/client/styles.ts packages/dsh-invest/tests/client/stock-detail-panel.spec.tsx packages/dsh-invest/tests/client/chart/extensions.spec.ts packages/dsh-invest/tests/client/styles.spec.ts
git commit -m "feat(detail): mount stock detail panel with persistent tabs"
```

---

## Task 6: 资讯 tab

**Files:**
- Modify: `packages/dsh-invest/src/client/components/stock-detail-panel.tsx`
- Modify: `packages/dsh-invest/tests/client/stock-detail-panel.spec.tsx`

**Interfaces:**
- Consumes: `DetailApi.news`, `NewsFeed`, `NewsItem`.
- Produces: news state `loading|ready|empty|error`；`stock-detail-news-list/-item/-more`。

- [ ] **Step 1: 写失败测试**

- fake API 返回两条 + `nextCursor` → 列表 2 条；标题、来源、相对时间可见。
- 点 `stock-detail-news-more` → 第三次调用带 `cursor`；列表 3 条；`nextCursor` 消失后按钮消失。
- 空列表 → `stock-detail-empty` 文案。
- reject → `stock-detail-error` + `stock-detail-retry`；点重试只重取 news。
- 外链 `target=_blank`、`rel` 含 `noopener`；非 http(s) 不渲染 `<a>`。
- loading 时 `stock-detail-loading` 可见（promise 不立即 resolve）。

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest exec vitest run tests/client/stock-detail-panel.spec.tsx -t 资讯`
Expected: FAIL。

- [ ] **Step 3: 实现 news 状态与渲染**

- 每个 section 独立 state；news 首次进入时取；`loadMore` append；abort 旧请求在 symbol 变化时。
- 列表项用 `<a>` 或 `<div>`；`data-testid="stock-detail-news-item"`。
- 状态文案中英。

- [ ] **Step 4: 跑测试确认通过**

Run: 同 Step 2。Expected: PASS。

- [ ] **Step 5: 提交**

```bash
git add packages/dsh-invest/src/client/components/stock-detail-panel.tsx packages/dsh-invest/tests/client/stock-detail-panel.spec.tsx
git commit -m "feat(detail): render stock news with load-more"
```

---

## Task 7: 简况 tab（15 段、折叠、warning）

**Files:**
- Modify: `packages/dsh-invest/src/client/components/stock-detail-panel.tsx`
- Modify: `packages/dsh-invest/tests/client/stock-detail-panel.spec.tsx`

**Interfaces:**
- Consumes: `DetailApi.profile`, `ProfileDocument`, `ProfileSection`.
- Produces: `stock-detail-profile`、`stock-detail-section-<id>`、`stock-detail-section-toggle`、`stock-detail-expand-all`、`stock-detail-warning`。

- [ ] **Step 1: 写失败测试**

- 15 段 fixture → 15 个 section；前 3 个默认展开（内容可见），其余折叠。
- 点「全部展开」→ 15 段内容都可见；点某段头 → 收起。
- `facts` 两列、`table` 表头/行、`text` 文本都渲染。
- `warnings` 一条 → `stock-detail-warning` 可见；点重试 → 只重取 profile。
- ready 但 0 段 → `stock-detail-empty`。
- 15 段不要一次性全部读进 DOM？可以全渲染，折叠用 `hidden`；测试只看可见性。

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest exec vitest run tests/client/stock-detail-panel.spec.tsx -t 简况`
Expected: FAIL。

- [ ] **Step 3: 实现 profile 渲染**

- 每段 `<section data-testid="stock-detail-section-${id}">`，头部 `<button data-testid="stock-detail-section-toggle">`，内容 `hidden` 由本地 state 控制。
- 初始展开 id 集合：前 3 段。
- `expandAll` 切换所有段。
- warnings 用警示条 + 重试。
- 文案中英。

- [ ] **Step 4: 跑测试确认通过**

Run: 同 Step 2。Expected: PASS。

- [ ] **Step 5: 提交**

```bash
git add packages/dsh-invest/src/client/components/stock-detail-panel.tsx packages/dsh-invest/tests/client/stock-detail-panel.spec.tsx
git commit -m "feat(detail): render F10 profile with collapsible sections"
```

---

## Task 8: 盘口 tab（五档、统计、轮询、可见性）

**Files:**
- Modify: `packages/dsh-invest/src/client/components/stock-detail-panel.tsx`
- Modify: `packages/dsh-invest/tests/client/stock-detail-panel.spec.tsx`

**Interfaces:**
- Consumes: `DetailApi.depth`, `DepthSnapshot`, `DepthLevel`.
- Produces: `stock-detail-depth`、`stock-detail-ask-1..10`、`stock-detail-bid-1..10`、`stock-detail-last`、`stock-detail-change`、`stock-detail-depth-time`、`stock-detail-stale`。

- [ ] **Step 1: 写失败测试**

- fixture 5 asks/5 bids → ask5→ask1 顺序、中间 last、bid1→bid5；缺失档显示 `—`。
- 统计：最新/涨跌/今开/昨收/最高/最低/成交量/成交额/换手率；缺失字段显示 `—`，不显示 0。
- 轮询：假定时器推进 3s，第二次调用返回新价，界面更新；失败退避 3→6s。
- 面板 `hidden` 后推进 10s，请求数不再增长；重新可见立刻取一次。
- tab 切走停轮询；切回立刻取。
- `stale` → `stock-detail-stale` 可见；`timezone` 不同时 `stock-detail-depth-time` 文本不同。

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest exec vitest run tests/client/stock-detail-panel.spec.tsx -t 盘口`
Expected: FAIL。

- [ ] **Step 3: 实现 depth 渲染与轮询**

- 递归 `setTimeout`，避免重叠；失败退避 3/6/12/30s；成功复位。
- 只在 `tab==='depth' && visible && !document.hidden` 时跑。
- 可见性：`MutationObserver` 监听 `body.closest('.vela-panel')` 的 `hidden` + `document.visibilitychange`；组件测试用 `container` 外的 `.vela-panel` 模拟。
- 五档背景条按 `volume/maxVolume`；缺失 `—`。
- 颜色用 Task 9 的变量（先占位 `var(--dsh-detail-up)`）。

- [ ] **Step 4: 跑测试确认通过**

Run: 同 Step 2。Expected: PASS。

- [ ] **Step 5: 提交**

```bash
git add packages/dsh-invest/src/client/components/stock-detail-panel.tsx packages/dsh-invest/tests/client/stock-detail-panel.spec.tsx
git commit -m "feat(detail): render depth ladder and poll only while visible"
```

---

## Task 9: 涨跌色跟随 Vela

**Files:**
- Modify: `packages/dsh-invest/src/client/components/stock-detail-panel.tsx`
- Modify: `packages/dsh-invest/src/client/styles.ts`
- Modify: `packages/dsh-invest/tests/client/stock-detail-panel.spec.tsx`

**Interfaces:**
- Consumes: `resolveDetailColors`, `subscribeDetailColors`.
- Produces: 根上 `--dsh-detail-up` / `--dsh-detail-down`；`data-color` 属性。

- [ ] **Step 1: 写失败测试**

- fake chart renderer 返回 `#0ecb81/#f6465d` → 根 style 变量是这对值；depth 的 last 颜色使用 `var(--dsh-detail-up)`。
- `onConfigChanged` 回调触发后，变量换成新值。
- `renderer.get` 抛错 → 仍渲染，fallback 值。
- 主题 `theme:changed` 触发 → 重新读。

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest exec vitest run tests/client/stock-detail-panel.spec.tsx -t 颜色`
Expected: FAIL。

- [ ] **Step 3: 实现颜色注入**

- 组件 `useEffect` 在 `chart` 变化时 `resolveDetailColors`；`subscribeDetailColors` 返回退订；把值设为根 style 的 CSS 变量。
- CSS fallback `--dsh-detail-up: #0ecb81; --dsh-detail-down: #f6465d;`（Vela 默认绿涨红跌）。
- 不要写死 A 股红涨绿跌。

- [ ] **Step 4: 跑测试确认通过**

Run: 同 Step 2。Expected: PASS。

- [ ] **Step 5: 提交**

```bash
git add packages/dsh-invest/src/client/components/stock-detail-panel.tsx packages/dsh-invest/src/client/styles.ts packages/dsh-invest/tests/client/stock-detail-panel.spec.tsx
git commit -m "feat(detail): follow Vela up/down colors"
```

---

## Task 10: 腾讯盘口 provider

**Files:**
- Create: `integrations/dsh-invest-provider-tencent-finance/src/host/detail.ts`
- Modify: `integrations/dsh-invest-provider-tencent-finance/src/shared/register.ts`
- Modify: `integrations/dsh-invest-provider-tencent-finance/src/index.ts`
- Create: `integrations/dsh-invest-provider-tencent-finance/tests/detail.spec.ts`

**Interfaces:**
- Produces: `tencentDetailProvider(): DetailProvider` with `id:'tencent:depth'`, `label:{zh:'腾讯行情',en:'Tencent Finance'}`, `accepts` for SH/SZ A-shares, `depth`.
- Consumes: `DetailProvider`, `DetailPorts` from `dsh-invest`；`tencentSymbolOf` from `host/symbol.ts`。

- [ ] **Step 1: 写失败测试**

用固定 JSON 夹具：
- 首次 `fqkline` 响应（`data[symbol].qt[symbol]`）→ 名称、最新、昨收、五档、量单位（688 不乘 100，600519 乘 100）。
- 后续 `qt.gtimg.cn&fmt=json` 响应 → 价格更新；名称仍用缓存。
- 缺档（价格为 0）不放进数组。
- `stale`：amount=0 && last==prevClose → `stale:true`。
- 时间戳 `20261105161441` → 上海时区 epoch。
- `accepts`：`600519` true；`510300` false；`700.HK` false。
- 首次 fqkline 失败 → 回退 qt，名称缺失但 `ok:true`。
- 非 200 → `upstream-error`。

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest-provider-tencent-finance exec vitest run tests/detail.spec.ts`
Expected: FAIL。

- [ ] **Step 3: 实现 provider + 注册**

- 端点与字段按设计 §6.1。
- 名称缓存 `Map<string,string>` + `resetTencentDetailCache()`（测试导出）。
- `tencentSymbolOf` 之外再要求首位 `0/3/6`。
- `register.ts` 的 `Registrations` 加 `details?: readonly DetailProvider[]`，复用 `wire`；`apply` 加 `details: [tencentDetailProvider()]`。
- 不用 `fetch`，只用 `ports.fetchJson`。

- [ ] **Step 4: 跑测试确认通过**

Run: 同 Step 2 + `pnpm --filter dsh-invest-provider-tencent-finance run typecheck`。
Expected: PASS。

- [ ] **Step 5: 提交**

```bash
git add integrations/dsh-invest-provider-tencent-finance/src/host/detail.ts integrations/dsh-invest-provider-tencent-finance/src/shared/register.ts integrations/dsh-invest-provider-tencent-finance/src/index.ts integrations/dsh-invest-provider-tencent-finance/tests/detail.spec.ts
git commit -m "feat(tencent): provide A-share depth for the detail panel"
```

---

## Task 11: 东财资讯 provider

**Files:**
- Create: `integrations/dsh-invest-provider-eastmoney/src/host/detail.ts`
- Modify: `integrations/dsh-invest-provider-eastmoney/src/shared/register.ts`
- Modify: `integrations/dsh-invest-provider-eastmoney/src/index.ts`
- Create: `integrations/dsh-invest-provider-eastmoney/tests/detail.spec.ts`

**Interfaces:**
- Produces: `eastmoneyDetailProvider(): DetailProvider` with `id:'eastmoney:stock'`, `news` first（`profile` 在 Task 12 补）。
- Consumes: `DetailProvider`, `DetailPorts` from `dsh-invest`。

- [ ] **Step 1: 写失败测试**

- 新闻 JSON（`result.cmsArticleWebOld` 数组、`hitsTotal`）→ items 字段、summary 去 HTML、`publishedAt` 上海时间、`url` 只留 http(s)。
- `pageSize=2` + `hitsTotal=5` → `nextCursor='2'`；`pageIndex=2` 传对。
- 空数组 → `ok:true, items:[]`，不是 error。
- 上游 429 → `rate-limited,retryable:true`；500 → `upstream-error`。
- 不认的代码 → `not-covered`。
- 两次调用间隔 ≥1s（假时钟）。

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest-provider-eastmoney exec vitest run tests/detail.spec.ts`
Expected: FAIL。

- [ ] **Step 3: 实现 news + 注册**

- 端点 `search-api-web.eastmoney.com/search/jsonp?cb=&param=...`；`cb` 空串。
- `withEastmoneyThrottle` 串行队列（1000ms + 0–250ms 抖动）；导出 `resetEastmoneyDetailQueue()` 测试用。
- 代码归一：`sh/sz` 前缀剥掉，只认 `0/3/6` 开头 6 位。
- `shared/register.ts` 新增 `registerDetails(ctx, providers)`（与 `registerSources` 同样的动态 inject / 形状再证 / `ctx.effect` 纪律）；`apply` 同时调 `registerSources` 与 `registerDetails`。

- [ ] **Step 4: 跑测试确认通过**

Run: 同 Step 2 + `pnpm --filter dsh-invest-provider-eastmoney run typecheck`。
Expected: PASS。

- [ ] **Step 5: 提交**

```bash
git add integrations/dsh-invest-provider-eastmoney/src/host/detail.ts integrations/dsh-invest-provider-eastmoney/src/shared/register.ts integrations/dsh-invest-provider-eastmoney/src/index.ts integrations/dsh-invest-provider-eastmoney/tests/detail.spec.ts
git commit -m "feat(eastmoney): provide A-share news for the detail panel"
```

---

## Task 12: 东财 F10 provider（15 段）

**Files:**
- Modify: `integrations/dsh-invest-provider-eastmoney/src/host/detail.ts`
- Modify: `integrations/dsh-invest-provider-eastmoney/tests/detail.spec.ts`

**Interfaces:**
- Produces: `eastmoneyDetailProvider().profile`.

- [ ] **Step 1: 写失败测试**

- 5 个端点夹具 → 15 段（id/title/kind/内容数量符合设计 §5.3）。
- `CompanySurvey` 失败 → `ok:false, upstream-error`。
- `OperationsRequired` 失败 → `ok:true`，有 `warnings`，公司概况仍在。
- `ShareholderResearch` / `BusinessAnalysis` / `BonusFinancing` 各自失败 → 对应段缺席 + warning。
- 缺字段不格式化成 0（`null` → 跳过该 fact / 表格单元格 `—`）。
- 5 次请求串行，间隔 ≥1s。

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest-provider-eastmoney exec vitest run tests/detail.spec.ts -t F10`
Expected: FAIL。

- [ ] **Step 3: 实现 profile**

- 端点按设计 §6.2；`OperationsRequired` 只取 `zyzb/jgyc/yctj_chart/ybzy/zxgg/ssbk/hxtc/tszb`。
- `ShareholderResearch` 取 `gdrs[0]/sjkzr[0]/sdltgd/ltgf`。
- `BusinessAnalysis` 取 `zygcfx/jyps/zyfw`。
- `BonusFinancing` 取 `fhyx` 最近 6。
- 数字在 provider 里格式化；标题/标签按 `query.locale`。
- `warnings` 是当前 locale 的可读句子。

- [ ] **Step 4: 跑测试确认通过**

Run: 同 Step 2 + typecheck。Expected: PASS。

- [ ] **Step 5: 提交**

```bash
git add integrations/dsh-invest-provider-eastmoney/src/host/detail.ts integrations/dsh-invest-provider-eastmoney/tests/detail.spec.ts
git commit -m "feat(eastmoney): provide 15-section F10 profile"
```

---

## Task 13: 文档、CHANGELOG、verify

**Files:**
- Modify: `docs/architecture/06-plugin-contract.md`（新增 §6.6）
- Modify: `packages/dsh-invest/CHANGELOG.md`
- Modify: `integrations/dsh-invest-provider-tencent-finance/CHANGELOG.md`
- Modify: `integrations/dsh-invest-provider-eastmoney/CHANGELOG.md`
- Modify: 两个 provider 的 `README.md`

- [ ] **Step 1: 写 06 §6.6**

内容：`ctx.investDetails` 的注册方式、三个 section、`DetailResult`、回退/缓存/错误码、红线（用 `ports.fetchJson`、id 命名空间、`ctx.effect`）。附一个只供 `depth` 的最小示例。

- [ ] **Step 2: 更新 CHANGELOG/README**

- 核心 `Unreleased / Added` 写面板 + `investDetails` + 路由。
- 两个 provider 写「本包提供哪个 section、覆盖哪些代码、限流/缓存」。
- README 的包描述更新为「ETF + A 股资讯/F10」等。

- [ ] **Step 3: 验证文档链接**

Run: `grep -n "investDetails" docs/architecture/06-plugin-contract.md packages/dsh-invest/CHANGELOG.md`
Expected: 都能找到。

- [ ] **Step 4: 提交（docs 被 gitignore，必须 -f）**

```bash
git add -f docs/architecture/06-plugin-contract.md docs/superpowers/plans/2026-11-06-stock-detail-panel.md
git add packages/dsh-invest/CHANGELOG.md integrations/dsh-invest-provider-tencent-finance/CHANGELOG.md integrations/dsh-invest-provider-eastmoney/CHANGELOG.md integrations/dsh-invest-provider-tencent-finance/README.md integrations/dsh-invest-provider-eastmoney/README.md
git commit -m "docs(detail): document ctx.investDetails and provider coverage"
```

---

## Task 14: E2E helpers + US-1/2

**Files:**
- Create: `e2e/stock_detail/helpers.ts`
- Create: `e2e/stock_detail/01-open.spec.ts`
- Create: `e2e/stock_detail/02-news.spec.ts`
- Create: `e2e/stock_detail/README.md`
- Create: `e2e/stock_detail/screenshots/`（运行期生成）

**Interfaces:**
- Produces:
  - `openDetail(page): Promise<Locator>`：点 `button.vela-widget-panel-dsh-invest-stock-detail`，等 `stock-detail-panel`。
  - `seedTencentSymbol(page, ticker='600519')`：优先 `GET /charts` + `POST /charts/:slug` 写 symbol，reload；API 不可用/没有 chart 时回退到 `.vela-widget-symbol` 搜索（`e2e/charts/03` 的路径）。
  - `mockDetail(page, section, payload, options?)`：route 注入 200/404/502/延迟。
  - `shot(page, testInfo, name)`：写 `e2e/stock_detail/screenshots/<name>.png` + attach。

- [ ] **Step 1: 写 US-1/2 故事（先让它们失败）**

- US-1：openDetail，断言三个 tab、默认 news、点击切换、截图。
- US-2：注入两页新闻，点加载更多，断言 3 条、外链、截图。

- [ ] **Step 2: 跑 e2e 确认失败**

Run:
```bash
pnpm run build:all
DSH_E2E_PATH=e2e/stock_detail/01-open.spec.ts node scripts/e2e.mjs
```
Expected: FAIL（面板还没注册/选择器不存在）。

- [ ] **Step 3: 实现 helpers + 两条 story + README 骨架**

- 选择器只用 `data-testid`/role/`button.vela-widget-panel-*`。
- `mockDetail` 的响应信封形状按设计 §4.4。
- README 写故事表、截图、数据策略、已知缺口。

- [ ] **Step 4: 跑 e2e 确认通过**

Run:
```bash
DSH_E2E_PATH=e2e/stock_detail/01-open.spec.ts,e2e/stock_detail/02-news.spec.ts node scripts/e2e.mjs
```
Expected: PASS；`e2e/stock_detail/screenshots/s1-*.png`、`s2-*.png` 存在。

- [ ] **Step 5: 提交**

```bash
git add e2e/stock_detail/helpers.ts e2e/stock_detail/01-open.spec.ts e2e/stock_detail/02-news.spec.ts e2e/stock_detail/README.md e2e/stock_detail/screenshots
git commit -m "test(detail): e2e open panel and news with screenshots"
```

---

## Task 15: E2E US-3/4（简况、盘口）

**Files:**
- Create: `e2e/stock_detail/03-profile.spec.ts`
- Create: `e2e/stock_detail/04-depth.spec.ts`
- Modify: `e2e/stock_detail/README.md`

- [ ] **Step 1: 写失败故事**

- US-3：注入 15 段 + warning；断言段数、默认展开、全部展开、收起、warning 重试；截图。
- US-4：注入两次 depth；等轮询；断言五档顺序/最新价变化/请求数；关面板后等 4s 断言请求数不增；截图。

- [ ] **Step 2: 跑 e2e 确认失败/缺口**

Run: `DSH_E2E_PATH=e2e/stock_detail/03-profile.spec.ts,e2e/stock_detail/04-depth.spec.ts node scripts/e2e.mjs`
Expected: 先 FAIL；按失败补 `data-testid` 或行为。

- [ ] **Step 3: 修到通过 + 更新 README**

- 需要的话只改面板/样式（不改核心契约）。
- README 加 `s3-*`、`s4-*` 截图。

- [ ] **Step 4: 跑 e2e 确认通过**

Run: 同 Step 2。Expected: PASS。

- [ ] **Step 5: 提交**

```bash
git add e2e/stock_detail/03-profile.spec.ts e2e/stock_detail/04-depth.spec.ts e2e/stock_detail/README.md e2e/stock_detail/screenshots
git commit -m "test(detail): e2e profile and depth stories"
```

---

## Task 16: E2E US-5/6/7/9（状态、持久化、窄/中文、主题）

**Files:**
- Create: `e2e/stock_detail/05-states.spec.ts`
- Create: `e2e/stock_detail/06-persist-switch.spec.ts`
- Create: `e2e/stock_detail/07-narrow-i18n.spec.ts`
- Create: `e2e/stock_detail/09-theme.spec.ts`
- Modify: `e2e/stock_detail/README.md`

- [ ] **Step 1: 写四条故事**

- US-5：延迟响应看 loading；404 not-covered；502 error；点 retry 改 200 后内容出现；截图。
- US-6：点简况 → 读 chart.json 断言 activeTab；reload → 再开面板仍是简况；symbol search 切 000001 → 请求 ticker=000001，tab 仍简况；截图。
- US-7：viewport 560 → 面板 320 宽；无横向滚动；切中文 + reload → 中文 tab；截图。
- US-9：切 DSH 主题；断言面板可见、`--dsh-detail-up/down` 是合法色；截图。

- [ ] **Step 2: 跑 e2e 确认失败**

Run: `DSH_E2E_PATH=e2e/stock_detail/05-states.spec.ts,e2e/stock_detail/06-persist-switch.spec.ts,e2e/stock_detail/07-narrow-i18n.spec.ts,e2e/stock_detail/09-theme.spec.ts node scripts/e2e.mjs`
Expected: FAIL；按失败补 testid/行为。

- [ ] **Step 3: 修到通过 + 更新 README/截图**

- US-6 读 chart.json 用 `GET /charts` + `GET /charts/:slug`，等 debounce。
- US-7 语言切换后 reload 再开面板（面板文案是 mount 时解析）。
- US-9 只证明主题切换不崩 + 颜色变量有效；自定义 candle 色仍由组件测试覆盖。

- [ ] **Step 4: 跑 e2e 确认通过**

Run: 同 Step 2。Expected: PASS。

- [ ] **Step 5: 提交**

```bash
git add e2e/stock_detail/05-states.spec.ts e2e/stock_detail/06-persist-switch.spec.ts e2e/stock_detail/07-narrow-i18n.spec.ts e2e/stock_detail/09-theme.spec.ts e2e/stock_detail/README.md e2e/stock_detail/screenshots
git commit -m "test(detail): e2e states, persistence, narrow, i18n and theme"
```

---

## Task 17: E2E US-8 真实 provider 烟测 + 全量收尾

**Files:**
- Create: `e2e/stock_detail/08-real-provider.spec.ts`
- Modify: `e2e/stock_detail/README.md`

- [ ] **Step 1: 写 opt-in 真实故事**

`test.skip(process.env.DSH_E2E_REAL_DETAIL !== '1', '需要公网 + 东财/腾讯')`；真 symbol 600519；等三个 tab ready；断言来源是腾讯/东财；截图。网络失败 skip 并写原因，不假装通过。

- [ ] **Step 2: 跑全量 e2e**

Run:
```bash
pnpm run build:all
DSH_E2E_PATH=e2e/stock_detail node scripts/e2e.mjs
```
Expected: 全部 PASS（08 在未设 `DSH_E2E_REAL_DETAIL=1` 时 skip）。

- [ ] **Step 3: 跑真实烟测**

Run:
```bash
DSH_E2E_REAL_DETAIL=1 DSH_E2E_PATH=e2e/stock_detail/08-real-provider.spec.ts node scripts/e2e.mjs
```
Expected: PASS 或明确 skip（网络/风控）；失败截图保留。

- [ ] **Step 4: 跑核心 check:all + 两个 provider check:all**

Run:
```bash
pnpm --filter dsh-invest run check:all
pnpm --filter dsh-invest-provider-tencent-finance run check:all
pnpm --filter dsh-invest-provider-eastmoney run check:all
```
Expected: 全绿。

- [ ] **Step 5: 提交**

```bash
git add e2e/stock_detail/08-real-provider.spec.ts e2e/stock_detail/README.md e2e/stock_detail/screenshots
git commit -m "test(detail): real-provider e2e smoke and screenshots"
```

---

## Coverage Plan

非 A 股的 provider 扩展不在本计划里逐条实现；它们按
[provider 交接单](../specs/2026-11-06-stock-detail-provider-handoff.md) 拆到
`docs/superpowers/plans/2026-11-06-stock-detail-provider-coverage.md`，每个市场一个
子 agent 任务。主计划合入后，面板对未覆盖市场显示 `not-covered` 是预期行为。
