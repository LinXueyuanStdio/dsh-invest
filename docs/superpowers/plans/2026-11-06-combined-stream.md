# 多频道合并推送（combined stream）Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 让同一个 `(工作区, venue)` 的所有实时序列共用一条上游 WebSocket：给 `VenueStream` 加可选的 `batch` 能力，在 `live.ts` 下面加一层连接池，Binance 是第一个实现者。

**Architecture:** 能力声明在 core 的 `VenueStream.batch`（可选字段，provider 实现），连接池是新文件 `host/feed/pool.ts`（连接的生命周期），`live.ts` 只多一个「有 batch 就走池」的分支（订阅的生命周期不动）。没声明 `batch` 的源走原路径，一个字节都不变。

**Tech Stack:** TypeScript + Node 20 内置、`ws`（已在依赖里）、vitest（host 项目）。不新增依赖。

**Spec:** [`docs/superpowers/specs/2026-11-06-combined-stream-design.md`](../specs/2026-11-06-combined-stream-design.md)

## Global Constraints

- **不新增运行时依赖**；控制帧就是 `socket.send(JSON.stringify(...))`。
- **微内核**：`packages/dsh-invest` 里不许出现 `binance` / `btcusdt` / `kline` 这类字面量；频道拼法只在 `integrations/dsh-invest-provider-binance`。
- **`batch` 是可选字段**：现有 8 个 provider 零改动；`VENUE_STREAMS` 仍为空。
- **不改线协议**：`shared/market-stream.ts`、`host/feed/market-stream.ts` 一行不改。
- **不改 `live-registry`** 的键（`root\0venue\0ticker\0timeframe\0session`）与 30 秒宽限期。
- **池的键是 `venue`**（代理按 venue 配），`LiveBars` 已按工作区一实例，所以工作区天然在键里。
- **`maxChannelsPerConnection` 缺省 256**（实测 256 频道 / 5935 字节 URL 可用）。
- **控制帧按 tick 合并**，每帧 ≤ 200 个频道；`UNSUBSCRIBE` 只在频道最后一个订阅者离开时发。
- **`attach` 同步播种** `up()` 或 `down()`（不是只发状态变化）。
- **注释中文**，只写「为什么」；注释里不许出现游离反引号（会提前结束模板字符串）。
- **只跑自己的测试**：`pnpm --filter <包> exec vitest run <文件>`；**不跑全量**（AGENTS.md）。
- **host 半改动要重启 dsh；浏览器半刷新页面**。本计划全是 host 半 + 一个 provider 包。

## Review Focus

这五类是规格里没写、但一上线就会被用户撞上的输入。每条都在它归属的任务里有一条断言。

1. **同一频道被 `regular` 与 `extended` 各订一次**（`live-registry` 按 session 分开）→ 上游只订一次，两个订阅者都收到同一根 bar，且直到两个都走才发 `UNSUBSCRIBE`。→ Task 2/3。
2. **面板在握手期间才挂上来**（慢一步）→ 不重连、`open` 之后补一帧 `SUBSCRIBE`。→ Task 3。
3. **在退避期挂上来的订阅**（连接正 down，最长 30 秒）→ `attach` 立刻回调 `down()`、`live.ts` 立刻开始轮询；不能永远停在 `connecting`。→ Task 2。
4. **连接正在关闭时 flush 控制帧**（socket 已 close / 还在 CONNECTING）→ 不许抛成未捕获异常（`ws` 会把 `abortHandshake` 的错误排到下一个 tick，没有 `error` 监听器时宿主会被判致命并退出）。→ Task 3。
5. **一个频道被移除后在同一 flush 周期里又挂回来** → 不发 `UNSUBSCRIBE`，也不重复 `SUBSCRIBE`。→ Task 3。

---

## File Structure

| 文件 | 职责 |
|---|---|
| `packages/dsh-invest/src/host/feed/streams.ts` | 契约：`VenueStreamBatch` + `VenueStream.batch`（能力声明，不含任何交易所知识） |
| `packages/dsh-invest/src/index.ts` | 把 `VenueStreamBatch` 加进公开类型导出（provider 从 `dsh-invest` 引） |
| `packages/dsh-invest/src/host/feed/pool.ts` | **新文件**：连接池。键 = venue；一条连接多频道；SUBSCRIBE/UNSUBSCRIBE 合并；一条重连链 |
| `packages/dsh-invest/src/host/feed/live.ts` | 订阅生命周期（不动），只加「有 batch 就走池」的分支 + `stopAll` 连带 `pool.stop()` |
| `integrations/dsh-invest-provider-binance/src/host/stream.ts` | Binance 的 `batch` 实现（频道名、合并 URL、控制帧、帧→频道） |
| `packages/dsh-invest/tests/host/feed/pool.spec.ts` | **新**：池的全部行为 |
| `packages/dsh-invest/tests/host/feed/live.spec.ts` | 加 3 例：走池 / 断线回退轮询 / 非 batch 不受影响 |
| `integrations/dsh-invest-provider-binance/tests/stream.spec.ts` | 加 1 例：`batch` 描述 |
| `docs/architecture/05-data.md` | §4.2 第一句改为「声明了 batch 的流按 (工作区, venue) 共用一条连接」 |

---

### Task 1: 契约 + Binance 的 `batch` 描述

