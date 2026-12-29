import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import type { TradeArchive } from '../../../src/shared/lake/driver.ts';
import { openLakeCache } from '../../../src/host/lake/cache.ts';
import { tradePages } from '../../../src/host/lake/trades.ts';
import { createVenueRegistry } from '../../../src/host/lake/venues/registry.ts';
import { createLakeVenueService } from '../../../src/host/lake/venues/service.ts';
import { cleanupTempLakes, fakeBars, tempLake } from './helpers.ts';

const day = 86_400_000;
const first = Date.UTC(2025, 0, 14);
const now = () => first + 5 * day;
const query = { venue: 'exchange', market: 'spot', ticker: 'A/B', from: first + day - 1, to: first + day + 1 };
const tick = (timestamp: number) => ({ timestamp, price: 2, amount: 1, side: 'buy' as const });
const bytes = Buffer.from('original');
const sha256 = createHash('sha256').update(bytes).digest('hex');
let cache: ReturnType<typeof openLakeCache> | undefined;

afterEach(async () => {
  cache?.close();
  cache = undefined;
  await cleanupTempLakes();
});

async function setup() {
  const root = await tempLake();
  const registry = createVenueRegistry();
  const service = createLakeVenueService(registry, () => undefined);
  const download = vi.fn<TradeArchive['download']>().mockResolvedValue({ bytes, sha256 });
  const trades: TradeArchive = {
    symbol: () => 'AB', download,
    async *decode(_, start) { yield [tick(start), tick(start + 1), tick(start + day - 1)]; },
  };
  const bars = fakeBars('exchange', ['spot']);
  service.registerMany!(() => [{ ...bars, bars, trades }]);
  cache = openLakeCache({ path: join(root, '_cache', 'lake.sqlite'), lakeRoot: root, now, warn() {} });
  const deps = { root, registry, cache, readOnly: () => false, now };
  const recent = vi.fn(async () => [tick(now() - 1), tick(now()), tick(now() + 1)]);
  async function read(range = query) {
    const rows = [];
    for await (const page of tradePages(deps, range, recent)) rows.push(...page);
    return rows;
  }
  const path = join(root, 'exchange', 'spot', 'AB', 'trades', '2025-01-14.zip');
  return { deps, path, download, recent, read };
}

it('注册驱动后跨日按半开区间回放，并发只下载一次，索引不重复计数', async () => {
  const { deps, download, recent, read } = await setup();
  const rows = [tick(first + day - 1), tick(first + day)];
  expect(await Promise.all([read(), read()])).toEqual([rows, rows]);
  expect(download.mock.calls).toEqual([['AB', '2025-01-14'], ['AB', '2025-01-15']]);
  expect(recent).not.toHaveBeenCalled();
  expect(deps.cache.tradeStorage()).toEqual([{ venue: 'exchange', marketType: 'spot', days: 2, bytes: bytes.length * 2 }]);
  deps.readOnly = () => true;
  expect(await read()).toEqual(rows);
});

it('损坏归档在只读时拒绝回放，恢复写锁后按需修复', async () => {
  const { deps, path, download, read } = await setup();
  await read();
  await writeFile(path, 'broken');
  deps.readOnly = () => true;
  await expect(read()).rejects.toThrow('只读');
  deps.readOnly = () => false;
  await read();
  expect(await readFile(path)).toEqual(bytes);
  expect(download).toHaveBeenCalledTimes(3);
});

it('校验失败和历史缺档均不落盘、不回退到近期快照', async () => {
  const { deps, path, download, recent, read } = await setup();
  download.mockResolvedValueOnce({ bytes, sha256: '0'.repeat(64) }).mockResolvedValueOnce(undefined);
  await expect(read()).rejects.toThrow('SHA-256');
  await expect(read()).rejects.toThrow('2025-01-14');
  await expect(readFile(path)).rejects.toMatchObject({ code: 'ENOENT' });
  expect(deps.cache.tradeStorage()).toEqual([]);
  expect(recent).not.toHaveBeenCalled();
});

it('跨入今天时快照只补归档之后的区间，不重复计算午夜前成交', async () => {
  const { read, recent, download } = await setup();
  expect(await read({ ...query, from: now() - 1, to: now() + 1 })).toEqual([tick(now() - 1), tick(now())]);
  expect(recent).toHaveBeenCalledOnce();
  expect(download).toHaveBeenCalledOnce();
});
