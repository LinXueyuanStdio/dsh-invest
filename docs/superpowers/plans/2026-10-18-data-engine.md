# M4 数据引擎与只读契约 Implementation Plan

> **2026-10-18 更正（必读）**：本计划的 Workspace 部分已由当前实现取代：
> 工作区根是**当前 agent session 的 workspace**（工具用
> `exec.agent.session.header.cwd`，客户端用 `useSession()`，HTTP 用
> `x-dsh-invest-session`），**不是** `workspaceRegistry.list()[0]`。执行本计划
> Task 1 时按 `packages/dsh-invest/src/host/workspace.ts` 的解析顺序实现。
> 第二版的账户/工作区模型见 [`docs/mvp2/index.html`](../../mvp2/index.html) §04.4 / §07.4。
> 其余 Task 2–8 仍可作为 P1 数据面的任务级参考。


> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 把 MVP 的三源 REST 轮询升级成 `investSources` 数据引擎：每源一个 in-process actor、连接状态可观测、行情用 JSONL 落盘、只读 `/v1` 契约可被 curl/CLI 使用；不碰凭据、不下单。

**Architecture:** 三个内置 venue 仍是同一份 `VENUES` 表，但外面包一层 `InvestSource`（能力清单 + 状态机 + 调用面）；`BarStore` 以 `catalog.json` + JSONL 分片落盘，`/v1/sources`、`/v1/market/bars` 从 source/bar store 读取。工作区根不再用 `process.cwd()`，而是从 `ctx.workspaceRegistry`（项目目录）或工具调用的 `exec.agent.session.header.cwd` 解析。

**Tech Stack:** TypeScript / Node 22.19+、esbuild、ws、vitest、JSONL（零新增运行时依赖）。

**Spec:** `docs/mvp/index.html` §17–§24.2、§25；`docs/mvp/acceptance.md`；`docs/architecture/07-trust-and-roadmap.md` §1/§3；`docs/architecture/11-layering.md`。

## Global Constraints

- 落盘格式：**JSONL 分片**，第一版不引入 Parquet / DuckDB / 新运行时依赖。
- 连接 actor：**同进程**，每个 source 一个 actor；先不做进程隔离。
- 工作区根：优先 `ctx.workspaceRegistry.list()[0].path`；工具调用优先 `exec.agent.session.header.cwd`；**只有两者都不可用时**才回退 `process.cwd()`，并 `console.warn`。
- 本阶段**只读**：`/v1` 不提供下单、撤单、凭据、账户写；`scope` 只有 `read`。
- 路由前缀 `ROUTE_PREFIX = '/dsh-invest'`，`/v1/*` 挂在该前缀下；不自己起 HTTP server。
- 核心不 value-import `@deepseek-ai/*`；只写结构类型。
- 测试 import `src/**`，不 import `lib/**`；语句/行 100% 棘轮保持。
- 每个任务 TDD：先写失败测试 → 跑失败 → 实现 → 跑通过 → commit。
- 不动 `chart.json` 的 schemaVersion / CAS 语义；行情数据进独立的 `data/`。

## Review Focus

1. **没有 workspaceRegistry 的部署**：回退到 `process.cwd()` 是唯一允许的降级，但必须大声告警；一个写错目录的静默回退比不落盘更坏。
2. **actor dispose 后的定时器**：重连/心跳定时器必须在 `stop()` 后清零；否则热重载或页面关闭后仍会拉起连接。
3. **JSONL 半行 / 进程崩溃**：读取必须容忍坏尾行，catalog 必须原子替换；半行不能被当成一条合法 bar。
4. **source 调用超时/中止**：`call()` 必须观察 `AbortSignal`，超时返回 `timeout`，不能让 `/v1` 永远挂起。
5. **`/v1` 鉴权**：token 缺失时只允许 loopback；任何情况下都不能因为“只读”就默认开放给外网。

---

### Task 1: Workspace-scoped paths

**Files:**
- Create: `packages/dsh-invest/src/host/workspace.ts`
- Modify: `packages/dsh-invest/src/index.ts`（`documentFile` / `documents` / `backtest` / `registerInvestActionTool` 调用点）
- Modify: `packages/dsh-invest/src/shared/actions.ts`（导出 `ActionRunContext` 类型）
- Modify: `packages/dsh-invest/src/host/actions/registry.ts`、`broker.ts`、`tool.ts`（把工具执行上下文透传给 host 动作）
- Test: `packages/dsh-invest/tests/host/workspace.spec.ts`
- Test: `packages/dsh-invest/tests/host/actions/context.spec.ts`

