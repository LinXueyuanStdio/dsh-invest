import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { handleLakeRoute, type LakeRouteDeps } from '../../../src/host/lake/routes.ts';
import type { HttpRequestLike as LakeRequestLike, HttpResponseLike as LakeResponseLike } from '../../../src/host/lake/http.ts';
import { DEFAULT_SCOPE, ScopeConflictError } from '../../../src/host/lake/scope.ts';
import { appendRetry, readAttempts } from '../../../src/host/lake/attempts.ts';
import { readCompletions, removeCompletion, setCompletion } from '../../../src/host/lake/completions.ts';
import { createIntent, readIntents, removeIntent } from '../../../src/host/lake/intents.ts';
import { createMarket } from '../../../src/host/lake/market.ts';
import {
  readSuppressions,
  removeIntentSuppressions,
  setSuppression,
} from '../../../src/host/lake/suppressions.ts';
import { TIMEFRAMES } from '../../../src/host/lake/types.ts';

function fakeRes(): LakeResponseLike & { status: number; body: string } {
  const res = {
    statusCode: 0,
    body: '',
    setHeader() {},
    end(body?: string) { res.body = body ?? ''; },
    get status(): number { return res.statusCode; },
  };
  return res as never;
}

function req(method: string, url: string, body?: string): LakeRequestLike {
  const listeners: Record<string, ((chunk?: unknown) => void)[]> = { data: [], end: [], error: [] };
  const value = {
    method,
    url,
    on(event: 'data' | 'end' | 'error', fn: (chunk?: unknown) => void) { (listeners[event] ??= []).push(fn); },
  };
  if (body !== undefined) {
    queueMicrotask(() => {
      for (const fn of listeners.data ?? []) fn(body);
      for (const fn of listeners.end ?? []) fn();
    });
  } else {
    queueMicrotask(() => { for (const fn of listeners.end ?? []) fn(); });
  }
  return value as never;
}

const NOW = Date.UTC(2026, 10, 5, 2, 0, 0);
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

let tmpRoot = '';
afterEach(async () => {
  if (tmpRoot !== '') await rm(tmpRoot, { recursive: true, force: true });
  tmpRoot = '';
});

async function freshRoot(): Promise<string> {
  tmpRoot = await mkdtemp(join(tmpdir(), 'lake-routes-intent-'));
  return tmpRoot;
}

function deps(): LakeRouteDeps {
  const scope = { ...DEFAULT_SCOPE };
  const root = '/lake';
  return {
    root,
    cache: { dbBytes: () => 10, seriesCount: () => 1 } as never,
    registry: { list: () => [{ id: 'binance', marketTypes: ['usdm'], kinds: ['trade'], bars: { limits: { weightPerMinute: 2400, cost: () => 1 } } }] } as never,
    syncer: {
      status: () => ({ state: 'idle', readOnly: false, pendingJobs: 0 }),
      pause: vi.fn(), resume: vi.fn(),
      enqueue: () => 7, cancel: (id: number) => id === 7,
    } as never,
    readScope: async () => scope,
    // 读即订阅的三个口子(Task 10):控制面不碰它们,但要满足依赖形状。
    touch: async () => undefined,
    sweep: async () => undefined,
    autoKeys: () => [],
    writeScope: async (next, expected) => {
      if (expected !== undefined && expected !== scope.revision) throw new ScopeConflictError(expected, scope.revision);
      return { ...next, revision: scope.revision + 1 };
    },
    rebuildCache: vi.fn(async () => undefined),
    listSeries: async () => [{ seriesId: 'binance:usdm:BTCUSDT:trade:5m', firstTs: 1, lastTs: 2, parts: 1, tailRows: 0, bytes: 10 }],
    // Task 12 的 Intent 控制面：旧用例不碰它们，但要满足依赖形状。
    readOnly: () => false,
    writerPid: () => 4321,
    now: () => NOW,
    market: (venue, marketType) => (venue === 'binance' && marketType === 'usdm'
      ? createMarket({ venue, marketType, kinds: ['trade'], timeframes: ['5m', '1h'] })
      : undefined),
    resolveSeries: async () => ['BTCUSDT', 'ETHUSDT'],
    seriesForIntent: async () => [],
    intents: {
      read: async () => ({ version: 1, revision: 0, intents: [] }),
      create: async () => { throw new Error('旧用例不该建 Intent'); },
      remove: async () => ({ removed: false, revision: 0 }),
    },
    suppressions: {
      read: async () => ({ version: 1, items: [] }),
      set: async () => ({ version: 1, items: [] }),
      removeIntent: async () => ({ version: 1, items: [] }),
    },
    completions: {
      read: async () => ({ version: 1, items: {} }),
      remove: async () => ({ version: 1, items: {} }),
    },
    attempts: {
      read: async () => [],
      retry: async () => undefined,
    },
    scheduler: { tick: async () => undefined },
  };
}

