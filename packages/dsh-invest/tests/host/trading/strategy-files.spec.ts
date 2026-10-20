import { mkdir, mkdtemp, rm, utimes } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FileStore } from '../../../src/host/trading/file-store.ts';
import { handleTradingRoute } from '../../../src/host/trading/routes.ts';
import { createTradingRuntime, type TradingRuntime } from '../../../src/host/trading/runtime.ts';
import { listStrategyFiles } from '../../../src/host/trading/strategy-files.ts';
import { DEFAULT_RISK_LIMITS, parseAccount, parsePortfolio, type Portfolio } from '../../../src/shared/trading/index.ts';

let root = '';
let runtime: TradingRuntime;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'dsh-invest-strategy-files-'));
  runtime = createTradingRuntime({ root, now: () => 1000 });
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

/** 建一个策略;`ensureStrategyDocument` 会写一份默认 strategy.md。 */
async function seedPortfolio(): Promise<void> {
  const account = parseAccount({
    id: 'a1', label: 'a1', executorId: 'paper', mode: 'paper', balance: 1000,
    limits: { ...DEFAULT_RISK_LIMITS, maxOrderNotional: 100000, maxDailyNotional: 100000, maxPositionNotional: 100000, symbolAllowlist: ['BTC/USDT'] },
  });
  if (!account.ok) throw new Error(account.message);
  await runtime.accounts.create(account.value, 0);
  const portfolio = parsePortfolio({ id: 'pf1', name: 'Main', slug: 'main', accountIds: ['a1'], activeAccountId: 'a1' });
  if (!portfolio.ok) throw new Error(portfolio.message);
  await runtime.createPortfolio(portfolio.value, 0);
}

const portfolio: Portfolio = { id: 'pf1', slug: 'main', name: 'Main', accountIds: [], createdAt: 1, updatedAt: 1 };

/** 只实现 listStrategyFiles 用到的两个方法。 */
function storeStub(overrides: Partial<FileStore>): FileStore {
  return {
    async dirs() { return []; },
    async stat() { return { size: 0, mtimeMs: 0 }; },
    ...overrides,
  } as unknown as FileStore;
}

describe('listStrategyFiles', () => {
  it('lists runs/ (with a run count and real mtime) and strategy.md bytes', async () => {
    await seedPortfolio();
    const runs = join(root, 'strategies', 'main', 'runs');
    await mkdir(join(runs, 'r1'), { recursive: true });
    await mkdir(join(runs, 'r2'), { recursive: true });
    const when = new Date('2026-10-19T08:02:11Z');
    await utimes(join(runs, 'r1'), when, when);
    await utimes(join(runs, 'r2'), when, when);

    const files = await runtime.listStrategyFiles('pf1');
    expect(files.path).toBe('strategies/main');
    const directory = files.files.find((entry) => entry.name === 'runs/');
    expect(directory).toMatchObject({ kind: 'directory', size: 0, entries: 2 });
    // mtime 是真实 stat 出来的:不是 0,也不是创建时的时间。
    expect(directory?.updatedAt).toBe(when.getTime());

    const document = files.files.find((entry) => entry.name === 'strategy.md');
    expect(document?.kind).toBe('file');
    expect(document?.size).toBeGreaterThan(0);
    expect(document?.updatedAt).toBeGreaterThan(0);
  });

  it('shows an empty runs/ directory and omits a missing strategy.md', async () => {
    await seedPortfolio();
    // 删掉 ensure 写下的正文:目录里就只剩一个空的 runs/。
    await rm(join(root, 'strategies', 'main', 'strategy.md'));

    const files = await runtime.listStrategyFiles('pf1');
    expect(files.files).toHaveLength(1);
    expect(files.files[0]).toMatchObject({ name: 'runs/', kind: 'directory', entries: 0, updatedAt: 0 });
  });

  it('drops a single run whose stat fails but keeps the rest of the listing', async () => {
    const gone = Object.assign(new Error('gone'), { code: 'ENOENT' });
    const files = await listStrategyFiles(storeStub({
      async dirs() { return ['gone', 'kept']; },
      async stat(rel) {
        if (rel.endsWith('/gone')) throw gone;
        return { size: 0, mtimeMs: 123 };
      },
    }), portfolio);
    // 计数仍是磁盘上的两个目录(清单没变),Updated 取存活那一项的 mtime。
    expect(files.files[0]).toMatchObject({ name: 'runs/', entries: 2, updatedAt: 123 });
  });

  it('does not disguise a program error as an empty directory', async () => {
    await expect(listStrategyFiles(storeStub({
      async dirs() { throw new TypeError('bug'); },
    }), portfolio)).rejects.toThrow('bug');
    await expect(listStrategyFiles(storeStub({
      async stat() { throw new TypeError('bug'); },
    }), portfolio)).rejects.toThrow('bug');
    // 目录本身列得出来、某一项 stat 抛的是程序错误(不是 ENOENT):照抛。
    await expect(listStrategyFiles(storeStub({
      async dirs(rel) { return rel.endsWith('/runs') ? ['r1'] : []; },
      async stat() { throw new TypeError('bug'); },
    }), portfolio)).rejects.toThrow('bug');
  });

  it('rejects an unknown portfolio instead of inventing an empty listing', async () => {
    await expect(runtime.listStrategyFiles('missing')).rejects.toThrow('portfolio-not-found');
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

describe('portfolios/:id/files route', () => {
  it('serves the real listing and refuses non-GET methods', async () => {
    await seedPortfolio();
    const result = await call('/trading/portfolios/pf1/files');
    expect(result.status).toBe(200);
    expect(result.body).toMatchObject({ path: 'strategies/main' });
    expect(result.body.files.map((entry: { name: string }) => entry.name)).toEqual(['runs/', 'strategy.md']);
    const write = await call('/trading/portfolios/pf1/files', 'POST');
    expect(write.status).toBe(405);
  });
});
