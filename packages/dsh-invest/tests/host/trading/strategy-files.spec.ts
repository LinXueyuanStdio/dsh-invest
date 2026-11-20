import { mkdir, mkdtemp, rm, utimes } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FileStore } from '../../../src/host/trading/file-store.ts';
import { handleTradingRoute } from '../../../src/host/trading/routes.ts';
import { createTradingRuntime, type TradingRuntime } from '../../../src/host/trading/runtime.ts';
import { createTestRuntime } from './test-runtime.ts';
import { listStrategyFiles } from '../../../src/host/trading/strategy-files.ts';
import { DEFAULT_RISK_LIMITS, parseAccount, parseStrategy, type Strategy } from '../../../src/shared/trading/index.ts';

let root = '';
let runtime: TradingRuntime;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'dsh-invest-strategy-files-'));
  runtime = createTestRuntime({ root, now: () => 1000 });
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

/** 建一个策略;`ensureStrategyDocument` 会写一份默认 strategy.md。 */
async function seedStrategy(): Promise<void> {
  const account = parseAccount({
    id: 'a1', label: 'a1', executorId: 'paper', mode: 'paper', balance: 1000,
    limits: { ...DEFAULT_RISK_LIMITS, maxOrderNotional: 100000, maxDailyNotional: 100000, maxPositionNotional: 100000, symbolAllowlist: ['BTC/USDT'] },
  });
  if (!account.ok) throw new Error(account.message);
  await runtime.accounts.create(account.value, 0);
  const strategy = parseStrategy({ id: 'pf1', name: 'Main', slug: 'main' });
  if (!strategy.ok) throw new Error(strategy.message);
  await runtime.createStrategy(strategy.value, 0);
}

const strategy: Strategy = { id: 'pf1', slug: 'main', name: 'Main', createdAt: 1, updatedAt: 1 };

/** 只实现 listStrategyFiles 用到的两个方法。 */
function storeStub(overrides: Partial<FileStore>): FileStore {
  return {
    async dirs() { return []; },
    async stat() { return { size: 0, mtimeMs: 0 }; },
    ...overrides,
  } as unknown as FileStore;
}

describe('listStrategyFiles', () => {
  it('lists sessions/ (with a executorSession count and real mtime) and strategy.md bytes', async () => {
    await seedStrategy();
    const executorSessions = join(root, 'strategies', 'main', 'sessions');
    await mkdir(join(executorSessions, 'r1'), { recursive: true });
    await mkdir(join(executorSessions, 'r2'), { recursive: true });
    const when = new Date('2026-10-19T08:02:11Z');
    await utimes(join(executorSessions, 'r1'), when, when);
    await utimes(join(executorSessions, 'r2'), when, when);

    const files = await runtime.listStrategyFiles('pf1');
    expect(files.path).toBe('strategies/main');
    const directory = files.files.find((entry) => entry.name === 'sessions/');
    expect(directory).toMatchObject({ kind: 'directory', size: 0, entries: 2 });
    // mtime 是真实 stat 出来的:不是 0,也不是创建时的时间。
    expect(directory?.updatedAt).toBe(when.getTime());

    const document = files.files.find((entry) => entry.name === 'strategy.md');
    expect(document?.kind).toBe('file');
    expect(document?.size).toBeGreaterThan(0);
    expect(document?.updatedAt).toBeGreaterThan(0);
  });

  it('shows an empty sessions/ directory and omits a missing strategy.md', async () => {
    await seedStrategy();
    // 删掉 ensure 写下的正文:目录里就只剩一个空的 sessions/。
    await rm(join(root, 'strategies', 'main', 'strategy.md'));

    const files = await runtime.listStrategyFiles('pf1');
    expect(files.files).toHaveLength(1);
    expect(files.files[0]).toMatchObject({ name: 'sessions/', kind: 'directory', entries: 0, updatedAt: 0 });
  });

  it('drops a single executorSession whose stat fails but keeps the rest of the listing', async () => {
    const gone = Object.assign(new Error('gone'), { code: 'ENOENT' });
    const files = await listStrategyFiles(storeStub({
      async dirs() { return ['gone', 'kept']; },
      async stat(rel) {
        if (rel.endsWith('/gone')) throw gone;
        return { size: 0, mtimeMs: 123 };
      },
    }), strategy);
    // 计数仍是磁盘上的两个目录(清单没变),Updated 取存活那一项的 mtime。
    expect(files.files[0]).toMatchObject({ name: 'sessions/', entries: 2, updatedAt: 123 });
  });

  it('does not disguise a program error as an empty directory', async () => {
    await expect(listStrategyFiles(storeStub({
      async dirs() { throw new TypeError('bug'); },
    }), strategy)).rejects.toThrow('bug');
    await expect(listStrategyFiles(storeStub({
      async stat() { throw new TypeError('bug'); },
    }), strategy)).rejects.toThrow('bug');
    // 目录本身列得出来、某一项 stat 抛的是程序错误(不是 ENOENT):照抛。
    await expect(listStrategyFiles(storeStub({
      async dirs(rel) { return rel.endsWith('/sessions') ? ['r1'] : []; },
      async stat() { throw new TypeError('bug'); },
    }), strategy)).rejects.toThrow('bug');
  });

  it('rejects an unknown strategy instead of inventing an empty listing', async () => {
    await expect(runtime.listStrategyFiles('missing')).rejects.toThrow('strategy-not-found');
  });
});

interface CallResult {
  readonly status: number;
  readonly body: any;
}

/** 直接调路由器,省掉真 HTTP 服务器。 */
async function call(route: string, method = 'GET'): Promise<CallResult> {
  const req = { method, url: route };
  let text = '';
  const res = {
    statusCode: 0,
    setHeader() { /* no headers under test */ },
    end(body?: string) { text = body ?? ''; },
  };
  await handleTradingRoute(req as never, res as never, route, runtime, {});
  return { status: res.statusCode, body: text === '' ? undefined : JSON.parse(text) };
}

describe('strategies/:id/files route', () => {
  it('serves the real listing and refuses non-GET methods', async () => {
    await seedStrategy();
    const result = await call('/trading/strategies/pf1/files');
    expect(result.status).toBe(200);
    expect(result.body).toMatchObject({ path: 'strategies/main' });
    expect(result.body.files.map((entry: { name: string }) => entry.name)).toEqual(['sessions/', 'strategy.md']);
    const write = await call('/trading/strategies/pf1/files', 'POST');
    expect(write.status).toBe(405);
  });

  it('serves signal.pine and says configured:false when there is none', async () => {
    await seedStrategy();
    const empty = await call('/trading/strategies/pf1/signal');
    expect(empty.status).toBe(200);
    expect(empty.body).toEqual({ configured: false });

    await runtime.writeSignalScript('pf1', {
      script: 'plot(close > open ? 1 : 0, title="signal")',
      timeframe: '5',
    });
    const ready = await call('/trading/strategies/pf1/signal');
    expect(ready.status).toBe(200);
    expect(ready.body.configured).toBe(true);
    expect(ready.body.path).toBe('strategies/main/signal.pine');
    expect(ready.body.script).toContain('plot(close > open');
    expect(ready.body.config).toEqual({ timeframe: '5', plot: 'signal' });

    const write = await call('/trading/strategies/pf1/signal', 'POST');
    expect(write.status).toBe(405);
  });
});