**Interfaces:**
- Consumes: `ctx.workspaceRegistry.list(): Array<{ path: string }>`、`ctx.sessions.get(id): { header: { cwd?: string } } | undefined`、`ToolRunContext.agent?.session.header.cwd`（来自 `references/deepseek-harness/packages/core/tools/src/index.ts:327-353`）。
- Produces:
  - `WorkspaceResolver.resolve(hints?: { sessionId?: string; toolCwd?: string }): string`
  - `ActionRunContext { readonly cwd?: string }`（`src/shared/actions.ts`）
  - `InvestAction.run(args: unknown, context: ActionRunContext): Promise<unknown>`
  - `broker.dispatch(name: string, args: unknown, context?: ActionRunContext): Promise<ActionResult>`

- [ ] **Step 1: Write the failing resolver tests**

```ts
// tests/host/workspace.spec.ts
import { describe, expect, it, vi } from 'vitest';
import { createWorkspaceResolver } from '../../src/host/workspace.ts';

function make(overrides: Partial<Parameters<typeof createWorkspaceResolver>[0]> = {}) {
  const warn = vi.fn();
  return {
    warn,
    resolver: createWorkspaceResolver({
      fallback: '/fallback',
      warn,
      workspaces: () => ({ list: () => [{ path: '/project' }] }),
      sessions: () => ({ get: (id) => (id === 's1' ? { header: { cwd: '/session' } } : undefined) }),
      ...overrides,
    }),
  };
}

describe('createWorkspaceResolver', () => {
  it('工具 cwd 优先于会话与 registry', () => {
    const { resolver } = make();
    expect(resolver.resolve({ toolCwd: '/tool', sessionId: 's1' })).toBe('/tool');
  });
  it('会话 cwd 优先于 registry', () => {
    const { resolver } = make();
    expect(resolver.resolve({ sessionId: 's1' })).toBe('/session');
  });
  it('没有 hints 时用第一个注册的项目目录', () => {
    const { resolver } = make();
    expect(resolver.resolve()).toBe('/project');
  });
  it('相对 cwd 被忽略并告警', () => {
    const { resolver, warn } = make();
    expect(resolver.resolve({ toolCwd: 'relative' })).toBe('/project');
    expect(warn).toHaveBeenCalled();
  });
  it('没有 registry 时回退 fallback 并告警', () => {
    const { resolver, warn } = make({ workspaces: () => undefined, sessions: () => undefined });
    expect(resolver.resolve()).toBe('/fallback');
    expect(warn).toHaveBeenCalled();
  });
  it('fallback 不是绝对路径时抛错', () => {
    expect(() => createWorkspaceResolver({ fallback: 'relative' }).resolve()).toThrow();
  });
});
```

- [ ] **Step 2: Run the tests to confirm they fail**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/workspace.spec.ts`
Expected: FAIL — `createWorkspaceResolver` 不存在。

- [ ] **Step 3: Implement `createWorkspaceResolver`**

`src/host/workspace.ts` 的签名：

```ts
export interface WorkspaceSession { readonly header: { readonly cwd?: string } }
export interface WorkspaceRegistryLike { list(): readonly { readonly path: string }[] }
export interface WorkspaceDeps {
  readonly fallback: string;
  readonly warn?: (message: string) => void;
  readonly workspaces?: () => WorkspaceRegistryLike | undefined;
  readonly sessions?: () => { get(id: string): WorkspaceSession | undefined } | undefined;
}
export interface WorkspaceHints { readonly sessionId?: string; readonly toolCwd?: string }
export interface WorkspaceResolver { resolve(hints?: WorkspaceHints): string }
```

规则（按顺序）：绝对 `toolCwd` → 绝对 `session.header.cwd` → 第一个 registry `.path` → `fallback`；相对路径 `warn` 后跳过；`fallback` 非绝对时 `throw new TypeError(...)`。路径用 `node:path` 的 `isAbsolute` / `resolve`，`resolve` 只做字符串规范化，不创建目录。

- [ ] **Step 4: Run the resolver tests to verify they pass**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/workspace.spec.ts`
Expected: PASS。

- [ ] **Step 5: Add the action context test**

```ts
// tests/host/actions/context.spec.ts
it('host 动作拿到调用方的 cwd', async () => {
  const seen: Array<string | undefined> = [];
  const registry = createActionRegistry();
  registry.register({
    name: 'probe.run', side: 'host', title: 'probe', args: { type: 'object' }, idempotency: 'pure',
    async run(_args, context) { seen.push(context?.cwd); return {}; },
  });
  const broker = createBroker({ hostActions: registry, clientActions: () => [] });
  await broker.dispatch('probe.run', {}, { cwd: '/project' });
  expect(seen).toEqual(['/project']);
});
```

