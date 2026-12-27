import { describe, expect, test, vi } from 'vitest';
import { ExecutorSessionEquityChart } from '../../src/client/components/session-equity-chart.tsx';
import type { EquityPoint } from '../../src/shared/trading/index.ts';
import { flush, mount, type Mounted } from './helpers/kit.ts';

const t = (key: string, params?: Record<string, string | number>): string => params === undefined ? key : `${key}:${Object.values(params).join(':')}`;

const point = (at: number, equity: number): EquityPoint => ({ at, equity, cash: equity, positionsValue: 0 });

const canvasOf = (view: Mounted): HTMLElement => view.query('[data-testid="session-equity-canvas"]') as HTMLElement;
const svgOf = (view: Mounted): SVGSVGElement => view.query('[data-testid="session-equity-svg"]') as SVGSVGElement;
const linePathOf = (view: Mounted): string => svgOf(view).querySelector('.dsh-invest-session-equity-line')?.getAttribute('d') ?? '';
const domainOf = (view: Mounted): { from: number; to: number } => {
  const canvas = canvasOf(view);
  return { from: Number(canvas.getAttribute('data-domain-from')), to: Number(canvas.getAttribute('data-domain-to')) };
};

const SERIES = [point(0, 1000), point(25_000, 1010), point(50_000, 1020), point(75_000, 1015), point(100_000, 1030)];