**Files:**
- Modify: `packages/dsh-invest/src/host/feed/streams.ts`
- Modify: `packages/dsh-invest/src/index.ts:202`
- Modify: `integrations/dsh-invest-provider-binance/src/host/stream.ts`
- Test: `integrations/dsh-invest-provider-binance/tests/stream.spec.ts`

**Interfaces:**
- Consumes: `FeedBar`（已有）、`StreamQuery`（已有）
- Produces:
  ```ts
  export interface VenueStreamBatch {
    channel(query: StreamQuery): string | undefined;
    url(channels: readonly string[]): string | undefined;
    subscribe?(channels: readonly string[]): unknown;
    unsubscribe?(channels: readonly string[]): unknown;
    channelOf(payload: unknown): string | undefined;
  }
  // VenueStream 新增一个可选字段
  readonly batch?: VenueStreamBatch;
  ```
  `binanceStream(id, origin, path?)` 的返回值带上 `batch`（三个 venue 共用）。

- [ ] **Step 1: 写失败的测试**

在 `integrations/dsh-invest-provider-binance/tests/stream.spec.ts` 的 `describe('Binance 推送')` 里追加：

```ts
it('合并流:频道名、建连 URL、控制帧与帧的频道归属', () => {
  const stream = binanceStream('binance', 'wss://example');
  expect(stream.batch?.channel({ ticker: 'BTC/USDT', timeframe: '1' })).toBe('btcusdt@kline_1m');
  expect(stream.batch?.channel({ ticker: 'BTCUSDT', timeframe: '2' })).toBeUndefined();
  expect(stream.batch?.url(['btcusdt@kline_1m', 'ethusdt@kline_5m']))
    .toBe('wss://example/stream?streams=btcusdt@kline_1m/ethusdt@kline_5m');
  expect(stream.batch?.url([])).toBeUndefined();
  expect(stream.batch?.subscribe?.(['btcusdt@kline_1m']))
    .toEqual({ method: 'SUBSCRIBE', params: ['btcusdt@kline_1m'], id: expect.any(Number) });
  expect(stream.batch?.unsubscribe?.(['btcusdt@kline_1m']))
    .toEqual({ method: 'UNSUBSCRIBE', params: ['btcusdt@kline_1m'], id: expect.any(Number) });
  // 合并帧带 stream;裸帧与控制回复都不带 → undefined。
  expect(stream.batch?.channelOf({ stream: 'btcusdt@kline_1m', data: binanceFrame() }))
    .toBe('btcusdt@kline_1m');
  expect(stream.batch?.channelOf(binanceFrame())).toBeUndefined();
  expect(stream.batch?.channelOf({ result: null, id: 1 })).toBeUndefined();
});
```

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest-provider-binance exec vitest run tests/stream.spec.ts`
Expected: FAIL — `stream.batch` is undefined（`Cannot read properties of undefined`）。

- [ ] **Step 3: 在 core 加契约**

`packages/dsh-invest/src/host/feed/streams.ts`：在 `VenueStream` 上面加 `VenueStreamBatch`，并在 `VenueStream` 里加 `readonly batch?: VenueStreamBatch;`。字段语义照抄 spec §3.1 的注释（尤其是「`channel` 的返回值就是上游唯一的频道名」「`channelOf` 读不懂返回 undefined」）。

`packages/dsh-invest/src/index.ts:202` 的导出行改成：

```ts
export type { StreamBar, VenueStream, VenueStreamBatch } from './host/feed/streams.ts';
```

- [ ] **Step 4: 在 Binance provider 实现 `batch`**

`integrations/dsh-invest-provider-binance/src/host/stream.ts` 的 `binanceStream()` 里，返回对象加 `batch`。四条要点：

- `channel`：`BINANCE_STREAM_INTERVALS[timeframe]` 缺席 ⇒ `undefined`；否则 `` `${tickerOf(ticker).toLowerCase()}@kline_${interval}` ``。
- `url(channels)`：空数组 ⇒ `undefined`；否则 `` `${origin}${path}/stream?streams=${channels.join('/')}` ``（**注意是 `/stream?streams=`，不是 `/ws/`**）。
- `subscribe` / `unsubscribe`：`{ method: 'SUBSCRIBE' | 'UNSUBSCRIBE', params: channels, id: nextControlId() }`；`nextControlId` 是模块级自增计数器。
- `channelOf(payload)`：`recordOf(payload)?.['stream']` 是非空字符串就返回它，否则 `undefined`。

- [ ] **Step 5: 跑测试 + 两个包 typecheck**

Run: `pnpm --filter dsh-invest-provider-binance exec vitest run tests/stream.spec.ts`
Expected: PASS（含新增 1 例）

Run: `pnpm --filter dsh-invest typecheck && pnpm --filter dsh-invest-provider-binance typecheck`
Expected: 两条都通过（provider 用的是 `dsh-invest` 的 `src` 类型）

- [ ] **Step 6: Commit**

```bash
git add packages/dsh-invest/src/host/feed/streams.ts packages/dsh-invest/src/index.ts \
  integrations/dsh-invest-provider-binance/src/host/stream.ts \
  integrations/dsh-invest-provider-binance/tests/stream.spec.ts