- [ ] **Step 6: Run it to confirm it fails**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/actions/context.spec.ts`
Expected: FAIL — `run` 没有第二个参数。

- [ ] **Step 7: Thread `ActionRunContext` through registry → broker → tool**

- `InvestAction.run` 增加可选第二参 `context: ActionRunContext`（已有动作忽略它即可）。
- `runHost(action, args, context)` 透传；`broker.dispatch(name, args, context)` 透传；`invoke(broker, raw, context)` 透传。
- `registerInvestActionTool` 的 `execute(args, exec?: ToolExecLike)` 取 `exec?.agent?.session?.header?.cwd` 作为 `cwd`，构造 `{ cwd }`。
- `ToolExecLike` 是结构类型：`{ readonly agent?: { readonly session: { readonly header: { readonly cwd?: string } } } }`。

- [ ] **Step 8: Wire the resolver into `apply`**

- 在 `apply` 里建 `let workspaceRegistry`、`let sessions`，用 `ctx.inject?.(['workspaceRegistry'], ...)` / `ctx.inject?.(['sessions'], ...)` 惰性抓取；两个都是可选服务。
- `const resolver = createWorkspaceResolver({ fallback: process.cwd(), warn: console.warn, workspaces: () => workspaceRegistry, sessions: () => sessions })`。
- `documentsByRoot = new Map<string, DocumentStore>()`；`documents(root)` 按 root 缓存。
- `/chart` handler 的 `documents` 改为 `() => documents(resolver.resolve())`。
- `backtest.run` 的 `run(args, context)` 用 `context.cwd ?? resolver.resolve()` 构造 `createBacktest({ root, ... })`（每次调用创建即可，不做全局缓存）。
- `registerInvestActionTool(..., { screenshotDir: (cwd) => join(cwd, '.dsh/invest', 'screenshots') })`。

- [ ] **Step 9: Run focused + full tests**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/workspace.spec.ts tests/host/actions`
Run: `pnpm --filter dsh-invest run typecheck`
Expected: PASS。

- [ ] **Step 10: Commit**

```bash
git add packages/dsh-invest/src/host/workspace.ts \
  packages/dsh-invest/src/index.ts \
  packages/dsh-invest/src/host/actions \
  packages/dsh-invest/tests/host/workspace.spec.ts \
  packages/dsh-invest/tests/host/actions/context.spec.ts
git commit -m "feat(workspace): resolve the project root from ctx"
```

---

### Task 2: Source contract + registry

**Files:**
- Create: `packages/dsh-invest/src/host/sources/types.ts`
- Create: `packages/dsh-invest/src/host/sources/registry.ts`
- Test: `packages/dsh-invest/tests/host/sources/registry.spec.ts`

**Interfaces:**
- Consumes: `InvestSource`、`SourceStatus`、`SourceMethod` 由本任务定义。
- Produces:
  - `createSourceRegistry(): SourceRegistry`
  - `provideSources(ctx, registry): void`（带 `ctx.provide` 特征探测；缺 `provide` 时只告警）
  - `SourceRegistry.register(source: InvestSource): () => void`
  - `SourceRegistry.list(): readonly SourceStatus[]`
  - `SourceRegistry.get(id: string): InvestSource | undefined`
  - `SourceStatus { id, state, plugin, generation, methods, lastMessageAt?, queueDepth? }`

- [ ] **Step 1: Write the failing registry tests**

```ts
// tests/host/sources/registry.spec.ts
it('注册后可 list/get，disposer 只摘自己注册的那一条', () => {
  const registry = createSourceRegistry();
  const a = fakeSource('binance');
  const dispose = registry.register(a);
  expect(registry.get('binance')).toBe(a);
  expect(registry.list()).toEqual([a.status()]);
  dispose();
  expect(registry.get('binance')).toBeUndefined();
  expect(registry.list()).toEqual([]);
});

it('同 id 重复注册抛错，不覆盖旧源', () => {
  const registry = createSourceRegistry();
  registry.register(fakeSource('binance'));
  expect(() => registry.register(fakeSource('binance'))).toThrow(/already registered/);
});

it('list 返回快照，不把内部数组交出去', () => {
  const registry = createSourceRegistry();
  registry.register(fakeSource('binance'));
  const listed = registry.list();
  (listed as SourceStatus[]).length = 0;
  expect(registry.list()).toHaveLength(1);
});
```

