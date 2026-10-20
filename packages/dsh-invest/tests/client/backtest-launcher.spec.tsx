import type { ReactElement } from 'react';
import { describe, expect, test, vi } from 'vitest';
import { BacktestLauncher } from '../../src/client/components/backtest-launcher.tsx';
import type { TradingApi } from '../../src/client/trading-api.ts';
import type { StrategyView } from '../../src/client/trading-workspace.ts';
import { flush, mount } from './helpers/kit.ts';

/**
 * 挂一个 portal 弹层。
 *
 * 断言面必须跟着弹层落到 `document.body` 上:`mount` 返回的 container 里只剩
 * 一个空壳,而那正是 portal 契约的另一半(遮罩不能留在容器里)。
 * @param element - 待挂载的元素。
 * @returns 以 body 为范围的挂载句柄。
 */
function mountDialog(element: ReactElement) {
  const view = mount(element);
  return {
    unmount: () => { view.unmount(); },
    text: (): string => document.body.textContent ?? '',
    query: (selector: string): Element | null => document.body.querySelector(selector),
  };
}

const t = (key: string): string => key;
const strategy = {
  id: 'p1', slug: 'main', name: 'Main', portfolio: { id: 'p1' }, accounts: [{ limits: { symbolAllowlist: ['BTC/USDT'] } }],
  runs: [], dataProviderIds: ['binance'],
} as unknown as StrategyView;

function api(overrides: Record<string, unknown> = {}): TradingApi {
  return {
    async listBacktestEngines() { return [{ id: 'builtin:simple', label: 'Built-in spot', sources: ['BINANCE'], assetClasses: ['spot'], capabilities: { fees: true, slippage: true, funding: false } }]; },
    async readBars() { return [{ time: 1, open: 100, high: 110, low: 90, close: 105 }, { time: 2, open: 105, high: 115, low: 100, close: 110 }]; },
    async runBacktest() { return { engineId: 'builtin:simple', initialCash: 10000, finalEquity: 11000, pnl: 1000, pnlPct: 10, maxDrawdownPct: 1, trades: [], cost: { feeBps: 10, slippageBps: 5, fundingBps: 0, asOf: 1 } }; },
    ...overrides,
  } as unknown as TradingApi;
}

