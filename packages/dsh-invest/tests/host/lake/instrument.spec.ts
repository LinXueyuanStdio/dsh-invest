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
});
