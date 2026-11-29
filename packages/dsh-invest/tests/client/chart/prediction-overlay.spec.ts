import { describe, expect, it, vi } from 'vitest';
import { predictionOverlayContribution } from '../../../src/client/chart/prediction-overlay.ts';

const rows = [
  { ticker: '561974.1', description: 'Will Vance win? · No', type: 'prediction' },
  { ticker: '561974', description: 'Will Vance win? · Yes', type: 'prediction' },
  { ticker: 'other', description: 'Other? · Yes', type: 'prediction' },
];

function apiOf(): Record<string, unknown> & { emit: ReturnType<typeof vi.fn> } {
  const emit = vi.fn();
  return {
    id: 'dsh-invest:prediction-overlay',
    symbol: 'POLYMARKET:561974.1',
    timeframe: '60',
    live: false,
    emit,
    bars: () => [{ time: 1, open: 0.3, high: 0.4, low: 0.2, close: 0.3 }],
    market: {
      symbols: vi.fn(async () => rows),
      bars: vi.fn(async ({ ticker }: { ticker: string }) => [
        { time: 1, open: 0.3, high: 0.4, low: 0.2, close: ticker === '561974' ? 0.4 : 0.1 },
      ]),
    },
    setStatus: vi.fn(),
  };
}

describe('predictionOverlayContribution', () => {
  it('画同 question 的 sibling，不重复画 selected', async () => {
    const api = apiOf();
    const instance = predictionOverlayContribution.create();
    instance.start(api as never, {});
    await vi.waitFor(() => expect(api.emit).toHaveBeenCalled());
    const output = api.emit.mock.calls[0]?.[0] as { series: Array<{ id: string; points: unknown[] }> };
    expect(output.series.map((series) => series.id)).toEqual(['dsh-invest--prediction-overlay:561974']);
    expect(output.series[0]?.points).toHaveLength(1);
    instance.stop();
  });

  it('没有 sibling 时清空叠加', async () => {
    const api = apiOf();
    api.symbol = 'BINANCE:BTCUSDT';
    const instance = predictionOverlayContribution.create();
    instance.start(api as never, {});
    await vi.waitFor(() => expect(api.emit).toHaveBeenCalled());
    expect(api.emit.mock.calls[0]?.[0]).toEqual({ series: [], paneHint: 'price' });
    instance.stop();
  });
});