git commit -m "feat(feed): VenueStream.batch 能力描述 + Binance 合并流频道描述"
```

---

### Task 2: 池骨架——一条连接多频道、帧派发、关连接、播种

**Files:**
- Create: `packages/dsh-invest/src/host/feed/pool.ts`
- Test: `packages/dsh-invest/tests/host/feed/pool.spec.ts`

**Interfaces:**
- Consumes: `VenueStream` / `StreamBar`（`./streams.ts`）、`LiveSocket`（`./live.ts`，**`import type`**，避免运行期循环依赖）
- Produces:
  ```ts
  export interface ChannelSink {
    bars(items: readonly StreamBar[]): void;
    up(): void;
    down(): void;
  }
  export interface PooledChannel { stop(): void }

  export interface ChannelPoolOptions {
    readonly stream: VenueStream & { readonly batch: VenueStreamBatch };
    readonly connect: (url: string, query: StreamQuery & { readonly venue: string }) => LiveSocket | Promise<LiveSocket>;
    readonly connectTimeoutMs?: number;
    readonly reconnectMinMs?: number;
    readonly reconnectMaxMs?: number;
    readonly maxChannelsPerConnection?: number;
    readonly warn?: (message: string) => void;
  }

  export interface ChannelPool {
    attach(input: { readonly query: StreamQuery & { readonly venue: string }; readonly channel: string }, sink: ChannelSink): PooledChannel;
    stop(): void;
  }
  export function createChannelPool(options: ChannelPoolOptions): ChannelPool;
  ```

- [ ] **Step 1: 写测试骨架 + 前四条用例**

`packages/dsh-invest/tests/host/feed/pool.spec.ts`（新文件）：

```ts
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createChannelPool } from '../../../src/host/feed/pool.ts';
import type { LiveSocket } from '../../../src/host/feed/live.ts';
import type { VenueStream, VenueStreamBatch } from '../../../src/host/feed/streams.ts';

class FakeSocket implements LiveSocket {
  static readonly instances: FakeSocket[] = [];
  readonly url: string;
  readonly sent: string[] = [];
  closed = false;
  onopen: ((event: unknown) => void) | null = null;
  onmessage: ((event: { readonly data: unknown }) => void) | null = null;
  onerror: ((event: unknown) => void) | null = null;
  onclose: ((event: unknown) => void) | null = null;
  constructor(url: string) { this.url = url; FakeSocket.instances.push(this); }
  send(data: string): void { this.sent.push(data); }
  close(): void { this.closed = true; this.onclose?.({}); }
  open(): void { this.onopen?.({}); }
  message(data: unknown): void { this.onmessage?.({ data }); }
  fail(): void { this.onerror?.({}); }
}

const batch: VenueStreamBatch = {
  channel: ({ ticker, timeframe }) => `${ticker.toLowerCase()}@k${timeframe}`,
  url: (channels) => (channels.length === 0 ? undefined : `wss://test/stream?streams=${channels.join('/')}`),
  subscribe: (channels) => ({ method: 'SUBSCRIBE', params: channels }),
  unsubscribe: (channels) => ({ method: 'UNSUBSCRIBE', params: channels }),
  channelOf: (payload) => {
    const name = (payload as { stream?: unknown } | null)?.stream;
    return typeof name === 'string' && name !== '' ? name : undefined;
  },
};
const stream: VenueStream = {
  id: 'test',
  url: () => undefined,
  parse: (payload) => {
    const row = payload as { data?: { close?: number } };
    return [{ bar: { time: 1, open: 1, high: 1, low: 1, close: row.data?.close ?? 1 } }];
  },
  batch,
};

/** 造一个池;`seen` 收集每个订阅者收到的东西。 */
function harness(options: { maxChannelsPerConnection?: number } = {}) {
  const pool = createChannelPool({
    stream,
    connect: (url) => new FakeSocket(url),
    connectTimeoutMs: 8_000,
    reconnectMinMs: 1_000,
    reconnectMaxMs: 30_000,
    ...options,
  });
  const sinkFor = (name: string) => {
    const seen = { bars: [] as number[], up: 0, down: 0 };
    const handle = pool.attach(
      { query: { venue: 'test', ticker: name, timeframe: '1' }, channel: `${name}@k1` },
      {
        bars: (items) => { for (const item of items) seen.bars.push(item.bar.close); },
        up: () => { seen.up += 1; },
        down: () => { seen.down += 1; },
      },
    );
    return { handle, seen };
  };
  return { pool, sinkFor };
}

afterEach(() => { FakeSocket.instances.length = 0; vi.useRealTimers(); });

