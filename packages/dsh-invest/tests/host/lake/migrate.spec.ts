import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { bar, type DataKind } from '../../../src/host/lake/types.ts';
import { createLakeRuntime } from '../../../src/host/lake/index.ts';
import type { FetchJson } from '../../../src/host/feed/index.ts';
import { acquireWriterLock } from '../../../src/host/lake/lock.ts';
import { readIntents } from '../../../src/host/lake/intents.ts';
import {
  legacyQueuePath,
  migrateLegacyQueue,
  migrateSubscriptions,
  migratedSubscriptionsPath,
  subscriptionsPath,
} from '../../../src/host/lake/migrate.ts';

const NOW = Date.UTC(2026, 10, 5, 2, 0, 0);
const DAY = 86_400_000;
const http: FetchJson = async () => ({ status: 200, body: { symbols: [] } });

let root = '';
afterEach(async () => {
  if (root !== '') await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
  root = '';
});

async function freshRoot(): Promise<string> {
  root = await mkdtemp(join(tmpdir(), 'lake-migrate-'));
  await mkdir(join(root, '_meta'), { recursive: true });
  return root;
}

async function exists(path: string): Promise<boolean> {
  return stat(path).then(() => true, () => false);
}

async function writeSubscriptions(entries: readonly unknown[]): Promise<void> {
  await writeFile(subscriptionsPath(root), JSON.stringify({ version: 1, revision: 3, subscriptions: entries }));
}

describe('lake migrate subscriptions', () => {
  it('subscriptions.json 迁成 follow Intent，且只迁一次', async () => {
    const at = await freshRoot();
    await writeSubscriptions([
      { venue: 'binance', marketType: 'usdm', symbols: '*', kinds: ['trade'], tf: ['5m'], since: '-30d' },
      { venue: 'tencent', marketType: 'stock', symbols: ['600519'], kinds: ['trade'], tf: ['1d'], since: '-1y' },
      // 读即订阅的派生条目不该变成永久 follow Intent。
      { venue: 'binance', marketType: 'usdm', symbols: ['ETHUSDT'], kinds: ['trade'], tf: ['5m'], since: '-1d', auto: true },
    ]);

    const first = await migrateSubscriptions(at, NOW);
    expect(first.migrated).toBe(true);
    expect(first.intents).toHaveLength(2);
    expect(first.intents[0]!.target).toEqual({ kind: 'follow', from: NOW - 30 * DAY });
    expect(first.intents[0]!.selector).toEqual({ kind: 'all', symbols: [], frozen: false });
    expect(first.intents[0]!.kinds).toEqual(['trade']);
    expect(first.intents[0]!.tfs).toEqual(['5m']);
    expect(first.intents[1]!.selector).toEqual({ kind: 'list', symbols: ['600519'], frozen: false });
    expect(first.intents[1]!.target).toEqual({ kind: 'follow', from: NOW - 365 * DAY });

    // 源文件已改名：用户数据没丢，只是不再被任何代码读。
    expect(await exists(subscriptionsPath(at))).toBe(false);
    expect(await exists(migratedSubscriptionsPath(at))).toBe(true);
    const kept = JSON.parse(await readFile(migratedSubscriptionsPath(at), 'utf8'));
    expect(kept.subscriptions).toHaveLength(3);

    // 第二次：既没有源文件、也没有新 Intent。
    const second = await migrateSubscriptions(at, NOW);
    expect(second).toEqual({ intents: [], migrated: false });
    expect((await readIntents(at)).intents).toHaveLength(2);
  });

  it('只有 auto 条目也归档：文件不再留在盘上等下次再迁', async () => {
    const at = await freshRoot();
    await writeSubscriptions([
      { venue: 'binance', marketType: 'usdm', symbols: ['ETHUSDT'], kinds: ['trade'], tf: ['5m'], since: '-1d', auto: true },
    ]);
    const result = await migrateSubscriptions(at, NOW);
    expect(result).toEqual({ intents: [], migrated: true });
    expect(await exists(subscriptionsPath(at))).toBe(false);
    expect(await exists(migratedSubscriptionsPath(at))).toBe(true);
    expect((await readIntents(at)).intents).toHaveLength(0);
  });

  it('since 解析不出来的条目会挡住归档：源文件留着下次重试', async () => {
    const at = await freshRoot();
    await writeSubscriptions([
      { venue: 'binance', marketType: 'usdm', symbols: ['BTCUSDT'], kinds: ['trade'], tf: ['5m'], since: '不是时间' },
    ]);
    const result = await migrateSubscriptions(at, NOW);
    expect(result.intents).toHaveLength(0);
    expect(result.migrated).toBe(false);
    // 不归档：下一次启动还能再试，用户改好文件后条目不会永久消失。
    expect(await exists(subscriptionsPath(at))).toBe(true);
  });

  it('部分迁移失败后重跑不重复：已建的 requestId 命中即跳过', async () => {
    const at = await freshRoot();
    await writeSubscriptions([
      { venue: 'binance', marketType: 'usdm', symbols: ['BTCUSDT'], kinds: ['trade'], tf: ['5m'], since: '-1d' },
      { venue: 'binance', marketType: 'usdm', symbols: ['ETHUSDT'], kinds: ['trade'], tf: ['5m'], since: '不是时间' },
    ]);
    const first = await migrateSubscriptions(at, NOW);
    // 第二条 since 解析不出来：跳过而不是猜一个窗口。
    expect(first.intents).toHaveLength(1);
    // 模拟「Intent 写成功、改名失败」：源文件还在。
    await writeSubscriptions([
      { venue: 'binance', marketType: 'usdm', symbols: ['BTCUSDT'], kinds: ['trade'], tf: ['5m'], since: '-1d' },
      { venue: 'binance', marketType: 'usdm', symbols: ['ETHUSDT'], kinds: ['trade'], tf: ['5m'], since: '不是时间' },
    ]);
    const second = await migrateSubscriptions(at, NOW);
    expect(second.intents).toHaveLength(0);
    expect((await readIntents(at)).intents).toHaveLength(1);
  });
});

