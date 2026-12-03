import { describe, expect, test, vi } from 'vitest';
import { ExecutorSessionEquityChart } from '../../src/client/components/session-equity-chart.tsx';
import { equityBarsOf } from '../../src/client/chart/equity-chart.ts';
import type { EquityPoint } from '../../src/shared/trading/index.ts';
import { flush, mount } from './helpers/kit.ts';

const t = (key: string, params?: Record<string, string | number>): string => params === undefined ? key : `${key}:${Object.values(params).join(':')}`;

const vela = vi.hoisted(() => ({
  charts: [] as Array<{
    element: HTMLElement;
    options: Record<string, unknown>;
    markets: unknown[];
    guides: Array<{ id: string; type: string; init: Record<string, unknown> }>;
    updated: string[];
    configs: unknown[];
    preset?: string;
    range: { from: number; to: number };
    ranges: Array<{ from: number; to: number }>;
    destroyed: boolean;
  }>,
  seq: 0,
}));

vi.mock('@luxalgo/vela', () => ({
  Vela: class {
    readonly element: HTMLElement;
    readonly options: Record<string, unknown>;
    readonly markets: unknown[] = [];
    readonly guides: Array<{ id: string; type: string; init: Record<string, unknown> }> = [];
    readonly updated: string[] = [];
    readonly configs: unknown[] = [];
    preset: string | undefined;
    range: { from: number; to: number } = { from: 0, to: 2 };
    readonly ranges: Array<{ from: number; to: number }> = [];
    destroyed = false;

    constructor(element: HTMLElement, options: Record<string, unknown>) {
      this.element = element;
      this.options = options;
      vela.charts.push(this);
    }

    async ready(): Promise<void> { /* 首帧立即完成 */ }

    get renderer() {
      return {
        applyConfig: (config: unknown) => {
          this.configs.push(config);
          return this;
        },
      };
    }

    async setMarket(next: unknown): Promise<void> { this.markets.push(next); }

    setVisibleRangePreset(preset: string): this { this.preset = preset; return this; }

    getVisibleRange(): { from: number; to: number } | null { return this.range; }

    setVisibleRange(range: { from: number; to: number }): this {
      this.range = range;
      this.ranges.push(range);
      return this;
    }

    drawings = {
      add: (type: string, init: Record<string, unknown>): { id: string } => {
        vela.seq += 1;
        const id = `d${vela.seq}`;
        this.guides.push({ id, type, init });
        return { id };
      },
      update: (id: string): void => { this.updated.push(id); },
      remove: (id: string): void => {
        const at = this.guides.findIndex((guide) => guide.id === id);
        if (at >= 0) this.guides.splice(at, 1);
      },
    };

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

describe('ExecutorSessionEquityChart', () => {
  test('renders agent and account filters above the curve', async () => {
    vela.charts.length = 0;
    const onAgentChange = vi.fn();
    const onAccountChange = vi.fn();
    const view = mount(
      <ExecutorSessionEquityChart
        t={t}
        points={[point(1, 1000), point(2, 1010)]}
        agents={[{ sessionId: 'agent-1', title: '主会话' }, { sessionId: 'agent-2' }]}
        accounts={[{ accountId: 'a1', label: 'Binance' }]}
        onAgentChange={onAgentChange}
        onAccountChange={onAccountChange}
      />,
    );
    const agent = view.query('[data-equity-agent]') as HTMLSelectElement;
    const account = view.query('[data-equity-account]') as HTMLSelectElement;
    expect(agent).not.toBeNull();
    expect(agent.options).toHaveLength(3);
    expect(agent.options[1]?.textContent).toBe('主会话');
    expect(agent.options[2]?.textContent).toBe('agent-2');
    expect(account?.options).toHaveLength(2);
    await flush(() => {
      agent.value = 'agent-1';
      agent.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(onAgentChange).toHaveBeenCalledWith('agent-1');
    await flush(() => {
      account.value = 'a1';
      account.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(onAccountChange).toHaveBeenCalledWith('a1');
    view.unmount();
  });

  test('mounts one Vela chart and updates it in place as points arrive', async () => {
    vela.charts.length = 0;
    const view = mount(<ExecutorSessionEquityChart t={t} points={[point(1, 1000), point(2, 1010)]} />);
    await flush(() => {});
    await flush(() => {});
    expect(vela.charts).toHaveLength(1);
    expect(vela.charts[0]!.options['priceStyle']).toBe('area');
    expect(vela.charts[0]!.options['volume']).toBe(false);
    expect(vela.charts[0]!.options['drawings']).toBe(false);
    expect(vela.charts[0]!.configs[0]).toMatchObject({
      priceScale: { currentPriceLine: true, priceLabel: true },
      grid: { vertLines: { visible: false } },
      area: { lineColor: '#4c8dff', width: 1.5 },
      series: { style: 'area' },
    });
    expect((vela.charts[0]!.options['data'] as unknown[])).toHaveLength(2);
    expect(view.query('[data-testid="session-equity-canvas"]')).not.toBeNull();
    // 标题行有最新值与区间变化。
    expect(view.text()).toContain('$1,010.00');
    expect(view.text()).toContain('+$10.00');
    // 首帧就框住全部采样点;右上角按钮再手动还原一次。
    expect(vela.charts[0]!.preset).toBe('ALL');
    await flush(() => { (view.query('[data-testid="session-equity-fit"]') as HTMLButtonElement).click(); });
    expect(vela.charts[0]!.preset).toBe('ALL');

    view.rerender(<ExecutorSessionEquityChart t={t} points={[point(1, 1000), point(2, 1010), point(3, 1020)]} />);
    await flush(() => {});
    // 轮询更新不重建实例,只换数据。
    expect(vela.charts).toHaveLength(1);
    expect(vela.charts[0]!.markets.at(-1)).toMatchObject({ data: [{ time: 1 }, { time: 2 }, { time: 3 }] });
    view.unmount();
    expect(vela.charts[0]!.destroyed).toBe(true);
  });

  test('follows the latest point only when the viewport is already at the right edge', async () => {
    vela.charts.length = 0;
    const view = mount(<ExecutorSessionEquityChart t={t} points={[point(1, 1000), point(2, 1010)]} />);
    await flush(() => {});
    await flush(() => {});
    const chart = vela.charts[0]!;
    // 用户点过图:视口从此归用户，不再自动框全部。
    view.query('[data-testid="session-equity-canvas"]')?.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    // 视口贴着最新点(且不是「看全部」):新点到达后平移同样的宽度。
    chart.range = { from: 1.5, to: 2 };
    view.rerender(<ExecutorSessionEquityChart t={t} points={[point(1, 1000), point(2, 1010), point(3, 1020)]} />);
    await flush(() => {});
    expect(chart.ranges.at(-1)).toEqual({ from: 2.5, to: 3 });

    // 用户拖到中间看历史:新点不能把视口拽走。
    const before = chart.ranges.length;
    chart.range = { from: 0.5, to: 1.2 };
    view.rerender(<ExecutorSessionEquityChart t={t} points={[point(1, 1000), point(2, 1010), point(3, 1020), point(4, 1030)]} />);
    await flush(() => {});
    expect(chart.ranges).toHaveLength(before);
    view.unmount();
  });

  test('asks for older history when panned to the left edge', async () => {
    vela.charts.length = 0;
    const onLoadOlder = vi.fn();
    const view = mount(<ExecutorSessionEquityChart t={t} points={[point(10, 1000), point(20, 1010)]} hasOlder onLoadOlder={onLoadOlder} />);
    await flush(() => {});
    await flush(() => {});
    const chart = vela.charts[0]!;
    const canvas = view.query('[data-testid="session-equity-canvas"]')!;
    canvas.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    chart.range = { from: 10, to: 12 };
    canvas.dispatchEvent(new Event('pointerup', { bubbles: true }));
    await flush(async () => { await new Promise((resolve) => setTimeout(resolve, 5)); });
    expect(onLoadOlder).toHaveBeenCalledTimes(1);
    view.unmount();
  });

  test('keeps the viewport when older points are prepended', async () => {
    vela.charts.length = 0;
    const view = mount(<ExecutorSessionEquityChart t={t} points={[point(10, 1000), point(20, 1010)]} />);
    await flush(() => {});
    await flush(() => {});
    const chart = vela.charts[0]!;
    view.query('[data-testid="session-equity-canvas"]')?.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    chart.range = { from: 15, to: 20 };
    view.rerender(<ExecutorSessionEquityChart t={t} points={[point(5, 990), point(10, 1000), point(20, 1010)]} />);
    await flush(() => {});
    expect(chart.ranges).toEqual([]);
    expect(chart.range).toEqual({ from: 15, to: 20 });
    view.unmount();
  });

  test('refits when backfill adds older points while the viewport covered the old oldest', async () => {
    vela.charts.length = 0;
    const view = mount(<ExecutorSessionEquityChart t={t} points={[point(10, 1000), point(20, 1010)]} />);
    await flush(() => {});
    await flush(() => {});
    const chart = vela.charts[0]!;
    // 用户此刻看到的是「从 10 到现在」的全部。
    chart.range = { from: 10, to: 20 };
    chart.preset = undefined;
    // 更早的点 5 到达:视口应从 5 重新框住,而不是留在 10..20。
    view.rerender(<ExecutorSessionEquityChart t={t} points={[point(5, 990), point(10, 1000), point(20, 1010)]} />);
    await flush(() => {});
    expect(chart.preset).toBe('ALL');
    view.unmount();
  });

  test('draws initial capital and break-even guides, and updates them in place', async () => {
    vela.charts.length = 0;
    vela.seq = 0;
    const view = mount(<ExecutorSessionEquityChart t={t} points={[point(1, 1000), point(2, 1010)]} startingEquity={1000} fees={2} />);
    await flush(() => {});
    await flush(() => {});
    const chart = vela.charts[0]!;
    expect(chart.guides).toHaveLength(2);
    expect(chart.guides.map((guide) => (guide.init['anchors'] as Array<{ price: number }>)[0]!.price)).toEqual([1000, 1002]);
    expect(chart.guides.every((guide) => guide.type === 'hline')).toBe(true);
    // 两条参考线都被锁定:用户不能把「初始资金」拖到别的价格。
    expect(chart.updated).toHaveLength(2);
    expect(view.text()).toContain('trading.session.equity.startingLine:$1,000.00');
    expect(view.text()).toContain('trading.session.equity.breakEven:$1,002.00');

    // 手续费变了 → 旧线移除、新线重画,不会越叠越多。
    view.rerender(<ExecutorSessionEquityChart t={t} points={[point(1, 1000), point(2, 1010)]} startingEquity={1000} fees={5} />);
    await flush(() => {});
    expect(chart.guides).toHaveLength(2);
    expect(chart.guides.map((guide) => (guide.init['anchors'] as Array<{ price: number }>)[0]!.price)).toEqual([1000, 1005]);

    // 没有初始资金就不画线,也不编一个 0。
    view.rerender(<ExecutorSessionEquityChart t={t} points={[point(1, 1000), point(2, 1010)]} />);
    await flush(() => {});
    expect(chart.guides).toHaveLength(0);
    expect(view.query('[data-testid="session-equity-guides"]')).toBeNull();
    view.unmount();
  });

  test('shows the host-style backfill status while older pages load', async () => {
    vela.charts.length = 0;
    const view = mount(<ExecutorSessionEquityChart t={t} points={[point(1, 1000), point(2, 1010)]} backfilling />);
    await flush(() => {});
    expect(view.text()).toContain('trading.session.equity.backfilling');
    view.rerender(<ExecutorSessionEquityChart t={t} points={[point(1, 1000), point(2, 1010)]} />);
    await flush(() => {});
    expect(view.text()).not.toContain('trading.session.equity.backfilling');
    view.unmount();
  });

  test('explains why it cannot draw instead of drawing an empty canvas', async () => {
    vela.charts.length = 0;
    const empty = mount(<ExecutorSessionEquityChart t={t} points={[point(1, 1000)]} />);
    expect(empty.text()).toContain('trading.session.equity.empty');
    expect(empty.query('[data-testid="session-equity-canvas"]')).toBeNull();
    expect(vela.charts).toHaveLength(0);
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