/** 真存储 + 假序列解析：控制面用例需要盘上的事实，但不需要真的读 parquet。 */
function storeDeps(root: string, overrides: Partial<LakeRouteDeps> = {}): LakeRouteDeps {
  return {
    ...deps(),
    root,
    intents: {
      read: () => readIntents(root),
      create: (input, now) => createIntent(root, input, now),
      remove: (id) => removeIntent(root, id),
    },
    suppressions: {
      read: () => readSuppressions(root),
      set: (scope, paused, now) => setSuppression(root, scope, paused, now),
      removeIntent: (id) => removeIntentSuppressions(root, id),
    },
    completions: {
      read: () => readCompletions(root),
      remove: (id) => removeCompletion(root, id),
    },
    attempts: {
      read: () => readAttempts(root),
      retry: (id, at) => appendRetry(root, id, at),
    },
    ...overrides,
  };
}

/** 一条合法的建 Intent body。 */
function createBody(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    venue: 'binance',
    marketType: 'usdm',
    selector: { kind: 'list', symbols: ['BTCUSDT'] },
    kinds: ['trade'],
    tfs: ['5m'],
    from: NOW - 7 * DAY,
    ...overrides,
  };
}

describe('lake routes', () => {
  it('GET /lake/status', async () => {
    const res = fakeRes();
    expect(await handleLakeRoute(req('GET', '/lake/status'), res, '/lake/status', deps())).toBe(true);
    const body = JSON.parse(res.body);
    expect(body.root).toBe('/lake');
    expect(body.readOnly).toBe(false);
    expect(body.venues[0].venue).toBe('binance');
    expect(body.cache.series).toBe(1);
  });

  it('GET /lake/venues 与 /lake/series', async () => {
    const res = fakeRes();
    await handleLakeRoute(req('GET', '/lake/venues'), res, '/lake/venues', deps());
    const drivers = JSON.parse(res.body).drivers;
    expect(drivers[0].id).toBe('binance');
    expect(drivers[0].weightPerMinute).toBe(2400);
    const series = fakeRes();
    await handleLakeRoute(req('GET', '/lake/series?venue=binance'), series, '/lake/series', deps());
    expect(JSON.parse(series.body).series).toHaveLength(1);
  });

  it('PUT 订阅冲突 409，成功后 revision+1', async () => {
    const conflict = fakeRes();
    await handleLakeRoute(req('PUT', '/lake/subscriptions', JSON.stringify({ ...DEFAULT_SCOPE, revision: 99 })), conflict, '/lake/subscriptions', deps());
    expect(conflict.status).toBe(409);

    const ok = fakeRes();
    await handleLakeRoute(req('PUT', '/lake/subscriptions', JSON.stringify(DEFAULT_SCOPE)), ok, '/lake/subscriptions', deps());
    expect(ok.status).toBe(200);
    expect(JSON.parse(ok.body).revision).toBe(2);
  });

  it('backfill 入队与取消', async () => {
    const res = fakeRes();
    await handleLakeRoute(req('POST', '/lake/backfill', JSON.stringify({ seriesIds: ['binance:usdm:BTCUSDT:trade:5m'], from: 1, to: 2 })), res, '/lake/backfill', deps());
    expect(res.status).toBe(202);
    expect(JSON.parse(res.body).id).toBe(7);

    const cancel = fakeRes();
    await handleLakeRoute(req('POST', '/lake/backfill/cancel', JSON.stringify({ id: 7 })), cancel, '/lake/backfill/cancel', deps());
    expect(JSON.parse(cancel.body).cancelled).toBe(true);
  });

  it('pause / rebuild / 未知路径 / 超大请求体', async () => {
    const res = fakeRes();
    await handleLakeRoute(req('POST', '/lake/pause', '{}'), res, '/lake/pause', deps());
    expect(res.status).toBe(200);

    const rebuild = fakeRes();
    await handleLakeRoute(req('POST', '/lake/rebuild-cache'), rebuild, '/lake/rebuild-cache', deps());
    expect(rebuild.status).toBe(202);

    const unknown = fakeRes();
    expect(await handleLakeRoute(req('GET', '/lake/nope'), unknown, '/lake/nope', deps())).toBe(false);

    const big = fakeRes();
    await handleLakeRoute(req('PUT', '/lake/subscriptions', 'x'.repeat(300 * 1024)), big, '/lake/subscriptions', deps());
    expect(big.status).toBe(413);
  });
});

