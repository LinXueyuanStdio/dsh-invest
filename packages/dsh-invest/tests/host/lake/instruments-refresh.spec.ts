import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { bar, type DataKind } from '../../../src/host/lake/types.ts';
import { createLakeRuntime } from '../../../src/host/lake/index.ts';
import type { FetchJson } from '../../../src/host/feed/index.ts';
import { acquireWriterLock } from '../../../src/host/lake/lock.ts';
import {
  createInstrumentRefresher,
  INSTRUMENT_REFRESH_MS,
} from '../../../src/host/lake/instruments-refresh.ts';
import { readIndex, type InstrumentFile } from '../../../src/host/lake/instrument.ts';
import type { VenueRegistry } from '../../../src/host/lake/venues/registry.ts';

const NOW = Date.UTC(2026, 10, 5, 12, 0, 0);
const http: FetchJson = async () => ({ status: 200, body: { symbols: [] } });

let root = '';
afterEach(async () => {
  if (root !== '') await rm(root, { recursive: true, force: true });
  root = '';
});

async function freshRoot(): Promise<string> {
  root = await mkdtemp(join(tmpdir(), 'lake-instruments-'));
  return root;
}

async function exists(path: string): Promise<boolean> {
  return stat(path).then(() => true, () => false);
}

/** `instrument.json` 的位置：`<root>/<venue>/<marketType>/<symbol>/instrument.json`。 */
function instrumentPath(at: string, venue: string, marketType: string, symbol: string): string {
  return join(at, venue, marketType, symbol, 'instrument.json');
}

function instrument(venue: string, marketType: string, symbol: string): InstrumentFile {
  return {
    schemaVersion: 1,
    instrumentId: `${venue}:${marketType}:${symbol}`,
    venue,
    marketType,
    symbol,
    status: 'TRADING',
    listings: [{ validFrom: 0 }],
  };
}

function driverOf(
  id: string,
  marketType: string,
  files: readonly InstrumentFile[],
  overrides: { listInstruments?: () => Promise<readonly InstrumentFile[]> } = {},
) {
  const driver = {
    id,
    marketTypes: [marketType],
    kinds: ['trade' as DataKind],
    limits: { weightPerMinute: 100, cost: () => 1 },
    listInstruments: overrides.listInstruments ?? (async () => files),
    fetchBars: async () => ({ records: [bar(NOW - 86_400_000, 1, 1, 1, 1)] }),
    classifyError: () => ({ kind: 'fatal' as const }),
  };
  return { id: driver.id, marketTypes: driver.marketTypes, kinds: driver.kinds, bars: driver };
}

function registryOf(bars: readonly unknown[]): VenueRegistry {
  return { list: () => bars, get: () => undefined } as unknown as VenueRegistry;
}

describe('lake instruments refresh', () => {
  it('逐市场写 instrument.json，索引按 instrumentId 合并而非覆盖', async () => {
    const at = await freshRoot();
    const usdm = driverOf('binance', 'usdm', [instrument('binance', 'usdm', 'BTCUSDT')]);
    const spot = driverOf('binance', 'spot', [
      instrument('binance', 'spot', 'BTCUSDT'),
      instrument('binance', 'spot', 'ETHUSDT'),
    ]);
    const refresher = createInstrumentRefresher({
      root: at,
      registry: registryOf([usdm, spot]),
      now: () => NOW,
      warn: () => {},
    });
    expect(await refresher.maybeRefresh()).toMatchObject({ markets: 2, instruments: 3 });
    const index = await readIndex(at);
    expect(index?.instruments.map((file) => file.instrumentId).sort()).toEqual([
      'binance:spot:BTCUSDT',
      'binance:spot:ETHUSDT',
      'binance:usdm:BTCUSDT',
    ]);
    expect(await exists(instrumentPath(at, 'binance', 'spot', 'ETHUSDT'))).toBe(true);

    // 幂等：再刷一次不产生重复条目。
    expect(await refresher.maybeRefresh(true)).toMatchObject({ markets: 2, instruments: 3 });
    expect((await readIndex(at))?.instruments).toHaveLength(3);
  });

  it('TTL：未到期直接跳过，到期/force 才再问上游', async () => {
    const at = await freshRoot();
    const list = vi.fn(async () => [instrument('fake', 'spot', 'AAA')]);
    const refresher = createInstrumentRefresher({
      root: at,
      registry: registryOf([driverOf('fake', 'spot', [], { listInstruments: list })]),
      now: () => NOW,
      warn: () => {},
    });
    expect(await refresher.maybeRefresh()).toBeDefined();
    expect(await refresher.maybeRefresh()).toBeUndefined();
    expect(list).toHaveBeenCalledTimes(1);
    expect(refresher.lastRefreshAt()).toBe(NOW);

    const later = createInstrumentRefresher({
      root: at,
      registry: registryOf([driverOf('fake', 'spot', [], { listInstruments: list })]),
      now: () => NOW + INSTRUMENT_REFRESH_MS,
      warn: () => {},
    });
    expect(await later.maybeRefresh()).toBeDefined();
    expect(list).toHaveBeenCalledTimes(2);
  });

  it('全失败不推进 TTL，下一次立刻重试', async () => {
    const at = await freshRoot();
    const list = vi.fn(async () => { throw new Error('上游挂了'); });
    const warnings: string[] = [];
    const refresher = createInstrumentRefresher({
      root: at,
      registry: registryOf([driverOf('fake', 'spot', [], { listInstruments: list })]),
      now: () => NOW,
      warn: (message) => warnings.push(message),
    });
    expect(await refresher.maybeRefresh()).toEqual({ markets: 0, instruments: 0 });
    expect(refresher.lastRefreshAt()).toBeUndefined();
    expect(await refresher.maybeRefresh()).toEqual({ markets: 0, instruments: 0 });
    expect(list).toHaveBeenCalledTimes(2);
    expect(warnings.join('\n')).toContain('名录刷新失败');
    expect(await readIndex(at)).toBeUndefined();
  });
});

