import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { handleTradingRoute } from '../../../src/host/trading/routes.ts';
import { listRunFiles, type RunFile } from '../../../src/host/trading/run-files.ts';
import { createTradingRuntime, type TradingRuntime } from '../../../src/host/trading/runtime.ts';
import type { FileStore } from '../../../src/host/trading/file-store.ts';
import { DEFAULT_RISK_LIMITS, parseAccount, parsePortfolio } from '../../../src/shared/trading/index.ts';

let root = '';
let runtime: TradingRuntime;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'dsh-invest-run-files-'));
  runtime = createTradingRuntime({ root, now: () => 1000 });
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

/** 建一个账期与组合,再建一个 Run;返回 Run id 与它的落盘目录。 */
async function seedRun(): Promise<string> {
  const account = parseAccount({
    id: 'a1', label: 'a1', executorId: 'paper', mode: 'paper', balance: 1000,
    limits: { ...DEFAULT_RISK_LIMITS, maxOrderNotional: 100000, maxDailyNotional: 100000, maxPositionNotional: 100000, symbolAllowlist: ['BTC/USDT'] },
  });
  if (!account.ok) throw new Error(account.message);
  await runtime.accounts.create(account.value, 0);
  const portfolio = parsePortfolio({ id: 'pf1', name: 'Main', slug: 'main', accountIds: ['a1'], activeAccountId: 'a1' });
  if (!portfolio.ok) throw new Error(portfolio.message);
  await runtime.portfolios.create(portfolio.value, 0);
  const run = await runtime.createRun({ portfolioId: 'pf1', accountId: 'a1', name: 'BTC Breakout', slug: 'btc-breakout' });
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
  it('lists the run directory with real byte sizes and no invented mtime', async () => {
    const runId = await seedRun();
    const files = await runtime.listRunFiles(runId);
    const dir = join(root, 'runs', 'main', 'btc-breakout');
    expect(files.map((file) => file.name)).toEqual([
      'README.md', 'audit.jsonl', 'checkpoint.json', 'events.jsonl',
      'positions.jsonl', 'result.json', 'run.log', 'transactions.jsonl',
    ]);
    // FileStore 不暴露 mtime:清单不能拿 now() 冒充「刚更新」。
    for (const file of files) expect(file.updatedAt).toBe(0);
    const checkpoint = files.find((file) => file.name === 'checkpoint.json') as RunFile;
    expect(checkpoint.size).toBe((await readFile(join(dir, 'checkpoint.json'))).byteLength);
    expect(checkpoint.size).toBeGreaterThan(0);
    // 大小是字节而不是字符:README.md 含中文,按 UTF-16 长度会少算。
    const readme = files.find((file) => file.name === 'README.md') as RunFile;
    const readmeText = await readFile(join(dir, 'README.md'), 'utf8');
    expect(readme.size).toBe(Buffer.byteLength(readmeText));
    expect(readme.size).toBeGreaterThan(readmeText.length);
  });

  it('sorts names and drops a file deleted between list and read', async () => {
    const store = {
      async list() { return ['b.txt', 'gone.txt', 'a.txt']; },
      async read(rel: string) {
        if (rel.endsWith('gone.txt')) throw Object.assign(new Error('gone'), { code: 'ENOENT' });
        return new TextEncoder().encode('abcd');
      },
    } as unknown as FileStore;
    const files = await listRunFiles({ store, dir: 'runs/x' });
    expect(files.map((file) => file.name)).toEqual(['a.txt', 'b.txt']);
    expect(files[0]).toEqual({ name: 'a.txt', size: 4, updatedAt: 0 });
  });

  it('propagates an unexpected read failure instead of hiding the file', async () => {
    const store = {
      async list() { return ['a.txt']; },
      async read(): Promise<Uint8Array> { throw new Error('EACCES'); },
    } as unknown as FileStore;
    await expect(listRunFiles({ store, dir: 'runs/x' })).rejects.toThrow('EACCES');
    // 非 Error 的拒绝也照抛:没有 code 就不是「文件没了」,不能被当成正常空清单。
    const stringStore = {
      async list() { return ['a.txt']; },
      async read(): Promise<Uint8Array> { throw 'EOF'; },
    } as unknown as FileStore;
    await expect(listRunFiles({ store: stringStore, dir: 'runs/x' })).rejects.toBe('EOF');
    const nullStore = {
      async list() { return ['a.txt']; },
      async read(): Promise<Uint8Array> { return Promise.reject(null); },
    } as unknown as FileStore;
    await expect(listRunFiles({ store: nullStore, dir: 'runs/x' })).rejects.toBeNull();
  });

  it('serves the files route and rejects a write method', async () => {
    const runId = await seedRun();
    const listed = await call(`/trading/runs/${runId}/files`);
    expect(listed.status).toBe(200);
    const files = listed.body.files as RunFile[];
    expect(files.map((file) => file.name)).toEqual(expect.arrayContaining([
      'checkpoint.json', 'result.json', 'transactions.jsonl',
    ]));
    expect(files[0]).toMatchObject({ updatedAt: 0 });
    await expect(call(`/trading/runs/${runId}/files`, 'HEAD')).resolves.toMatchObject({ status: 200 });
    await expect(call(`/trading/runs/${runId}/files`, 'POST')).resolves.toMatchObject({ status: 405 });
  });

  it('reports an unknown run as 404', async () => {
    await expect(call('/trading/runs/missing/files')).resolves.toMatchObject({ status: 404 });
  });
});