describe('ExecutorSessionEquityChart', () => {
  test('draws the account value curve as SVG and keeps the account value and four facts', () => {
    const view = mount(<ExecutorSessionEquityChart t={t} points={[point(1, 1000), point(2, 1010)]} />);
    expect(view.text()).not.toContain('$');
    expect(view.text()).toContain('1,010.00');
    expect(view.text()).toContain('+10.00');
    expect(view.text()).toContain('+1.00%');
    expect(view.text()).toContain('trading.session.equity.rangeStartLabel');
    expect(view.text()).toContain('trading.session.equity.cash');
    expect(view.text()).toContain('trading.session.equity.positions');
    expect(view.text()).toContain('trading.session.equity.rangeExtremes');
    expect(view.text()).toContain('1,010.00 / 1,000.00');
    const svg = svgOf(view);
    expect(svg).not.toBeNull();
    expect(svg.tagName.toLowerCase()).toBe('svg');
    expect(svg.getAttribute('role')).toBe('img');
    expect(linePathOf(view)).toMatch(/^M/);
    expect(svg.querySelector('.dsh-invest-session-equity-area')?.getAttribute('d')).toContain('Z');
    expect(view.query('canvas')).toBeNull();
    view.unmount();
  });

  test('shows the actual currency and waits for an account when balances cannot be added', () => {
    const points = [point(1, 1000), point(2, 1010)];
    const usdt = { accountId: 'a1', label: 'Perp', currency: 'USDT', initialCash: 900 };
    const hkd = { accountId: 'a2', label: 'HK', currency: 'HKD', initialCash: 100 };
    const view = mount(<ExecutorSessionEquityChart t={t} points={points} accounts={[usdt, hkd]} />);
    expect(view.text()).toContain('trading.session.equity.selectAccount');
    expect(view.text()).not.toContain('1,010.00');
    expect(svgOf(view)).toBeNull();
    expect(view.query('[data-testid="session-equity-guides"]')).toBeNull();
    view.rerender(<ExecutorSessionEquityChart t={t} points={points} accounts={[usdt, hkd]} account="a2" />);
    expect(view.query('[data-testid="session-equity-hero"]')?.textContent).toContain('1,010.00 HKD');
    expect(view.text()).not.toContain('$');
    expect(svgOf(view)).not.toBeNull();
    view.rerender(<ExecutorSessionEquityChart t={t} points={points} accounts={[usdt, { ...hkd, currency: null }]} />);
    expect(svgOf(view)).toBeNull();
    view.rerender(<ExecutorSessionEquityChart t={t} points={points} accounts={[usdt, { ...hkd, currency: 'USDT' }]} />);
    expect(view.query('[data-testid="session-equity-hero"]')?.textContent).toContain('1,010.00 USDT');
    expect(view.text()).not.toContain('$');
    view.unmount();
  });

  test('uses a host Menu for the account filter and hides it with a single account', async () => {
    const single = mount(<ExecutorSessionEquityChart t={t} points={[point(1, 1000), point(2, 1010)]} accounts={[{ accountId: 'a1', currency: 'USDT', label: 'Binance' }]} />);
    expect(single.query('[data-testid="session-equity-account"]')).toBeNull();
    single.unmount();

    const onAccountChange = vi.fn();
    const view = mount(
      <ExecutorSessionEquityChart
        t={t}
        points={[point(1, 1000), point(2, 1010)]}
        accounts={[{ accountId: 'a1', currency: 'USDT', label: 'Binance' }, { accountId: 'a2', currency: 'USDT', label: 'OKX' }]}
        account="a1"
        onAccountChange={onAccountChange}
      />,
    );
    expect(view.text()).toContain('Binance');
    await flush(() => { (view.query('[data-testid="session-equity-account"]') as HTMLButtonElement).click(); });
    const all = [...document.querySelectorAll('[role="menuitem"]')]
      .find((item) => item.textContent?.includes('trading.session.equity.allAccounts')) as HTMLButtonElement | undefined;
    expect(all).toBeDefined();
    await flush(() => { all!.click(); });
    expect(onAccountChange).toHaveBeenCalledWith('');
    view.unmount();
  });

  test('updates the SVG in place as points arrive', () => {
    const view = mount(<ExecutorSessionEquityChart t={t} points={[point(0, 1000), point(60_000, 1010)]} />);
    const svg = svgOf(view);
    const before = linePathOf(view);
    view.rerender(<ExecutorSessionEquityChart t={t} points={[point(0, 1000), point(60_000, 1010), point(120_000, 1020)]} />);
    expect(svgOf(view)).toBe(svg);
    expect(linePathOf(view)).not.toBe(before);
    view.unmount();
  });

  test('filters the curve to the picked range', async () => {
    const now = Date.now();
    const points = [point(now - 3 * 86_400_000, 900), point(now - 2 * 86_400_000, 950), point(now - 3_600_000, 1000), point(now, 1010)];
    const view = mount(<ExecutorSessionEquityChart t={t} points={points} />);
    expect(view.text()).toContain('1,010.00 / 900.00');
    const before = linePathOf(view);
    await flush(() => { (view.query('[data-testid="session-equity-range-1d"]') as HTMLButtonElement).click(); });
    expect(view.text()).toContain('1,010.00 / 1,000.00');
    expect(view.text()).not.toContain('1,010.00 / 900.00');
    expect(domainOf(view)).toEqual({ from: now - 3_600_000, to: now });
    expect(linePathOf(view)).not.toBe(before);
    view.unmount();
  });

  test('shows an actionable note when the picked range has fewer than two samples', async () => {
    const now = Date.now();
    const view = mount(<ExecutorSessionEquityChart t={t} points={[point(now - 13 * 86_400_000, 900), point(now - 11 * 86_400_000, 950)]} />);
    await flush(() => { (view.query('[data-testid="session-equity-range-1d"]') as HTMLButtonElement).click(); });
    expect(view.text()).toContain('trading.session.equity.emptyRange');
    expect(view.query('[data-testid="session-equity-canvas"]')).toBeNull();
    const all = [...view.queryAll('button')].find((button) => button.textContent === 'trading.session.equity.range.all') as HTMLButtonElement | undefined;
    await flush(() => { all!.click(); });
    expect(view.query('[data-testid="session-equity-canvas"]')).not.toBeNull();
    view.unmount();
  });

  test('reports live, stale and stopped from the session status', async () => {
    const now = Date.now();
    const live = mount(<ExecutorSessionEquityChart t={t} status="running" points={[point(now - 1_000, 1000), point(now, 1010)]} />);
    expect(live.query('[data-testid="session-equity-status"]')?.getAttribute('data-state')).toBe('live');
    expect(live.text()).not.toContain('trading.session.equity.updatedAt');
    live.rerender(<ExecutorSessionEquityChart t={t} status="stopped" points={[point(now - 1_000, 1000), point(now, 1010)]} />);
    expect(live.query('[data-testid="session-equity-status"]')?.getAttribute('data-state')).toBe('stopped');
    live.rerender(<ExecutorSessionEquityChart t={t} status="running" points={[point(1, 1000), point(2, 1010)]} />);
    expect(live.query('[data-testid="session-equity-status"]')?.getAttribute('data-state')).toBe('stale');
    live.unmount();
  });

  test('shows the hovered point with its time and return on pointer move', async () => {
    const view = mount(<ExecutorSessionEquityChart t={t} points={[point(0, 1000), point(60_000, 1010), point(120_000, 1020)]} />);
    expect(view.query('[data-testid="session-equity-hover"]')).toBeNull();
    const canvas = canvasOf(view);
    await flush(() => { canvas.dispatchEvent(new MouseEvent('pointermove', { bubbles: true, clientX: 300, clientY: 80 })); });
    const hover = view.query('[data-testid="session-equity-hover"]');
    expect(hover).not.toBeNull();
    expect(hover?.textContent).toContain('1,010.00');
    expect(hover?.textContent).toContain('+1.00%');
    expect(view.query('[data-testid="session-equity-hover-time"]')?.textContent).not.toBe('');
    expect(view.query('[data-testid="session-equity-latest-pill"]')).toBeNull();
    view.unmount();
  });

  test('keeps nearby axis ticks apart and always labels the zero-percent reference', () => {
    const view = mount(<ExecutorSessionEquityChart t={t} points={[point(0, 41.61), point(60_000, 42.39)]} />);
    const ys = view.queryAll('[data-testid="session-equity-value-axis"] text')
      .map((node) => Number(node.getAttribute('y')))
      .sort((left, right) => left - right);
    expect(ys.length).toBeGreaterThanOrEqual(3);
    for (let index = 1; index < ys.length; index += 1) {
      expect(ys[index]! - ys[index - 1]!).toBeGreaterThanOrEqual(10);
    }
    expect(view.query('[data-testid="session-equity-percent-axis"]')?.textContent).toContain('0.00%');
    view.unmount();
  });

  test('draws the right percent axis, the latest value pill and the trend tone', () => {
    const view = mount(<ExecutorSessionEquityChart t={t} points={[point(0, 1000), point(60_000, 1010)]} />);
    expect(svgOf(view).getAttribute('data-tone')).toBe('up');
    const percents = view.query('[data-testid="session-equity-percent-axis"]');
    expect(percents).not.toBeNull();
    expect(percents?.textContent).toContain('%');
    expect(percents?.textContent).toContain('0.00%');
    expect(view.query('[data-testid="session-equity-latest-pill"]')?.textContent).toContain('1,010.00');
    expect(view.queryAll('[data-testid="session-equity-value-axis"] text').length).toBeGreaterThanOrEqual(2);
    expect(view.queryAll('[data-testid="session-equity-value-axis"] text').length).toBeLessThanOrEqual(5);

    view.rerender(<ExecutorSessionEquityChart t={t} points={[point(0, 1000), point(60_000, 990)]} />);
    expect(svgOf(view).getAttribute('data-tone')).toBe('down');
    view.unmount();
  });

  test('zooms with the wheel and the fit button restores the full range', async () => {
    const view = mount(<ExecutorSessionEquityChart t={t} points={SERIES} />);
    const canvas = canvasOf(view);
    const initial = linePathOf(view);
    expect(domainOf(view)).toEqual({ from: 0, to: 100_000 });
    await flush(() => {
      canvas.dispatchEvent(new WheelEvent('wheel', { deltaY: -240, clientX: 300, clientY: 80, bubbles: true, cancelable: true }));
    });
    const zoomed = domainOf(view);
    expect(zoomed.from).toBeGreaterThan(0);
    expect(zoomed.to).toBeLessThan(100_000);
    expect(linePathOf(view)).not.toBe(initial);
    await flush(() => { (view.query('[data-testid="session-equity-fit"]') as HTMLButtonElement).click(); });
    expect(domainOf(view)).toEqual({ from: 0, to: 100_000 });
    expect(linePathOf(view)).toBe(initial);
    view.unmount();
  });

  test('a press shows the nearest point and double click fits the full range', async () => {
    const view = mount(<ExecutorSessionEquityChart t={t} points={SERIES} />);
    const canvas = canvasOf(view);
    await flush(() => {
      canvas.dispatchEvent(new WheelEvent('wheel', { deltaY: -240, clientX: 300, clientY: 80, bubbles: true, cancelable: true }));
    });
    expect(domainOf(view).from).toBeGreaterThan(0);
    await flush(() => {
      canvas.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, clientX: 300, clientY: 80, button: 0 }));
    });
    expect(view.query('[data-testid="session-equity-hover"]')).not.toBeNull();
    await flush(() => {
      canvas.dispatchEvent(new MouseEvent('pointerup', { bubbles: true, clientX: 300, clientY: 80 }));
      canvas.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, clientX: 300, clientY: 80 }));
    });
    expect(domainOf(view)).toEqual({ from: 0, to: 100_000 });
    view.unmount();
  });

  test('asks for older history when a drag reaches the left edge', async () => {
    const onLoadOlder = vi.fn();
    const view = mount(<ExecutorSessionEquityChart t={t} points={SERIES} hasOlder onLoadOlder={onLoadOlder} />);
    const canvas = canvasOf(view);
    await flush(() => {
      canvas.dispatchEvent(new WheelEvent('wheel', { deltaY: -240, clientX: 300, clientY: 80, bubbles: true, cancelable: true }));
    });
    expect(domainOf(view).from).toBeGreaterThan(0);
    expect(onLoadOlder).not.toHaveBeenCalled();
    await flush(() => {
      canvas.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, clientX: 100, clientY: 80, button: 0 }));
      canvas.dispatchEvent(new MouseEvent('pointermove', { bubbles: true, clientX: 500, clientY: 80 }));
      canvas.dispatchEvent(new MouseEvent('pointerup', { bubbles: true, clientX: 500, clientY: 80 }));
    });
    expect(domainOf(view).from).toBe(0);
    expect(onLoadOlder).toHaveBeenCalledTimes(1);
    view.unmount();
  });

  test('follows the latest point at the right edge and leaves a mid-history viewport alone', async () => {
    const view = mount(<ExecutorSessionEquityChart t={t} points={SERIES} />);
    const canvas = canvasOf(view);
    await flush(() => {
      canvas.dispatchEvent(new WheelEvent('wheel', { deltaY: -240, clientX: 600, clientY: 80, bubbles: true, cancelable: true }));
    });
    const right = domainOf(view);
    expect(right.to).toBe(100_000);
    view.rerender(<ExecutorSessionEquityChart t={t} points={[...SERIES, point(150_000, 1040)]} />);
    await flush(() => {});
    const followed = domainOf(view);
    expect(followed.to).toBe(150_000);
    expect(followed.to - followed.from).toBeCloseTo(right.to - right.from, 3);

    await flush(() => {
      canvas.dispatchEvent(new WheelEvent('wheel', { deltaY: -240, clientX: 300, clientY: 80, bubbles: true, cancelable: true }));
    });
    const middle = domainOf(view);
    view.rerender(<ExecutorSessionEquityChart t={t} points={[...SERIES, point(150_000, 1040), point(200_000, 1050)]} />);
    await flush(() => {});
    expect(domainOf(view)).toEqual(middle);
    view.unmount();
  });

  test('keeps a zoomed viewport when older points are prepended, and refits when it showed everything', async () => {
    const view = mount(<ExecutorSessionEquityChart t={t} points={SERIES} />);
    const canvas = canvasOf(view);
    await flush(() => {
      canvas.dispatchEvent(new WheelEvent('wheel', { deltaY: -240, clientX: 300, clientY: 80, bubbles: true, cancelable: true }));
    });
    const zoomed = domainOf(view);
    view.rerender(<ExecutorSessionEquityChart t={t} points={[point(-50_000, 980), ...SERIES]} />);
    await flush(() => {});
    expect(domainOf(view)).toEqual(zoomed);
    view.unmount();

    const all = mount(<ExecutorSessionEquityChart t={t} points={SERIES} />);
    expect(domainOf(all)).toEqual({ from: 0, to: 100_000 });
    all.rerender(<ExecutorSessionEquityChart t={t} points={[point(-50_000, 980), ...SERIES]} />);
    await flush(() => {});
    expect(domainOf(all)).toEqual({ from: -50_000, to: 100_000 });
    all.unmount();
  });

  test('draws initial capital and break-even guides, and updates them in place', () => {
    const view = mount(
      <ExecutorSessionEquityChart
        t={t}
        points={[point(1, 1000), point(2, 1010)]}
        accounts={[{ accountId: 'a1', currency: 'USDT', label: 'Paper', initialCash: 1000, fees: 2 }]}
      />,
    );
    const guides = view.queryAll('[data-testid="session-equity-guide"]');
    expect(guides).toHaveLength(2);
    expect(guides.every((guide) => guide.tagName.toLowerCase() === 'line')).toBe(true);
    expect(guides.map((guide) => Number(guide.getAttribute('data-price')))).toEqual([1000, 1002]);
    expect(Number(guides[1]!.getAttribute('y1'))).toBeLessThan(Number(guides[0]!.getAttribute('y1')));
    expect(view.text()).toContain('trading.session.equity.startingLine:1,000.00');
    expect(view.text()).toContain('trading.session.equity.breakEven:1,002.00');
    expect(view.text()).toContain('trading.session.equity.startingLineLabel');

    view.rerender(
      <ExecutorSessionEquityChart
        t={t}
        points={[point(1, 1000), point(2, 1010)]}
        accounts={[{ accountId: 'a1', currency: 'USDT', label: 'Paper', initialCash: 1000, fees: 5 }]}
      />,
    );
    expect(view.queryAll('[data-testid="session-equity-guide"]').map((guide) => Number(guide.getAttribute('data-price')))).toEqual([1000, 1005]);

    view.rerender(<ExecutorSessionEquityChart t={t} points={[point(1, 1000), point(2, 1010)]} />);
    expect(view.queryAll('[data-testid="session-equity-guide"]')).toHaveLength(1);
    expect(view.query('[data-testid="session-equity-guides"]')).toBeNull();
    expect(view.text()).toContain('trading.session.equity.rangeStartLabel');
    view.unmount();
  });

  test('shows the host-style backfill status while older pages load', async () => {
    const view = mount(<ExecutorSessionEquityChart t={t} points={[point(1, 1000), point(2, 1010)]} backfilling />);
    expect(view.text()).toContain('trading.session.equity.backfilling');
    view.rerender(<ExecutorSessionEquityChart t={t} points={[point(1, 1000), point(2, 1010)]} />);
    await flush(() => {});
    expect(view.text()).not.toContain('trading.session.equity.backfilling');
    view.unmount();
  });

  test('explains why it cannot draw instead of drawing an empty chart', async () => {
    const empty = mount(<ExecutorSessionEquityChart t={t} points={[point(1, 1000)]} />);
    expect(empty.text()).toContain('trading.session.equity.empty');
    expect(empty.query('[data-testid="session-equity-canvas"]')).toBeNull();
    expect(empty.query('[data-testid="session-equity-svg"]')).toBeNull();
    empty.unmount();

    const loading = mount(<ExecutorSessionEquityChart t={t} points={[]} loading />);
    expect(loading.text()).toContain('trading.session.equity.loading');
    loading.unmount();

    const onRetry = vi.fn();
    const failed = mount(<ExecutorSessionEquityChart t={t} points={[]} error="offline" onRetry={onRetry} />);
    expect(failed.text()).toContain('trading.session.equity.error:offline');
    (failed.query('[data-testid="session-equity-retry"]') as HTMLButtonElement).click();
    expect(onRetry).toHaveBeenCalledTimes(1);
    failed.unmount();
  });
});
