/**
 * 分时视图：状态文本、双轴/线/量柱/时间刻度、十字线数据窗、键盘、重试。
 *
 * @module tests/client/components/intraday-view
 */

import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { IntradayView } from '../../../src/client/components/intraday-view.tsx';
import type { VenueClock } from '../../../src/shared/venue-clock.ts';
import { translatorFor } from '../../../src/client/i18n.ts';

const mounted: Array<{ root: Root; container: HTMLElement }> = [];

afterEach(() => {
  act(() => { for (const { root } of mounted) root.unmount(); });
  for (const { container } of mounted) container.remove();
  mounted.length = 0;
  vi.unstubAllGlobals();
  localStorage.clear();
  vi.useRealTimers();
});

const CLOCK: VenueClock = {
  timezone: 'Etc/UTC',
  sessions: [{ open: '00:00', close: '23:59' }],
};

function mount(element: ReturnType<typeof createElement>): HTMLElement {
  const container = document.createElement('div');
  document.body.appendChild(container);
  let root: Root | undefined;
  act(() => {
    root = createRoot(container);
    root.render(element);
  });
  mounted.push({ root: root as Root, container });
  return container;
}

function view(clock: VenueClock | undefined, close = vi.fn()) {
  return createElement(IntradayView, {
    subject: { venue: 'v', ticker: 'T' },
    venueLabel: 'V',
    ...(clock === undefined ? {} : { clock }),
    channels: [],
    locale: 'zh',
    t: translatorFor('zh'),
    onClose: close,
  });
}

function okBars(times: readonly number[]) {
  return times.map((time, index) => ({
    time,
    open: 100 + index,
    high: 101 + index,
    low: 99 + index,
    close: 100 + index,
    volume: 10 + index,
    quoteVolume: (100 + index) * (10 + index),
  }));
}

function stubFetch(handler: (url: string) => unknown): void {
  vi.stubGlobal('fetch', vi.fn(async (input: string) => {
    const body = handler(String(input));
    if (body instanceof Error) throw body;
    return { ok: true, status: 200, json: async () => body } as never;
  }));
}

describe('IntradayView', () => {
  it('无时钟 → 该源没有分时', async () => {
    const container = mount(view(undefined));
    await act(async () => { await Promise.resolve(); });
    expect(container.textContent).toContain('该源没有分时');
  });

  it('有数据：事实/双轴/线/量柱/时间刻度', async () => {
    const now = Date.now();
    const start = now - 60_000 * 5;
    stubFetch((url) => {
      if (url.includes('timeframe=1d')) {
        return { ok: true, data: { bars: [{ time: start - 86_400_000, close: 99 }] } };
      }
      return { ok: true, data: { bars: okBars([start, start + 60_000, start + 120_000]) } };
    });
    const container = mount(view(CLOCK));
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    expect(container.querySelector('[data-testid="intraday-view"]')?.getAttribute('data-status')).toBe('ready');
    expect(container.querySelector('.dsh-invest-intraday-price')).not.toBeNull();
    expect(container.querySelector('.dsh-invest-intraday-average')).not.toBeNull();
    expect(container.querySelectorAll('.dsh-invest-intraday-volume').length).toBeGreaterThan(0);
    expect(container.querySelectorAll('.dsh-invest-intraday-grid')).toHaveLength(5);
    expect(container.textContent).toContain('均价');
    expect(container.textContent).toContain('昨收');
  });

  it('十字线：指针移动出数据窗，键盘 Esc 关闭', async () => {
    const now = Date.now();
    const start = now - 60_000 * 5;
    stubFetch((url) => {
      if (url.includes('timeframe=1d')) return { ok: true, data: { bars: [] } };
      return { ok: true, data: { bars: okBars([start, start + 60_000, start + 120_000]) } };
    });
    const container = mount(view(CLOCK));
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    const plot = container.querySelector<HTMLElement>('.dsh-invest-intraday-plot');
    expect(plot).not.toBeNull();
    plot!.getBoundingClientRect = () => ({ left: 0, top: 0, width: 640, height: 236, right: 640, bottom: 236, x: 0, y: 0, toJSON: () => ({}) });
    await act(async () => {
      plot!.dispatchEvent(new MouseEvent('pointermove', { clientX: 320, bubbles: true }));
    });
    expect(container.querySelector('.dsh-invest-intraday-tip')).not.toBeNull();
    await act(async () => {
      plot!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(container.querySelector('.dsh-invest-intraday-tip')).toBeNull();
  });

  it('空点 → 暂无分时数据', async () => {
    stubFetch(() => ({ ok: true, data: { bars: [] } }));
    const container = mount(view(CLOCK));
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    expect(container.textContent).toContain('暂无分时数据');
  });

  it('上一场：日期标 MM-DD，不标成今天', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-07T04:00:00Z')); // 周六 12:00 上海；最近一场是周五
    const start = Date.UTC(2026, 10, 6, 1, 31);
    stubFetch((url) => {
      if (url.includes('timeframe=1d')) return { ok: true, data: { bars: [{ time: start - 86_400_000, close: 99 }] } };
      return { ok: true, data: { bars: okBars([start, start + 60_000]) } };
    });
    const container = mount(view({
      timezone: 'Asia/Shanghai',
      sessions: [{ open: '09:30', close: '11:30' }, { open: '13:00', close: '15:00' }],
    }));
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    expect(container.querySelector('.dsh-invest-intraday-mode')?.textContent).toContain('11-06');
  });

  it('无昨收：不画基线/右轴，涨跌留空', async () => {
    const now = Date.now();
    const start = now - 60_000 * 5;
    stubFetch((url) => {
      if (url.includes('timeframe=1d')) return { ok: true, data: { bars: [] } };
      return { ok: true, data: { bars: okBars([start, start + 60_000]) } };
    });
    const container = mount(view(CLOCK));
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    expect(container.querySelector('.dsh-invest-intraday-baseline')).toBeNull();
    expect(container.querySelector('.dsh-invest-intraday-plot-axis.is-percent')).toBeNull();
    expect(container.textContent).toContain('昨收');
  });

  it('读取失败 → 分时不可用 + 重试', async () => {
    stubFetch(() => new Error('boom'));
    const onClose = vi.fn();
    const container = mount(view(CLOCK, onClose));
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    expect(container.textContent).toContain('分时不可用');
    const retry = [...container.querySelectorAll('button')].find((button) => button.textContent === '重试');
    expect(retry).toBeDefined();
  });
});