describe('lake routes body decoding', () => {
  it('多字节 UTF-8 跨 chunk 也能解析', async () => {
    const scope = {
      version: 1, revision: 1,
      subscriptions: [{ venue: '上交所', marketType: '股票', symbols: ['600519'], kinds: ['trade'], tf: ['1d'], since: '-1y' }],
    };
    const raw = Buffer.from(JSON.stringify(scope), 'utf8');
    // 在「上」的 UTF-8 字节中间切开。
    const split = raw.indexOf(Buffer.from('上', 'utf8')) + 1;
    const chunks = [raw.subarray(0, split), raw.subarray(split)];
    const listeners: Record<string, ((chunk?: unknown) => void)[]> = {};
    const request = {
      method: 'PUT',
      url: '/lake/subscriptions',
      on(event: 'data' | 'end' | 'error', fn: (chunk?: unknown) => void) { (listeners[event] ??= []).push(fn); },
    };
    queueMicrotask(() => {
      for (const chunk of chunks) for (const fn of listeners.data ?? []) fn(chunk);
      for (const fn of listeners.end ?? []) fn();
    });
    const res = fakeRes();
    await handleLakeRoute(request as never, res, '/lake/subscriptions', deps());
    expect(res.status).toBe(200);
    expect(JSON.parse(res.body).subscriptions[0].venue).toBe('上交所');
  });
});

