/**
 * 详情图的 bars range:历史补页必须把 Vela 的 `from`/`to` 原样交给 provider。
 */

import { describe, expect, it, vi } from 'vitest';
import type { BarRange, DataProvider, OHLCV } from '@luxalgo/vela';
import { loadDetailBars } from '../../src/client/detail-bars.ts';
import { registerClientChartProvider } from '../../src/client/chart/provider-registry.ts';

function bar(time: number): OHLCV {
  return { time, open: 1, high: 2, low: 1, close: 2 };
}

describe('详情图 bars range', () => {
  it('把 from/to/limit 传给 provider,而不是永远只取最新一屏', async () => {
    const getBars = vi.fn(async (_ticker: string, _timeframe: string, _range: BarRange) => [bar(1)]);
    const provider: DataProvider = {
      info: () => ({ name: 'range-test', capabilities: { enumerate: false, stream: false, symbolInfo: false } }),
      getBars,
    };
    const dispose = registerClientChartProvider({ id: 'range-test', create: () => provider });
    try {
      await loadDetailBars({ venue: 'range-test', ticker: 'ABC' }, 'D', { from: 100, to: 200, limit: 10 });
      expect(getBars).toHaveBeenLastCalledWith('ABC', 'D', { from: 100, to: 200, limit: 10 });
      await loadDetailBars({ venue: 'range-test', ticker: 'ABC' }, 'D');
      expect(getBars).toHaveBeenLastCalledWith('ABC', 'D', { limit: 240 });
    } finally {
      dispose();
    }
  });

  it('四段 id 的 ticker 不会被截成最后一个冒号段', async () => {
    const getBars = vi.fn(async (_ticker: string) => [bar(1)]);
    const provider: DataProvider = {
      info: () => ({ name: 'canonical-test', capabilities: { enumerate: false, stream: false, symbolInfo: false } }),
      getBars,
    };
    const dispose = registerClientChartProvider({ id: 'canonical-test', create: () => provider });
    try {
      await loadDetailBars({ venue: 'canonical-test', ticker: 'BTC/USDT:USDT', market: 'linear-usdt' }, 'D');
      expect(getBars).toHaveBeenLastCalledWith('linear-usdt:BTC/USDT:USDT', 'D', expect.anything());
    } finally {
      dispose();
    }
  });
});
