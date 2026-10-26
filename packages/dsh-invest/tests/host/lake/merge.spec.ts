import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { parquetWriteFile } from 'hyparquet-writer';
import { mergeParts } from '../../../src/host/lake/compact.ts';
import { listParts, partName, seriesDir } from '../../../src/host/lake/paths.ts';
import { readSeries } from '../../../src/host/lake/read.ts';
import { bar, dataFor, type SeriesKey } from '../../../src/host/lake/types.ts';

const key: SeriesKey = { venue: 'binance', marketType: 'usdm', symbol: 'BTCUSDT', kind: 'trade', tf: '5m' };
const T0 = Date.UTC(2026, 9, 26, 0, 0, 0);
let root = '';
afterEach(async () => {
  if (root !== '') await rm(root, { recursive: true, force: true });
  root = '';
});

async function seed(count: number): Promise<void> {
  root = await mkdtemp(join(tmpdir(), 'lake-merge-'));
  const dir = seriesDir(root, key);
  await mkdir(dir, { recursive: true });
  for (let index = 0; index < count; index += 1) {
    const at = T0 + index * 300_000;
    const name = partName(at, at, index.toString(16).padStart(8, '0'));
    parquetWriteFile({ filename: join(dir, name), columnData: dataFor('trade', [bar(at, index, index, index, index)], 'binance:usdm:BTCUSDT') as never });
  }
}

describe('lake merge', () => {
  it('13 个 part 合并成 12 个且数据不丢', async () => {
    await seed(13);
    expect((await listParts(seriesDir(root, key))).length).toBe(13);
    const merged = await mergeParts({ root, maxParts: 12 }, key);
    expect(merged.length).toBe(12);
    const bars = await readSeries({ root }, key, { last: 20 });
    expect(bars.map((b) => b.close)).toEqual([...Array(13).keys()]);
  });

  it('不超过阈值不合并', async () => {
    await seed(10);
    const merged = await mergeParts({ root, maxParts: 12 }, key);
    expect(merged.length).toBe(10);
  });
});
