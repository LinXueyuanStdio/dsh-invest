import type { ReactElement } from 'react';
import { describe, expect, test, vi } from 'vitest';
import { RunLauncher } from '../../src/client/components/run-launcher.tsx';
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
    queryAll: (selector: string): Element[] => [...document.body.querySelectorAll(selector)],
  };
}

const t = (key: string): string => key;

const ENGINE = {
  id: 'builtin:simple', label: 'Built-in spot', sources: ['BINANCE', 'BINANCE_TESTNET'],
  assetClasses: ['spot'], capabilities: { fees: true, slippage: true, funding: false },
};
const BARS = [{ time: 1, open: 100, high: 110, low: 90, close: 105 }, { time: 2, open: 105, high: 115, low: 100, close: 110 }];
const RESULT = {
  engineId: 'builtin:simple', initialCash: 10000, finalEquity: 11000, pnl: 1000, pnlPct: 10,
  maxDrawdownPct: 1, trades: [], cost: { feeBps: 10, slippageBps: 5, fundingBps: 0, asOf: 1 },
};

function account(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 'a1', label: 'Paper', executorId: 'paper', mode: 'paper',
    limits: { symbolAllowlist: ['BTC/USDT'] }, defaultRiskMode: 'autonomous', riskPolicyIds: [],
    createdAt: 1, updatedAt: 1,
    ...overrides,
  };
}

function strategyOf(overrides: Record<string, unknown> = {}): StrategyView {
  return {
    id: 'p1', slug: 'main', name: 'Main', portfolio: { id: 'p1' },
    accounts: [account(), account({ id: 'a2', label: 'Binance testnet', mode: 'testnet', defaultRiskMode: 'human-approval' })],
    runs: [], dataProviderIds: ['binance'],
    ...overrides,
  } as unknown as StrategyView;
}

function api(overrides: Record<string, unknown> = {}): TradingApi {
  return {
    async listBacktestEngines() { return [ENGINE]; },
    async estimateBacktest() { return { feeBps: 10, slippageBps: 5, fundingBps: 0, asOf: 1 }; },
    async readBars() { return BARS; },
    async runBacktest() { return RESULT; },
    async createRun() { return { id: 'run-new' }; },
    async startRun() { return { id: 'run-new' }; },
    ...overrides,
  } as unknown as TradingApi;
}