describe('channel pool', () => {
  it('两个频道共用一条连接(URL 带的是建连那一刻的集合,后来者由 Task 3 的帧补上)', () => {
    const { pool, sinkFor } = harness();
    sinkFor('btc');
    sinkFor('eth');
    expect(FakeSocket.instances).toHaveLength(1);
    expect(FakeSocket.instances[0]!.url).toBe('wss://test/stream?streams=btc@k1');
    pool.stop();
  });

  it('帧按频道派发,没有订阅者的频道帧被丢弃', () => {
    const { pool, sinkFor } = harness();
    const btc = sinkFor('btc');
    const eth = sinkFor('eth');
    const socket = FakeSocket.instances[0]!;
    socket.open();
    socket.message({ stream: 'btc@k1', data: { close: 10 } });
    socket.message({ stream: 'eth@k1', data: { close: 20 } });
    socket.message({ stream: 'nobody@k1', data: { close: 30 } });
    expect(btc.seen.bars).toEqual([10]);
    expect(eth.seen.bars).toEqual([20]);
    pool.stop();
  });

  it('attach 同步播种:连接已开 → up;还在握手 → 不回调(等 open)', () => {
    const { pool, sinkFor } = harness();
    const first = sinkFor('btc');
    expect(first.seen.up).toBe(0);        // 握手还没完成:transport 保持 connecting
    expect(first.seen.down).toBe(0);      // 也不该假装已经断了
    FakeSocket.instances[0]!.open();
    expect(first.seen.up).toBe(1);
    const late = sinkFor('eth');
    expect(late.seen.up).toBe(1);         // 播种,不是等下一次状态变化
    expect(late.seen.down).toBe(0);
    pool.stop();
  });

  it('同一个频道两个订阅者:都收帧;最后一个走了才关连接', () => {
    const { pool, sinkFor } = harness();
    const one = sinkFor('btc');
    const two = sinkFor('btc');
    const socket = FakeSocket.instances[0]!;
    socket.open();
    socket.message({ stream: 'btc@k1', data: { close: 7 } });
    expect(one.seen.bars).toEqual([7]);
    expect(two.seen.bars).toEqual([7]);
    one.handle.stop();
    expect(socket.closed).toBe(false);
    two.handle.stop();
    expect(socket.closed).toBe(true);
    pool.stop();
  });
});
```

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/feed/pool.spec.ts`
Expected: FAIL — `Failed to resolve import .../pool.ts`

- [ ] **Step 3: 实现 `pool.ts` 的骨架**

实现 `createChannelPool`。这一版只做：**建连、频道登记、帧派发、关连接、attach 播种**。SUBSCRIBE/UNSUBSCRIBE、重连、上限各由后面的任务加。

必须写对的几件（其余照签名自己写）：

- **连接表**：`Map<venue, Connection>`（这一版每个 venue 最多一条连接，Task 5 再改成数组）。`Connection` 至少含：`query`（第一个 attach 的 query，交给 `connect` 选代理）、`socket`、`state: 'connecting' | 'open' | 'down'`、`channels: Map<string, Set<ChannelSink>>`、`closed`、`generation`。
- **建连**：`const url = options.batch.url([...channels.keys()])`；`url === undefined` 时按失败处理（这一版直接 `state = 'down'` 并给所有 sink `down()`，不重连）。
- **`connect` 可能是 Promise**：照 `live.ts` 的写法，只有真的 thenable 才 `await`；`await` 回来后如果 `stopped`/`generation` 已变，**丢弃 socket 并 close**（`discardSocket`）。
- **丢弃 socket 必须留空 `onerror`**：`ws` 在 CONNECTING 上 `close()` 会把 `abortHandshake` 的错误排到下一个 tick，没有 `error` 监听器时宿主会被判致命并退出（`live.ts:185-205` 的注释写了这段；池里同样处理）。
- **帧派发**：`event.data` 若是 `string` / `Uint8Array` ⇒ `JSON.parse`（失败就丢帧）；`batch.channelOf(payload)` ⇒ 名字；`channels.get(name)` 没有 ⇒ 丢；有 ⇒ `stream.parse(payload)`（`try/catch`，抛错就丢这一帧）⇒ 对每个 sink 调 `bars(items)`（逐个 `try/catch`）。**不要复用 `decodeFrame`**：它把 JSON 解析藏在里面，池需要中间那个 payload。
- **关闭**：`channels.size === 0` ⇒ 清定时器、`close()`、从连接表删掉。
- **`attach` 的播种**（`sink` 登记完之后、`return` 之前）：连接 `open` ⇒ `sink.up()`；连接 `down` ⇒ `sink.down()`；连接 `connecting` ⇒ **不回调**（transport 本来就是 `connecting`，等 `open` 或失败；在这里回调 `down()` 会让 `live.ts` 白打一次 REST 轮询）。
- **`pool.stop()`**：所有连接关闭、清空。

- [ ] **Step 4: 跑测试确认通过**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/feed/pool.spec.ts`
Expected: PASS（4 例）

- [ ] **Step 5: typecheck + Commit**

Run: `pnpm --filter dsh-invest typecheck`
Expected: 通过

```bash
git add packages/dsh-invest/src/host/feed/pool.ts packages/dsh-invest/tests/host/feed/pool.spec.ts
git commit -m "feat(feed): 连接池骨架(一连接多频道/帧派发/attach 播种)"
```

---

### Task 3: 运行期增删——SUBSCRIBE / UNSUBSCRIBE / pending / 合并

**Files:**
- Modify: `packages/dsh-invest/src/host/feed/pool.ts`
- Test: `packages/dsh-invest/tests/host/feed/pool.spec.ts`

**Interfaces:**
- Consumes: Task 2 的 `ChannelPool`
- Produces: 无新类型；`attach` 在连接已 `open` 时对**新频道**发 `subscribe` 帧，`stop()` 在**最后一人**离开时发 `unsubscribe` 帧。

- [ ] **Step 1: 写测试**

追加到 `pool.spec.ts`：

```ts
it('连接已开时新增频道:发一帧 SUBSCRIBE,不重建连接', () => {
  const { pool, sinkFor } = harness();
  sinkFor('btc');
  const socket = FakeSocket.instances[0]!;
  socket.open();
  sinkFor('eth');
  expect(FakeSocket.instances).toHaveLength(1);
  expect(socket.sent).toHaveLength(1);
  expect(JSON.parse(socket.sent[0]!)).toEqual({ method: 'SUBSCRIBE', params: ['eth@k1'] });
  pool.stop();
});