describe('lake migrate legacy queue', () => {
  it('旧 backfill.queue.json 被删除（连同 .tmp）；删两次只有第一次 removed', async () => {
    const at = await freshRoot();
    await writeFile(legacyQueuePath(at), JSON.stringify([
      { id: 1, seriesId: 'binance:usdm:BTCUSDT:trade:5m', to: NOW, nextFrom: NOW - DAY },
    ]));
    await writeFile(`${legacyQueuePath(at)}.tmp`, '半份队列');
    expect(await migrateLegacyQueue(at)).toEqual({ removed: true });
    expect(await exists(legacyQueuePath(at))).toBe(false);
    expect(await exists(`${legacyQueuePath(at)}.tmp`)).toBe(false);
    expect(await migrateLegacyQueue(at)).toEqual({ removed: false });
  });

  it('运行时启动会迁移订阅并丢弃队列，之后不再读/写队列文件', async () => {
    const at = await freshRoot();
    await writeSubscriptions([
      { venue: 'fake', marketType: 'spot', symbols: ['AAA'], kinds: ['trade'], tf: ['5m'], since: '-1d' },
    ]);
    await writeFile(legacyQueuePath(at), JSON.stringify([
      { id: 1, seriesId: 'fake:spot:AAA:trade:5m', to: NOW, nextFrom: NOW - DAY },
    ]));

    const runtime = createLakeRuntime({
      root: at,
      http,
      warn: () => {},
      drivers: [fakeDriver()],
      now: () => NOW,
    });
    await runtime.start();
    await runtime.tick();

    // 订阅已变成 follow Intent，调度器照它采到了数据。
    const intents = (await readIntents(at)).intents;
    expect(intents).toHaveLength(1);
    expect(intents[0]!.target.kind).toBe('follow');
    expect(runtime.deps()?.cache.seriesCount()).toBeGreaterThanOrEqual(1);
    // 队列被丢弃，且之后没有任何人重建它。
    expect(await exists(legacyQueuePath(at))).toBe(false);
    expect(await exists(subscriptionsPath(at))).toBe(false);
    await runtime.tick();
    expect(await exists(legacyQueuePath(at))).toBe(false);

    await runtime.stop();
  });
});

describe('lake legacy routes under read-only', () => {
  it('旧写接口一律 409 lake-read-only', async () => {
    const at = await freshRoot();
    const held = await acquireWriterLock(at);
    expect(held).toBeDefined();
    const runtime = createLakeRuntime({ root: at, http, warn: () => {}, drivers: [fakeDriver()], now: () => NOW });
    await runtime.start();

    const cases: readonly [string, string][] = [
      ['PUT', '/lake/subscriptions'],
      ['POST', '/lake/backfill'],
      ['POST', '/lake/backfill/cancel'],
      ['POST', '/lake/pause'],
      ['POST', '/lake/resume'],
      ['POST', '/lake/rebuild-cache'],
    ];
    for (const [method, route] of cases) {
      const res = fakeRes();
      await runtime.handle(fakeReq(method, route, JSON.stringify({
        seriesIds: ['fake:spot:AAA:trade:5m'], from: NOW - DAY, id: 1, venue: 'fake',
      })), res as never, route);
      expect(res.statusCode, `${method} ${route}`).toBe(409);
      expect(JSON.parse(res.body).code).toBe('lake-read-only');
    }
    expect((await readIntents(at)).intents).toHaveLength(0);

    await runtime.stop();
    await held?.release();
  });

  it('/backfill 仍返回 202 并落成 latest Intent', async () => {
    const at = await freshRoot();
    const runtime = createLakeRuntime({ root: at, http, warn: () => {}, drivers: [fakeDriver()], now: () => NOW });
    await runtime.start();

    const res = fakeRes();
    const handled = await runtime.handle(fakeReq('POST', '/lake/backfill', JSON.stringify({
      seriesIds: ['fake:spot:AAA:trade:5m'], from: NOW - DAY, to: NOW,
    })), res as never, '/lake/backfill');
    expect(handled).toBe(true);
    expect(res.statusCode).toBe(202);
    const body = JSON.parse(res.body);
    expect(typeof body.intentId).toBe('string');
    const intents = (await readIntents(at)).intents;
    expect(intents).toHaveLength(1);
    expect(intents[0]!.target).toEqual({ kind: 'latest', from: NOW - DAY });
    expect(intents[0]!.selector).toMatchObject({ kind: 'list', symbols: ['AAA'], frozen: true });

    await runtime.stop();
  });
});

/** 只够跑通调度面：一个标的、一根 bar。 */
function fakeDriver() {
  const driver = {
    id: 'fake', marketTypes: ['spot'], kinds: ['trade' as DataKind],
    limits: { weightPerMinute: 100, cost: () => 1 },
    listInstruments: async () => [{
      schemaVersion: 1 as const, instrumentId: 'fake:spot:AAA', venue: 'fake', marketType: 'spot',
      symbol: 'AAA', status: 'TRADING', listings: [{ validFrom: 0 }],
    }],
    fetchBars: async () => ({ records: [bar(NOW - DAY, 1, 1, 1, 1)] }),
    classifyError: () => ({ kind: 'fatal' as const }),
  };
  return { id: driver.id, marketTypes: driver.marketTypes, kinds: driver.kinds, bars: driver };
}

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