- [ ] **Step 2: Run to confirm failure**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/sources/registry.spec.ts`
Expected: FAIL — module not found。

- [ ] **Step 3: Implement types and registry**

`types.ts` 定义：

```ts
export type SourceState = 'idle' | 'dialing' | 'handshaking' | 'ready' | 'degraded' | 'reconnecting';
export interface SourceMethod {
  readonly name: string;
  readonly transport: 'ws' | 'rest';
  readonly scope: 'read';
  readonly idempotent: boolean;
  readonly rateLimit?: string;
}
export interface SourceStatus {
  readonly id: string;
  readonly state: SourceState;
  readonly plugin: string;
  readonly generation: number;
  readonly methods: readonly SourceMethod[];
  readonly lastMessageAt?: number;
  readonly queueDepth?: number;
}
export interface SourceCall { readonly method: string; readonly params: unknown; readonly signal?: AbortSignal }
export interface InvestSource {
  readonly id: string;
  readonly venue: string;
  readonly methods: readonly SourceMethod[];
  start(): void;
  stop(): void;
  call(call: SourceCall): Promise<unknown>;
  status(): SourceStatus;
}
export interface SourceRegistry {
  register(source: InvestSource): () => void;
  list(): readonly SourceStatus[];
  get(id: string): InvestSource | undefined;
}
```

`registry.ts` 用一个 `Map<string, { source, dispose }>`；`register` 同 id 抛 `Error('source ... already registered')`；`dispose` 只在 `map.get(id) === entry` 时删除；`list` 每次 `map(source.status())`，返回新数组。

- [ ] **Step 4: Run the tests**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/sources/registry.spec.ts`
Expected: PASS。

另外在 `apply` 里 `provideSources(ctx, sourceRegistry)`；`ctx.provide` 缺失时 `console.warn('[dsh-invest] ctx.provide 不可用,investSources 未提供')`，不抛错。

- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest/src/host/sources packages/dsh-invest/tests/host/sources/registry.spec.ts
git commit -m "feat(sources): registry for read-only data sources"
```

---

### Task 3: Source actor state machine

**Files:**
- Create: `packages/dsh-invest/src/host/sources/actor.ts`
- Test: `packages/dsh-invest/tests/host/sources/actor.spec.ts`

**Interfaces:**
- Consumes: `InvestSource`、`SourceStatus`、`SourceCall`（Task 2）。
- Produces:
  - `createSourceActor(options: SourceActorOptions): InvestSource`
  - `SourceActorOptions { id, venue, plugin, generation, methods, connect, disconnect, call, subscribe?, heartbeatMs?, backoff?, now?, timers? }`
  - `SourceActorError`（`code: 'timeout' | 'unavailable' | 'gap'`）

- [ ] **Step 1: Write the failing state-machine tests**

```ts
// tests/host/sources/actor.spec.ts
it('start 走 idle → dialing → handshaking → ready', async () => {
  const actor = makeActor();
  expect(actor.status().state).toBe('idle');
  actor.start();
  expect(actor.status().state).toBe('dialing');
  await timers.flush();
  expect(actor.status().state).toBe('ready');
});

it('心跳超时进入 degraded，再超时进入 reconnecting，退避后重连', async () => {
  const actor = makeActor({ heartbeatMs: 1000 });
  actor.start();
  await timers.advance(1001);
  expect(actor.status().state).toBe('degraded');
  await timers.advance(1001);
  expect(actor.status().state).toBe('reconnecting');
  await timers.advance(500);
  expect(connect).toHaveBeenCalledTimes(2);
});

it('stop 之后所有定时器都不再触发', async () => {
  const actor = makeActor();
  actor.start();
  actor.stop();
  await timers.advance(60_000);
  expect(connect).toHaveBeenCalledTimes(0);
  expect(actor.status().state).toBe('idle');
});

it('call 在中止时 reject timeout，不悬挂', async () => {
  const actor = makeActor({ call: () => new Promise(() => {}) });
  actor.start();
  await timers.flush();
  const controller = new AbortController();
  const pending = actor.call({ method: 'market.bars', params: {}, signal: controller.signal });
  controller.abort();
  await expect(pending).rejects.toMatchObject({ code: 'timeout' });
});
```

- [ ] **Step 2: Run to confirm failure**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/sources/actor.spec.ts`
Expected: FAIL — module not found。

- [ ] **Step 3: Implement the actor**

- 状态机：`idle → dialing → handshaking → ready`；`ready` 心跳超时 → `degraded`；再次超时 → `reconnecting`；`connect` 成功回 `ready`；`stop` 回 `idle` 并 `clearTimeout` 所有定时器。
- 退避：`min(500 * 2 ** attempt, 30_000)` + 20% 抖动；成功连接重置 attempt。
- `subscribe` 表：`Map<topic, Set<listener>>`；每次重连成功后重放。
- `call`：未 ready → `SourceActorError('unavailable')`；`signal` 中止 → `timeout`；method 不在 `methods` → `unavailable`；调用本身抛错原样传。
- `timers` 注入面：`{ setTimeout(fn, ms): unknown; clearTimeout(handle): void }`，缺省用全局；测试用假定时器。
- `now` 注入面用于 `lastMessageAt`。