it('握手期间新增的频道:open 之后补发一帧,不重连', () => {
  const { pool, sinkFor } = harness();
  sinkFor('btc');
  sinkFor('eth');                       // 握手还没完成
  const socket = FakeSocket.instances[0]!;
  expect(socket.sent).toHaveLength(0);
  socket.open();
  expect(FakeSocket.instances).toHaveLength(1);
  expect(JSON.parse(socket.sent[0]!)).toEqual({ method: 'SUBSCRIBE', params: ['eth@k1'] });
  pool.stop();
});

it('退订只在最后一个订阅者离开时发一帧;移除后又挂回来不发 UNSUBSCRIBE', () => {
  const { pool, sinkFor } = harness();
  const one = sinkFor('btc');
  sinkFor('eth');
  const socket = FakeSocket.instances[0]!;
  socket.open();
  socket.sent.length = 0;

  // 同一 flush 周期里「删了又加」:净效果是没变。
  one.handle.stop();
  const again = sinkFor('btc');
  expect(socket.sent).toHaveLength(0);

  // 真正走掉一个:只对最后一个订阅者发。
  const two = sinkFor('btc');
  again.handle.stop();
  expect(socket.sent).toHaveLength(0);
  two.handle.stop();
  expect(JSON.parse(socket.sent[0]!)).toEqual({ method: 'UNSUBSCRIBE', params: ['btc@k1'] });
  pool.stop();
});

it('socket 已关闭时 flush 不抛(控制帧在关闭后落地)', () => {
  const { pool, sinkFor } = harness();
  sinkFor('btc');
  const socket = FakeSocket.instances[0]!;
  socket.open();
  socket.close();                        // 触发 down
  expect(() => sinkFor('eth')).not.toThrow();
  pool.stop();
});
```

第 4 例的 `socket.send` 在 `closed` 后仍会 push 到 `sent`；实现里要在发送前检查 `state === 'open'`，否则不发。

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/feed/pool.spec.ts`
Expected: FAIL — `socket.sent` 为空（还没有 flush 逻辑）

- [ ] **Step 3: 实现 flush**

- `Connection` 加 `sent: Set<string>`（已经交给上游的频道）、`pendingAdd: Set<string>`、`pendingRemove: Set<string>`、`flushTimer`。
- `attach`：频道不在 `channels` 里 ⇒ 新建 Set 并 `pendingAdd.add(channel)`（若 `!sent.has(channel)`）；`scheduleFlush()`。
- `stop()`：把 sink 从 Set 删掉；Set 空 ⇒ `channels.delete(channel)` + `pendingRemove.add(channel)`；`channels` 整体空 ⇒ 直接关连接（不走 flush）；否则 `scheduleFlush()`。
- `scheduleFlush()`：`flushTimer === undefined` 时 `setTimeout(flush, 0)`（同一轮事件循环里的增删合成一帧）。
- `flush()`：`state !== 'open'` 直接返回。计算
  `add = [...pendingAdd].filter(c => channels.has(c) && !sent.has(c))`、
  `del = [...pendingRemove].filter(c => !channels.has(c) && sent.has(c))`；清空两个集合；
  `add` 非空且 `batch.subscribe` 存在 ⇒ 按 **200 个一组**切成多帧发出去，并 `sent.add`；
  `del` 非空且 `batch.unsubscribe` 存在 ⇒ 同样切帧发出去，并 `sent.delete`。
  发送前后都要 `state === 'open'` 判定 + `try/catch`（socket 可能刚好断了）。
- `open` 事件里：`sent = new Set(建连时用的频道集合)`（在 `connectNow` 里存一份），然后 `flush()`，再给所有 sink `up()`。
- `PooledChannel.stop()` **幂等**：第二次调用什么都不做（`live.ts` 的 `subscription.stop()` 已有 `stopped` 守卫，但池不该依赖调用方）。
- `batch.subscribe` 缺席时这一版先不做特殊处理（Binance 有 `subscribe`）；Task 5 补上「没 `subscribe` ⇒ 新频道另开一条连接」。

- [ ] **Step 4: 跑测试确认通过**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/feed/pool.spec.ts`
Expected: PASS（8 例）

- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest/src/host/feed/pool.ts packages/dsh-invest/tests/host/feed/pool.spec.ts
git commit -m "feat(feed): 池的 SUBSCRIBE/UNSUBSCRIBE 按 tick 合并"
```

---

### Task 4: 连接级失败与重连（一条链、按集合重建 URL）

**Files:**
- Modify: `packages/dsh-invest/src/host/feed/pool.ts`
- Test: `packages/dsh-invest/tests/host/feed/pool.spec.ts`

**Interfaces:**
- Consumes: Task 2/3 的连接与 flush
- Produces: `down()` 在连接失败时同步到达每个 sink；重连成功后 `up()` 到达；重连时 URL 用**当前**频道集合。

- [ ] **Step 1: 写测试**

