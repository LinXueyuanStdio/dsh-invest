import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { handleTradingRoute } from '../../../src/host/trading/routes.ts';
import { listExecutorSessionFiles, type ExecutorSessionFile } from '../../../src/host/trading/session-files.ts';
import { createTradingRuntime, type TradingRuntime } from '../../../src/host/trading/runtime.ts';
import { createTestRuntime } from './test-runtime.ts';
import type { FileStore } from '../../../src/host/trading/file-store.ts';
import { DEFAULT_RISK_LIMITS, parseAccount, parseStrategy } from '../../../src/shared/trading/index.ts';

let root = '';
let runtime: TradingRuntime;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'dsh-invest-session-files-'));
  runtime = createTestRuntime({ root, now: () => 1000, paperMarkets: () => [{ venue: 'binance', marketType: 'spot' }] });
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

/** 建一个账期与组合,再建一个 Executor Session;返回 Executor Session id 与它的落盘目录。 */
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
  const executorSession = await runtime.createExecutorSession({ strategyId: 'pf1', execution: { kind: 'paper', accounts: [{ accountId: 'a1', executorId: account.value.executorId, initialCash: 1000 }] }, name: 'BTC Breakout', slug: 'btc-breakout' });
  return executorSession.id;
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

describe('executorSession files', () => {
  it('lists the executorSession directory with real byte sizes and the real file mtime', async () => {
    const executorSessionId = await seedRun();
    const files = await runtime.listExecutorSessionFiles(executorSessionId);
    const dir = join(root, 'strategies', 'main', 'sessions', 'btc-breakout');
    expect(files.map((file) => file.name)).toEqual([
      'README.md', 'audit.jsonl', 'checkpoint.json', 'events.jsonl',
      'position.csv', 'result.json', 'session.log', 'transaction.csv',
    ]);
    const checkpoint = files.find((file) => file.name === 'checkpoint.json') as ExecutorSessionFile;
    expect(checkpoint.size).toBe((await readFile(join(dir, 'checkpoint.json'))).byteLength);
    expect(checkpoint.size).toBeGreaterThan(0);
    // Updated 是文件系统的事实,不是「刚才」:与 fs.stat 的 mtime 对得上。
    expect(checkpoint.updatedAt).toBe((await stat(join(dir, 'checkpoint.json'))).mtimeMs);
    // 大小是字节而不是字符:README.md 含中文,按 UTF-16 长度会少算。
    const readme = files.find((file) => file.name === 'README.md') as ExecutorSessionFile;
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
    const files = await listExecutorSessionFiles({ store, dir: 'sessions/x' });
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
    const files = await listExecutorSessionFiles({ store, dir: 'sessions/x' });
    expect(files.map((file) => file.updatedAt)).toEqual([0, 0, 0]);
  });

  it('propagates an unexpected stat failure instead of hiding the file', async () => {
    const store = {
      async list() { return ['a.txt']; },
      async stat(): Promise<{ size: number; mtimeMs: number }> { throw new Error('EACCES'); },
    } as unknown as FileStore;
    await expect(listExecutorSessionFiles({ store, dir: 'sessions/x' })).rejects.toThrow('EACCES');
    // 非 Error 的拒绝也照抛:没有 code 就不是「文件没了」,不能被当成正常空清单。
    const stringStore = {
      async list() { return ['a.txt']; },
      async stat(): Promise<{ size: number; mtimeMs: number }> { throw 'EOF'; },
    } as unknown as FileStore;
    await expect(listExecutorSessionFiles({ store: stringStore, dir: 'sessions/x' })).rejects.toBe('EOF');
    const nullStore = {
      async list() { return ['a.txt']; },
      async stat(): Promise<{ size: number; mtimeMs: number }> { return Promise.reject(null); },
    } as unknown as FileStore;
    await expect(listExecutorSessionFiles({ store: nullStore, dir: 'sessions/x' })).rejects.toBeNull();
  });

  it('serves the files route and rejects a write method', async () => {
    const executorSessionId = await seedRun();
    const listed = await call(`/trading/sessions/${executorSessionId}/files`);
    expect(listed.status).toBe(200);
    const files = listed.body.files as ExecutorSessionFile[];
    expect(files.map((file) => file.name)).toEqual(expect.arrayContaining([
      'checkpoint.json', 'result.json', 'transaction.csv',
    ]));
    expect(files[0]!.updatedAt).toBeGreaterThan(0);
    await expect(call(`/trading/sessions/${executorSessionId}/files`, 'HEAD')).resolves.toMatchObject({ status: 200 });
    await expect(call(`/trading/sessions/${executorSessionId}/files`, 'POST')).resolves.toMatchObject({ status: 405 });
  });

  it('reports an unknown executorSession as 404', async () => {
    await expect(call('/trading/sessions/missing/files')).resolves.toMatchObject({ status: 404 });
  });
});