- [ ] **Step 4: Run the actor tests**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/sources/actor.spec.ts`
Expected: PASS。

- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest/src/host/sources/actor.ts packages/dsh-invest/tests/host/sources/actor.spec.ts
git commit -m "feat(sources): in-process connection actor"
```

---

### Task 4: Built-in venue sources

**Files:**
- Create: `packages/dsh-invest/src/host/sources/venues.ts`
- Modify: `packages/dsh-invest/src/host/feed/venues.ts`（只导出 `VENUES` 已有的类型/常量，不改行为）
- Test: `packages/dsh-invest/tests/host/sources/venues.spec.ts`

**Interfaces:**
- Consumes: `createHostFeed` / `HostFeed`（`src/host/feed/index.ts`）、`VENUES`（`src/host/feed/venues.ts`）。
- Produces:
  - `createBuiltinSources(options: { feed: HostFeed; warn?: (message: string) => void }): InvestSource[]`
  - 三个 source id：`binance`、`coinbase`、`hyperliquid`；每个 `methods` 只有 `{ name: 'market.bars', transport: 'rest', scope: 'read', idempotent: true }`。

- [ ] **Step 1: Write the failing built-in tests**

```ts
// tests/host/sources/venues.spec.ts
it('三个 venue 各一个 source，能力清单是 read/rest', () => {
  const sources = createBuiltinSources({ feed: fakeFeed() });
  expect(sources.map((s) => s.id)).toEqual(['binance', 'coinbase', 'hyperliquid']);
  for (const source of sources) {
    expect(source.methods).toEqual([
      { name: 'market.bars', transport: 'rest', scope: 'read', idempotent: true },
    ]);
    expect(source.status()).toMatchObject({ state: 'idle', plugin: 'dsh-invest', generation: 1 });
  }
});

it('market.bars 原样转给 HostFeed', async () => {
  const feed = fakeFeed();
  const source = createBuiltinSources({ feed })[0]!;
  source.start();
  await source.call({ method: 'market.bars', params: { ticker: 'BTCUSDT', timeframe: '60', limit: 2 } });
  expect(feed.bars).toHaveBeenCalledWith({ venue: 'binance', ticker: 'BTCUSDT', timeframe: '60', limit: 2 });
});
```

- [ ] **Step 2: Run to confirm failure**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/sources/venues.spec.ts`
Expected: FAIL。

- [ ] **Step 3: Implement built-ins**

每个 source 用 Task 3 的 `createSourceActor`：`connect` 只做 `Promise.resolve()`（REST 无长连接），`call` 把 `market.bars` 转成 `feed.bars({ venue, ...params })`，`disconnect` no-op。`status()` 由 actor 维护。

- [ ] **Step 4: Run the tests**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/sources/venues.spec.ts`
Expected: PASS。

- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest/src/host/sources/venues.ts packages/dsh-invest/tests/host/sources/venues.spec.ts
git commit -m "feat(sources): built-in rest venues"
```

---

### Task 5: JSONL bar store

**Files:**
- Create: `packages/dsh-invest/src/host/store/types.ts`
- Create: `packages/dsh-invest/src/host/store/writer.ts`
- Create: `packages/dsh-invest/src/host/store/reader.ts`
- Create: `packages/dsh-invest/src/host/store/index.ts`
- Test: `packages/dsh-invest/tests/host/store/store.spec.ts`

**Interfaces:**
- Consumes: `FeedBar`（`src/host/feed/index.ts`）。
- Produces:
  - `createBarStore({ root, now?, batchSize?, flushMs? }): BarStore`
  - `BarStore.append(query: { venue; ticker; timeframe; asOf }, bars: readonly FeedBar[]): void`
  - `BarStore.flush(): Promise<void>`
  - `BarStore.read(query: { venue; ticker; timeframe; from?; to?; limit? }): Promise<{ bars: FeedBar[]; asOf?: number }>`
  - `BarStore.catalog(): Promise<BarCatalog>`
  - `BarStore.close(): Promise<void>`
- 文件布局：`<root>/data/catalog.json`、`<root>/data/LATEST`、`<root>/data/bars/<venue>/<ticker>-<timeframe>.jsonl`。

- [ ] **Step 1: Write the failing store tests**

```ts
// tests/host/store/store.spec.ts
it('append 批量写 JSONL，read 按窗口/limit 返回', async () => {
  const { root, store } = await tempStore({ batchSize: 2, flushMs: 60_000 });
  store.append({ venue: 'binance', ticker: 'BTCUSDT', timeframe: '60', asOf: 1000 }, [
    bar(1, 10), bar(2, 11), bar(3, 12),
  ]);
  await store.flush();
  const got = await store.read({ venue: 'binance', ticker: 'BTCUSDT', timeframe: '60', from: 2, limit: 2 });
  expect(got.bars.map((b) => b.time)).toEqual([2, 3]);
  expect(got.asOf).toBe(1000);
});

