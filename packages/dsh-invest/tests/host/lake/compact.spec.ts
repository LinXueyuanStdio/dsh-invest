import { mkdir, mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { compactSeries, thresholdReached, type CompactIO } from '../../../src/host/lake/compact.ts';
import { listParts, seriesDir, tailPath } from '../../../src/host/lake/paths.ts';
import { appendTail, readTail } from '../../../src/host/lake/tail.ts';
import { bar, type SeriesKey } from '../../../src/host/lake/types.ts';

const key: SeriesKey = { venue: 'binance', marketType: 'usdm', symbol: 'BTCUSDT', kind: 'trade', tf: '5m' };
const T0 = Date.UTC(2026, 9, 26, 0, 0, 0);
let root = '';
afterEach(async () => {
  if (root !== '') await rm(root, { recursive: true, force: true });
  root = '';
});

async function setup(): Promise<void> {
  root = await mkdtemp(join(tmpdir(), 'lake-compact-'));
  await mkdir(seriesDir(root, key), { recursive: true });
  await appendTail(tailPath(root, key), [bar(T0, 1, 2, 0, 1.5), bar(T0 + 300_000, 2, 3, 1, 2.5)]);
}

describe('lake compaction', () => {
  it('压出 part 并清空 tail，重跑返回 null', async () => {
    await setup();
    const part = await compactSeries({ root }, key);
    expect(part?.firstTs).toBe(T0);
    expect(part?.lastTs).toBe(T0 + 300_000);
    expect(await readTail(tailPath(root, key))).toEqual([]);
    expect((await listParts(seriesDir(root, key))).length).toBe(1);
    expect(await compactSeries({ root }, key)).toBeNull();
  });

  it('写入失败时 tail 原样', async () => {
    await setup();
    const io: CompactIO = {
      writeParquet: () => { throw new Error('disk full'); },
      syncFile: async () => undefined,
      rename: async () => undefined,
      unlink: async () => undefined,
    };
    await expect(compactSeries({ root, io }, key)).rejects.toThrow(/disk full/);
    expect((await readTail(tailPath(root, key))).length).toBe(2);
  });

  it('阈值：行数 / 字节 / 距上次压实 6h', () => {
    expect(thresholdReached({ rows: 2000, bytes: 1 }, 0, 10)).toBe(true);
    expect(thresholdReached({ rows: 1, bytes: 1_048_576 }, 0, 10)).toBe(true);
    expect(thresholdReached({ rows: 1, bytes: 1 }, 0, 21_600_001)).toBe(true);
    expect(thresholdReached({ rows: 1, bytes: 1 }, 21_600_000, 21_600_001)).toBe(false);
    expect(thresholdReached({ rows: 0, bytes: 0 }, 0, 99_999_999)).toBe(false);
  });

  it('同名 part 已存在时跳过写入但仍清空 tail', async () => {
    await setup();
    const first = await compactSeries({ root }, key);
    await appendTail(tailPath(root, key), [bar(T0, 1, 2, 0, 1.5), bar(T0 + 300_000, 2, 3, 1, 2.5)]);
    const again = await compactSeries({ root }, key);
    expect(again?.name).toBe(first?.name);
    expect(await readTail(tailPath(root, key))).toEqual([]);
    expect((await stat(join(seriesDir(root, key), first!.name))).size).toBeGreaterThan(0);
    expect((await readFile(join(seriesDir(root, key), first!.name))).length).toBeGreaterThan(0);
  });
});
