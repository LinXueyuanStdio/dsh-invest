import { describe, expect, test, vi } from 'vitest';
import { RunEquityChart } from '../../src/client/components/run-equity-chart.tsx';
import { equityBarsOf } from '../../src/client/chart/equity-chart.ts';
import type { EquityPoint } from '../../src/shared/trading/index.ts';
import { flush, mount } from './helpers/kit.ts';

const t = (key: string, params?: Record<string, string | number>): string => params === undefined ? key : `${key}:${String(params['message'])}`;

const vela = vi.hoisted(() => ({
  charts: [] as Array<{
    element: HTMLElement;
    options: Record<string, unknown>;
    markets: unknown[];
    destroyed: boolean;
  }>,
}));

vi.mock('@luxalgo/vela', () => ({
  Vela: class {
    readonly element: HTMLElement;
    readonly options: Record<string, unknown>;
    readonly markets: unknown[] = [];
    destroyed = false;

    constructor(element: HTMLElement, options: Record<string, unknown>) {
      this.element = element;
      this.options = options;
      vela.charts.push(this);
    }

    async ready(): Promise<void> { /* 首帧立即完成 */ }

    async setMarket(next: unknown): Promise<void> { this.markets.push(next); }

    destroy(): void { this.destroyed = true; }
  },
}));

const point = (at: number, equity: number): EquityPoint => ({ at, equity, cash: equity, positionsValue: 0 });

describe('equityBarsOf', () => {
  test('sorts, dedupes timestamps and refuses a one-point line', () => {
    expect(equityBarsOf([point(2, 10), point(1, 9)])).toEqual([
      { time: 1, open: 9, high: 9, low: 9, close: 9 },
      { time: 2, open: 10, high: 10, low: 10, close: 10 },
    ]);
    // 同一毫秒的两个点不能共用一个 x:后一个挪到 +1ms,不丢点。
    expect(equityBarsOf([point(1, 9), point(1, 10)]).map((bar) => bar.time)).toEqual([1, 2]);
    // 非有限点跳过;少于两个有效点画不出线。
    expect(equityBarsOf([point(1, 9), point(2, Number.NaN)])).toEqual([]);
  });
});

describe('RunEquityChart', () => {
  test('mounts one Vela chart and updates it in place as points arrive', async () => {
    vela.charts.length = 0;
    const view = mount(<RunEquityChart t={t} points={[point(1, 1000), point(2, 1010)]} />);
    await flush(() => {});
    await flush(() => {});
    expect(vela.charts).toHaveLength(1);
    expect(vela.charts[0]!.options['priceStyle']).toBe('area');
    expect(vela.charts[0]!.options['volume']).toBe(false);
    expect(vela.charts[0]!.options['drawings']).toBe(false);
    expect((vela.charts[0]!.options['data'] as unknown[])).toHaveLength(2);
    expect(view.query('[data-testid="run-equity-canvas"]')).not.toBeNull();
    // 标题行有最新值与区间变化。
    expect(view.text()).toContain('$1,010.00');
    expect(view.text()).toContain('+$10.00');

    view.rerender(<RunEquityChart t={t} points={[point(1, 1000), point(2, 1010), point(3, 1020)]} />);
    await flush(() => {});
    // 轮询更新不重建实例,只换数据。
    expect(vela.charts).toHaveLength(1);
    expect(vela.charts[0]!.markets.at(-1)).toMatchObject({ data: [{ time: 1 }, { time: 2 }, { time: 3 }] });
    view.unmount();
    expect(vela.charts[0]!.destroyed).toBe(true);
  });

  test('explains why it cannot draw instead of drawing an empty canvas', async () => {
    vela.charts.length = 0;
    const empty = mount(<RunEquityChart t={t} points={[point(1, 1000)]} />);
    expect(empty.text()).toContain('trading.run.equity.empty');
    expect(empty.query('[data-testid="run-equity-canvas"]')).toBeNull();
    expect(vela.charts).toHaveLength(0);
    empty.unmount();

    const unsupported = mount(<RunEquityChart t={t} points={[]} unsupported />);
    expect(unsupported.text()).toContain('trading.run.equity.unavailable');
    unsupported.unmount();

    const loading = mount(<RunEquityChart t={t} points={[]} loading />);
    expect(loading.text()).toContain('trading.run.equity.loading');
    loading.unmount();

    const onRetry = vi.fn();
    const failed = mount(<RunEquityChart t={t} points={[]} error="offline" onRetry={onRetry} />);
    expect(failed.text()).toContain('trading.run.equity.error:offline');
    (failed.query('[data-testid="run-equity-retry"]') as HTMLButtonElement).click();
    expect(onRetry).toHaveBeenCalledTimes(1);
    failed.unmount();
  });
});