it('catalog 是原子替换，重启后能读回', async () => {
  const { root, store } = await tempStore();
  store.append(meta, [bar(1, 10)]);
  await store.flush();
  const again = createBarStore({ root });
  expect(await again.read({ venue: 'binance', ticker: 'BTCUSDT', timeframe: '60' })).toMatchObject({
    bars: [{ time: 1 }],
  });
});

it('坏尾行被跳过，不把半行当 bar', async () => {
  // 手写一个合法行 + 一个被截断的行
  await writeFile(join(root, 'data/bars/binance/BTCUSDT-60.jsonl'), `${JSON.stringify(record(1))}\n{"seq":2`);
  expect((await store.read(query)).bars.map((b) => b.time)).toEqual([1]);
});
```

- [ ] **Step 2: Run to confirm failure**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/store/store.spec.ts`
Expected: FAIL — module not found。

- [ ] **Step 3: Implement the store**

- `append` 只入内存队列；`flush` 串行写：按 `(venue,ticker,timeframe)` 分组，`open(file, 'a')` → 写 JSONL → `fsync`；每 `batchSize` 条或 `flushMs` 触发。
- `catalog.json` 记录 `{ schemaVersion: 1, seq, series: { [venue/ticker/timeframe]: { file, rows, from, to, asOf } } }`；写临时文件 → fsync → rename，`LATEST` 同理。
- `read` 从 catalog 取文件，逐行 `JSON.parse`，坏行跳过并计数；`from/to` 闭区间，`limit` 取末尾 N 条；返回最新 `asOf`。
- `seq` 全局单调：每条记录 `{ seq, time, open, high, low, close, volume, asOf }`；`append` 按顺序分配。
- `close` 先 `flush` 再清定时器。

- [ ] **Step 4: Run the store tests**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/store/store.spec.ts`
Expected: PASS。

- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest/src/host/store packages/dsh-invest/tests/host/store/store.spec.ts
git commit -m "feat(store): atomic JSONL bar store"
```

---

### Task 6: Read-only `/v1` HTTP contract

**Files:**
- Create: `packages/dsh-invest/src/host/api/v1.ts`
- Create: `packages/dsh-invest/src/host/api/openapi.ts`
- Modify: `packages/dsh-invest/src/index.ts`（把 `/v1` 接到现有 prefix handler）
- Test: `packages/dsh-invest/tests/host/api/v1.spec.ts`

**Interfaces:**
- Consumes: `SourceRegistry`（Task 2）、`BarStore`（Task 5）、`isLoopback`（`src/index.ts` 已有）、`firstHeader`（已有）。
- Produces:
  - `handleV1(req, res, deps): Promise<boolean>` — 接收**去掉 `/dsh-invest` 前缀后的** `route`（`/v1/...`），其余返回 `false`；`createInvestHandler` 传入 `route` 而不是完整 URL。
  - `V1Deps { sources: SourceRegistry; bars: BarStore; token?: string }`
  - `GET /dsh-invest/v1/sources`、`GET /dsh-invest/v1/sources/:id/state`、`POST /dsh-invest/v1/sources/:id/call`、`GET /dsh-invest/v1/market/bars`、`GET /dsh-invest/v1/openapi.json`。

- [ ] **Step 1: Write the failing route tests**

```ts
// tests/host/api/v1.spec.ts
it('sources 返回能力清单', async () => {
  const { handler, req, res } = harness();
  expect(await handler(req('GET', '/dsh-invest/v1/sources'), res)).toBe(true);
  expect(res.statusCode).toBe(200);
  expect(JSON.parse(res.body).sources[0]).toMatchObject({ id: 'binance', state: 'ready' });
});

it('market/bars 从 BarStore 读窗口', async () => {
  const { handler, req, res } = harness();
  await handler(req('GET', '/dsh-invest/v1/market/bars?venue=binance&ticker=BTCUSDT&timeframe=60&limit=2'), res);
  expect(JSON.parse(res.body)).toMatchObject({ bars: [{ time: 1 }, { time: 2 }] });
});

it('call 透传到 source.call', async () => {
  const { handler, req, res, source } = harness();
  await handler(req('POST', '/dsh-invest/v1/sources/binance/call', { method: 'market.bars', params: { ticker: 'BTCUSDT' } }), res);
  expect(source.call).toHaveBeenCalledWith(expect.objectContaining({ method: 'market.bars' }));
});

it('非 loopback 且没有 token 时 403', async () => { /* req.socket.remoteAddress = '10.0.0.2' */ });
it('token 不匹配时 401', async () => { /* Authorization: Bearer wrong */ });
it('未知 source 404，非法方法 405', async () => { /* ... */ });
```