describe('lake instruments on the runtime', () => {
  it('start 刷新名录；/lake/markets 报出标的数；索引缺失时实时兜底且不写盘', async () => {
    const at = await freshRoot();
    const runtime = createLakeRuntime({
      root: at,
      http,
      warn: () => {},
      drivers: [driverOf('fake', 'spot', [instrument('fake', 'spot', 'AAA')])],
      now: () => NOW,
    });
    await runtime.start();

    const index = await readIndex(at);
    expect(index?.instruments.map((file) => file.instrumentId)).toEqual(['fake:spot:AAA']);
    // 名录入库，新湖的市场不再被当成「0 标的」。
    const res = fakeRes();
    await runtime.handle(fakeReq('GET', '/lake/markets'), res as never, '/lake/markets');
    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.body).markets[0]).toMatchObject({ venue: 'fake', marketType: 'spot', symbols: 1 });

    // 索引被删（刷新失败的新湖）：/markets 用实时目录兜底，且不重新写盘。
    await rm(join(at, '_meta', 'instruments.index.json'));
    const fallback = fakeRes();
    await runtime.handle(fakeReq('GET', '/lake/markets'), fallback as never, '/lake/markets');
    expect(JSON.parse(fallback.body).markets[0].symbols).toBe(1);
    expect(await exists(join(at, '_meta', 'instruments.index.json'))).toBe(false);

    await runtime.stop();
  });

  it('只读实例完全不刷新名录（不写 instrument.json / index）', async () => {
    const at = await freshRoot();
    const held = await acquireWriterLock(at);
    expect(held).toBeDefined();
    const runtime = createLakeRuntime({
      root: at,
      http,
      warn: () => {},
      drivers: [driverOf('fake', 'spot', [instrument('fake', 'spot', 'AAA')])],
      now: () => NOW,
    });
    await runtime.start();
    expect(await readIndex(at)).toBeUndefined();
    expect(await exists(instrumentPath(at, 'fake', 'spot', 'AAA'))).toBe(false);
    await runtime.stop();
    await held?.release();
  });
});

function fakeRes(): { statusCode: number; body: string; setHeader(): void; end(body?: string): void } {
  const res = {
    statusCode: 0, body: '',
    setHeader() {},
    end(body?: string) { res.body = body ?? ''; },
  };
  return res;
}

function fakeReq(method: string, url: string, body?: string): never {
  const listeners: Record<string, ((chunk?: unknown) => void)[]> = { data: [], end: [], error: [] };
  const value = {
    method,
    url,
    on(event: 'data' | 'end' | 'error', fn: (chunk?: unknown) => void) { (listeners[event] ??= []).push(fn); },
  };
  queueMicrotask(() => {
    if (body !== undefined) for (const fn of listeners.data ?? []) fn(body);
    for (const fn of listeners.end ?? []) fn();
  });
  return value as never;
}
