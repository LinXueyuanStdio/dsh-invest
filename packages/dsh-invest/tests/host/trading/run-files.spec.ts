import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { handleTradingRoute } from '../../../src/host/trading/routes.ts';
import { listRunFiles, type RunFile } from '../../../src/host/trading/run-files.ts';
import { createTradingRuntime, type TradingRuntime } from '../../../src/host/trading/runtime.ts';
import { createTestRuntime } from './test-runtime.ts';
import type { FileStore } from '../../../src/host/trading/file-store.ts';
import { DEFAULT_RISK_LIMITS, parseAccount, parseStrategy } from '../../../src/shared/trading/index.ts';

let root = '';
let runtime: TradingRuntime;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'dsh-invest-run-files-'));
  runtime = createTestRuntime({ root, now: () => 1000, paperMarkets: () => [{ venue: 'binance', marketType: 'spot' }] });
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

/** 建一个账期与组合,再建一个 Run;返回 Run id 与它的落盘目录。 */
async function seedRun(): Promise<string> {
  const account = parseAccount({
    id: 'a1', label: 'a1', executorId: 'paper:binance:spot', mode: 'paper', balance: 1000,
    limits: { ...DEFAULT_RISK_LIMITS, maxOrderNotional: 100000, maxDailyNotional: 100000, maxPositionNotional: 100000, symbolAllowlist: ['BTC/USDT'] },
  });
  if (!account.ok) throw new Error(account.message);
  await runtime.accounts.create(account.value, 0);
  const strategy = parseStrategy({ id: 'pf1', name: 'Main', slug: 'main' });
  if (!strategy.ok) throw new Error(strategy.message);
  await runtime.strategies.create(strategy.value, 0);
  const run = await runtime.createRun({ strategyId: 'pf1', execution: { kind: 'paper', accounts: [{ accountId: 'a1', executorId: account.value.executorId, initialCash: 1000 }] }, name: 'BTC Breakout', slug: 'btc-breakout' });
  return run.id;
}

interface CallResult {
  status: number;
  body: any;
}

/** 直接调路由器,省掉真 HTTP 服务器。 */
async function call(route: string, method = 'GET'): Promise<CallResult> {
  const req = { method, url: route };
  let status = 0;
  let text = '';
  const res = {
    statusCode: 0,
    setHeader() { /* no headers under test */ },
    end(body?: string) { status = res.statusCode; text = body ?? ''; },
  };
  await handleTradingRoute(req as never, res as never, route, runtime, {});
  return { status, body: text === '' ? undefined : JSON.parse(text) };
}

describe('run files', () => {
  it('lists the run directory with real byte sizes and the real file mtime', async () => {
    const runId = await seedRun();
    const files = await runtime.listRunFiles(runId);
    const dir = join(root, 'strategies', 'main', 'runs', 'btc-breakout');
    expect(files.map((file) => file.name)).toEqual([
      'README.md', 'audit.jsonl', 'checkpoint.json', 'events.jsonl',
      'position.csv', 'result.json', 'run.log', 'transaction.csv',
    ]);
    const checkpoint = files.find((file) => file.name === 'checkpoint.json') as RunFile;
    expect(checkpoint.size).toBe((await readFile(join(dir, 'checkpoint.json'))).byteLength);
    expect(checkpoint.size).toBeGreaterThan(0);
    // Updated 是文件系统的事实,不是「刚才」:与 fs.stat 的 mtime 对得上。
    expect(checkpoint.updatedAt).toBe((await stat(join(dir, 'checkpoint.json'))).mtimeMs);
    // 大小是字节而不是字符:README.md 含中文,按 UTF-16 长度会少算。
    const readme = files.find((file) => file.name === 'README.md') as RunFile;
    const readmeText = await readFile(join(dir, 'README.md'), 'utf8');
    expect(readme.size).toBe(Buffer.byteLength(readmeText));
    expect(readme.size).toBeGreaterThan(readmeText.length);
  });

  it('sorts names and drops a file deleted between list and read', async () => {
    const store = {
      async list() { return ['b.txt', 'gone.txt', 'a.txt']; },
      async stat(rel: string) {
        if (rel.endsWith('gone.txt')) throw Object.assign(new Error('gone'), { code: 'ENOENT' });
        return { size: 4, mtimeMs: 1700000000000 };
      },
    } as unknown as FileStore;
    const files = await listRunFiles({ store, dir: 'runs/x' });
    expect(files.map((file) => file.name)).toEqual(['a.txt', 'b.txt']);
    expect(files[0]).toEqual({ name: 'a.txt', size: 4, updatedAt: 1700000000000 });
  });

  it('dashes an unusable mtime instead of rendering 1970', async () => {
    const store = {
      async list() { return ['nan.txt', 'zero.txt', 'negative.txt']; },
      async stat(rel: string) {
        if (rel.endsWith('nan.txt')) return { size: 1, mtimeMs: Number.NaN };
        if (rel.endsWith('zero.txt')) return { size: 1, mtimeMs: 0 };
        return { size: 1, mtimeMs: -1 };
      },
    } as unknown as FileStore;
    const files = await listRunFiles({ store, dir: 'runs/x' });
    expect(files.map((file) => file.updatedAt)).toEqual([0, 0, 0]);
  });

  it('propagates an unexpected stat failure instead of hiding the file', async () => {
    const store = {
      async list() { return ['a.txt']; },
      async stat(): Promise<{ size: number; mtimeMs: number }> { throw new Error('EACCES'); },
    } as unknown as FileStore;
    await expect(listRunFiles({ store, dir: 'runs/x' })).rejects.toThrow('EACCES');
    // 非 Error 的拒绝也照抛:没有 code 就不是「文件没了」,不能被当成正常空清单。
    const stringStore = {
      async list() { return ['a.txt']; },
      async stat(): Promise<{ size: number; mtimeMs: number }> { throw 'EOF'; },
    } as unknown as FileStore;
    await expect(listRunFiles({ store: stringStore, dir: 'runs/x' })).rejects.toBe('EOF');
    const nullStore = {
      async list() { return ['a.txt']; },
      async stat(): Promise<{ size: number; mtimeMs: number }> { return Promise.reject(null); },
    } as unknown as FileStore;
    await expect(listRunFiles({ store: nullStore, dir: 'runs/x' })).rejects.toBeNull();
  });

  it('serves the files route and rejects a write method', async () => {
    const runId = await seedRun();
    const listed = await call(`/trading/runs/${runId}/files`);
    expect(listed.status).toBe(200);
    const files = listed.body.files as RunFile[];
    expect(files.map((file) => file.name)).toEqual(expect.arrayContaining([
      'checkpoint.json', 'result.json', 'transaction.csv',
    ]));
    expect(files[0]!.updatedAt).toBeGreaterThan(0);
    await expect(call(`/trading/runs/${runId}/files`, 'HEAD')).resolves.toMatchObject({ status: 200 });
    await expect(call(`/trading/runs/${runId}/files`, 'POST')).resolves.toMatchObject({ status: 405 });
  });

  it('reports an unknown run as 404', async () => {
    await expect(call('/trading/runs/missing/files')).resolves.toMatchObject({ status: 404 });
  });
});