- [ ] **Step 2: Run to confirm failure**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/api/v1.spec.ts`
Expected: FAIL — module not found。

- [ ] **Step 3: Implement `handleV1` + OpenAPI**

- 鉴权：`req.socket.remoteAddress` 非 loopback 时要求 `Authorization: Bearer <token>`；`token` 来自 `process.env.DSH_INVEST_TOKEN`，未设置时**只**允许 loopback。
- 所有响应 `content-type: application/json; charset=utf-8` + `cache-control: no-store`；错误 `{ error: { code, message } }`。
- `POST /sources/:id/call` body `{ method, params }`；`source.call({ method, params, signal: AbortSignal.timeout(10_000) })`。
- `GET /market/bars` 校验 `venue/ticker/timeframe`，`limit` 1..5000；先 `bars.read`，空时返回 `{ bars: [], asOf: undefined }`。
- `openapi.ts` 返回一份静态 `{ openapi: '3.1.0', paths: {...} }`，只列本任务路由。

- [ ] **Step 4: Run the API tests**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/api/v1.spec.ts`
Expected: PASS。

- [ ] **Step 5: Wire into `createInvestHandler`**

在现有 `/dsh-invest` prefix handler 里，`/v1` 先 `await handleV1(...)`；返回 `false` 才继续走原 `/chart`/`/data`。`deps` 增加 `sources`、`bars`、`token`。

- [ ] **Step 6: Run handler tests**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/handler.spec.ts tests/host/document/routes.spec.ts tests/host/api/v1.spec.ts`
Expected: PASS。

- [ ] **Step 7: Commit**

```bash
git add packages/dsh-invest/src/host/api packages/dsh-invest/src/index.ts packages/dsh-invest/tests/host/api
git commit -m "feat(api): read-only /v1 sources and bars"
```

---

### Task 7: Persisted host provider + source integration

**Files:**
- Modify: `packages/dsh-invest/src/index.ts`（`hostFeed` → `sources` + `barStore`；`/data` handler）
- Modify: `packages/dsh-invest/src/host/feed/route.ts`（读 store，miss 时调 source 并 append）
- Modify: `packages/dsh-invest/src/host/feed/index.ts`（新增 `asOf` 写入；不改查询语义）
- Test: `packages/dsh-invest/tests/host/feed/route.spec.ts`
- Test: `packages/dsh-invest/tests/host/sources/integration.spec.ts`

**Interfaces:**
- Consumes: `createBuiltinSources`（Task 4）、`createBarStore`（Task 5）、`handleV1`（Task 6）。
- Produces:
  - `/dsh-invest/data/:venue/bars` 先 `barStore.read`，miss 时 `source.call('market.bars')` 并 `barStore.append`。
  - `createInvestHandler` 的 `extras` 增加 `sources`、`bars`；`feed` 仍保留（兼容旧调用）；`bars` 是 `barStoreFor(root)` 的映射，和 Task 1 的 documents 一样按 root 缓存；`token` 从 `process.env.DSH_INVEST_TOKEN` 读。

- [ ] **Step 1: Write the failing integration tests**

```ts
// tests/host/feed/route.spec.ts
it('第二次请求同一窗口命中落盘，不再打 source', async () => {
  const source = fakeSource();
  const bars = createBarStore({ root: tempRoot });
  await get('/dsh-invest/data/binance/bars?ticker=BTCUSDT&timeframe=60&limit=2');
  await get('/dsh-invest/data/binance/bars?ticker=BTCUSDT&timeframe=60&limit=2');
  expect(source.call).toHaveBeenCalledTimes(1);
  expect(await bars.read(query)).toMatchObject({ bars: [{ time: 1 }, { time: 2 }] });
});

it('source 失败时返回 502，不落盘', async () => { /* ... */ });
```

- [ ] **Step 2: Run to confirm failure**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/feed/route.spec.ts`
Expected: FAIL。

- [ ] **Step 3: Implement the read-through**

`/data` handler：
1. 解析 query（复用现有 `handleBarsRoute` 的校验）。
2. `bars.read(...)`；命中且 `bars.length > 0` → 返回 `{bars, asOf}`。
3. miss → `source.call('market.bars', {ticker,timeframe,limit,from,to})`；得到 `{bars, asOf}` 后 `bars.append(...)` + `await bars.flush()`，返回。
4. source 失败 → 映射 `429/502`；不写 store。