```ts
it('连接失败:所有订阅者立刻 down,只起一条重连,重连按当前集合重建 URL', () => {
  vi.useFakeTimers();
  const { pool, sinkFor } = harness();
  const btc = sinkFor('btc');
  const eth = sinkFor('eth');
  const socket = FakeSocket.instances[0]!;
  socket.open();
  socket.sent.length = 0;

  socket.fail();                        // 连接级失败
  expect(btc.seen.down).toBe(1);
  expect(eth.seen.down).toBe(1);

  // 退避 1s 后只重连一次(不是每个订阅一条)。
  vi.advanceTimersByTime(1_000);
  expect(FakeSocket.instances).toHaveLength(2);
  expect(FakeSocket.instances[1]!.url).toBe('wss://test/stream?streams=btc@k1/eth@k1');

  // 期间没有新增频道 ⇒ open 之后一帧都不发,并 up。
  FakeSocket.instances[1]!.open();
  expect(FakeSocket.instances[1]!.sent).toHaveLength(0);
  expect(btc.seen.up).toBe(2);          // 一次建连 + 一次重连
  pool.stop();
});

it('退避期间挂上来的订阅立刻拿到 down,不会停在 connecting', () => {
  vi.useFakeTimers();
  const { pool, sinkFor } = harness();
  sinkFor('btc');
  FakeSocket.instances[0]!.open();
  FakeSocket.instances[0]!.fail();
  vi.advanceTimersByTime(10);           // 重连还在等

  const late = sinkFor('eth');
  expect(late.seen.down).toBe(1);
  expect(late.seen.up).toBe(0);
  pool.stop();
});

it('stop() 清掉重连定时器与 socket', () => {
  vi.useFakeTimers();
  const { pool, sinkFor } = harness();
  sinkFor('btc');
  FakeSocket.instances[0]!.open();
  FakeSocket.instances[0]!.fail();
  pool.stop();
  vi.advanceTimersByTime(60_000);
  expect(FakeSocket.instances).toHaveLength(1);   // 没有再连
});
```

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/feed/pool.spec.ts -t "重连"`
Expected: FAIL — 池这一版 `fail` 不重连，`FakeSocket.instances` 只有 1 条

- [ ] **Step 3: 实现失败/重连**

- `Connection` 加 `attempt`、`reconnectTimer`、`connectTimer`。
- 失败入口 `fail(reason)`：`state = 'down'`；`closeSocket()`（用 `discardSocket`）；给所有 sink `down()`（逐个 `try/catch`）；`scheduleReconnect()`。
- `onerror` / `onclose` / 握手超时（`connectTimeoutMs`）都走 `fail()`。
- `scheduleReconnect()`：`reconnectTimer` 已在 ⇒ 返回；`delay = Math.min(reconnectMaxMs, reconnectMinMs * 2 ** attempt)`；`attempt += 1`；`setTimeout(connectNow, delay)`。
- `connectNow()`：`channels.size === 0` ⇒ 返回；`generation += 1`（旧的异步 `connect` 回来作废）；`state = 'connecting'`；`connect(url, query)`；成功后 `socket = next`、挂四个事件、起 `connectTimer`。
- 重连成功（`open`）：`attempt = 0`；`sent = new Set(建连时的频道)`；`clearTimeout(connectTimer)`；`flush()`；所有 sink `up()`。
- `pool.stop()`：`closed = true`、清所有定时器、`discardSocket`、清表。
- 不 unref（与 `live.ts` 一致）；`stop()` 之后不许再有 `connect` 发生。

- [ ] **Step 4: 跑测试确认通过**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/feed/pool.spec.ts`
Expected: PASS（11 例）

- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest/src/host/feed/pool.ts packages/dsh-invest/tests/host/feed/pool.spec.ts
git commit -m "feat(feed): 池的一条重连链与按集合重建 URL"
```

---

### Task 5: 频道上限与第二条连接

**Files:**
- Modify: `packages/dsh-invest/src/host/feed/pool.ts`
- Test: `packages/dsh-invest/tests/host/feed/pool.spec.ts`

**Interfaces:**
- Consumes: Task 2-4 的连接表
- Produces: 同 venue 下 `Connection[]`；`maxChannelsPerConnection`（缺省 256）生效；`batch.subscribe` 缺席时新频道另开连接。

- [ ] **Step 1: 写测试**

```ts
it('超过每连接上限:同一 venue 开第二条连接,频道不丢', () => {
  const { pool, sinkFor } = harness({ maxChannelsPerConnection: 2 });
  sinkFor('a'); sinkFor('b');
  sinkFor('c');
  expect(FakeSocket.instances).toHaveLength(2);
  expect(FakeSocket.instances[1]!.url).toBe('wss://test/stream?streams=c@k1');
  pool.stop();
});

it('没有 subscribe 的流:连接开了之后新频道另开一条', () => {
  const noSubscribe: VenueStream = { ...stream, batch: { ...batch, subscribe: undefined } };
  const { pool, sinkFor } = harness({ stream: noSubscribe });
  sinkFor('a');
  FakeSocket.instances[0]!.open();
  sinkFor('b');
  expect(FakeSocket.instances).toHaveLength(2);
  expect(FakeSocket.instances[1]!.url).toBe('wss://test/stream?streams=b@k1');
  pool.stop();
});
```

`harness` 的选项在这一步扩成 `{ maxChannelsPerConnection?: number; stream?: VenueStream }`（`stream` 缺省用模块级那个）。

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/feed/pool.spec.ts -t "上限"`
Expected: FAIL — 只有 1 条连接