describe('BacktestLauncher', () => {
  test('portals the backtest dialog to document.body', async () => {
    // 交易页根是 container-type 容器,它因此成了 fixed 后代的包含块:
    // 遮罩留在树里就只能盖住侧栏那一栏。
    const view = mount(<BacktestLauncher t={t} api={api()} strategy={strategy} onClose={vi.fn()} />);
    await flush(() => {});
    expect(view.container.querySelector('[role="dialog"]')).toBeNull();
    expect(document.body.querySelector('[role="dialog"]')).not.toBeNull();
    view.unmount();
    expect(document.body.querySelector('[role="dialog"]')).toBeNull();
  });

  test('runs a backtest with the registered engine and shows the result', async () => {
    const run = vi.fn(async () => ({ engineId: 'builtin:simple', initialCash: 10000, finalEquity: 11000, pnl: 1000, pnlPct: 10, maxDrawdownPct: 1, trades: [], cost: { feeBps: 10, slippageBps: 5, fundingBps: 0, asOf: 1 } }));
    const view = mountDialog(<BacktestLauncher t={t} api={api({ runBacktest: run })} strategy={strategy} onClose={vi.fn()} />);
    await flush(() => {});
    expect(view.text()).toContain('Built-in spot');
    await flush(() => { (view.query('.dsh-invest-backtest-form button') as HTMLButtonElement).click(); });
    expect(run).toHaveBeenCalled();
    expect(view.text()).toContain('trading.backtest.finalEquity');
    view.unmount();
  });

  test('disables the action when no engine covers the sources', async () => {
    const view = mountDialog(<BacktestLauncher t={t} api={api({ async listBacktestEngines() { return []; } })} strategy={strategy} onClose={vi.fn()} />);
    await flush(() => {});
    expect(view.text()).toContain('trading.backtest.noEngine');
    expect((view.query('.dsh-invest-backtest-form button') as HTMLButtonElement).disabled).toBe(true);
    view.unmount();
  });

  test('disables on missing engine/list/cash and shows a negative result', async () => {
    const noList = mountDialog(<BacktestLauncher t={t} api={{ async readBars() { return []; }, async runBacktest() { return {}; } } as unknown as TradingApi} strategy={strategy} onClose={vi.fn()} />);
    await flush(() => {});
    expect((noList.query('.dsh-invest-backtest-form button') as HTMLButtonElement).disabled).toBe(true);
    noList.unmount();

    const noRun = mountDialog(<BacktestLauncher t={t} api={{ async listBacktestEngines() { return []; }, async readBars() { return []; } } as unknown as TradingApi} strategy={strategy} onClose={vi.fn()} />);
    await flush(() => {});
    expect((noRun.query('.dsh-invest-backtest-form button') as HTMLButtonElement).disabled).toBe(true);
    noRun.unmount();

    const noCash = mountDialog(<BacktestLauncher t={t} api={api()} strategy={strategy} onClose={vi.fn()} />);
    await flush(() => {});
    const cash = noCash.query('.dsh-invest-backtest-form input') as HTMLInputElement;
    await flush(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(cash, '0');
      cash.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect((noCash.query('.dsh-invest-backtest-form button') as HTMLButtonElement).disabled).toBe(true);
    noCash.unmount();

    const negative = mountDialog(<BacktestLauncher t={t} api={api({ async runBacktest() { return { engineId: 'builtin:simple', initialCash: 1, finalEquity: 0.5, pnl: -0.5, pnlPct: -50, maxDrawdownPct: 1, trades: [], cost: {} }; } })} strategy={strategy} onClose={vi.fn()} />);
    await flush(() => {});
    await flush(() => { (negative.query('.dsh-invest-backtest-form button') as HTMLButtonElement).click(); });
    expect(negative.query('[data-tone="down"]')).not.toBeNull();
    negative.unmount();
  });

  test('shows no engine when sources are uncovered and handles a missing instrument', async () => {
    const uncovered = mountDialog(<BacktestLauncher t={t} api={api({ async listBacktestEngines() { return []; } })} strategy={strategy} onClose={vi.fn()} />);
    await flush(() => {});
    expect(uncovered.text()).toContain('trading.backtest.noEngine');
    uncovered.unmount();
    const noSources = { ...strategy, dataProviderIds: [] } as unknown as StrategyView;
    const noSourceView = mountDialog(<BacktestLauncher t={t} api={api()} strategy={noSources} onClose={vi.fn()} />);
    await flush(() => {});
    expect(noSourceView.query('.dsh-invest-backtest-facts select')).not.toBeNull();
    noSourceView.unmount();
    const noInstrument = { ...strategy, accounts: [{ limits: { symbolAllowlist: [] } }] } as unknown as StrategyView;
    const bare = mountDialog(<BacktestLauncher t={t} api={api()} strategy={noInstrument} onClose={vi.fn()} />);
    await flush(() => {});
    expect((bare.query('.dsh-invest-backtest-form button') as HTMLButtonElement).disabled).toBe(true);
    bare.unmount();
  });

  test('shows the running state while bars are pending and stringifies list errors', async () => {
    let release: ((bars: unknown[]) => void) | undefined;
    const pending = mountDialog(<BacktestLauncher t={t} api={api({ async readBars() { return new Promise((resolve) => { release = resolve; }); } })} strategy={strategy} onClose={vi.fn()} />);
    await flush(() => {});
    await flush(() => { (pending.query('.dsh-invest-backtest-form button') as HTMLButtonElement).click(); });
    expect(pending.text()).toContain('trading.backtest.running');
    release!([{ time: 1, open: 1, high: 1, low: 1, close: 1 }, { time: 2, open: 1, high: 1, low: 1, close: 1 }]);
    await flush(() => {});
    pending.unmount();
    const broken = mountDialog(<BacktestLauncher t={t} api={api({ async listBacktestEngines() { throw 'engine down'; } })} strategy={strategy} onClose={vi.fn()} />);
    await flush(() => {});
    expect(broken.text()).toContain('engine down');
    broken.unmount();
  });

  test('surfaces engine and bar failures', async () => {
    const view = mountDialog(<BacktestLauncher t={t} api={api({ async listBacktestEngines() { throw new Error('offline'); } })} strategy={strategy} onClose={vi.fn()} />);
    await flush(() => {});
    expect(view.text()).toContain('offline');
    view.unmount();
    const bars = mountDialog(<BacktestLauncher t={t} api={api({ async readBars() { throw 'no bars'; } })} strategy={strategy} onClose={vi.fn()} />);
    await flush(() => {});
    await flush(() => { (bars.query('.dsh-invest-backtest-form button') as HTMLButtonElement).click(); });
    expect(bars.text()).toContain('no bars');
    bars.unmount();
  });
});