`apply`：用 `createBuiltinSources({ feed: hostFeed })` 注册到 `sourceRegistry`；`barStore = createBarStore({ root: resolver.resolve() })`；`handleV1` 的 `sources/bars` 用同一对对象。

- [ ] **Step 4: Run route + integration tests**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/feed tests/host/sources/integration.spec.ts`
Expected: PASS。

- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest/src/index.ts packages/dsh-invest/src/host/feed packages/dsh-invest/tests/host/feed
git commit -m "feat(feed): persist bars and serve /v1"
```

---

### Task 8: Acceptance probe + failure drills

**Files:**
- Create: `packages/dsh-invest/scripts/probe-data.mjs`（可选，Node 脚本，只依赖 HTTP）
- Test: `packages/dsh-invest/tests/host/data/acceptance.spec.ts`
- Modify: `docs/mvp/acceptance.md`（追加 M4 验收记录）

**Interfaces:**
- Consumes: `/v1/sources`、`/v1/market/bars`、`/data/:venue/bars`。
- Produces: 一个可重复的验收测试，不启动 UI。

- [ ] **Step 1: Write the acceptance test**

```ts
// tests/host/data/acceptance.spec.ts
it('拉取 → 落盘 → 重启 store → 读回 → 与源比对', async () => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-data-'));
  const first = await pull({ root, source: fakeBars([1, 2, 3]) });
  expect(first.bars).toHaveLength(3);
  const second = createBarStore({ root });
  expect(await second.read(query)).toMatchObject({ bars: first.bars });
});

it('断网时返回可重试说明，不写半份数据', async () => {
  const failing = fakeSource({ error: new Error('ECONNRESET') });
  await expect(pull({ source: failing })).rejects.toMatchObject({ code: 'upstream-error' });
  expect(await store.catalog()).toEqual(emptyCatalog);
});
```

- [ ] **Step 2: Run to confirm it fails**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/data/acceptance.spec.ts`
Expected: FAIL。

- [ ] **Step 3: Write the probe script**

`probe-data.mjs` 用 `fetch` 依次：`GET /v1/sources`、`GET /v1/market/bars?venue=...`、打印 JSON、非 2xx 退出 1。`--base` 默认 `http://127.0.0.1:43120/dsh-invest`，`--token` 从 env 读。脚本不 import 引擎内部。

- [ ] **Step 4: Run the acceptance test + probe build check**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/data/acceptance.spec.ts`
Run: `pnpm --filter dsh-invest run check:all`
Expected: PASS；`probe-data.mjs` 被 `files` 排除（构建不进包）。

- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest/tests/host/data packages/dsh-invest/scripts/probe-data.mjs docs/mvp/acceptance.md
git commit -m "test(data): acceptance probe and failure drills"
```

---

## Self-Review

**Spec coverage:**
- §17.1 每源 actor / 心跳 / 重连 / 订阅恢复 / 限速 → Task 3（限速先记录在 `SourceMethod.rateLimit`，实际令牌桶留到 Task 3 的 follow-up；本计划只做状态机与退避）。
- §17.2 背压/丢弃 → 本阶段只保留 `queueDepth` 与 429 映射；账户/订单类背压不在只读阶段。
- §17.3 能力清单 → Task 2/4/6。
- §17.4 推送→落盘→注入 → 本计划只做落盘与只读读取；注入在下一份计划。
- §18 RPC/帧 → 本计划不实现上游 WS RPC（内置 venue 是 REST），但 `InvestSource.call` 的形状为后续 WS source 留位。
- §19/§20 HTTP/CLI → 本计划只做 `/v1` 只读面；CLI 是下一份计划。
- §21 落盘 → Task 5。
- §22 注入 → 下一份计划。
- §24.2 顺序 → 本计划对应“引擎做扎实 + 只读 HTTP”；策略/热重载/写路径留给后续。

**Known gaps / deliberate deferrals:**
- 限速令牌桶、上游 WS 连接、审计流水、CLI、策略注入、订单/凭据都不在本计划。
- `workspaceRegistry` 只取第一个项目；多项目/多 workspace 需要独立的 session 绑定计划。
- 现有 `HostFeed` 的 3 秒窗口缓存保留；`/data` 的 read-through 以它作为 source 实现。

**Type consistency:** `InvestSource`/`SourceStatus`/`SourceMethod`/`BarStore`/`ActionRunContext` 在各任务中同名同形；`/v1` 与 `/data` 共用 `BarStore.read` 的 query 形状。

**Review Focus tests:** 每个 Review Focus 条目都已落到 Task 1/3/5/6 的测试（无 registry fallback、dispose 定时器、坏尾行、abort timeout、token/loopback）。
