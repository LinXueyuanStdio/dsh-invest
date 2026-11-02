import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { bar } from '../../../src/host/lake/types.ts';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createLakeRuntime } from '../../../src/host/lake/index.ts';
import type { FetchJson } from '../../../src/host/feed/index.ts';
import { acquireWriterLock } from '../../../src/host/lake/lock.ts';

let root = '';
afterEach(async () => {
  if (root !== '') await rm(root, { recursive: true, force: true });
  root = '';
});

const http: FetchJson = async () => ({ status: 200, body: { symbols: [] } });

describe('lake runtime', () => {
  it('启动、读状态、停止后可再次抢锁', async () => {
    root = await mkdtemp(join(tmpdir(), 'lake-wire-'));
    const runtime = createLakeRuntime({ root, http, warn: () => {} });
    await runtime.start();
    expect(runtime.status().state).toBe('idle');
    const res = { statusCode: 0, body: '', setHeader() {}, end(body?: string) { res.body = body ?? ''; } };
    const handled = await runtime.handle({ method: 'GET', url: '/lake/status' }, res as never, '/lake/status');
    expect(handled).toBe(true);
    expect(JSON.parse(res.body).readOnly).toBe(false);
    await runtime.stop();
    const lock = await acquireWriterLock(root);
    expect(lock).toBeDefined();
    await lock?.release();
  });

  it('抢不到锁时只读且不抛', async () => {
    root = await mkdtemp(join(tmpdir(), 'lake-wire-'));
    const held = await acquireWriterLock(root);
    expect(held).toBeDefined();
    const runtime = createLakeRuntime({ root, http, warn: () => {} });
    await runtime.start();
    expect(runtime.status().readOnly).toBe(true);
    await runtime.stop();
    await held?.release();
  });
});

describe('lake runtime rebuild', () => {
  it('rebuild-cache 之后 syncer 用新库，不抛', async () => {
    root = await mkdtemp(join(tmpdir(), 'lake-rebuild-'));
    await mkdir(join(root, '_meta'), { recursive: true });
    const { writeFile } = await import('node:fs/promises');
    await writeFile(join(root, '_meta', 'subscriptions.json'), JSON.stringify({
      version: 1, revision: 1,
      subscriptions: [{ venue: 'fake', marketType: 'spot', symbols: ['AAA'], kinds: ['trade'], tf: ['5m'], since: '-1d' }],
    }));
    const T = Date.UTC(2026, 9, 26);
    const driver = {
      id: 'fake', marketTypes: ['spot'], kinds: ['trade' as const],
      limits: { weightPerMinute: 100, cost: () => 1 },
      listInstruments: async () => [{
        schemaVersion: 1 as const, instrumentId: 'fake:spot:AAA', venue: 'fake', marketType: 'spot',
        symbol: 'AAA', status: 'TRADING', listings: [{ validFrom: 0 }],
      }],
      fetchBars: async () => ({ records: [bar(T, 1, 1, 1, 1)] }),
      classifyError: () => ({ kind: 'fatal' as const }),
    };
    const runtime = createLakeRuntime({ root, http, warn: () => {}, drivers: [{ id: driver.id, marketTypes: driver.marketTypes, kinds: driver.kinds, bars: driver }], now: () => T + 3_600_000 });
    await runtime.start();
    await runtime.tick();
    const before = runtime.deps();
    expect(before).toBeDefined();
    await before!.rebuildCache();
    await expect(runtime.tick()).resolves.toBeUndefined();
    expect(runtime.deps()?.cache.seriesCount()).toBeGreaterThanOrEqual(1);
    await runtime.stop();
  });
});

describe('lake read-only instance', () => {
  it('只读实例也会对账，series 可见', async () => {
    root = await mkdtemp(join(tmpdir(), 'lake-ro-'));
    const key = { venue: 'binance', marketType: 'usdm', symbol: 'BTCUSDT', kind: 'trade' as const, tf: '5m' as const };
    const { mkdir: mk } = await import('node:fs/promises');
    await mk(join(root, 'binance', 'usdm', 'BTCUSDT', 'trade', '5m'), { recursive: true });
    const { appendTail } = await import('../../../src/host/lake/tail.ts');
    await appendTail(join(root, 'binance', 'usdm', 'BTCUSDT', 'trade', '5m', 'tail.jsonl'), [bar(Date.UTC(2026, 9, 26), 1, 1, 1, 1)]);

    const held = await acquireWriterLock(root);
    expect(held).toBeDefined();
    const runtime = createLakeRuntime({ root, http, warn: () => {} });
    await runtime.start();
    expect(runtime.status().readOnly).toBe(true);
    const deps = runtime.deps();
    expect(deps).toBeDefined();
    expect(deps!.cache.seriesCount()).toBe(1);
    expect(deps!.listSeries({})).resolves.toHaveLength(1);
    await runtime.stop();
    await held?.release();
  });
});

describe('lake workspace root', () => {
  it('工作区里已有湖时优先使用它', async () => {
    const workspace = await mkdtemp(join(tmpdir(), 'lake-ws-'));
    const local = join(workspace, '.dsh', 'invest', 'lake');
    await mkdir(join(local, 'binance', 'usdm', 'BTCUSDT', 'trade', '5m'), { recursive: true });
    const { appendTail } = await import('../../../src/host/lake/tail.ts');
    await appendTail(join(local, 'binance', 'usdm', 'BTCUSDT', 'trade', '5m', 'tail.jsonl'), [bar(Date.UTC(2026, 9, 26), 1, 1, 1, 1)]);

    const runtime = createLakeRuntime({ workspace: () => workspace, http, warn: () => {} });
    await runtime.start();
    const deps = runtime.deps();
    expect(deps).toBeDefined();
    expect(deps!.root).toBe(local);
    expect(deps!.cache.seriesCount()).toBe(1);
    await runtime.stop();
    await rm(workspace, { recursive: true, force: true });
  });
});
