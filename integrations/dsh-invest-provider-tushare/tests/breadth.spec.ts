/**
 * 涨跌家数：按最近交易日全市场的 `pct_chg` 计数。
 *
 * @module tests/breadth
 */

import { describe, expect, it } from 'vitest';
import type { DatasetReadContext } from 'dsh-invest';
import { createTushareClient } from '../src/host/http.ts';
import { createBreadthDataset, createHeatDataset } from '../src/host/breadth.ts';
import { okEnvelope, routedPort } from './helpers.ts';

/** 读一次。 */
async function read(params: Record<string, unknown>, port: ReturnType<typeof routedPort>): Promise<unknown> {
  const dataset = createBreadthDataset({
    client: createTushareClient({}),
    environment: () => ({ TUSHARE_TOKEN: 'test-token-not-real' }),
    now: () => Date.UTC(2026, 9, 22, 4),
  });
  const ctx: DatasetReadContext = { params, port, signal: new AbortController().signal };
  return await dataset.read(ctx);
}

describe('tushare:market-breadth', () => {
  it('按 pct_chg 数涨跌平，缺失的行不计入', async () => {
    const port = routedPort({
      daily: okEnvelope(['ts_code', 'pct_chg'], [
        ['600519.SH', 2.1],
        ['000001.SZ', 0.4],
        ['300750.SZ', -1.3],
        ['600000.SH', 0],
        ['601398.SH', null],
      ]),
    });
    expect(await read({}, port)).toMatchObject({ rising: 2, falling: 1, flat: 1, total: 4 });
  });
});

it('分档保留边界、零值和总数', async () => {
  const pct = [-10, -9, -7, -5, -3, -1, -0.5, 0, 0.5, 1, 3, 5, 7, 9, 10];
  const result = await read({}, routedPort({ daily: okEnvelope(['pct_chg'], pct.map(v => [v])) })) as {
    buckets: { count: number }[];
  };
  expect(result.buckets.map(b => b.count)).toEqual([2, 1, 1, 1, 1, 1, 1, 2, 1, 1, 1, 1, 1]);
});

it('热力图按代码匹配行业，成交额转元，保留平盘', async () => {
  const port = routedPort({
    daily: okEnvelope(['ts_code', 'close', 'amount', 'pct_chg'], [['600000.SH', 12, 70, 0], ['000001.SZ', 2, 8, 3]]),
    stock_basic: okEnvelope(['ts_code', 'name', 'industry'], [['600000.SH', 'A', 'Bank']]),
  });
  const dataset = createHeatDataset({ environment: () => ({ TUSHARE_TOKEN: 'test' }) });
  expect(await dataset.read({ params: {}, port, signal: new AbortController().signal })).toEqual({
    total: 2, rows: [{ ticker: '600000', name: 'A', industry: 'Bank', amount: 70000, changePct: 0, price: 12 }],
  });
});
