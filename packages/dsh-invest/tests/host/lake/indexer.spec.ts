import { mkdir, mkdtemp, rm, stat, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { parquetWriteFile } from 'hyparquet-writer';
import { afterEach, describe, expect, it } from 'vitest';
import { openLakeCache } from '../../../src/host/lake/cache.ts';
import { indexAll, indexSeries } from '../../../src/host/lake/indexer.ts';
import { instrumentKeyOf, partName, seriesDir, seriesIdOf, tailPath } from '../../../src/host/lake/paths.ts';
import { appendTail, clearTail } from '../../../src/host/lake/tail.ts';
import { bar, dataFor, TF_MS, type Bar, type LakeCache, type SeriesKey } from '../../../src/host/lake/types.ts';

const key: SeriesKey = { venue: 'binance', marketType: 'usdm', symbol: 'BTCUSDT', kind: 'trade', tf: '5m' };
const other: SeriesKey = { ...key, symbol: 'ETHUSDT' };
const TF = TF_MS[key.tf];
const T0 = Date.UTC(2026, 9, 26, 0, 0, 0);

let root = '';
let cache: LakeCache | undefined;

afterEach(async () => {
  cache?.close();
  cache = undefined;
  if (root !== '') await rm(root, { recursive: true, force: true });
  root = '';
});

async function setup(): Promise<LakeCache> {
  root = await mkdtemp(join(tmpdir(), 'lake-indexer-'));
  cache = openLakeCache({ path: join(root, '_cache', 'lake.sqlite'), lakeRoot: root, now: () => 1, warn: () => {} });
  return cache;
}

/** 索引器的依赖；`warn` 只在用例关心告警时传入。 */
function deps(warn: (message: string) => void = () => {}): { root: string; cache: LakeCache; warn: (message: string) => void } {
  if (cache === undefined) throw new Error('cache 未初始化');
  return { root, cache, warn };
}

/** 写一个真 parquet part，返回路径。 */
async function writePart(target: SeriesKey, bars: readonly Bar[]): Promise<string> {
  const dir = seriesDir(root, target);
  await mkdir(dir, { recursive: true });
  const file = join(dir, partName(bars[0]!.eventTime, bars[bars.length - 1]!.eventTime));
  parquetWriteFile({ filename: file, columnData: dataFor(target.kind, bars, instrumentKeyOf(target)) as never });
  return file;
}

/** 写一个文件名合法但内容不是 parquet 的 part，返回路径。 */
async function writeUnreadablePart(target: SeriesKey, firstTs: number, lastTs: number): Promise<string> {
  const dir = seriesDir(root, target);
  await mkdir(dir, { recursive: true });
  const file = join(dir, partName(firstTs, lastTs));
  await writeFile(file, '这不是 parquet');
  return file;
}

describe('lake 按需索引器', () => {
  it('一个带洞的 part 索引成两段（按真实 eventTime，不按文件名）', async () => {
    const lake = await setup();
    const file = await writePart(key, [bar(T0, 1, 1, 1, 1), bar(T0 + 2 * TF, 2, 2, 2, 2)]);
    const { unknown } = await indexSeries(deps(), key);
    expect(unknown).toEqual([]);
    expect(lake.partsOf(seriesIdOf(key))).toEqual([{
      file: basename(file),
      segments: [[T0, T0], [T0 + 2 * TF, T0 + 2 * TF]],
      rows: 2,
      bytes: (await stat(file)).size,
      indexedAt: expect.any(Number),
    }]);
  });

  it('已索引的 part 不重读，后出现的 part 会被补扫', async () => {
    const lake = await setup();
    const first = await writePart(key, [bar(T0, 1, 1, 1, 1)]);
    await indexSeries(deps(), key);
    // 已索引的 part 不再重读：这是「只补扫未索引 part」的直接结果，
    // 代价是 compact 同名覆盖写之后索引可能落后于文件内容（下次全量重建才修）。
    await writeFile(first, '索引之后才损坏的内容');
    const second = await writePart(key, [bar(T0 + TF, 2, 2, 2, 2)]);
    const { unknown } = await indexSeries(deps(), key);
    expect(unknown).toEqual([]);
    expect(lake.partsOf(seriesIdOf(key)).map((part) => part.file)).toEqual([basename(first), basename(second)]);
  });

  it('part 文件被删除后索引行也删除', async () => {
    const lake = await setup();
    const first = await writePart(key, [bar(T0, 1, 1, 1, 1)]);
    const second = await writePart(key, [bar(T0 + TF, 2, 2, 2, 2)]);
    await indexSeries(deps(), key);
    expect(lake.partsOf(seriesIdOf(key))).toHaveLength(2);
    await unlink(first);
    await indexSeries(deps(), key);
    expect(lake.partsOf(seriesIdOf(key)).map((part) => part.file)).toEqual([basename(second)]);
  });

  it('读不出的 parquet 记为 unknown，不写覆盖索引', async () => {
    const lake = await setup();
    const warnings: string[] = [];
    const file = await writeUnreadablePart(key, T0, T0 + 4 * TF);
    const { unknown } = await indexSeries(deps((message) => warnings.push(message)), key);
    expect(unknown).toEqual([[T0, T0 + 4 * TF]]);
    expect(lake.partsOf(seriesIdOf(key))).toEqual([]);
    expect(warnings.some((message) => message.includes(basename(file)))).toBe(true);
  });

  it('tail 的覆盖按真实 bar 计算，清空后写零值索引', async () => {
    const lake = await setup();
    await mkdir(seriesDir(root, key), { recursive: true });
    const path = tailPath(root, key);
    await appendTail(path, [bar(T0, 1, 1, 1, 1), bar(T0 + 2 * TF, 2, 2, 2, 2)]);
    const info = await stat(path);
    await indexSeries(deps(), key);
    expect(lake.tailIndex(seriesIdOf(key))).toEqual({
      segments: [[T0, T0], [T0 + 2 * TF, T0 + 2 * TF]],
      rows: 2,
      bytes: info.size,
      mtime: info.mtimeMs,
    });
    await clearTail(path);
    await indexSeries(deps(), key);
    expect(lake.tailIndex(seriesIdOf(key))).toEqual({ segments: [], rows: 0, bytes: 0, mtime: 0 });
  });

  it('indexAll 遍历所有序列目录并返回索引到的序列数', async () => {
    const lake = await setup();
    await writePart(key, [bar(T0, 1, 1, 1, 1)]);
    await writePart(other, [bar(T0, 1, 1, 1, 1)]);
    expect(await indexAll(deps())).toEqual({ indexed: 2 });
    expect(lake.partsOf(seriesIdOf(key))).toHaveLength(1);
    expect(lake.partsOf(seriesIdOf(other))).toHaveLength(1);
  });
});
