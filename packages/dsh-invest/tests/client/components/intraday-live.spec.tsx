/**
 * 分时的实时接缝：ticker 只改头部，不生成/修改分钟点；bars 只按 time 合并。
 *
 * 这里把 `intraday-live` 的订阅替换成可控回调，避免真 mux；被测的是 hook 与视图
 * 对两种帧的处理边界。
 *
 * @module tests/client/components/intraday-live
 */

import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FeedBar } from '../../../src/host/feed/index.ts';
import type { StreamTicker } from '../../../src/shared/invest/stream.ts';

const handlers = vi.hoisted(() => ({
  bars: undefined as ((bar: FeedBar) => void) | undefined,
  ticker: undefined as ((ticker: StreamTicker) => void) | undefined,
  barsCalls: [] as { venue: string; ticker: string; timeframe: string }[],
  tickerCalls: [] as { venue: string; ticker: string }[],
  stops: [] as (() => void)[],
}));

vi.mock('../../../src/client/chart/intraday-live.ts', () => ({
  subscribeBars: vi.fn((subject: { venue: string; ticker: string }, onBar: (bar: FeedBar) => void) => {
    handlers.bars = onBar;
    handlers.barsCalls.push({ venue: subject.venue, ticker: subject.ticker, timeframe: '1' });
    const stop = vi.fn();
    handlers.stops.push(stop);
    return stop;
  }),
  subscribeTicker: vi.fn((subject: { venue: string; ticker: string }, onTicker: (ticker: StreamTicker) => void) => {
    handlers.ticker = onTicker;
    handlers.tickerCalls.push({ venue: subject.venue, ticker: subject.ticker });
    const stop = vi.fn();
    handlers.stops.push(stop);
    return stop;
  }),
}));

import { IntradayView } from '../../../src/client/components/intraday-view.tsx';
import { translatorFor } from '../../../src/client/i18n.ts';

const mounted: Array<{ root: Root; container: HTMLElement }> = [];

afterEach(() => {
  act(() => { for (const { root } of mounted) root.unmount(); });
  for (const { container } of mounted) container.remove();
  mounted.length = 0;
  handlers.bars = undefined;
  handlers.ticker = undefined;
  handlers.barsCalls.length = 0;
  handlers.tickerCalls.length = 0;
  handlers.stops.length = 0;
  vi.unstubAllGlobals();
  localStorage.clear();
});

const CLOCK = {
  timezone: 'Etc/UTC',
  sessions: [{ open: '00:00', close: '23:59' }],
} as const;

function mount(channels: readonly ('bars' | 'ticker')[]): HTMLElement {
  const container = document.createElement('div');
  document.body.appendChild(container);
  let root: Root | undefined;
  act(() => {
    root = createRoot(container);
    root.render(createElement(IntradayView, {
      subject: { venue: 'v', ticker: 'T' },
      venueLabel: 'V',
      clock: CLOCK,
      channels,
      locale: 'zh',
      t: translatorFor('zh'),
      onClose: vi.fn(),
    }));
  });
  mounted.push({ root: root as Root, container });
  return container;
}

function stubFetch(times: readonly number[]): void {
  vi.stubGlobal('fetch', vi.fn(async (input: string) => {
    const body = input.includes('timeframe=1d')
      ? { ok: true, data: { bars: [{ time: times[0]! - 86_400_000, close: 100 }] } }
      : {
        ok: true,
        data: {
          bars: times.map((time, index) => ({
            time,
            open: 100 + index,
            high: 101 + index,
            low: 99 + index,
            close: 100 + index,
            volume: 10,
            quoteVolume: (100 + index) * 10,
          })),
        },
      };
    return { ok: true, status: 200, json: async () => body } as never;
  }));
}

function pointCount(container: HTMLElement): number {
  const line = container.querySelector('.dsh-invest-intraday-price');
  const points = line?.getAttribute('points') ?? '';
  return points.split(' ').filter((one) => one !== '').length;
}

describe('分时实时帧', () => {
  it('ticker 只改头部价格，不改分钟点；bars 按 time 追加', async () => {
    const now = Date.now();
    const first = Math.floor(now / 60_000) * 60_000 - 60_000 * 2;
    stubFetch([first]);
    const container = mount(['bars', 'ticker']);
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    expect(handlers.bars).toBeDefined();
    expect(handlers.ticker).toBeDefined();
    expect(handlers.barsCalls[0]).toEqual({ venue: 'v', ticker: 'T', timeframe: '1' });
    expect(handlers.tickerCalls[0]).toEqual({ venue: 'v', ticker: 'T' });
    expect(pointCount(container)).toBe(1);

    await act(async () => {
      handlers.ticker!({ last: 999, prevClose: 100, open: 101, high: 102, low: 99, baseVolume: 10 } as StreamTicker);
    });
    expect(container.querySelector('.dsh-invest-intraday-price-value')?.textContent).toContain('999.00');
    expect(pointCount(container)).toBe(1);

    await act(async () => {
      handlers.bars!({ time: first + 60_000, open: 100, high: 110, low: 100, close: 110, volume: 5, quoteVolume: 550 });
    });
    expect(pointCount(container)).toBe(2);
  });

  it('没有 bars 通道时不订 bars，只订 ticker 并标实时不可用', async () => {
    const now = Date.now();
    stubFetch([Math.floor(now / 60_000) * 60_000 - 60_000]);
    const container = mount(['ticker']);
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    expect(handlers.bars).toBeUndefined();
    expect(handlers.ticker).toBeDefined();
    expect(container.textContent).toContain('实时不可用');
  });
});
