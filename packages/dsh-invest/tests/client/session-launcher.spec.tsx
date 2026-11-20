/**
 * 运行新实例弹窗(M2)。
 *
 * 两个判据各占一半:live 默认、账户只读来自策略;backtest 校验策略自身配置、
 * 费用/滑点只读且可重算、时间范围随请求发给行情层。
 *
 * @module tests/client/session-launcher
 */

import type { ReactElement } from 'react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { ExecutorSessionLauncher } from '../../src/client/components/session-launcher.tsx';
import type { TradingApi } from '../../src/client/trading-api.ts';
import type { StrategyView } from '../../src/client/trading-workspace.ts';
import type { InstallationView } from '../../src/client/downloads-api.ts';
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
    rerender: (next: ReactElement): void => { view.rerender(next); },
  };
}

/* 失败时 portal 会留在 body 里,下一条用例读到上一条的节点。 */
afterEach(() => { document.body.innerHTML = ''; });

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
    id: 'a1', label: 'Binance testnet', executorId: 'testnet:binance:spot', mode: 'testnet',
    defaultRiskRuleId: 'full-access',
    createdAt: 1, updatedAt: 1,
    ...overrides,
  };
}

function strategyOf(overrides: Record<string, unknown> = {}): StrategyView {
  return {
    id: 'p1', slug: 'main', name: 'Main', strategy: { id: 'p1', riskRuleConfig: { limits: { symbolAllowlist: ['BTC/USDT'], maxOrderNotional: 1000 } } },
    accounts: [account(), account({ id: 'a2', label: 'Binance live', mode: 'live', defaultRiskRuleId: 'human-approval' })],
    executorSessions: [], dataProviderIds: ['binance'],
    ...overrides,
  } as unknown as StrategyView;
}

function api(overrides: Record<string, unknown> = {}): TradingApi {
  return {
    async listBacktestEngines() { return [ENGINE]; },
    async estimateBacktest() { return { feeBps: 10, slippageBps: 5, fundingBps: 0, asOf: 1 }; },
    async readBars() { return BARS; },
    async runBacktest() { return RESULT; },
    async createExecutorSession() { return { id: 'session-new' }; },
    async startExecutorSession() { return { id: 'session-new' }; },
    ...overrides,
  } as unknown as TradingApi;
}

/** 切到回测面板;默认是 live(输入 66)。 */
async function toBacktest(view: ReturnType<typeof mountDialog>): Promise<void> {
  await flush(() => { (view.query('[data-mode="backtest"]') as HTMLButtonElement).click(); });
}

