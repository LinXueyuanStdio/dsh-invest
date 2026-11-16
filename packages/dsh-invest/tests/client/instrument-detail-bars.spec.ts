/**
 * 详情图的 bars range:历史补页必须把 Vela 的 `from`/`to` 原样交给 provider。
 */

import { describe, expect, it, vi } from 'vitest';
import type { BarRange, DataProvider, OHLCV } from '@luxalgo/vela';
import { loadDetailBars } from '../../src/client/components/instrument-detail-chart.tsx';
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
      await loadDetailBars('range-test:ABC', 'D', { from: 100, to: 200, limit: 10 });
      expect(getBars).toHaveBeenLastCalledWith('ABC', 'D', { from: 100, to: 200, limit: 10 });
      await loadDetailBars('range-test:ABC', 'D');
      expect(getBars).toHaveBeenLastCalledWith('ABC', 'D', { limit: 240 });
    } finally {
      dispose();
    }
  });
});