describe('lake download intents', () => {
  it('static 缺 to 400；latest 带 to 400；合法 static 202 且 revision+1', async () => {
    const root = await freshRoot();

    const missingTo = fakeRes();
    await handleLakeRoute(req('POST', '/lake/downloads/static', JSON.stringify(createBody())), missingTo, '/lake/downloads/static', storeDeps(root));
    expect(missingTo.status).toBe(400);
    expect(JSON.parse(missingTo.body).code).toBe('bad-target');

    const latestWithTo = fakeRes();
    await handleLakeRoute(req('POST', '/lake/downloads/latest', JSON.stringify(createBody({ to: NOW - HOUR }))), latestWithTo, '/lake/downloads/latest', storeDeps(root));
    expect(latestWithTo.status).toBe(400);
    expect(JSON.parse(latestWithTo.body).code).toBe('bad-target');

    const future = fakeRes();
    await handleLakeRoute(req('POST', '/lake/downloads/static', JSON.stringify(createBody({ to: NOW + HOUR }))), future, '/lake/downloads/static', storeDeps(root));
    expect(future.status).toBe(400);

    const ok = fakeRes();
    const to = NOW - HOUR;
    await handleLakeRoute(req('POST', '/lake/downloads/static', JSON.stringify(createBody({ to }))), ok, '/lake/downloads/static', storeDeps(root));
    expect(ok.status).toBe(202);
    const body = JSON.parse(ok.body);
    expect(body.readOnly).toBe(false);
    expect(body.writerPid).toBe(4321);
    expect(body.revision).toBe(1);
    expect(body.generatedAt).toBe(NOW);
    expect(body.intent.id).toMatch(/^in_/);
    // TODO(Task 13): `seriesForIntent` 接上真解析器前只有空行，投影只能给最小状态。
    expect(body.intent.state).toBe('queued');
    expect(body.intent.target).toEqual({ kind: 'range', from: NOW - 7 * DAY, to });

    const file = await readIntents(root);
    expect(file.revision).toBe(1);
    expect(file.intents[0]!.target).toEqual({ kind: 'range', from: NOW - 7 * DAY, to });
  });

  it('POST /lake/subscriptions 建 follow Intent（禁止 to）', async () => {
    const root = await freshRoot();
    const ok = fakeRes();
    await handleLakeRoute(req('POST', '/lake/subscriptions', JSON.stringify(createBody())), ok, '/lake/subscriptions', storeDeps(root));
    expect(ok.status).toBe(202);
    const intent = (await readIntents(root)).intents[0]!;
    expect(intent.target).toEqual({ kind: 'follow', from: NOW - 7 * DAY });
    expect(intent.selector.kind).toBe('list');
    expect(intent.selector.frozen).toBe(true);

    const withTo = fakeRes();
    await handleLakeRoute(req('POST', '/lake/subscriptions', JSON.stringify(createBody({ to: NOW - HOUR }))), withTo, '/lake/subscriptions', storeDeps(root));
    expect(withTo.status).toBe(400);
    expect((await readIntents(root)).intents).toHaveLength(1);
  });

  it('all/rank 由服务端解析；符号与序列上限 400', async () => {
    const root = await freshRoot();
    const calls: unknown[] = [];
    const resolved = storeDeps(root, {
      resolveSeries: async (request) => { calls.push(request); return ['AAA', 'BBB']; },
    });
    const ok = fakeRes();
    await handleLakeRoute(req('POST', '/lake/downloads/latest', JSON.stringify(createBody({ selector: { kind: 'rank', rank: 2 } }))), ok, '/lake/downloads/latest', resolved);
    expect(ok.status).toBe(202);
    const intent = (await readIntents(root)).intents[0]!;
    expect(intent.selector).toMatchObject({ kind: 'rank', symbols: ['AAA', 'BBB'], rank: 2, frozen: true });
    expect(intent.selector.resolvedAt).toBe(NOW);
    expect(calls).toEqual([{ venue: 'binance', marketType: 'usdm', selector: { kind: 'rank', rank: 2 } }]);

    const tooManySymbols = fakeRes();
    const symbols = Array.from({ length: 5001 }, (_, index) => `S${index}`);
    await handleLakeRoute(req('POST', '/lake/downloads/static', JSON.stringify(createBody({ selector: { kind: 'list', symbols }, to: NOW - HOUR }))), tooManySymbols, '/lake/downloads/static', storeDeps(root));
    expect(tooManySymbols.status).toBe(400);
    expect(JSON.parse(tooManySymbols.body).code).toBe('too-many-symbols');

    const tooManySeries = fakeRes();
    const fiveThousand = Array.from({ length: 5000 }, (_, index) => `S${index}`);
    await handleLakeRoute(req('POST', '/lake/downloads/static', JSON.stringify(createBody({
      selector: { kind: 'list', symbols: fiveThousand },
      tfs: [...TIMEFRAMES],
      to: NOW - HOUR,
    }))), tooManySeries, '/lake/downloads/static', storeDeps(root));
    expect(tooManySeries.status).toBe(400);
    expect(JSON.parse(tooManySeries.body).code).toBe('too-many-series');
  });

  it('pause 写 Suppression，GET /intents 显示 paused；resume 复原', async () => {
    const root = await freshRoot();
    const created = fakeRes();
    await handleLakeRoute(req('POST', '/lake/downloads/static', JSON.stringify(createBody({ to: NOW - HOUR }))), created, '/lake/downloads/static', storeDeps(root));
    const id = JSON.parse(created.body).intent.id as string;

    const pause = fakeRes();
    await handleLakeRoute(req('POST', `/lake/intents/${id}/pause`), pause, `/lake/intents/${id}/pause`, storeDeps(root));
    expect(pause.status).toBe(200);
    expect(JSON.parse(pause.body).intent.state).toBe('paused');
    expect((await readSuppressions(root)).items).toEqual([
      { scope: { kind: 'intent', intentId: id }, pausedAt: NOW },
    ]);

    const list = fakeRes();
    await handleLakeRoute(req('GET', '/lake/intents'), list, '/lake/intents', storeDeps(root));
    expect(list.status).toBe(200);
    const body = JSON.parse(list.body);
    expect(body.revision).toBe(1);
    expect(body.intents[0].id).toBe(id);
    expect(body.intents[0].state).toBe('paused');

    const resume = fakeRes();
    await handleLakeRoute(req('POST', `/lake/intents/${id}/resume`), resume, `/lake/intents/${id}/resume`, storeDeps(root));
    expect(JSON.parse(resume.body).intent.state).toBe('queued');
    expect((await readSuppressions(root)).items).toHaveLength(0);
  });

  it('未知 Intent 404；只读实例写 409、读仍 200', async () => {
    const root = await freshRoot();
    const missing = fakeRes();
    await handleLakeRoute(req('POST', '/lake/intents/in_nope/pause'), missing, '/lake/intents/in_nope/pause', storeDeps(root));
    expect(missing.status).toBe(404);
    expect(JSON.parse(missing.body).code).toBe('not-found');

    const readOnly = storeDeps(root, { readOnly: () => true, writerPid: () => undefined });
    const blocked = fakeRes();
    await handleLakeRoute(req('POST', '/lake/downloads/static', JSON.stringify(createBody({ to: NOW - HOUR }))), blocked, '/lake/downloads/static', readOnly);
    expect(blocked.status).toBe(409);
    expect(JSON.parse(blocked.body).code).toBe('lake-read-only');
    expect((await readIntents(root)).intents).toHaveLength(0);

    const list = fakeRes();
    await handleLakeRoute(req('GET', '/lake/intents'), list, '/lake/intents', readOnly);
    expect(list.status).toBe(200);
    expect(JSON.parse(list.body).readOnly).toBe(true);
    expect(JSON.parse(list.body).writerPid).toBeNull();
  });

  it('extend 建新 Intent 并暂停旧的；latest 禁止 to', async () => {
    const root = await freshRoot();
    const created = fakeRes();
    const oldFrom = NOW - 7 * DAY;
    const oldTo = NOW - 2 * HOUR;
    await handleLakeRoute(req('POST', '/lake/downloads/static', JSON.stringify(createBody({ from: oldFrom, to: oldTo }))), created, '/lake/downloads/static', storeDeps(root));
    const id = JSON.parse(created.body).intent.id as string;

    const newTo = NOW - HOUR;
    const extended = fakeRes();
    await handleLakeRoute(req('POST', `/lake/intents/${id}/extend`, JSON.stringify({ to: newTo, tfs: ['1h'] })), extended, `/lake/intents/${id}/extend`, storeDeps(root));
    expect(extended.status).toBe(202);
    const body = JSON.parse(extended.body);
    expect(body.revision).toBe(2);
    expect(body.intent.id).not.toBe(id);
    expect(body.intent.target).toEqual({ kind: 'range', from: oldFrom, to: newTo });
    expect(body.intent.tfs).toEqual(['1h']);
    expect(body.intent.selector).toMatchObject({ kind: 'list', symbols: ['BTCUSDT'] });

    const file = await readIntents(root);
    expect(file.intents).toHaveLength(2);
    expect((await readSuppressions(root)).items).toEqual([
      { scope: { kind: 'intent', intentId: id }, pausedAt: NOW },
    ]);

    // 缩小终点不算 extend。
    const shrink = fakeRes();
    await handleLakeRoute(req('POST', `/lake/intents/${id}/extend`, JSON.stringify({ to: NOW - 3 * HOUR })), shrink, `/lake/intents/${id}/extend`, storeDeps(root));
    expect(shrink.status).toBe(400);

    const latest = fakeRes();
    await handleLakeRoute(req('POST', '/lake/downloads/latest', JSON.stringify(createBody())), latest, '/lake/downloads/latest', storeDeps(root));
    const latestId = JSON.parse(latest.body).intent.id as string;
    const latestWithTo = fakeRes();
    await handleLakeRoute(req('POST', `/lake/intents/${latestId}/extend`, JSON.stringify({ to: NOW })), latestWithTo, `/lake/intents/${latestId}/extend`, storeDeps(root));
    expect(latestWithTo.status).toBe(400);
    expect(JSON.parse(latestWithTo.body).code).toBe('bad-target');

    // latest 没有可延长的终点：不改 kinds/tfs 的 extend 没有意义。
    const latestNoChange = fakeRes();
    await handleLakeRoute(req('POST', `/lake/intents/${latestId}/extend`, JSON.stringify({})), latestNoChange, `/lake/intents/${latestId}/extend`, storeDeps(root));
    expect(latestNoChange.status).toBe(400);
    expect(JSON.parse(latestNoChange.body).code).toBe('bad-target');

    const latestChanged = fakeRes();
    await handleLakeRoute(req('POST', `/lake/intents/${latestId}/extend`, JSON.stringify({ tfs: ['1h'] })), latestChanged, `/lake/intents/${latestId}/extend`, storeDeps(root));
    expect(latestChanged.status).toBe(202);
    const changedBody = JSON.parse(latestChanged.body);
    expect(changedBody.intent.target).toEqual({ kind: 'latest', from: NOW - 7 * DAY });
    expect(changedBody.intent.tfs).toEqual(['1h']);
  });

  it('DELETE 清 Intent/暂停/完成，尝试保留；再删 404', async () => {
    const root = await freshRoot();
    const created = fakeRes();
    await handleLakeRoute(req('POST', '/lake/downloads/static', JSON.stringify(createBody({ to: NOW - HOUR }))), created, '/lake/downloads/static', storeDeps(root));
    const id = JSON.parse(created.body).intent.id as string;
    await setSuppression(root, { kind: 'intent', intentId: id }, true, NOW);
    await setCompletion(root, id, NOW - HOUR, NOW);
    await appendRetry(root, id, NOW);

    const deleted = fakeRes();
    await handleLakeRoute(req('DELETE', `/lake/intents/${id}`), deleted, `/lake/intents/${id}`, storeDeps(root));
    expect(deleted.status).toBe(200);
    expect(JSON.parse(deleted.body).revision).toBe(2);
    expect((await readIntents(root)).intents).toHaveLength(0);
    expect((await readSuppressions(root)).items).toHaveLength(0);
    expect(Object.keys((await readCompletions(root)).items)).toHaveLength(0);
    const attempts = await readAttempts(root);
    expect(attempts.some((event) => event.type === 'retry' && event.intentId === id)).toBe(true);

    const again = fakeRes();
    await handleLakeRoute(req('DELETE', `/lake/intents/${id}`), again, `/lake/intents/${id}`, storeDeps(root));
    expect(again.status).toBe(404);

    // 删除与并发写之间的窄缝：给已删 id 写进来的暂停/完成是孤儿，读侧不能当事实。
    await setSuppression(root, { kind: 'intent', intentId: id }, true, NOW);
    await setCompletion(root, id, NOW - HOUR, NOW);
    expect((await readSuppressions(root)).items).toHaveLength(1);
    const orphan = fakeRes();
    await handleLakeRoute(req('GET', '/lake/suppressions'), orphan, '/lake/suppressions', storeDeps(root));
    expect(orphan.status).toBe(200);
    expect(JSON.parse(orphan.body).suppressions).toHaveLength(0);
  });

  it('标的级暂停/恢复、retry 事件与 GET /lake/suppressions', async () => {
    const root = await freshRoot();
    const created = fakeRes();
    await handleLakeRoute(req('POST', '/lake/downloads/static', JSON.stringify(createBody({ to: NOW - HOUR }))), created, '/lake/downloads/static', storeDeps(root));
    const id = JSON.parse(created.body).intent.id as string;

    const pause = fakeRes();
    await handleLakeRoute(req('POST', '/lake/symbols/binance/usdm/BTCUSDT/pause'), pause, '/lake/symbols/binance/usdm/BTCUSDT/pause', storeDeps(root));
    expect(pause.status).toBe(200);
    expect((await readSuppressions(root)).items[0]!.scope).toEqual({
      kind: 'symbol', venue: 'binance', marketType: 'usdm', symbol: 'BTCUSDT',
    });

    const suppressions = fakeRes();
    await handleLakeRoute(req('GET', '/lake/suppressions'), suppressions, '/lake/suppressions', storeDeps(root));
    expect(suppressions.status).toBe(200);
    expect(JSON.parse(suppressions.body).suppressions).toHaveLength(1);

    const retry = fakeRes();
    await handleLakeRoute(req('POST', `/lake/intents/${id}/retry`), retry, `/lake/intents/${id}/retry`, storeDeps(root));
    expect(retry.status).toBe(200);
    const attempts = await readAttempts(root);
    expect(attempts.some((event) => event.type === 'retry' && event.intentId === id)).toBe(true);

    const resume = fakeRes();
    await handleLakeRoute(req('POST', '/lake/symbols/binance/usdm/BTCUSDT/resume'), resume, '/lake/symbols/binance/usdm/BTCUSDT/resume', storeDeps(root));
    expect(resume.status).toBe(200);
    expect((await readSuppressions(root)).items).toHaveLength(0);
  });

  it('非法 body / selector / 区间返回带 code 的 400', async () => {
    const root = await freshRoot();
    const badJson = fakeRes();
    await handleLakeRoute(req('POST', '/lake/downloads/static', 'not json'), badJson, '/lake/downloads/static', storeDeps(root));
    expect(badJson.status).toBe(400);
    expect(JSON.parse(badJson.body).code).toBe('bad-json');

    const badSelector = fakeRes();
    await handleLakeRoute(req('POST', '/lake/downloads/static', JSON.stringify(createBody({ selector: { kind: 'weird' }, to: NOW - HOUR }))), badSelector, '/lake/downloads/static', storeDeps(root));
    expect(badSelector.status).toBe(400);
    expect(JSON.parse(badSelector.body).code).toBe('bad-selector');

    const badFrom = fakeRes();
    await handleLakeRoute(req('POST', '/lake/downloads/static', JSON.stringify(createBody({ from: 'yesterday', to: NOW - HOUR }))), badFrom, '/lake/downloads/static', storeDeps(root));
    expect(badFrom.status).toBe(400);

    const emptySelection = fakeRes();
    await handleLakeRoute(req('POST', '/lake/downloads/static', JSON.stringify(createBody({ selector: { kind: 'all' }, to: NOW - HOUR }))), emptySelection, '/lake/downloads/static', storeDeps(root, { resolveSeries: async () => [] }));
    expect(emptySelection.status).toBe(400);
    expect(JSON.parse(emptySelection.body).code).toBe('empty-selection');

    expect((await readIntents(root)).intents).toHaveLength(0);
  });

  it('requestId 命中时在 selector 解析与上限之前重放', async () => {
    const root = await freshRoot();
    let calls = 0;
    const first = fakeRes();
    const creating = storeDeps(root, {
      resolveSeries: async () => { calls += 1; return ['AAA']; },
    });
    await handleLakeRoute(req('POST', '/lake/downloads/static', JSON.stringify(createBody({
      requestId: 'req-1', selector: { kind: 'all' }, to: NOW - HOUR,
    }))), first, '/lake/downloads/static', creating);
    expect(first.status).toBe(202);
    const id = JSON.parse(first.body).intent.id as string;
    expect(calls).toBe(1);

    // 重试时目录不可用（selector 解析会抛），但仍该命中幂等、返回原来那条。
    const replay = fakeRes();
    await handleLakeRoute(req('POST', '/lake/downloads/static', JSON.stringify(createBody({
      requestId: 'req-1', selector: { kind: 'all' }, to: NOW - HOUR,
    }))), replay, '/lake/downloads/static', storeDeps(root, {
      resolveSeries: async () => { throw new Error('目录不可用'); },
    }));
    expect(replay.status).toBe(202);
    const body = JSON.parse(replay.body);
    expect(body.intent.id).toBe(id);
    expect(body.revision).toBe(1);
    expect(calls).toBe(1);
  });

  it('from 晚于现在 400；follow rank 超上限 400', async () => {
    const root = await freshRoot();
    const futureFrom = fakeRes();
    await handleLakeRoute(req('POST', '/lake/downloads/latest', JSON.stringify(createBody({ from: NOW + HOUR }))), futureFrom, '/lake/downloads/latest', storeDeps(root));
    expect(futureFrom.status).toBe(400);

    const hugeRank = fakeRes();
    const symbols = Array.from({ length: 6000 }, (_, index) => `S${index}`);
    await handleLakeRoute(req('POST', '/lake/subscriptions', JSON.stringify(createBody({ selector: { kind: 'rank', rank: 6000 } }))), hugeRank, '/lake/subscriptions', storeDeps(root, { resolveSeries: async () => symbols }));
    expect(hugeRank.status).toBe(400);
    expect(JSON.parse(hugeRank.body).code).toBe('too-many-symbols');
    expect((await readIntents(root)).intents).toHaveLength(0);
  });
});

describe('lake routes backfill validation', () => {
  it('from >= to 或条数超限返回 400', async () => {
    const bad = fakeRes();
    await handleLakeRoute(req('POST', '/lake/backfill', JSON.stringify({ seriesIds: ['a'], from: 10, to: 10 })), bad, '/lake/backfill', deps());
    expect(bad.status).toBe(400);

    const many = fakeRes();
    const seriesIds = Array.from({ length: 101 }, (_, i) => `binance:usdm:S${i}:trade:5m`);
    await handleLakeRoute(req('POST', '/lake/backfill', JSON.stringify({ seriesIds, from: 1, to: 10 })), many, '/lake/backfill', deps());
    expect(many.status).toBe(400);
  });
});