- [ ] **Step 3: 实现桶**

- 连接表从 `Map<venue, Connection>` 改成 `Map<venue, Connection[]>`。
- `attach` 选连接：优先「`state === 'open'` 且 `channels.size < cap`」；否则「`state === 'connecting'` 且 `channels.size < cap` 且 `batch.subscribe !== undefined`」（握手中的连接只能靠帧加频道）；都不满足 ⇒ 新建一条。
- `batch.subscribe === undefined` 时：`state === 'open'` 的连接不再接收新频道（新频道另开）。
- 关连接时从桶里删掉；桶空则删键。
- 上限：`options.maxChannelsPerConnection ?? 256`。

- [ ] **Step 4: 跑测试确认通过**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/feed/pool.spec.ts`
Expected: PASS（13 例）

- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest/src/host/feed/pool.ts packages/dsh-invest/tests/host/feed/pool.spec.ts
git commit -m "feat(feed): 每连接频道上限与同 venue 第二条连接"
```

---

### Task 6: `live.ts` 接入池 + 架构文档

**Files:**
- Modify: `packages/dsh-invest/src/host/feed/live.ts`
- Modify: `tests/host/feed/live.spec.ts`
- Modify: `docs/architecture/05-data.md:177`

**Interfaces:**
- Consumes: `createChannelPool`（Task 2-5）、`VenueStream.batch`（Task 1）
- Produces: `LiveBars` 的公开面不变（`subscribe` / `transports` / `stopAll`）；`batch` 流的订阅改走池。

- [ ] **Step 1: 写测试**

在 `tests/host/feed/live.spec.ts` 里加一个 batch 流与三例（沿用现有的 `harness` 与 `FakeSocket`；`harness` 的 `streams` 换成带 `batch` 的那条）：

```ts
/** 一条带合并能力的推送描述。 */
const pooledStream: VenueStream = {
  ...stream,
  batch: {
    channel: ({ ticker, timeframe }) => `${ticker.toLowerCase()}@k${timeframe}`,
    url: (channels) => (channels.length === 0 ? undefined : `wss://example.test/stream?streams=${channels.join('/')}`),
    subscribe: (channels) => ({ method: 'SUBSCRIBE', params: channels }),
    unsubscribe: (channels) => ({ method: 'UNSUBSCRIBE', params: channels }),
    channelOf: (payload) => {
      const name = (payload as { stream?: unknown } | null)?.stream;
      return typeof name === 'string' && name !== '' ? name : undefined;
    },
  },
};

it('batch 流:两条不同序列共用一个 socket', () => {
  const { live, subscribe } = harness({ streams: [pooledStream] });
  subscribe({ venue: 'binance', ticker: 'BTCUSDT', timeframe: '1' });
  subscribe({ venue: 'binance', ticker: 'ETHUSDT', timeframe: '1' });
  expect(FakeSocket.instances).toHaveLength(1);
  expect(FakeSocket.instances[0]!.url).toBe('wss://example.test/stream?streams=btcusdt@k1');
  // 握手期间挂上来的那条用一帧补上,不重连。
  FakeSocket.instances[0]!.open();
  expect(JSON.parse(FakeSocket.instances[0]!.sent[0]!))
    .toEqual({ method: 'SUBSCRIBE', params: ['ethusdt@k1'] });
  live.stopAll();
});

it('batch 流断线:transport 回 polling 并开始轮询;重连后回 websocket', async () => {
  vi.useFakeTimers();
  const { live, polled, subscribe } = harness({ streams: [pooledStream] });
  const handle = subscribe({ venue: 'binance', ticker: 'BTCUSDT', timeframe: '1' });
  const socket = FakeSocket.instances[0]!;
  socket.open();
  expect(handle.transport()).toBe('websocket');

  socket.fail();
  expect(handle.transport()).toBe('polling');

  // 异步推进:池的退避 1s + 那一拍轮询的微任务。
  await vi.advanceTimersByTimeAsync(1_000);
  FakeSocket.instances[1]!.open();
  expect(handle.transport()).toBe('websocket');
  expect(polled.length).toBeGreaterThan(0);
  live.stopAll();
});

it('非 batch 流仍然一条订阅一条 socket', () => {
  const { live, subscribe } = harness();      // 原来的 stream,没有 batch
  subscribe({ venue: 'binance', ticker: 'BTCUSDT', timeframe: '1' });
  subscribe({ venue: 'binance', ticker: 'ETHUSDT', timeframe: '1' });
  expect(FakeSocket.instances).toHaveLength(2);
  live.stopAll();
});
```

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/feed/live.spec.ts`
Expected: FAIL — batch 用例里 `FakeSocket.instances` 是 2 条（还在走单流路径）

- [ ] **Step 3: 改 `live.ts`**

