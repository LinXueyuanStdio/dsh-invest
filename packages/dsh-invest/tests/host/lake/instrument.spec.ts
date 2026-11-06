import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  instrumentFileOf, readIndex, readInstrument, writeIndex, writeInstrument,
} from '../../../src/host/lake/instrument.ts';
import type { SeriesKey } from '../../../src/host/lake/types.ts';

const key: SeriesKey = { venue: 'binance', marketType: 'usdm', symbol: 'BTCUSDT', kind: 'trade', tf: '5m' };
let root = '';
afterEach(async () => {
  if (root !== '') await rm(root, { recursive: true, force: true });
  root = '';
});

const file = {
  schemaVersion: 1 as const,
  instrumentId: 'binance:usdm:BTCUSDT',
  venue: 'binance',
  marketType: 'usdm',
  symbol: 'BTCUSDT',
  status: 'TRADING',
  tickSize: 0.1,
  listings: [{ validFrom: 1_577_836_800_000 }],
};

describe('lake instrument', () => {
  it('写入可读回', async () => {
    root = await mkdtemp(join(tmpdir(), 'lake-inst-'));
    await writeInstrument(root, file);
    expect(await readInstrument(root, key)).toEqual(file);
  });

  it('结构校验拒绝缺 listings', () => {
    expect(instrumentFileOf({ ...file, listings: undefined })).toBeUndefined();
    expect(instrumentFileOf(file)).toBeDefined();
  });

  it('名录索引往返', async () => {
    root = await mkdtemp(join(tmpdir(), 'lake-inst-'));
    expect(await readIndex(root)).toBeUndefined();
    await writeIndex(root, { fetchedAt: 1, instruments: [file] });
    expect((await readIndex(root))?.instruments).toHaveLength(1);
  });

  /*
   * 索引在真实湖上是几十 MB：读面每几秒轮询一次，重复解析会反复分配几百 MB。
   * 记忆按文件身份失效，所以「重写后必须读到新内容」这条不能破。
   */
  it('名录索引按文件身份记忆：同一份不重解析，重写后读到新内容', async () => {
    root = await mkdtemp(join(tmpdir(), 'lake-inst-'));
    await writeIndex(root, { fetchedAt: 1, instruments: [file] });
    const first = await readIndex(root);
    const again = await readIndex(root);
    expect(again).toBe(first);

    await writeIndex(root, { fetchedAt: 2, instruments: [file, { ...file, instrumentId: 'binance:usdm:ETHUSDT', symbol: 'ETHUSDT' }] });
    const rebuilt = await readIndex(root);
    expect(rebuilt?.fetchedAt).toBe(2);
    expect(rebuilt?.instruments).toHaveLength(2);
  });
});