/** 只填写受控输入。 */
function setInput(element: HTMLInputElement | HTMLSelectElement, value: string): void {
  const proto = element instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(element, value);
  element.dispatchEvent(new Event(element instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
}

describe('ExecutorSessionLauncher', () => {
  test('falls back to an injected account when the strategy has none', async () => {
    const strategy = strategyOf({ accounts: [], strategy: { id: 'p1', riskRuleConfig: { limits: { symbolAllowlist: ['BTC/USDT'] } } } });
    const view = mountDialog(<ExecutorSessionLauncher t={t} api={api()} strategy={strategy} accounts={[account() as never]} onClose={vi.fn()} onStarted={vi.fn()} />);
    await flush(() => {});
    expect((view.query('.dsh-invest-session-start') as HTMLButtonElement).disabled).toBe(false);
    view.unmount();
  });

  test('accepts an injected account list and falls back to the account default rule', async () => {
    const createExecutorSession = vi.fn(async () => ({ id: 'session-default' }));
    const startExecutorSession = vi.fn(async () => ({ id: 'session-default' }));
    const strategy = strategyOf({ strategy: { id: 'p1', riskRuleConfig: { limits: { symbolAllowlist: ['BTC/USDT'] } } } });
    const view = mountDialog(<ExecutorSessionLauncher t={t} api={api({ createExecutorSession, startExecutorSession })} strategy={strategy} accounts={[account() as never]} onClose={vi.fn()} onStarted={vi.fn()} />);
    await flush(() => {});
    await flush(() => { (view.query('.dsh-invest-session-start') as HTMLButtonElement).click(); });
    expect(createExecutorSession).toHaveBeenCalledWith(expect.objectContaining({ riskRuleId: 'full-access', riskRuleConfig: { limits: { symbolAllowlist: ['BTC/USDT'] } } }));
    view.unmount();
  });

  test('portals the dialog to document.body and starts in live mode', async () => {
    const view = mountDialog(<ExecutorSessionLauncher t={t} api={api()} strategy={strategyOf()} onClose={vi.fn()} onStarted={vi.fn()} />);
    await flush(() => {});
    expect(view.query('[role="dialog"]')).not.toBeNull();
    // 默认停在实时/模拟盘;回测是显式选择,不是默认(输入 66)。
    expect(view.query('[data-mode="live"]')?.getAttribute('aria-pressed')).toBe('true');
    expect(view.query('[data-mode="backtest"]')?.getAttribute('aria-pressed')).toBe('false');
    expect(view.query('.dsh-invest-backtest-form')).toBeNull();
    view.unmount();
    expect(document.body.querySelector('[role="dialog"]')).toBeNull();
  });

  test('Escape asks to close while idle', async () => {
    const onClose = vi.fn();
    const view = mountDialog(<ExecutorSessionLauncher t={t} api={api()} strategy={strategyOf()} onClose={onClose} onStarted={vi.fn()} />);
    await flush(() => {});
    await flush(() => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); });
    expect(onClose).toHaveBeenCalledTimes(1);
    view.unmount();
  });

  test('starts a paper executorSession from a paper executor without a confirmation', async () => {
    const createExecutorSession = vi.fn(async () => ({ id: 'session-new' }));
    const startExecutorSession = vi.fn(async () => ({ id: 'session-new' }));
    const onStarted = vi.fn();
    const listExecutors = vi.fn(async () => ([
      { id: 'paper:binance:usdm', modes: ['paper'], mode: 'paper', market: 'perp' },
    ]));
    const view = mountDialog(<ExecutorSessionLauncher t={t} api={api({ createExecutorSession, startExecutorSession, listExecutors })} strategy={strategyOf()} onClose={vi.fn()} onStarted={onStarted} />);
    await flush(() => {});
    // 账户来自策略配置:两枚 chips,没有可点的选择按钮。
    expect(view.queryAll('.dsh-invest-session-account')).toHaveLength(2);
    expect(view.query('[data-account="a1"]')?.getAttribute('data-active')).toBe('true');
    expect(view.text()).toContain('trading.session.accountFromStrategy');
    // paper 不需要实盘确认。
    expect(view.query('[data-testid="session-live-approval"]')).toBeNull();
    // live 的校验只有账户这一项:实盘不需要回测引擎。
    expect(view.query('[data-check="engine"]')).toBeNull();
    expect(view.query('[data-check="account"]')?.getAttribute('data-ok')).toBe('true');

    // 选择 paper 执行器;起始资金默认 10000。
    await flush(() => { setInput(view.query('[data-testid="session-paper-executor"]') as HTMLSelectElement, 'paper:binance:usdm'); });
    expect(view.query('[data-testid="session-paper-cash"]')).not.toBeNull();
    await flush(() => { (view.query('.dsh-invest-session-start') as HTMLButtonElement).click(); });
    expect(createExecutorSession).toHaveBeenCalledWith({
      strategyId: 'p1',
      execution: { kind: 'paper', accounts: [{ executorId: 'paper:binance:usdm', initialCash: 10000 }] },
      name: 'Main · Executor Session 1',
      riskRuleId: 'full-access',
      riskRuleConfig: { limits: { symbolAllowlist: ['BTC/USDT'], maxOrderNotional: 1000 } },
    });
    expect(startExecutorSession).toHaveBeenCalledWith('session-new');
    expect(onStarted).toHaveBeenCalledWith('session-new');
    view.unmount();
  });

  test('selects multiple paper markets and sends one account list', async () => {
    const createExecutorSession = vi.fn(async () => ({ id: 'session-multi' }));
    const listExecutors = vi.fn(async () => [
      { id: 'paper:binance:spot', modes: ['paper'], mode: 'paper', market: 'spot' },
      { id: 'paper:binance:usdm', modes: ['paper'], mode: 'paper', market: 'perp' },
    ]);
    const view = mountDialog(<ExecutorSessionLauncher t={t} api={api({ createExecutorSession, listExecutors })} strategy={strategyOf()} onClose={vi.fn()} onStarted={vi.fn()} />);
    await flush(() => {});
    const select = view.query('[data-testid="session-paper-executor"]') as HTMLSelectElement;
    for (const option of Array.from(select.options)) option.selected = true;
    await flush(() => { select.dispatchEvent(new Event('change', { bubbles: true })); });
    await flush(() => { setInput(view.query('[data-testid="session-paper-cash"]') as HTMLInputElement, '2500'); setInput(view.query('[data-testid="session-paper-leverage"]') as HTMLInputElement, '3'); });
    await flush(() => { (view.query('.dsh-invest-session-start') as HTMLButtonElement).click(); });
    expect(createExecutorSession).toHaveBeenCalledWith(expect.objectContaining({
      execution: {
        kind: 'paper',
        accounts: [
          { executorId: 'paper:binance:spot', initialCash: 2500 },
          { executorId: 'paper:binance:usdm', initialCash: 2500, leverage: 3 },
        ],
      },
    }));
    view.unmount();
  });

  /*
   * 实盘 + 自动模式:host 要求 `allowed-once`(一次人类明确确认),否则启动必然失败,
   * 只留下一条占着账户的 `created` Executor Session。所以确认是勾选出来的,不是默认值。
   */
  test('offers an explicit downgrade when the selected rule is missing', async () => {
    let calls = 0;
    const startExecutorSession = vi.fn(async () => {
      calls += 1;
      if (calls === 1) {
        const error = new Error('risk-rule-missing') as Error & { code: string };
        error.code = 'risk-rule-missing';
        throw error;
      }
      return { id: 'session-new' };
    });
    const onStarted = vi.fn();
    const view = mountDialog(<ExecutorSessionLauncher t={t} api={api({ startExecutorSession })} strategy={strategyOf()} onClose={vi.fn()} onStarted={onStarted} />);
    await flush(() => {});
    await flush(() => { (view.query('.dsh-invest-session-start') as HTMLButtonElement).click(); });
    expect(view.query('[data-testid="risk-rule-fallback"]')).not.toBeNull();
    await flush(() => { (view.query('[data-testid="risk-rule-fallback"]') as HTMLButtonElement).click(); });
    expect(startExecutorSession).toHaveBeenLastCalledWith('session-new', undefined, 'human-approval');
    expect(onStarted).toHaveBeenCalledWith('session-new');
    view.unmount();
  });

  test('falls back to human-approval when neither strategy nor account names a rule', async () => {
    const startExecutorSession = vi.fn(async () => {
      const error = new Error('risk-rule-missing') as Error & { code: string };
      error.code = 'risk-rule-missing';
      throw error;
    });
    const strategy = strategyOf({
      accounts: [account({ defaultRiskRuleId: undefined as never })],
      strategy: { id: 'p1', riskRuleConfig: { limits: { symbolAllowlist: ['BTC/USDT'] } } },
    });
    const view = mountDialog(<ExecutorSessionLauncher t={t} api={api({ startExecutorSession })} strategy={strategy} onClose={vi.fn()} onStarted={vi.fn()} />);
    await flush(() => {});
    await flush(() => { (view.query('.dsh-invest-session-start') as HTMLButtonElement).click(); });
    expect(view.query('[data-testid="risk-rule-fallback"]')).not.toBeNull();
    view.unmount();
  });

  test('falls back to human-approval in the dialog when the strategy has no rule id', async () => {
    const startExecutorSession = vi.fn(async () => {
      const error = new Error('risk-rule-missing') as Error & { code: string };
      error.code = 'risk-rule-missing';
      throw error;
    });
    const strategy = strategyOf({ strategy: { id: 'p1', riskRuleConfig: { limits: { symbolAllowlist: ['BTC/USDT'] } } } });
    const view = mountDialog(<ExecutorSessionLauncher t={t} api={api({ startExecutorSession })} strategy={strategy} onClose={vi.fn()} onStarted={vi.fn()} />);
    await flush(() => {});
    await flush(() => { (view.query('.dsh-invest-session-start') as HTMLButtonElement).click(); });
    expect(view.query('[data-testid="risk-rule-fallback"]')).not.toBeNull();
    view.unmount();
  });

  test('reports a failed downgrade instead of pretending the executorSession started', async () => {
    let calls = 0;
    const startExecutorSession = vi.fn(async () => {
      calls += 1;
      if (calls === 1) {
        const error = new Error('risk-rule-missing') as Error & { code: string };
        error.code = 'risk-rule-missing';
        throw error;
      }
      throw new Error('still broken');
    });
    const view = mountDialog(<ExecutorSessionLauncher t={t} api={api({ startExecutorSession })} strategy={strategyOf()} onClose={vi.fn()} onStarted={vi.fn()} />);
    await flush(() => {});
    await flush(() => { (view.query('.dsh-invest-session-start') as HTMLButtonElement).click(); });
    await flush(() => { (view.query('[data-testid="risk-rule-fallback"]') as HTMLButtonElement).click(); });
    expect(view.text()).toContain('still broken');
    view.unmount();
  });

  test('requires an explicit live-autonomous confirmation before starting', async () => {
    const createExecutorSession = vi.fn(async () => ({ id: 'session-live' }));
    const startExecutorSession = vi.fn(async () => ({ id: 'session-live' }));
    const onStarted = vi.fn();
    const live = strategyOf({ accounts: [account({ id: 'lv', label: 'Live', mode: 'live', defaultRiskRuleId: 'full-access' })] });
    const view = mountDialog(<ExecutorSessionLauncher t={t} api={api({ createExecutorSession, startExecutorSession })} strategy={live} onClose={vi.fn()} onStarted={onStarted} />);
    await flush(() => {});
    const start = view.query('.dsh-invest-session-start') as HTMLButtonElement;
    expect(view.query('[data-testid="session-live-approval"]')).not.toBeNull();
    expect(view.text()).toContain('trading.session.confirmLive');
    expect(start.disabled).toBe(true);
    expect(view.query('[data-testid="session-disabled-reason"]')?.textContent).toBe('trading.session.confirmLive');
    await flush(() => { start.click(); });
    expect(createExecutorSession).not.toHaveBeenCalled();

    await flush(() => { (view.query('[data-testid="session-live-approval"]') as HTMLInputElement).click(); });
    expect(start.disabled).toBe(false);
    await flush(() => { start.click(); });
    expect(createExecutorSession).toHaveBeenCalledWith({ strategyId: 'p1', execution: { kind: 'live', accountId: 'lv' }, name: 'Main · Executor Session 1', riskRuleId: 'full-access', riskRuleConfig: { limits: { symbolAllowlist: ['BTC/USDT'], maxOrderNotional: 1000 } } });
    expect(startExecutorSession).toHaveBeenCalledWith('session-live', 'allowed-once');
    expect(onStarted).toHaveBeenCalledWith('session-live');
    view.unmount();
  });

  test('keeps the dialog open with the error when create or start fails', async () => {
    const onStarted = vi.fn();
    const createFailed = mountDialog(<ExecutorSessionLauncher t={t} api={api({ async createExecutorSession() { throw new Error('create down'); } })} strategy={strategyOf()} onClose={vi.fn()} onStarted={onStarted} />);
    await flush(() => {});
    await flush(() => { (createFailed.query('.dsh-invest-session-start') as HTMLButtonElement).click(); });
    expect(createFailed.text()).toContain('create down');
    expect(createFailed.query('[role="dialog"]')).not.toBeNull();
    expect(onStarted).not.toHaveBeenCalled();
    createFailed.unmount();

    const startFailed = mountDialog(<ExecutorSessionLauncher t={t} api={api({ async startExecutorSession() { throw 'start down'; } })} strategy={strategyOf()} onClose={vi.fn()} onStarted={onStarted} />);
    await flush(() => {});
    await flush(() => { (startFailed.query('.dsh-invest-session-start') as HTMLButtonElement).click(); });
    expect(startFailed.text()).toContain('start down');
    expect(startFailed.query('[role="dialog"]')).not.toBeNull();
    expect(onStarted).not.toHaveBeenCalled();
    startFailed.unmount();
  });

  test('shows the starting state while create is pending', async () => {
    let release: ((executorSession: unknown) => void) | undefined;
    const view = mountDialog(<ExecutorSessionLauncher t={t} api={api({ async createExecutorSession() { return new Promise((resolve) => { release = resolve; }); } })} strategy={strategyOf()} onClose={vi.fn()} onStarted={vi.fn()} />);
    await flush(() => {});
    await flush(() => { (view.query('.dsh-invest-session-start') as HTMLButtonElement).click(); });
    expect(view.text()).toContain('trading.session.starting');
    expect((view.query('.dsh-invest-session-start') as HTMLButtonElement).disabled).toBe(true);
    release!({ id: 'session-new' });
    await flush(() => {});
    view.unmount();
  });

  test('disables live start without an account and explains the empty state', async () => {
    const view = mountDialog(<ExecutorSessionLauncher t={t} api={api()} strategy={strategyOf({ accounts: [] })} onClose={vi.fn()} onStarted={vi.fn()} />);
    await flush(() => {});
    expect(view.queryAll('.dsh-invest-session-account')).toHaveLength(0);
    expect(view.text()).toContain('trading.session.empty');
    expect(view.query('[data-check="account"]')?.getAttribute('data-ok')).toBe('false');
    expect(view.text()).toContain('trading.session.check.noAccount');
    expect(view.query('[data-testid="session-disabled-reason"]')?.textContent).toBe('trading.session.check.noAccount');
    expect((view.query('.dsh-invest-session-start') as HTMLButtonElement).disabled).toBe(true);
    view.unmount();
  });

  test('validates the strategy configuration and shows read-only cost estimates', async () => {
    const estimateBacktest = vi.fn(async () => ({ feeBps: 10, slippageBps: 5, fundingBps: 0, asOf: 1 }));
    const view = mountDialog(<ExecutorSessionLauncher t={t} api={api({ estimateBacktest })} strategy={strategyOf()} onClose={vi.fn()} onStarted={vi.fn()} />);
    await flush(() => {});
    await toBacktest(view);
    expect(view.query('[data-check="engine"]')?.getAttribute('data-ok')).toBe('true');
    expect(view.query('[data-check="engine"]')?.textContent).toContain('Built-in spot');
    // 数据源/标的都来自策略;右侧没有重新选择的控件。回测不把账户作为执行目标。
    expect(view.query('[data-check="source"]')?.textContent).toContain('BINANCE');
    expect(view.query('[data-check="instrument"]')?.getAttribute('data-ok')).toBe('true');
    expect(view.query('[data-check="range"]')?.getAttribute('data-ok')).toBe('true');
    expect(view.query('[data-check="source"] select')).toBeNull();
    expect(view.query('[data-metric="fee"]')?.textContent).toContain('10 bps');
    expect(view.query('[data-metric="slippage"]')?.textContent).toContain('5 bps');
    expect(estimateBacktest).toHaveBeenCalledWith({ sources: ['BINANCE'] });
    // 费用/滑点不可编辑。
    expect(view.query('[data-metric="fee"] input')).toBeNull();
    view.unmount();
  });

  test('asks the engine for a new estimate when the refresh button is pressed', async () => {
    const estimateBacktest = vi.fn(async () => ({ feeBps: 10, slippageBps: 5, fundingBps: 0, asOf: 1 }));
    const view = mountDialog(<ExecutorSessionLauncher t={t} api={api({ estimateBacktest })} strategy={strategyOf()} onClose={vi.fn()} onStarted={vi.fn()} />);
    await flush(() => {});
    await toBacktest(view);
    expect(estimateBacktest).toHaveBeenCalledTimes(1);
    await flush(() => { (view.query('.dsh-invest-session-refresh') as HTMLButtonElement).click(); });
    expect(estimateBacktest).toHaveBeenCalledTimes(2);
    view.unmount();
  });

  test('requires a sane date range and positive cash', async () => {
    const view = mountDialog(<ExecutorSessionLauncher t={t} api={api()} strategy={strategyOf()} onClose={vi.fn()} onStarted={vi.fn()} />);
    await flush(() => {});
    await toBacktest(view);
    const start = view.query('[data-testid="backtest-start"]') as HTMLInputElement;
    const end = view.query('[data-testid="backtest-end"]') as HTMLInputElement;
    const cash = view.query('[data-testid="backtest-cash"]') as HTMLInputElement;
    // 默认有值:最近 30 天。
    expect(start.value).not.toBe('');
    expect(end.value).not.toBe('');
    expect((view.query('.dsh-invest-session-start') as HTMLButtonElement).disabled).toBe(false);

    // 结束早于开始 → 校验行标红、按钮禁用、footer 说原因。
    await flush(() => { setInput(start, '2026-10-20'); setInput(end, '2026-10-01'); });
    expect(view.query('[data-check="range"]')?.getAttribute('data-ok')).toBe('false');
    expect((view.query('.dsh-invest-session-start') as HTMLButtonElement).disabled).toBe(true);
    expect(view.query('[data-testid="session-disabled-reason"]')?.textContent).toBe('trading.backtest.badRange');

    // 资金 <= 0 → 同样是可解释的禁用。
    await flush(() => { setInput(start, '2026-10-01'); setInput(end, '2026-10-20'); setInput(cash, '0'); });
    expect((view.query('.dsh-invest-session-start') as HTMLButtonElement).disabled).toBe(true);
    expect(view.query('[data-testid="session-disabled-reason"]')?.textContent).toBe('trading.backtest.badCash');

    // 非法日期与空日期都走 fail closed 的解析分支。
    await flush(() => { setInput(start, 'not-a-date'); setInput(end, '2026-10-20'); });
    expect((view.query('.dsh-invest-session-start') as HTMLButtonElement).disabled).toBe(true);
    await flush(() => { setInput(start, ''); setInput(end, ''); });
    expect((view.query('.dsh-invest-session-start') as HTMLButtonElement).disabled).toBe(true);
    view.unmount();
  });

  test('renders em dashes when the host cannot estimate and when no engine covers the sources', async () => {
    const noEstimate = mountDialog(<ExecutorSessionLauncher t={t} api={api({ estimateBacktest: undefined })} strategy={strategyOf()} onClose={vi.fn()} onStarted={vi.fn()} />);
    await flush(() => {});
    await toBacktest(noEstimate);
    expect(noEstimate.query('[data-metric="fee"]')?.textContent).toContain('—');
    expect(noEstimate.query('[data-metric="slippage"]')?.textContent).toContain('—');
    noEstimate.unmount();

    const noEngine = mountDialog(<ExecutorSessionLauncher t={t} api={api({ async listBacktestEngines() { return []; } })} strategy={strategyOf()} onClose={vi.fn()} onStarted={vi.fn()} />);
    await flush(() => {});
    await toBacktest(noEngine);
    expect(noEngine.query('[data-check="engine"]')?.getAttribute('data-ok')).toBe('false');
    expect(noEngine.text()).toContain('trading.backtest.noEngine');
    expect(noEngine.query('[data-metric="fee"]')?.textContent).toContain('—');
    expect((noEngine.query('.dsh-invest-session-start') as HTMLButtonElement).disabled).toBe(true);
    expect(noEngine.query('[data-testid="session-disabled-reason"]')?.textContent).toBe('trading.backtest.noEngine');
    noEngine.unmount();
  });

  test('localizes host error codes and offers the created executorSession after a failed start', async () => {
    const createExecutorSession = vi.fn(async () => ({ id: 'r1' }));
    const startExecutorSession = vi.fn(async () => { throw new Error('approval-rejected'); });
    const onStarted = vi.fn();
    const view = mountDialog(<ExecutorSessionLauncher t={t} api={api({ createExecutorSession, startExecutorSession })} strategy={strategyOf()} onClose={vi.fn()} onStarted={onStarted} />);
    await flush(() => {});
    await flush(() => { (view.query('.dsh-invest-session-start') as HTMLButtonElement).click(); });
    expect(createExecutorSession).toHaveBeenCalledTimes(1);
    // 机器码不能原样丢给用户,要走与 Executor Session 页同一张错误码表。
    expect(view.text()).toContain('trading.error.approvalRejected');
    expect(view.text()).not.toContain('approval-rejected');
    expect(onStarted).not.toHaveBeenCalled();
    // 再点「开始」只会又建一条 Executor Session(session-active),所以主按钮停用,改由打开已创建的那条接手。
    expect((view.query('.dsh-invest-session-start') as HTMLButtonElement).disabled).toBe(true);
    const open = view.query('.dsh-invest-session-open') as HTMLButtonElement;
    expect(open).not.toBeNull();
    await flush(() => { open.click(); });
    expect(onStarted).toHaveBeenCalledWith('r1');
    view.unmount();

    const slugTaken = mountDialog(<ExecutorSessionLauncher t={t} api={api({ async createExecutorSession() { throw new Error('slug-taken'); } })} strategy={strategyOf()} onClose={vi.fn()} onStarted={vi.fn()} />);
    await flush(() => {});
    await flush(() => { (slugTaken.query('.dsh-invest-session-start') as HTMLButtonElement).click(); });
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
    const view = mountDialog(<ExecutorSessionLauncher t={t} api={api({ estimateBacktest })} strategy={strategyOf()} onClose={vi.fn()} onStarted={vi.fn()} />);
    await flush(() => {});
    await toBacktest(view);
    expect(view.text()).toContain('estimate down');
    expect(view.query('[data-metric="fee"]')?.textContent).toContain('—');
    await flush(() => { (view.query('.dsh-invest-session-refresh') as HTMLButtonElement).click(); });
    expect(view.text()).not.toContain('estimate down');
    expect(view.query('[data-metric="fee"]')?.textContent).toContain('10 bps');
    view.unmount();
  });

  test('surfaces an estimate failure instead of inventing numbers', async () => {
    const view = mountDialog(<ExecutorSessionLauncher t={t} api={api({ async estimateBacktest() { throw 'estimate down'; } })} strategy={strategyOf()} onClose={vi.fn()} onStarted={vi.fn()} />);
    await flush(() => {});
    await toBacktest(view);
    expect(view.text()).toContain('estimate down');
    expect(view.query('[data-metric="fee"]')?.textContent).toContain('—');
    view.unmount();
  });

  test('persists a backtest as an executor session with the selected date window and opens it', async () => {
    const runBacktestAsExecutorSession = vi.fn(async () => ({ executorSession: { id: 'session-b1' }, result: RESULT }));
    const runBacktest = vi.fn(async () => RESULT);
    const onStarted = vi.fn();
    const onClose = vi.fn();
    const readBars = vi.fn(async () => BARS);
    const view = mountDialog(<ExecutorSessionLauncher t={t} api={api({ runBacktestAsExecutorSession, runBacktest, readBars })} strategy={strategyOf()} onClose={onClose} onStarted={onStarted} />);
    await flush(() => {});
    await toBacktest(view);
    await flush(() => { (view.query('.dsh-invest-session-start') as HTMLButtonElement).click(); });
    // 时间范围真的随行情请求发出去,不是只画在表单里。
    expect(readBars).toHaveBeenCalledWith(expect.objectContaining({
      venue: 'binance', ticker: 'BTCUSDT', timeframe: '1h', limit: 1000,
      from: expect.any(Number), to: expect.any(Number),
    }));
    const barsCall = readBars.mock.calls[0] as unknown as [unknown, { from: number; to: number }] | undefined;
    expect(barsCall).toBeDefined();
    expect(runBacktestAsExecutorSession).toHaveBeenCalledWith({
      // 回测没有账户:标的来自策略账户的白名单,引擎结果写进 result.json。
      strategyId: 'p1', name: 'Main · Backtest 1', instrumentId: 'BTC/USDT',
      sources: ['BINANCE'], bars: BARS, initialCash: 10000,
    });
    expect(runBacktest).not.toHaveBeenCalled();
    expect(onStarted).toHaveBeenCalledWith('session-b1');
    expect(onClose).toHaveBeenCalled();
    expect(view.text()).not.toContain('trading.backtest.finalEquity');
    view.unmount();
  });

  test('keeps a transient result only when the host has no persist route', async () => {
    const runBacktest = vi.fn(async () => RESULT);
    const onStarted = vi.fn();
    const view = mountDialog(<ExecutorSessionLauncher t={t} api={api({ runBacktest })} strategy={strategyOf()} onClose={vi.fn()} onStarted={onStarted} />);
    await flush(() => {});
    await toBacktest(view);
    await flush(() => { (view.query('.dsh-invest-session-start') as HTMLButtonElement).click(); });
    expect(runBacktest).toHaveBeenCalled();
    expect(view.text()).toContain('trading.backtest.finalEquity');
    // 旧 host 没有持久化路由:没有 Executor Session 可打开,只能留在弹窗里。
    expect(onStarted).not.toHaveBeenCalled();
    view.unmount();
  });

  test('keeps the dialog open and surfaces a persist failure', async () => {
    const runBacktestAsExecutorSession = vi.fn(async () => { throw new Error('slug-taken'); });
    const onStarted = vi.fn();
    const view = mountDialog(<ExecutorSessionLauncher t={t} api={api({ runBacktestAsExecutorSession })} strategy={strategyOf()} onClose={vi.fn()} onStarted={onStarted} />);
    await flush(() => {});
    await toBacktest(view);
    await flush(() => { (view.query('.dsh-invest-session-start') as HTMLButtonElement).click(); });
    expect(view.text()).toContain('trading.error.slugTaken');
    expect(view.query('[role="dialog"]')).not.toBeNull();
    expect(onStarted).not.toHaveBeenCalled();
    view.unmount();
  });

  test('edits the timeframe and cash inputs of a backtest', async () => {
    const view = mountDialog(<ExecutorSessionLauncher t={t} api={api()} strategy={strategyOf()} onClose={vi.fn()} onStarted={vi.fn()} />);
    await flush(() => {});
    await toBacktest(view);
    const timeframe = view.query('[data-testid="backtest-timeframe"]') as HTMLSelectElement;
    await flush(() => { setInput(timeframe, '4h'); });
    expect(timeframe.value).toBe('4h');
    const cash = view.query('[data-testid="backtest-cash"]') as HTMLInputElement;
    await flush(() => { setInput(cash, '0'); });
    expect((view.query('.dsh-invest-session-start') as HTMLButtonElement).disabled).toBe(true);
    view.unmount();
  });

  test('disables the backtest on a missing engine, instrument or api and tones a negative result', async () => {
    const noRun = mountDialog(<ExecutorSessionLauncher t={t} api={{ async listBacktestEngines() { return [ENGINE]; }, async readBars() { return BARS; }, async estimateBacktest() { return { feeBps: 1, slippageBps: 1, fundingBps: 0, asOf: 1 }; } } as unknown as TradingApi} strategy={strategyOf()} onClose={vi.fn()} onStarted={vi.fn()} />);
    await flush(() => {});
    const noBarApi = noRun;
    await toBacktest(noBarApi);
    // 既没有 runBacktest 也没有 runBacktestAsExecutorSession:无法开始。
    expect((noRun.query('.dsh-invest-session-start') as HTMLButtonElement).disabled).toBe(true);
    noRun.unmount();

    const noBars = mountDialog(<ExecutorSessionLauncher t={t} api={{ async listBacktestEngines() { return [ENGINE]; }, async runBacktest() { return RESULT; } } as unknown as TradingApi} strategy={strategyOf()} onClose={vi.fn()} onStarted={vi.fn()} />);
    await flush(() => {});
    await toBacktest(noBars);
    expect((noBars.query('.dsh-invest-session-start') as HTMLButtonElement).disabled).toBe(true);
    noBars.unmount();

    const noInstrument = mountDialog(<ExecutorSessionLauncher t={t} api={api()} strategy={strategyOf({ strategy: { id: 'p1', riskRuleConfig: { limits: { symbolAllowlist: [] } } } })} onClose={vi.fn()} onStarted={vi.fn()} />);
    await flush(() => {});
    await toBacktest(noInstrument);
    expect(noInstrument.query('[data-check="instrument"]')?.getAttribute('data-ok')).toBe('false');
    expect((noInstrument.query('.dsh-invest-session-start') as HTMLButtonElement).disabled).toBe(true);
    noInstrument.unmount();

    const negative = mountDialog(<ExecutorSessionLauncher t={t} api={api({ async runBacktest() { return { ...RESULT, finalEquity: 0.5, pnl: -0.5, pnlPct: -50, cost: {} }; } })} strategy={strategyOf()} onClose={vi.fn()} onStarted={vi.fn()} />);
    await flush(() => {});
    await toBacktest(negative);
    await flush(() => { (negative.query('.dsh-invest-session-start') as HTMLButtonElement).click(); });
    expect(negative.query('[data-tone="down"]')).not.toBeNull();
    negative.unmount();
  });

  test('explains missing sources and instrument in the validation list', async () => {
    const bare = strategyOf({ dataProviderIds: [], accounts: [], strategy: { id: 'p1', riskRuleConfig: { limits: { symbolAllowlist: [] } } } });
    const view = mountDialog(<ExecutorSessionLauncher t={t} api={api({ async listBacktestEngines() { return []; } })} strategy={bare} onClose={vi.fn()} onStarted={vi.fn()} />);
    await flush(() => {});
    await toBacktest(view);
    expect(view.text()).toContain('trading.session.check.noSource');
    expect(view.text()).toContain('trading.session.check.noInstrument');
    expect(view.query('[data-check="source"]')?.getAttribute('data-ok')).toBe('false');
    expect(view.query('[data-check="account"]')).toBeNull();
    view.unmount();
  });

  test('shows the running state while bars are pending and stringifies list and bar errors', async () => {
    let release: ((bars: unknown[]) => void) | undefined;
    const pending = mountDialog(<ExecutorSessionLauncher t={t} api={api({ async readBars() { return new Promise((resolve) => { release = resolve; }); } })} strategy={strategyOf()} onClose={vi.fn()} onStarted={vi.fn()} />);
    await flush(() => {});
    await toBacktest(pending);
    await flush(() => { (pending.query('.dsh-invest-session-start') as HTMLButtonElement).click(); });
    expect(pending.text()).toContain('trading.backtest.running');
    release!([{ time: 1, open: 1, high: 1, low: 1, close: 1 }, { time: 2, open: 1, high: 1, low: 1, close: 1 }]);
    await flush(() => {});
    pending.unmount();

    const broken = mountDialog(<ExecutorSessionLauncher t={t} api={api({ async listBacktestEngines() { throw 'engine down'; } })} strategy={strategyOf()} onClose={vi.fn()} onStarted={vi.fn()} />);
    await flush(() => {});
    expect(broken.text()).toContain('engine down');
    broken.unmount();

    const bars = mountDialog(<ExecutorSessionLauncher t={t} api={api({ async readBars() { throw 'no bars'; } })} strategy={strategyOf()} onClose={vi.fn()} onStarted={vi.fn()} />);
    await flush(() => {});
    await toBacktest(bars);
    await flush(() => { (bars.query('.dsh-invest-session-start') as HTMLButtonElement).click(); });
    expect(bars.text()).toContain('no bars');
    bars.unmount();
  });

  test('surfaces engine failures as readable errors', async () => {
    const view = mountDialog(<ExecutorSessionLauncher t={t} api={api({ async listBacktestEngines() { throw new Error('offline'); } })} strategy={strategyOf()} onClose={vi.fn()} onStarted={vi.fn()} />);
    await flush(() => {});
    expect(view.text()).toContain('offline');
    view.unmount();
  });
});