- `createLiveBars` 里加 `const pools = new Map<string, ChannelPool>()`；`poolFor(stream)` 按 `stream.id` 懒建，构造参数是 `{ stream: stream as ..., connect, connectTimeoutMs, reconnectMinMs, reconnectMaxMs, warn }`。
- `makeSubscription`：解析出 `stream` 之后
  ```ts
  const pooled = stream.batch === undefined ? undefined : stream.batch.channel(query);
  ```
  `stream.batch !== undefined && pooled !== undefined` ⇒ 走池分支：
  - `let transport: LiveTransport = 'connecting'`（已有变量）；
  - `const handle = pool.attach({ query, channel: pooled }, { bars: …, up: …, down: … })`；
    - `bars(items)` ⇒ 对每一项 `emit({ bar: item.bar, closed: item.closed === true, transport: 'websocket' })`；
    - `up()` ⇒ `transport = 'websocket'; attempt = 0; clearPollTimer();`
    - `down()` ⇒ `startPolling();`
  - `subscription.stop()` ⇒ `handle.stop()` + 原有的 `stopped = true` / 清定时器；
  - **不要**调 `attemptWebSocket()`、也不要 `startReconnect()`（重连归池）。
- `stopAll()`：现有循环之后再 `for (const pool of pools.values()) pool.stop(); pools.clear();`。
- `transports()` 不动。

- [ ] **Step 4: 跑测试确认通过**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/feed/live.spec.ts`
Expected: PASS（原有全绿 + 新增 3 例）

- [ ] **Step 5: 改架构文档**

`docs/architecture/05-data.md:177` 的第一句现在写「`host/feed/live.ts`：每条 `(venue, ticker, timeframe)` 先建 WebSocket」——改成：

> `host/feed/live.ts`：声明了 `batch` 的源（目前是 Binance）按 `(工作区, venue)` 共用一条 WebSocket，频道在连接上按需增删；其余源仍是每条 `(venue, ticker, timeframe)` 一条……

并把「握手失败/超时/断开时**同一订阅**回退 HTTP 轮询」这句补一句「合并连接上的一次失败会让这条连接上的所有订阅一起回退轮询，但只有一条重连链」。

- [ ] **Step 6: typecheck + Commit**

Run: `pnpm --filter dsh-invest typecheck`
Expected: 通过

```bash
git add packages/dsh-invest/src/host/feed/live.ts packages/dsh-invest/tests/host/feed/live.spec.ts docs/architecture/05-data.md
git commit -m "feat(feed): live.ts 接入连接池,Binance 序列共用一条上游 WS"
```

---

### Task 7: 手工验收（真实连接）

**Files:** 无（只验证）

- [ ] **Step 1: 在一个本机工作区确认连接数**

启动 dsh（host 半改过必须重启），对一个 `binance` 工作区开 5 个不同 symbol 的图表面板，然后：

Run: `lsof -nP -iTCP -sTCP:ESTABLISHED | grep -c 'data-stream.binance.vision'`
Expected: `1`（之前是 5）

Run: `lsof -nP -iTCP | grep 'data-stream.binance.vision' | head`
Expected: 一条到 `:443` 的连接

- [ ] **Step 2: 确认增删不重连**

再开一个面板，观察宿主日志与 `lsof`：连接数仍为 1（`SUBSCRIBE` 帧，不重连）。关掉所有面板后等 30 秒（`live-registry` 宽限期），连接应消失。

- [ ] **Step 3: 确认断线降级**

把一个面板打开，然后 `kill` 掉那条 TCP 连接（或断网 5 秒）：图表应继续以 3 秒轮询更新（状态行显示轮询），恢复后回到推送；宿主日志里只应出现**一次**该连接的 `WebSocket 不可用…已回退 HTTP 轮询`，不是 5 次。

- [ ] **Step 4: futures 未验证项的确认**

若 `binancefutures` 在本机能连（`fstream.binance.com`）：重复 Step 1 的开 3 个面板，确认是 1 条连接。若连不上（本机实测该端点不可达），按 spec §9 把 `binancefutures` 的 `batch` 摘掉，并在 spec 里把该条改成已确认的「futures 暂不合并」，然后重跑 Task 1 的 provider 测试。

- [ ] **Step 5: 提交手工结论**

把 Step 1-3 的实际数字写进 `docs/superpowers/specs/2026-11-06-combined-stream-design.md` §8 末尾的「实测记录」（新建一小节，三行），然后：

```bash
git add -f docs/superpowers/specs/2026-11-06-combined-stream-design.md
git commit -m "docs(spec): 记录合并流的本机验收结果"
```

（`/docs/` 在 `.gitignore` 里只忽略未跟踪文件，所以新文档必须 `git add -f`。）

---

## Self-Review

- **Spec 覆盖**：§3 契约 → Task 1；§4.2 面 + 播种 → Task 2；§4.3.3 频道集合协议 → Task 3；§4.3.4 重连 → Task 4；§4.3.2 上限 → Task 5；§4.4 live.ts → Task 6；§9 实测/未验证 → Task 1（描述）+ Task 7；§10 文档同步 → Task 6 Step 5。§4.3.5（不加宽限）由 Task 2 的「最后一个走就关」覆盖；§4.3.6（不复用 `decodeFrame`）写在 Task 2 Step 3。
- **类型一致性**：`ChannelSink` / `PooledChannel` / `ChannelPoolOptions` / `ChannelPool` 在 Task 2 定义，Task 5/6 只引用不改名；`attach` 的入参在 Task 2 起就是 `{ query, channel }`（**没有 `session`**：不同 session 的订阅各有自己的 sink，池按 sink 计数就够）。
- **Review Focus 对应**：焦点 1 → Task 2 第 4 例 + Task 3 第 3 例；焦点 2 → Task 3 第 2 例；焦点 3 → Task 4 第 2 例；焦点 4 → Task 3 第 4 例；焦点 5 → Task 3 第 3 例。