describe('RunLauncher', () => {
  test('portals the dialog to document.body and starts in backtest mode', async () => {
    // 交易页根是 container-type 容器,它因此成了 fixed 后代的包含块:
    // 遮罩留在树里就只能盖住侧栏那一栏。
    const view = mount(<RunLauncher t={t} api={api()} strategy={strategyOf()} onClose={vi.fn()} onStarted={vi.fn()} />);
    await flush(() => {});
    expect(view.container.querySelector('[role="dialog"]')).toBeNull();
    expect(document.body.querySelector('[role="dialog"]')).not.toBeNull();
    // 默认回测:用户故事 7 的入口靠这一条保持可用。
    expect(document.body.querySelector('[data-mode="backtest"]')?.getAttribute('aria-pressed')).toBe('true');
    expect(document.body.querySelector('[data-mode="live"]')?.getAttribute('aria-pressed')).toBe('false');
    view.unmount();
    expect(document.body.querySelector('[role="dialog"]')).toBeNull();
  });

  test('Escape asks to close while idle', async () => {
    const onClose = vi.fn();
    const view = mountDialog(<RunLauncher t={t} api={api()} strategy={strategyOf()} onClose={onClose} onStarted={vi.fn()} />);
    await flush(() => {});
    await flush(() => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); });
    expect(onClose).toHaveBeenCalledTimes(1);
    view.unmount();
  });

  test('honours the mode prop as the initial mode', async () => {    const view = mountDialog(<RunLauncher t={t} api={api()} strategy={strategyOf()} mode="live" onClose={vi.fn()} onStarted={vi.fn()} />);
    await flush(() => {});
    expect(view.query('[data-mode="live"]')?.getAttribute('aria-pressed')).toBe('true');
    expect(view.query('.dsh-invest-run-accounts')).not.toBeNull();
    expect(view.query('.dsh-invest-backtest-form')).toBeNull();
    view.unmount();
  });

  test('switches to live, picks an account and starts the created run', async () => {
    const createRun = vi.fn(async () => ({ id: 'run-new' }));
    const startRun = vi.fn(async () => ({ id: 'run-new' }));
    const onStarted = vi.fn();
    const view = mountDialog(<RunLauncher t={t} api={api({ createRun, startRun })} strategy={strategyOf()} onClose={vi.fn()} onStarted={onStarted} />);
    await flush(() => {});
    // 回测面板先出现;切到 live 后只剩账户 chips。
    expect(view.query('.dsh-invest-backtest-form')).not.toBeNull();
    await flush(() => { (view.query('[data-mode="live"]') as HTMLButtonElement).click(); });
    expect(view.query('[data-mode="live"]')?.getAttribute('aria-pressed')).toBe('true');
    expect(view.query('.dsh-invest-backtest-form')).toBeNull();
    expect(view.queryAll('.dsh-invest-run-account')).toHaveLength(2);
    expect(view.query('[data-account="a1"]')?.getAttribute('aria-pressed')).toBe('true');
    // paper / testnet 不需要实盘确认:勾选框根本不出现。
    expect(view.query('[data-testid="run-live-approval"]')).toBeNull();
    // live 的校验只有账户这一项:实盘不需要回测引擎。
    expect(view.query('[data-check="engine"]')).toBeNull();
    expect(view.query('[data-check="account"]')?.getAttribute('data-ok')).toBe('true');

    await flush(() => { (view.query('[data-account="a2"]') as HTMLButtonElement).click(); });
    expect(view.query('[data-account="a2"]')?.getAttribute('aria-pressed')).toBe('true');
    expect(view.query('[data-account="a1"]')?.getAttribute('aria-pressed')).toBe('false');

    await flush(() => { (view.query('.dsh-invest-run-start') as HTMLButtonElement).click(); });
    expect(createRun).toHaveBeenCalledWith({ portfolioId: 'p1', accountId: 'a2', name: 'Main · Run 1', riskMode: 'human-approval' });
    expect(startRun).toHaveBeenCalledWith('run-new');
    expect(onStarted).toHaveBeenCalledWith('run-new');
    view.unmount();
  });

  /*
   * 实盘 + 自动模式:host 要求 `allowed-once`(一次人类明确确认),否则启动必然失败,
   * 只留下一条占着账户的 `created` Run。所以确认是勾选出来的,不是默认值。
   */
  test('requires an explicit live-autonomous confirmation before starting', async () => {
    const createRun = vi.fn(async () => ({ id: 'run-live' }));
    const startRun = vi.fn(async () => ({ id: 'run-live' }));
    const onStarted = vi.fn();
    const live = strategyOf({ accounts: [account({ id: 'lv', label: 'Live', mode: 'live', defaultRiskMode: 'autonomous' })] });
    const view = mountDialog(<RunLauncher t={t} api={api({ createRun, startRun })} strategy={live} mode="live" onClose={vi.fn()} onStarted={onStarted} />);
    await flush(() => {});
    const start = view.query('.dsh-invest-run-start') as HTMLButtonElement;
    expect(view.query('[data-testid="run-live-approval"]')).not.toBeNull();
    expect(view.text()).toContain('trading.run.confirmLive');
    // 没勾选:按钮禁用,点了也不该建出一条 Run。
    expect(start.disabled).toBe(true);
    await flush(() => { start.click(); });
    expect(createRun).not.toHaveBeenCalled();
    expect(startRun).not.toHaveBeenCalled();

    await flush(() => { (view.query('[data-testid="run-live-approval"]') as HTMLInputElement).click(); });
    expect(start.disabled).toBe(false);
    await flush(() => { start.click(); });
    expect(createRun).toHaveBeenCalledWith({ portfolioId: 'p1', accountId: 'lv', name: 'Main · Run 1', riskMode: 'autonomous' });
    expect(startRun).toHaveBeenCalledWith('run-live', 'allowed-once');
    expect(onStarted).toHaveBeenCalledWith('run-live');
    view.unmount();
  });

  test('keeps the dialog open with the error when create or start fails', async () => {
    const onStarted = vi.fn();
    const createFailed = mountDialog(<RunLauncher t={t} api={api({ async createRun() { throw new Error('create down'); } })} strategy={strategyOf()} onClose={vi.fn()} onStarted={onStarted} />);
    await flush(() => {});
    await flush(() => { (createFailed.query('[data-mode="live"]') as HTMLButtonElement).click(); });
    await flush(() => { (createFailed.query('.dsh-invest-run-start') as HTMLButtonElement).click(); });
    expect(createFailed.text()).toContain('create down');
    expect(createFailed.query('[role="dialog"]')).not.toBeNull();
    expect(onStarted).not.toHaveBeenCalled();
    createFailed.unmount();

    const startFailed = mountDialog(<RunLauncher t={t} api={api({ async startRun() { throw 'start down'; } })} strategy={strategyOf()} onClose={vi.fn()} onStarted={onStarted} />);
    await flush(() => {});
    await flush(() => { (startFailed.query('[data-mode="live"]') as HTMLButtonElement).click(); });
    await flush(() => { (startFailed.query('.dsh-invest-run-start') as HTMLButtonElement).click(); });
    expect(startFailed.text()).toContain('start down');
    expect(startFailed.query('[role="dialog"]')).not.toBeNull();
    expect(onStarted).not.toHaveBeenCalled();
    startFailed.unmount();
  });

  test('shows the starting state while create is pending', async () => {
    let release: ((run: unknown) => void) | undefined;
    const view = mountDialog(<RunLauncher t={t} api={api({ async createRun() { return new Promise((resolve) => { release = resolve; }); } })} strategy={strategyOf()} mode="live" onClose={vi.fn()} onStarted={vi.fn()} />);
    await flush(() => {});
    await flush(() => { (view.query('.dsh-invest-run-start') as HTMLButtonElement).click(); });
    expect(view.text()).toContain('trading.run.starting');
    expect((view.query('.dsh-invest-run-start') as HTMLButtonElement).disabled).toBe(true);
    release!({ id: 'run-new' });
    await flush(() => {});
    view.unmount();
  });

  test('disables live start without an account and explains the empty state', async () => {
    const view = mountDialog(<RunLauncher t={t} api={api()} strategy={strategyOf({ accounts: [] })} mode="live" onClose={vi.fn()} onStarted={vi.fn()} />);
    await flush(() => {});
    expect(view.queryAll('.dsh-invest-run-account')).toHaveLength(0);
    expect(view.text()).toContain('trading.run.empty');
    expect(view.query('[data-check="account"]')?.getAttribute('data-ok')).toBe('false');
    expect(view.text()).toContain('trading.run.check.noAccount');
    expect((view.query('.dsh-invest-run-start') as HTMLButtonElement).disabled).toBe(true);
    view.unmount();
  });

  test('renders validation rows and shows fees from the estimate', async () => {
    const estimateBacktest = vi.fn(async () => ({ feeBps: 10, slippageBps: 5, fundingBps: 0, asOf: 1 }));
    const view = mountDialog(<RunLauncher t={t} api={api({ estimateBacktest })} strategy={strategyOf()} onClose={vi.fn()} onStarted={vi.fn()} />);
    await flush(() => {});
    expect(view.query('[data-check="engine"]')?.getAttribute('data-ok')).toBe('true');
    expect(view.query('[data-check="engine"]')?.textContent).toContain('Built-in spot');
    expect(view.query('[data-check="source"]')).not.toBeNull();
    expect(view.query('[data-check="account"]')).not.toBeNull();
    expect(view.query('[data-check="instrument"]')?.getAttribute('data-ok')).toBe('true');
    expect(view.query('[data-metric="fee"]')?.textContent).toContain('10 bps');
    expect(view.query('[data-metric="slippage"]')?.textContent).toContain('5 bps');
    expect(estimateBacktest).toHaveBeenCalledWith({ sources: ['BINANCE'] });
    view.unmount();
  });

  test('asks the engine for a new estimate when the source changes', async () => {
    const estimateBacktest = vi.fn(async () => ({ feeBps: 10, slippageBps: 5, fundingBps: 0, asOf: 1 }));
    const view = mountDialog(<RunLauncher t={t} api={api({ estimateBacktest })} strategy={strategyOf()} onClose={vi.fn()} onStarted={vi.fn()} />);
    await flush(() => {});
    const select = view.query('[data-check="source"] select') as HTMLSelectElement;
    await flush(() => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(select, 'BINANCE_TESTNET');
      select.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(estimateBacktest).toHaveBeenCalledTimes(2);
    expect(estimateBacktest).toHaveBeenLastCalledWith({ sources: ['BINANCE_TESTNET'] });
    view.unmount();
  });

  test('renders em dashes when the host cannot estimate and when no engine covers the sources', async () => {
    const noEstimate = mountDialog(<RunLauncher t={t} api={api({ estimateBacktest: undefined })} strategy={strategyOf()} onClose={vi.fn()} onStarted={vi.fn()} />);
    await flush(() => {});
    expect(noEstimate.query('[data-metric="fee"]')?.textContent).toContain('—');
    expect(noEstimate.query('[data-metric="slippage"]')?.textContent).toContain('—');
    noEstimate.unmount();

    const noEngine = mountDialog(<RunLauncher t={t} api={api({ async listBacktestEngines() { return []; } })} strategy={strategyOf()} onClose={vi.fn()} onStarted={vi.fn()} />);
    await flush(() => {});
    expect(noEngine.query('[data-check="engine"]')?.getAttribute('data-ok')).toBe('false');
    expect(noEngine.text()).toContain('trading.backtest.noEngine');
    expect(noEngine.query('[data-metric="fee"]')?.textContent).toContain('—');
    expect((noEngine.query('.dsh-invest-backtest-form button') as HTMLButtonElement).disabled).toBe(true);
    noEngine.unmount();
  });

  test('localizes host error codes and offers the created run after a failed start', async () => {
    const createRun = vi.fn(async () => ({ id: 'r1' }));
    const startRun = vi.fn(async () => { throw new Error('approval-rejected'); });
    const onStarted = vi.fn();
    const view = mountDialog(<RunLauncher t={t} api={api({ createRun, startRun })} strategy={strategyOf()} mode="live" onClose={vi.fn()} onStarted={onStarted} />);
    await flush(() => {});
    await flush(() => { (view.query('.dsh-invest-run-start') as HTMLButtonElement).click(); });
    expect(createRun).toHaveBeenCalledTimes(1);
    // 机器码不能原样丢给用户,要走与 Run 页同一张错误码表。
    expect(view.text()).toContain('trading.error.approvalRejected');
    expect(view.text()).not.toContain('approval-rejected');
    expect(onStarted).not.toHaveBeenCalled();
    // 再点「开始」只会又建一条 Run(run-active),所以主按钮停用,改由打开已创建的那条接手。
    expect((view.query('.dsh-invest-run-start') as HTMLButtonElement).disabled).toBe(true);
    const open = view.query('.dsh-invest-run-open') as HTMLButtonElement;
    expect(open).not.toBeNull();
    expect(view.query('[role="dialog"]')).not.toBeNull();
    await flush(() => { open.click(); });
    expect(onStarted).toHaveBeenCalledWith('r1');
    view.unmount();

    // 创建阶段的失败同样走这张表(slug-taken 是 live 最常见的创建失败)。
    const slugTaken = mountDialog(<RunLauncher t={t} api={api({ async createRun() { throw new Error('slug-taken'); } })} strategy={strategyOf()} mode="live" onClose={vi.fn()} onStarted={vi.fn()} />);
    await flush(() => {});
    await flush(() => { (slugTaken.query('.dsh-invest-run-start') as HTMLButtonElement).click(); });
    expect(slugTaken.text()).toContain('trading.error.slugTaken');
    expect(slugTaken.text()).not.toContain('slug-taken');
    slugTaken.unmount();
  });

  test('clears a stale estimate error when a later estimate succeeds', async () => {
    let calls = 0;
    const estimateBacktest = vi.fn(async () => {
      calls += 1;
      if (calls === 1) throw new Error('estimate down');
      return { feeBps: 10, slippageBps: 5, fundingBps: 0, asOf: 1 };
    });
    const view = mountDialog(<RunLauncher t={t} api={api({ estimateBacktest })} strategy={strategyOf()} onClose={vi.fn()} onStarted={vi.fn()} />);
    await flush(() => {});
    expect(view.text()).toContain('estimate down');
    expect(view.query('[data-metric="fee"]')?.textContent).toContain('—');
    const select = view.query('[data-check="source"] select') as HTMLSelectElement;
    await flush(() => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(select, 'BINANCE_TESTNET');
      select.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(view.text()).not.toContain('estimate down');
    expect(view.query('[data-metric="fee"]')?.textContent).toContain('10 bps');
    view.unmount();
  });

  test('surfaces an estimate failure instead of inventing numbers', async () => {
    const view = mountDialog(<RunLauncher t={t} api={api({ async estimateBacktest() { throw 'estimate down'; } })} strategy={strategyOf()} onClose={vi.fn()} onStarted={vi.fn()} />);
    await flush(() => {});
    expect(view.text()).toContain('estimate down');
    expect(view.query('[data-metric="fee"]')?.textContent).toContain('—');
    view.unmount();
  });

  test('persists a backtest as a run and opens it after closing the dialog', async () => {
    const runBacktestAsRun = vi.fn(async () => ({ run: { id: 'run-b1' }, result: RESULT }));
    const runBacktest = vi.fn(async () => RESULT);
    const onStarted = vi.fn();
    const onClose = vi.fn();
    const view = mountDialog(<RunLauncher t={t} api={api({ runBacktestAsRun, runBacktest })} strategy={strategyOf()} onClose={onClose} onStarted={onStarted} />);
    await flush(() => {});
    await flush(() => { (view.query('.dsh-invest-backtest-form button') as HTMLButtonElement).click(); });
    // 新 host:回测先落成 Run,再把用户带到那条 Run;弹窗里的临时结果不再画。
    expect(runBacktestAsRun).toHaveBeenCalledWith({
      portfolioId: 'p1', accountId: 'a1', name: 'Main · Backtest 1',
      sources: ['BINANCE'], bars: BARS, initialCash: 10000,
    });
    expect(runBacktest).not.toHaveBeenCalled();
    expect(onStarted).toHaveBeenCalledWith('run-b1');
    expect(onClose).toHaveBeenCalled();
    expect(view.text()).not.toContain('trading.backtest.finalEquity');
    view.unmount();
  });

  test('keeps a transient result only when the host has no persist route', async () => {
    const runBacktest = vi.fn(async () => RESULT);
    const onStarted = vi.fn();
    const view = mountDialog(<RunLauncher t={t} api={api({ runBacktest })} strategy={strategyOf()} onClose={vi.fn()} onStarted={onStarted} />);
    await flush(() => {});
    await flush(() => { (view.query('.dsh-invest-backtest-form button') as HTMLButtonElement).click(); });
    expect(runBacktest).toHaveBeenCalled();
    expect(view.text()).toContain('trading.backtest.finalEquity');
    // 旧 host 没有持久化路由:没有 Run 可打开,只能留在弹窗里。
    expect(onStarted).not.toHaveBeenCalled();
    view.unmount();
  });

  test('keeps the dialog open and surfaces a persist failure', async () => {
    const runBacktestAsRun = vi.fn(async () => { throw new Error('slug-taken'); });
    const onStarted = vi.fn();
    const view = mountDialog(<RunLauncher t={t} api={api({ runBacktestAsRun })} strategy={strategyOf()} onClose={vi.fn()} onStarted={onStarted} />);
    await flush(() => {});
    await flush(() => { (view.query('.dsh-invest-backtest-form button') as HTMLButtonElement).click(); });
    expect(view.text()).toContain('trading.error.slugTaken');
    expect(view.query('[role="dialog"]')).not.toBeNull();
    expect(onStarted).not.toHaveBeenCalled();
    view.unmount();
  });

  test('edits the timeframe and cash inputs of a backtest', async () => {
    const view = mountDialog(<RunLauncher t={t} api={api()} strategy={strategyOf()} onClose={vi.fn()} onStarted={vi.fn()} />);
    await flush(() => {});
    const timeframe = view.query('.dsh-invest-backtest-form select') as HTMLSelectElement;
    await flush(() => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(timeframe, '4h');
      timeframe.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(timeframe.value).toBe('4h');
    const cash = view.query('.dsh-invest-backtest-form input') as HTMLInputElement;
    await flush(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(cash, '0');
      cash.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect((view.query('.dsh-invest-backtest-form button') as HTMLButtonElement).disabled).toBe(true);
    view.unmount();
  });

  test('disables the backtest on a missing engine, instrument or api and tones a negative result', async () => {
    const noRun = mountDialog(<RunLauncher t={t} api={{ async listBacktestEngines() { return [ENGINE]; }, async readBars() { return BARS; }, async estimateBacktest() { return { feeBps: 1, slippageBps: 1, fundingBps: 0, asOf: 1 }; } } as unknown as TradingApi} strategy={strategyOf()} onClose={vi.fn()} onStarted={vi.fn()} />);
    await flush(() => {});
    expect((noRun.query('.dsh-invest-backtest-form button') as HTMLButtonElement).disabled).toBe(true);
    noRun.unmount();

    const noBars = mountDialog(<RunLauncher t={t} api={{ async listBacktestEngines() { return [ENGINE]; }, async runBacktest() { return RESULT; } } as unknown as TradingApi} strategy={strategyOf()} onClose={vi.fn()} onStarted={vi.fn()} />);
    await flush(() => {});
    expect((noBars.query('.dsh-invest-backtest-form button') as HTMLButtonElement).disabled).toBe(true);
    noBars.unmount();

    const noInstrument = mountDialog(<RunLauncher t={t} api={api()} strategy={strategyOf({ accounts: [account({ limits: { symbolAllowlist: [] } })] })} onClose={vi.fn()} onStarted={vi.fn()} />);
    await flush(() => {});
    expect(noInstrument.query('[data-check="instrument"]')?.getAttribute('data-ok')).toBe('false');
    expect((noInstrument.query('.dsh-invest-backtest-form button') as HTMLButtonElement).disabled).toBe(true);
    noInstrument.unmount();

    const negative = mountDialog(<RunLauncher t={t} api={api({ async runBacktest() { return { ...RESULT, finalEquity: 0.5, pnl: -0.5, pnlPct: -50, cost: {} }; } })} strategy={strategyOf()} onClose={vi.fn()} onStarted={vi.fn()} />);
    await flush(() => {});
    await flush(() => { (negative.query('.dsh-invest-backtest-form button') as HTMLButtonElement).click(); });
    expect(negative.query('[data-tone="down"]')).not.toBeNull();
    negative.unmount();
  });

  test('explains missing sources and accounts in the validation list', async () => {
    const bare = strategyOf({ dataProviderIds: [], accounts: [] });
    const view = mountDialog(<RunLauncher t={t} api={api({ async listBacktestEngines() { return []; } })} strategy={bare} onClose={vi.fn()} onStarted={vi.fn()} />);
    await flush(() => {});
    expect(view.text()).toContain('trading.run.check.noSource');
    expect(view.text()).toContain('trading.run.check.noAccount');
    expect(view.text()).toContain('trading.run.check.noInstrument');
    expect(view.query('[data-check="source"]')?.getAttribute('data-ok')).toBe('false');
    expect(view.query('[data-check="account"]')?.getAttribute('data-ok')).toBe('false');
    view.unmount();
  });

  test('shows the running state while bars are pending and stringifies list and bar errors', async () => {
    let release: ((bars: unknown[]) => void) | undefined;
    const pending = mountDialog(<RunLauncher t={t} api={api({ async readBars() { return new Promise((resolve) => { release = resolve; }); } })} strategy={strategyOf()} onClose={vi.fn()} onStarted={vi.fn()} />);
    await flush(() => {});
    await flush(() => { (pending.query('.dsh-invest-backtest-form button') as HTMLButtonElement).click(); });
    expect(pending.text()).toContain('trading.backtest.running');
    release!([{ time: 1, open: 1, high: 1, low: 1, close: 1 }, { time: 2, open: 1, high: 1, low: 1, close: 1 }]);
    await flush(() => {});
    pending.unmount();

    const broken = mountDialog(<RunLauncher t={t} api={api({ async listBacktestEngines() { throw 'engine down'; } })} strategy={strategyOf()} onClose={vi.fn()} onStarted={vi.fn()} />);
    await flush(() => {});
    expect(broken.text()).toContain('engine down');
    broken.unmount();

    const bars = mountDialog(<RunLauncher t={t} api={api({ async readBars() { throw 'no bars'; } })} strategy={strategyOf()} onClose={vi.fn()} onStarted={vi.fn()} />);
    await flush(() => {});
    await flush(() => { (bars.query('.dsh-invest-backtest-form button') as HTMLButtonElement).click(); });
    expect(bars.text()).toContain('no bars');
    bars.unmount();
  });

  test('surfaces engine failures as readable errors', async () => {
    const view = mountDialog(<RunLauncher t={t} api={api({ async listBacktestEngines() { throw new Error('offline'); } })} strategy={strategyOf()} onClose={vi.fn()} onStarted={vi.fn()} />);
    await flush(() => {});
    expect(view.text()).toContain('offline');
    view.unmount();
  });
});
