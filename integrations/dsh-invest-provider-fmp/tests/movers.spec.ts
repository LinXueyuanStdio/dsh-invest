/**
 * 首页美股涨跌榜的数据集：两个活跃榜端点、Key 头、一边失败只进 unavailable。
 */

import { describe, expect, it } from 'vitest';
import type { DatasetReadContext, EgressPort } from 'dsh-invest';
import type { FmpAuth } from '../src/host/auth.ts';
import { createMoversDataset, FMP_MOVERS_DATASET } from '../src/host/movers.ts';

const auth: FmpAuth = {
  resolve: async () => 'test-key',
  refName: () => 'TEST_KEY',
};

function fakePort(handler: (url: string) => { status?: number; body?: unknown }): {
  port: EgressPort;
  calls: string[];
} {
  const calls: string[] = [];
  return {
    calls,
    port: {
      async fetchJson(url: string) {
        calls.push(url);
        const { status = 200, body } = handler(url);
        return { status, body };
      },
    },
  };
}

function read(params: Record<string, unknown>, port: EgressPort): Promise<unknown> {
  const provider = createMoversDataset({ auth });
  const ctx: DatasetReadContext = { params, port, signal: new AbortController().signal };
  return provider.read(ctx);
}

describe('fmp:movers', () => {
  it('两个方向各一次请求，行折成首页的形状', async () => {
    const fake = fakePort((url) => ({
      body: url.includes('gainers')
        ? [{ symbol: 'AAPL', name: 'Apple', price: 231.4, changesPercentage: 3.2 }]
        : [{ symbol: 'TSLA', name: 'Tesla', price: 180.2, changesPercentage: -4.1 }],
    }));
    const payload = await read({ limit: 50 }, fake.port) as {
      gainers: unknown[]; losers: unknown[];
    };
    expect(payload.gainers).toEqual([{ code: 'AAPL', name: 'Apple', price: 231.4, changePct: 3.2 }]);
    expect(payload.losers).toEqual([{ code: 'TSLA', name: 'Tesla', price: 180.2, changePct: -4.1 }]);
    expect(fake.calls).toHaveLength(2);
    expect(fake.calls.some((url) => url.includes('/biggest-gainers'))).toBe(true);
    expect(fake.calls.some((url) => url.includes('/biggest-losers'))).toBe(true);
  });

  it('一边失败时只进 unavailable，另一边照常', async () => {
    const fake = fakePort((url) => (url.includes('gainers')
      ? { status: 500, body: { error: 'boom' } }
      : { body: [{ symbol: 'TSLA', name: 'Tesla', price: 180.2, changesPercentage: -4.1 }] }));
    const payload = await read({}, fake.port) as {
      gainers: unknown[]; losers: unknown[]; unavailable?: string[];
    };
    expect(payload.gainers).toEqual([]);
    expect(payload.losers).toHaveLength(1);
    expect(payload.unavailable).toEqual(['gainers']);
  });

  it('id 是 fmp:movers', () => {
    expect(createMoversDataset({ auth }).id).toBe(FMP_MOVERS_DATASET);
  });
});