const PAPER_EXECUTOR = {
  id: 'paper:binance:usdm', modes: ['paper'], mode: 'paper', market: 'perp', orderTypes: ['market'],
};
const PAPER_INSTALL: InstallationView = {
  id: 'binance:usdm', venue: 'binance', marketType: 'usdm', state: 'installed', coveragePct: 100,
  symbolsTotal: 287, symbolsDone: 287, seriesTotal: 6, seriesDone: 6, bytes: 1,
  intentCount: 1, paperExecutorId: 'paper:binance:usdm', updatedAt: 1,
};

describe('ExecutorSessionLauncher / 本地模拟执行器', () => {
  test('列出全部可模拟执行器，并在选中后给出交易所/市场/品种/标的', async () => {
    const view = mountDialog(
      <ExecutorSessionLauncher
        t={t}
        api={api({
          async listExecutors() {
            return [
              PAPER_EXECUTOR,
              { id: 'paper:binance:spot', modes: ['paper'], mode: 'paper', market: 'spot' },
            ];
          },
        })}
        strategy={strategyOf({ accounts: [] })}
        availableExecutors={[PAPER_INSTALL]}
        sourceLabels={{ binance: 'Binance' }}
        onClose={() => {}}
        onStarted={() => {}}
      />,
    );
    await flush(async () => { await Promise.resolve(); });
    const select = view.query('[data-testid="session-paper"] select') as HTMLSelectElement;
    expect(select).not.toBeNull();
    // 执行器列表用 /executors 全量：没有安装/湖的执行器也要列出来。
    expect([...select.options].map((option) => option.value).filter((value) => value !== '')).toStrictEqual(['paper:binance:usdm', 'paper:binance:spot']);
    await flush(() => { setInput(select, 'paper:binance:usdm'); });
    const targets = view.query('[data-testid="session-targets"]');
    expect(targets).not.toBeNull();
    expect(targets!.textContent).toContain('Binance');
    expect(targets!.textContent).toContain('simulator.marketType.usdm');
    expect(targets!.textContent).toContain('BTC/USDT');
    view.unmount();
  });

  test('全不可用时给出空态并跳管理页', async () => {
    const onOpenSimulator = vi.fn();
    const view = mountDialog(
      <ExecutorSessionLauncher
        t={t}
        api={api({ async listExecutors() { return []; } })}
        strategy={strategyOf({ accounts: [] })}
        availableExecutors={[]}
        onOpenSimulator={onOpenSimulator}
        onClose={() => {}}
        onStarted={() => {}}
      />,
    );
    await flush(async () => { await Promise.resolve(); });
    expect(view.query('[data-testid="session-empty-simulator"]')).not.toBeNull();
    const button = view.query('[data-testid="session-empty-simulator"] .dsh-invest-session-open-simulator') as HTMLButtonElement;
    expect(button.textContent).toBe('trading.session.openSimulator');
    await flush(() => { button.click(); });
    expect(onOpenSimulator).toHaveBeenCalledTimes(1);
    view.unmount();
  });
});
