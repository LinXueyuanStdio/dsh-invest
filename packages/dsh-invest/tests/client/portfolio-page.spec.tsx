import { describe, expect, test } from 'vitest';
import { PortfolioPage } from '../../src/client/components/portfolio-page.tsx';
import { setSessionId } from '../../src/client/shell.ts';
import { DICT_EN } from '../../src/client/i18n.ts';
import type { CreateAccountInput, PlaceOrderInput, TradingApi, TradingState } from '../../src/client/trading-api.ts';
import { DEFAULT_RISK_LIMITS, type TradingAccount, type TradingRun } from '../../src/shared/trading/index.ts';
import { flush, mount } from './helpers/kit.ts';

const t = (key: string): string => (DICT_EN as Record<string, string>)[key] ?? key;

function run(overrides: Partial<TradingRun> = {}): TradingRun {
  return {
    id: 'r1', slug: 'btc', name: 'BTC', portfolioId: 'p1', accountId: 'a1',
    executionMode: 'paper', sessionId: '', status: 'running', riskMode: 'autonomous',
    riskPolicies: [], riskLimitsSnapshot: { symbolAllowlist: ['BTC/USDT'] },
    createdAt: 1, ...overrides,
  } as TradingRun;
}

function state(runs: TradingRun[] = [run()]): TradingState {
  return {
    accounts: { items: [{ id: 'a1', label: 'Paper', executorId: 'paper', mode: 'paper', limits: { ...DEFAULT_RISK_LIMITS, symbolAllowlist: ['BTC/USDT'] }, defaultRiskMode: 'autonomous' }], revision: 1 },
    portfolios: { items: [{ id: 'p1', name: 'Main', slug: 'main', accountIds: ['a1'] }], revision: 1 },
    runs,
  } as unknown as TradingState;
}

function fakeApi(options: { fail?: boolean; failWrite?: boolean | 'string'; runs?: TradingRun[]; pending?: boolean } = {}) {
  const calls: string[] = [];
  const api = {
    async readState() { if (options.fail === true) throw new Error('offline'); return state(options.runs); },
    async createAccount() { if (options.failWrite === 'string') throw 'write failed string'; if (options.failWrite === true) throw new Error('write failed'); calls.push('account'); return {}; },
    async updateAccount() { calls.push('update-account'); return {}; },
    async removeAccount() { calls.push('remove-account'); return {}; },
    async addAccountToPortfolio() { calls.push('add-to-portfolio'); return {}; },
    async removeAccountFromPortfolio() { calls.push('remove-from-portfolio'); return {}; },
    async readAudit() { return []; },
    async listExecutors() { return [{ id: 'paper', modes: ['paper'] }]; },
    async listRiskPolicies() { return [{ id: 'core:limits', version: '1' }]; },
    async listTriggers() { return []; },
    async listTriggerStates() { return []; },
    async addTrigger() { calls.push('add-trigger'); return { id: 't1', runId: 'r1', instrumentId: 'BTC/USDT', kind: 'price.cross', threshold: 100, cooldownMs: 0 }; },
    async removeTrigger() { calls.push('remove-trigger'); return true; },
    async accountPositions() { return []; },
    async openOrders() { return []; },
    async cancelOrder() { calls.push('cancel-order'); return true; },
    async reconcileRun() { calls.push('reconcile'); return { ok: true }; },
    async accountSummary() { return { cash: 1000, positionsValue: 0, equity: 1000, pnl: 0, dayPnl: 0 }; },
    async testAccount() { calls.push('test-account'); return { ok: true, state: 'connected' }; },
    async createPortfolio() { calls.push('portfolio'); return {}; },
    async setActiveAccount() { calls.push('active'); return {}; },
    async attachPortfolio() { calls.push('attach'); return {}; },
    async detachPortfolio() { calls.push('detach'); return {}; },
    async createRun() { calls.push('run'); return run(); },
    async startRun() { calls.push('start'); return run(); },
    async pauseRun() { calls.push('pause'); return run({ status: 'paused' }); },
    async stopRun() { calls.push('stop'); return run({ status: 'stopped' }); },
    async resumeRun() { calls.push('resume'); return run(); },
    async placeOrder(input?: PlaceOrderInput) { calls.push(input?.approvalId === undefined ? 'order' : 'order-approved'); return input?.approvalId === undefined && options.pending === true ? { approval: { id: 'ap1', runId: 'r1', summary: 'buy', createdAt: 1, status: 'pending', expiresAt: Date.now() + 60_000 } } : {}; },
    async cancelApproval() { calls.push('cancel'); return true; },
    async decideApproval() { calls.push('decide'); return { id: 'ap1', runId: 'r1', summary: 'buy', order: { runId: 'r1', instrumentId: 'BTC/USDT', side: 'buy', qty: 1, limitPrice: 1 }, createdAt: 1, status: 'approved', expiresAt: Date.now() + 60_000 }; },
    async listApprovals() { return []; },
    async setKillSwitch() { calls.push('kill'); return undefined; },
    async readRunReport() { return { metrics: { trades: 1, equity: 1000, pnl: 0, exposurePct: 60 } }; },
    async readRunJournal() { return { records: [{ type: 'fill', fill: { clientOrderId: 'c1' } }], lastSeq: 2, badTail: false }; },
  } as TradingApi;
  return { api, calls };
}

async function click(element: Element | null): Promise<void> {
  await flush(() => { (element as HTMLElement).click(); });
}

describe('PortfolioPage', () => {
  test('renders account/portfolio/run and pauses a running run', async () => {
    const { api, calls } = fakeApi();
    const view = mount(<PortfolioPage t={t} api={api} />);
    await flush(() => {});
    expect(view.text()).toContain('Paper');
    expect(view.text()).toContain('Main');
    expect(view.text()).toContain('running');
    expect(view.text()).toContain('Trades');
    expect(view.text()).toContain('fill');
    const pause = view.queryAll('.dsh-invest-trade-actions button')[0]!;
    await click(pause);
    expect(calls).toContain('pause');
    view.unmount();
  });

  test('renders a live account credential reference', async () => {
    const { api } = fakeApi();
    const base = state();
    api.readState = async () => ({
      ...base,
      accounts: { items: [{ ...base.accounts.items[0]!, mode: 'live', credentialRef: { live: 'live-key' } }], revision: 1 },
    } as TradingState);
    const view = mount(<PortfolioPage t={t} api={api} />);
    await flush(() => {});
    expect(view.text()).toContain('live-key');
    view.unmount();
  });

  test('reports a non-connected account test', async () => {
    const { api } = fakeApi();
    api.testAccount = async () => ({ ok: true, state: 'unauthorized' });
    const view = mount(<PortfolioPage t={t} api={api} />);
    await flush(() => {});
    const test = [...view.queryAll('button')].find((button) => button.textContent === 'Test connection')!;
    await click(test);
    expect(view.text()).toContain('Connection is not ready');
    view.unmount();
  });

  test('handles a probe without a state', async () => {
    const { api } = fakeApi();
    api.testAccount = async () => ({ ok: true });
    const view = mount(<PortfolioPage t={t} api={api} />);
    await flush(() => {});
    const test = [...view.queryAll('button')].find((button) => button.textContent === 'Test connection')!;
    await click(test);
    expect(view.text()).toContain('Connection is not ready');
    view.unmount();
  });

  test('switches credential references with the account mode', async () => {
    const { api } = fakeApi();
    const base = state();
    api.readState = async () => ({ ...base, accounts: { items: [{ ...base.accounts.items[0]!, mode: 'testnet', credentialRef: { testnet: 't-key', live: 'l-key' } }], revision: 1 } });
    api.listExecutors = async () => [{ id: 'paper', modes: ['paper'] }, { id: 'binance', modes: ['testnet', 'live'] }];
    const view = mount(<PortfolioPage t={t} api={api} />);
    await flush(() => {});
    const executor = view.query('.dsh-invest-trade-limits select[aria-label="Executor"]') as HTMLSelectElement;
    expect(executor.value).toBe('binance');
    const credential = view.query('.dsh-invest-trade-limits input[aria-label="Credential reference"]') as HTMLInputElement;
    expect(credential.value).toBe('t-key');
    const mode = view.query('.dsh-invest-trade-limits select[aria-label="Execution mode"]') as HTMLSelectElement;
    await flush(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!;
      setter.call(mode, 'live');
      mode.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(credential.value).toBe('l-key');
    view.unmount();
  });

  test('maps a Binance execution error to a readable message', async () => {
    const { api } = fakeApi();
    api.placeOrder = async () => { throw new Error('binance-order-not-filled'); };
    const view = mount(<PortfolioPage t={t} api={api} />);
    await flush(() => {});
    const place = [...view.queryAll('form.dsh-invest-trade-form button')].find((button) => button.textContent === 'Place order')!;
    await click(place);
    expect(view.text()).toContain('The venue did not fill the order');
    view.unmount();
  });

  test('saves a testnet credential from the account editor', async () => {
    const { api, calls } = fakeApi();
    api.listExecutors = async () => [{ id: 'paper', modes: ['paper'] }, { id: 'testnet', modes: ['testnet'] }];
    const view = mount(<PortfolioPage t={t} api={api} />);
    await flush(() => {});
    const mode = view.query('.dsh-invest-trade-limits select[aria-label="Execution mode"]') as HTMLSelectElement;
    await flush(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')?.set;
      setter?.call(mode, 'testnet');
      mode.dispatchEvent(new Event('change', { bubbles: true }));
    });
    const credential = view.query('.dsh-invest-trade-limits input[aria-label="Credential reference"]') as HTMLInputElement;
    await flush(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
      setter?.call(credential, 'k');
      credential.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await click(view.query('.dsh-invest-trade-limits button'));
    expect(calls).toContain('update-account');
    view.unmount();
  });

  test('disables account creation when no executor supports the mode', async () => {
    const { api } = fakeApi();
    const view = mount(<PortfolioPage t={t} api={api} />);
    await flush(() => {});
    const mode = view.query('form.dsh-invest-trade-form select[aria-label="Execution mode"]') as HTMLSelectElement;
    await flush(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')?.set;
      setter?.call(mode, 'testnet');
      mode.dispatchEvent(new Event('change', { bubbles: true }));
    });
    const create = [...view.queryAll('form.dsh-invest-trade-form button')].find((button) => button.textContent === 'Create account') as HTMLButtonElement;
    expect(create.disabled).toBe(true);
    view.unmount();
  });

  test('sends a credential reference for testnet accounts', async () => {
    const { api, calls } = fakeApi();
    api.listExecutors = async () => [{ id: 'paper', modes: ['paper'] }, { id: 'testnet', modes: ['testnet'] }];
    let captured: CreateAccountInput | undefined;
    api.createAccount = async (input: CreateAccountInput) => { captured = input; calls.push('account'); return {}; };
    const view = mount(<PortfolioPage t={t} api={api} />);
    await flush(() => {});
    const mode = view.query('form.dsh-invest-trade-form select[aria-label="Execution mode"]') as HTMLSelectElement;
    await flush(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')?.set;
      setter?.call(mode, 'testnet');
      mode.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(mode.value).toBe('testnet');
    const credential = view.query('form.dsh-invest-trade-form input[aria-label="Credential reference"]') as HTMLInputElement;
    await flush(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
      setter?.call(credential, 'testnet-key');
      credential.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await click(view.queryAll('form.dsh-invest-trade-form button')[0]!);
    expect(captured).toMatchObject({ mode: 'testnet', credentialRef: { testnet: 'testnet-key' } });
    expect(calls).toContain('account');
    view.unmount();
  });

  test('falls back when the max order input is empty', async () => {
    const { api, calls } = fakeApi();
    const view = mount(<PortfolioPage t={t} api={api} />);
    await flush(() => {});
    const max = view.queryAll('form.dsh-invest-trade-form input')[2] as HTMLInputElement;
    await flush(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
      setter?.call(max, '');
      max.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await click(view.queryAll('form.dsh-invest-trade-form button')[0]!);
    expect(calls).toContain('account');
    view.unmount();
  });

  test('creates an account from the form', async () => {
    const { api, calls } = fakeApi();
    const view = mount(<PortfolioPage t={t} api={api} />);
    await flush(() => {});
    const create = view.queryAll('form.dsh-invest-trade-form button')[0]!;
    await click(create);
    expect(calls).toContain('account');
    view.unmount();
  });

  test('waits for and approves a pending human order', async () => {
    const { api, calls } = fakeApi({ pending: true });
    const view = mount(<PortfolioPage t={t} api={api} />);
    await flush(() => {});
    await click(view.queryAll('form.dsh-invest-trade-form button')[3]!);
    expect(view.text()).toContain('Waiting for approval');
    await click(view.queryAll('.dsh-invest-trade-pending button')[0]!);
    expect(calls).toContain('decide');
    expect(calls).toContain('order-approved');
    view.unmount();
  });

  test('disables an expired pending order', async () => {
    const { api } = fakeApi({ pending: true });
    api.placeOrder = async () => ({ approval: { id: 'ap-old', runId: 'r1', summary: 'old', createdAt: 1, status: 'pending', expiresAt: Date.now() - 1000 } });
    const view = mount(<PortfolioPage t={t} api={api} />);
    await flush(() => {});
    await click(view.queryAll('form.dsh-invest-trade-form button')[3]!);
    expect(view.text()).toContain('expired');
    const buttons = view.queryAll('.dsh-invest-trade-pending button') as HTMLButtonElement[];
    expect(buttons.every((button) => button.disabled)).toBe(true);
    view.unmount();
  });

  test('turns a known runtime error into an actionable message', async () => {
    const { api } = fakeApi();
    api.removeAccount = async () => { throw new Error('position-open'); };
    const view = mount(<PortfolioPage t={t} api={api} />);
    await flush(() => {});
    const remove = [...view.queryAll('button')].find((button) => button.textContent === 'Remove account')!;
    await click(remove);
    expect(view.text()).toContain('Close the open position before removing the account.');
    view.unmount();
  });

  test('translates a risk rejection', async () => {
    const { api } = fakeApi();
    api.placeOrder = async () => { throw new Error('max-drawdown'); };
    const view = mount(<PortfolioPage t={t} api={api} />);
    await flush(() => {});
    const order = [...view.queryAll('button')].find((button) => button.textContent === 'Place order')!;
    await click(order);
    expect(view.text()).toContain('The drawdown limit was reached.');
    view.unmount();
  });

  test('cancels a pending human order', async () => {
    const { api, calls } = fakeApi({ pending: true });
    const view = mount(<PortfolioPage t={t} api={api} />);
    await flush(() => {});
    await click(view.queryAll('form.dsh-invest-trade-form button')[3]!);
    await click(view.queryAll('.dsh-invest-trade-pending button')[2]!);
    expect(calls).toContain('cancel');
    expect(view.query('.dsh-invest-trade-pending')).toBeNull();
    view.unmount();
  });

  test('rejects a pending human order', async () => {
    const { api, calls } = fakeApi({ pending: true });
    const view = mount(<PortfolioPage t={t} api={api} />);
    await flush(() => {});
    await click(view.queryAll('form.dsh-invest-trade-form button')[3]!);
    await click(view.queryAll('.dsh-invest-trade-pending button')[1]!);
    expect(calls).toContain('decide');
    expect(calls).not.toContain('order-approved');
    view.unmount();
  });

  test('places an order when a run is selected', async () => {
    const { api, calls } = fakeApi();
    const view = mount(<PortfolioPage t={t} api={api} />);
    await flush(() => {});
    const submit = view.queryAll('form.dsh-invest-trade-form button')[3]!;
    await click(submit);
    expect(calls).toContain('order');
    view.unmount();
  });

  test('creates a run without a slug', async () => {
    const { api, calls } = fakeApi();
    const view = mount(<PortfolioPage t={t} api={api} />);
    await flush(() => {});
    const runForm = view.queryAll('form.dsh-invest-trade-form')[2]!;
    const slug = runForm.querySelectorAll('input')[1] as HTMLInputElement;
    await flush(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
      setter?.call(slug, '');
      slug.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await click(runForm.querySelector('button'));
    expect(calls).toContain('run');
    view.unmount();
  });

  test('attaches a portfolio to the current session', async () => {
    setSessionId('s1');
    const { api, calls } = fakeApi();
    const view = mount(<PortfolioPage t={t} api={api} />);
    await flush(() => {});
    await click(view.query('.dsh-invest-trade-attach button'));
    expect(calls).toContain('attach');
    view.unmount();
    setSessionId(undefined);
  });

  test('reports a missing session and detaches an attached portfolio', async () => {
    setSessionId(undefined);
    const first = fakeApi();
    const missing = mount(<PortfolioPage t={t} api={first.api} />);
    await flush(() => {});
    await click(missing.query('.dsh-invest-trade-attach button'));
    expect(missing.text()).toContain('no session id');
    missing.unmount();

    setSessionId('s1');
    const second = fakeApi();
    second.api.readState = async () => {
      const base = state();
      return { ...base, portfolios: { items: [{ ...base.portfolios.items[0]!, attachedSessionId: 's1' }], revision: 1 } } as TradingState;
    };
    const attached = mount(<PortfolioPage t={t} api={second.api} />);
    await flush(() => {});
    await click(attached.query('.dsh-invest-trade-attach button'));
    expect(second.calls).toContain('detach');
    attached.unmount();
    setSessionId(undefined);
  });

  test('adds an account to a portfolio', async () => {
    const { api, calls } = fakeApi();
    const view = mount(<PortfolioPage t={t} api={api} />);
    await flush(() => {});
    const button = [...view.queryAll('button')].find((item) => item.textContent === 'Add account');
    await click(button!);
    expect(calls).toContain('add-to-portfolio');
    view.unmount();
  });

  test('removes the active account from a portfolio', async () => {
    const { api, calls } = fakeApi();
    const base = state();
    api.readState = async () => ({ ...base, portfolios: { items: [{ ...base.portfolios.items[0]!, activeAccountId: 'a1' }], revision: 1 } } as TradingState);
    const view = mount(<PortfolioPage t={t} api={api} />);
    await flush(() => {});
    const button = [...view.queryAll('button')].find((item) => item.textContent === 'Remove from portfolio');
    await click(button!);
    expect(calls).toContain('remove-from-portfolio');
    view.unmount();
  });

  test('updates an account risk mode from the list', async () => {
    const { api, calls } = fakeApi();
    const view = mount(<PortfolioPage t={t} api={api} />);
    await flush(() => {});
    const select = view.query('.dsh-invest-trade-section select') as HTMLSelectElement;
    await flush(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')?.set;
      setter?.call(select, 'human-approval');
      select.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(calls).toContain('update-account');
    view.unmount();
  });

  test('falls back to paper when no executor is registered', async () => {
    const { api } = fakeApi();
    api.listExecutors = async () => [];
    const view = mount(<PortfolioPage t={t} api={api} />);
    await flush(() => {});
    const select = view.query('select[aria-label="Executor"]') as HTMLSelectElement;
    expect(select.value).toBe('paper');
    view.unmount();
  });

  test('defaults a missing account risk mode to autonomous', async () => {
    const { api } = fakeApi();
    const base = state();
    const { defaultRiskMode: _ignored, ...accountWithoutRisk } = base.accounts.items[0]!;
    api.readState = async () => ({ ...base, accounts: { items: [accountWithoutRisk as unknown as TradingAccount], revision: 1 } } as TradingState);
    const view = mount(<PortfolioPage t={t} api={api} />);
    await flush(() => {});
    const select = view.query('select[aria-label="Default risk mode"]') as HTMLSelectElement;
    expect(select.value).toBe('autonomous');
    view.unmount();
  });

  test('shows a connected account state', async () => {
    const { api } = fakeApi();
    const base = state();
    api.readState = async () => ({
      ...base,
      accounts: { items: [{ ...base.accounts.items[0]!, state: 'connected' }], revision: 1 },
    } as TradingState);
    const view = mount(<PortfolioPage t={t} api={api} />);
    await flush(() => {});
    expect(view.text()).toContain('connected');
    view.unmount();
  });

  test('sends reduceOnly with the order', async () => {
    const { api } = fakeApi();
    let captured: PlaceOrderInput | undefined;
    api.placeOrder = async (input) => { captured = input; return {}; };
    const view = mount(<PortfolioPage t={t} api={api} />);
    await flush(() => {});
    const checkbox = view.query('input[type="checkbox"]') as HTMLInputElement;
    await flush(() => { checkbox.click(); });
    const order = [...view.queryAll('button')].find((button) => button.textContent === 'Place order')!;
    await click(order);
    expect(captured).toMatchObject({ reduceOnly: true });
    view.unmount();
  });

  test('disables run creation when the portfolio has no accounts', async () => {
    const { api } = fakeApi();
    const base = state();
    api.readState = async () => ({ ...base, portfolios: { items: [{ ...base.portfolios.items[0]!, accountIds: [] }], revision: 1 } } as TradingState);
    const view = mount(<PortfolioPage t={t} api={api} />);
    await flush(() => {});
    const button = [...view.queryAll('form.dsh-invest-trade-form button')].find((item) => item.textContent === 'Create run') as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    view.unmount();
  });

  test('falls back to ids when run relations are missing', async () => {
    const { api } = fakeApi({ runs: [run({ accountId: 'gone', portfolioId: 'lost' })] });
    const view = mount(<PortfolioPage t={t} api={api} />);
    await flush(() => {});
    expect(view.text()).toContain('gone · lost');
    view.unmount();
  });

  test('shows an empty risk policy list', async () => {
    const { api } = fakeApi();
    api.listRiskPolicies = async () => [];
    const view = mount(<PortfolioPage t={t} api={api} />);
    await flush(() => {});
    expect(view.text()).toContain('Nothing yet.');
    view.unmount();
  });

  test('shows the run report timestamp', async () => {
    const { api } = fakeApi();
    api.readRunReport = async () => ({ asOf: 1000, metrics: { trades: 1 } });
    const view = mount(<PortfolioPage t={t} api={api} />);
    await flush(() => {});
    expect(view.text()).toContain('Run facts · 00:00:01');
    view.unmount();
  });

  test('lists active risk policies', async () => {
    const view = mount(<PortfolioPage t={t} api={fakeApi().api} />);
    await flush(() => {});
    expect(view.text()).toContain('core:limits · v1');
    view.unmount();
  });

  test('shows cash, equity and pnl', async () => {
    const { api } = fakeApi();
    api.accountSummary = async () => ({ cash: 400, positionsValue: 660, equity: 1060, pnl: 60, dayPnl: 5 });
    const view = mount(<PortfolioPage t={t} api={api} />);
    await flush(() => {});
    expect(view.text()).toContain('Cash 400.00 · Equity 1060.00 · PnL 60.00 · Today 5.00');
    view.unmount();
  });

  test('falls back for an open order without an id', async () => {
    const { api } = fakeApi();
    api.openOrders = async () => [{}];
    const view = mount(<PortfolioPage t={t} api={api} />);
    await flush(() => {});
    expect(view.text()).toContain('order');
    view.unmount();
  });

  test('shows and cancels open orders', async () => {
    const { api, calls } = fakeApi();
    api.openOrders = async () => [{ clientOrderId: 'c1' }];
    const view = mount(<PortfolioPage t={t} api={api} />);
    await flush(() => {});
    expect(view.text()).toContain('c1');
    const cancel = [...view.queryAll('button')].find((button) => button.textContent === 'Cancel')!;
    await click(cancel);
    expect(calls).toContain('cancel-order');
    view.unmount();
  });

  test('lists the selected account positions', async () => {
    const { api } = fakeApi();
    api.accountPositions = async () => [{ instrumentId: 'BTC/USDT', qty: 0.01, avgPrice: 60000, markPrice: 66000, notional: 660 }];
    const view = mount(<PortfolioPage t={t} api={api} />);
    await flush(() => {});
    expect(view.text()).toContain('BTC/USDT · 0.01 @ 60000 · mark 66000 · 660.00');
    view.unmount();
  });

  test('creates a run with the selected account and portfolio', async () => {
    const { api } = fakeApi();
    const base = state();
    let captured: unknown;
    api.readState = async () => ({
      ...base,
      accounts: { items: [base.accounts.items[0]!, { ...base.accounts.items[0]!, id: 'a2', label: 'Second' }], revision: 2 },
      portfolios: { items: [base.portfolios.items[0]!, { ...base.portfolios.items[0]!, id: 'p2', name: 'Second', accountIds: ['a2'], activeAccountId: 'a2' }], revision: 2 },
    } as TradingState);
    api.createRun = async (input) => { captured = input; return run(); };
    const view = mount(<PortfolioPage t={t} api={api} />);
    await flush(() => {});
    const account = view.query('select[aria-label="Run account"]') as HTMLSelectElement;
    const portfolio = view.query('select[aria-label="Run portfolio"]') as HTMLSelectElement;
    const set = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!;
    await flush(() => { set.call(account, 'a2'); account.dispatchEvent(new Event('change', { bubbles: true })); });
    await flush(() => { set.call(portfolio, 'p2'); portfolio.dispatchEvent(new Event('change', { bubbles: true })); });
    await click(view.queryAll('form.dsh-invest-trade-form')[2]!.querySelector('button')!);
    expect(captured).toMatchObject({ accountId: 'a2', portfolioId: 'p2' });
    view.unmount();
  });

  test('adds a trigger for the selected run', async () => {
    const { api, calls } = fakeApi();
    const view = mount(<PortfolioPage t={t} api={api} />);
    await flush(() => {});
    const triggerForm = view.queryAll('form.dsh-invest-trade-form').at(-1)!;
    await click(triggerForm.querySelector('button'));
    expect(calls).toContain('add-trigger');
    expect(view.text()).toContain('No triggers for this run yet.');
    view.unmount();
  });

  test('disables starting a stopped run', async () => {
    const { api } = fakeApi();
    const base = state();
    api.readState = async () => ({ ...base, runs: base.runs.map((run) => ({ ...run, status: 'stopped' as const })) } as TradingState);
    const view = mount(<PortfolioPage t={t} api={api} />);
    await flush(() => {});
    expect(view.text()).toContain('Stopped');
    expect([...view.queryAll('button')].some((button) => button.textContent === 'Start')).toBe(false);
    view.unmount();
  });

  test('disables saving an account mode without an executor', async () => {
    const { api } = fakeApi();
    const view = mount(<PortfolioPage t={t} api={api} />);
    await flush(() => {});
    const mode = view.query('.dsh-invest-trade-limits select[aria-label="Execution mode"]') as HTMLSelectElement;
    await flush(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!;
      setter.call(mode, 'testnet');
      mode.dispatchEvent(new Event('change', { bubbles: true }));
    });
    const save = [...view.queryAll('.dsh-invest-trade-limits button')].find((button) => button.textContent === 'Save limits') as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    view.unmount();
  });

  test('shows a latched kill switch from the persisted run', async () => {
    const { api } = fakeApi();
    const base = state();
    api.readState = async () => ({ ...base, runs: base.runs.map((run) => ({ ...run, killSwitch: true })) } as TradingState);
    const view = mount(<PortfolioPage t={t} api={api} />);
    await flush(() => {});
    expect(view.text()).toContain('Reset kill');
    view.unmount();
  });

  test('switches the active account', async () => {
    const { api, calls } = fakeApi();
    const view = mount(<PortfolioPage t={t} api={api} />);
    await flush(() => {});
    const select = view.query('.dsh-invest-portfolio-active') as HTMLSelectElement;
    await flush(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')?.set;
      setter?.call(select, 'a1');
      select.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(calls).toContain('active');
    view.unmount();
  });

  test('shows the trigger fire count', async () => {
    const { api } = fakeApi();
    api.listTriggers = async () => [{ id: 't1', runId: 'r1', instrumentId: 'BTC/USDT', kind: 'price.cross', threshold: 100, cooldownMs: 0 }];
    api.listTriggerStates = async () => [{ id: 't1', fireCount: 2, lastFiredAt: 1_700_000_000_000 }];
    const view = mount(<PortfolioPage t={t} api={api} />);
    await flush(() => {});
    expect(view.text()).toContain('fired');
    view.unmount();
  });

  test('hides direction for percent triggers', async () => {
    const { api } = fakeApi();
    const view = mount(<PortfolioPage t={t} api={api} />);
    await flush(() => {});
    const kind = view.query('form.dsh-invest-trade-form select[aria-label="Kind"]') as HTMLSelectElement;
    await flush(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')?.set;
      setter?.call(kind, 'pct.change');
      kind.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(view.query('form.dsh-invest-trade-form select[aria-label="Direction"]')).toBeNull();
    view.unmount();
  });

  test('removes a listed trigger', async () => {
    const { api, calls } = fakeApi();
    api.listTriggers = async () => [{ id: 't1', runId: 'r1', instrumentId: 'BTC/USDT', kind: 'price.cross', threshold: 100, cooldownMs: 0 }];
    const view = mount(<PortfolioPage t={t} api={api} />);
    await flush(() => {});
    const triggerList = [...view.queryAll('.dsh-invest-trade-section')].find((section) => section.querySelector('h3')?.textContent === 'Triggers')!;
    await click(triggerList.querySelector('li button'));
    expect(calls).toContain('remove-trigger');
    view.unmount();
  });

  test('edits account limits', async () => {
    const { api, calls } = fakeApi();
    const view = mount(<PortfolioPage t={t} api={api} />);
    await flush(() => {});
    const max = view.queryAll('.dsh-invest-trade-limits input')[0] as HTMLInputElement;
    await flush(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
      setter?.call(max, '5000');
      max.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await click(view.query('.dsh-invest-trade-limits button'));
    expect(calls).toContain('update-account');
    view.unmount();
  });

  test('tests an account connection', async () => {
    const { api, calls } = fakeApi();
    const view = mount(<PortfolioPage t={t} api={api} />);
    await flush(() => {});
    await click(view.query('.dsh-invest-trade-test'));
    expect(calls).toContain('test-account');
    view.unmount();
  });

  test('shows a failed connection test', async () => {
    const { api } = fakeApi();
    api.testAccount = async () => ({ ok: false, message: 'offline' });
    const view = mount(<PortfolioPage t={t} api={api} />);
    await flush(() => {});
    await click(view.query('.dsh-invest-trade-test'));
    expect(view.text()).toContain('offline');
    view.unmount();
  });

  test('removes an account from the list', async () => {
    const { api, calls } = fakeApi();
    const view = mount(<PortfolioPage t={t} api={api} />);
    await flush(() => {});
    await click(view.query('.dsh-invest-trade-remove'));
    expect(calls).toContain('remove-account');
    view.unmount();
  });

  test('creates a portfolio and a run', async () => {
    const { api, calls } = fakeApi();
    const view = mount(<PortfolioPage t={t} api={api} />);
    await flush(() => {});
    await click(view.queryAll('form.dsh-invest-trade-form button')[1]!);
    await click(view.queryAll('form.dsh-invest-trade-form button')[2]!);
    expect(calls).toContain('portfolio');
    expect(calls).toContain('run');
    view.unmount();
  });

  test('latches the kill switch from a run row', async () => {
    const { api, calls } = fakeApi();
    const view = mount(<PortfolioPage t={t} api={api} />);
    await flush(() => {});
    await click(view.queryAll('.dsh-invest-trade-actions button')[3]!);
    expect(calls).toContain('kill');
    await click(view.queryAll('.dsh-invest-trade-actions button')[3]!);
    expect(calls.filter((call) => call === 'kill')).toHaveLength(2);
    view.unmount();
  });

  test('shows a reconciliation failure', async () => {
    const { api } = fakeApi();
    api.reconcileRun = async () => ({ ok: false, message: 'venue mismatch' });
    const view = mount(<PortfolioPage t={t} api={api} />);
    await flush(() => {});
    const reconcile = [...view.queryAll('button')].find((button) => button.textContent === 'Reconcile')!;
    await click(reconcile);
    expect(view.text()).toContain('venue mismatch');
    api.reconcileRun = async () => ({ ok: false });
    await click(reconcile);
    expect(view.text()).toContain('Reconciliation failed.');
    view.unmount();
  });

  test('stops a run and resumes a paused run', async () => {
    const { api, calls } = fakeApi();
    const view = mount(<PortfolioPage t={t} api={api} />);
    await flush(() => {});
    await click(view.queryAll('.dsh-invest-trade-actions button')[1]!);
    expect(calls).toContain('stop');
    view.unmount();
    const paused = fakeApi({ runs: [run({ status: 'paused' })] });
    const second = mount(<PortfolioPage t={t} api={paused.api} />);
    await flush(() => {});
    await click(second.queryAll('.dsh-invest-trade-actions button')[0]!);
    expect(paused.calls).toContain('resume');
    second.unmount();
  });

  test('shows unavailable without a client and a write error', async () => {
    const noClient = mount(<PortfolioPage t={t} />);
    await flush(() => {});
    expect(noClient.text()).toContain('unavailable');
    noClient.unmount();
    const failing = fakeApi({ failWrite: true });
    const view = mount(<PortfolioPage t={t} api={failing.api} />);
    await flush(() => {});
    await click(view.queryAll('form.dsh-invest-trade-form button')[0]!);
    expect(view.text()).toContain('write failed');
    view.unmount();
  });

  test('renders empty state and surfaces a non-Error write failure', async () => {
    const empty = fakeApi({ runs: [] });
    const view = mount(<PortfolioPage t={t} api={empty.api} />);
    await flush(() => {});
    expect(view.text()).toContain('Nothing yet.');
    view.unmount();
    const failing = fakeApi({ failWrite: 'string' });
    const second = mount(<PortfolioPage t={t} api={failing.api} />);
    await flush(() => {});
    await click(second.queryAll('form.dsh-invest-trade-form button')[0]!);
    expect(second.text()).toContain('write failed string');
    second.unmount();
  });

  test('refresh and back controls are harmless without a page shell', async () => {
    const { api } = fakeApi();
    const view = mount(<PortfolioPage t={t} api={api} />);
    await flush(() => {});
    const links = view.queryAll('.dsh-invest-trade-link');
    await click(links[0]!);
    await click(links[1]!);
    expect(view.text()).toContain('Trading');
    view.unmount();
  });

  test('starts a created run', async () => {
    const created = fakeApi({ runs: [run({ status: 'created' })] });
    const view = mount(<PortfolioPage t={t} api={created.api} />);
    await flush(() => {});
    await click(view.queryAll('.dsh-invest-trade-actions button')[0]!);
    expect(created.calls).toContain('start');
    view.unmount();
  });

  test('shows read-only controls for an observer session', async () => {
    const { api } = fakeApi();
    const base = state();
    api.readState = async () => ({ ...base, portfolios: { items: [{ ...base.portfolios.items[0]!, attachedSessionId: 'other' }], revision: 1 } } as TradingState);
    const view = mount(<PortfolioPage t={t} api={api} />);
    await flush(() => {});
    expect(view.text()).toContain('Read-only');
    const place = [...view.queryAll('button')].find((button) => button.textContent === 'Place order') as HTMLButtonElement;
    expect(place.disabled).toBe(true);
    const pause = [...view.queryAll('.dsh-invest-trade-actions button')].find((button) => button.textContent === 'Pause') as HTMLButtonElement;
    expect(pause.disabled).toBe(true);
    view.unmount();
  });

  test('prefers a running run on load', async () => {
    const view = mount(<PortfolioPage t={t} api={fakeApi({ runs: [run({ id: 'stopped', name: 'Stopped', slug: 'stopped', status: 'stopped' }), run({ id: 'live', name: 'Live', slug: 'live' })] }).api} />);
    await flush(() => {});
    const select = view.query('select[aria-label="Select a run"]') as HTMLSelectElement;
    expect(select.value).toBe('live');
    view.unmount();
  });

  test('reconciles a run from the list', async () => {
    const { api, calls } = fakeApi();
    const view = mount(<PortfolioPage t={t} api={api} />);
    await flush(() => {});
    const reconcile = [...view.queryAll('button')].find((button) => button.textContent === 'Reconcile')!;
    await click(reconcile);
    expect(calls).toContain('reconcile');
    view.unmount();
  });

  test('disables ordering on a stopped run', async () => {
    const stopped = fakeApi({ runs: [run({ status: 'stopped' })] });
    const view = mount(<PortfolioPage t={t} api={stopped.api} />);
    await flush(() => {});
    const place = [...view.queryAll('button')].find((button) => button.textContent === 'Place order') as HTMLButtonElement;
    expect(place.disabled).toBe(true);
    expect(view.text()).toContain('The run is not running.');
    view.unmount();
  });

  test('keeps a stopped run stopped', async () => {
    const stopped = fakeApi({ runs: [run({ status: 'stopped' })] });
    const view = mount(<PortfolioPage t={t} api={stopped.api} />);
    await flush(() => {});
    await click(view.queryAll('.dsh-invest-trade-actions button')[0]!);
    expect(stopped.calls).not.toContain('start');
    expect(view.text()).toContain('Stopped');
    expect(view.queryAll('.dsh-invest-trade-actions button')).toHaveLength(3);
    view.unmount();
  });

  test('renders empty accounts and portfolios and ignores submits without a client', async () => {
    const empty = { accounts: { items: [], revision: 0 }, portfolios: { items: [], revision: 0 }, runs: [] } as unknown as TradingState;
    const api = { ...fakeApi().api, async readState() { return empty; } } as TradingApi;
    const view = mount(<PortfolioPage t={t} api={api} />);
    await flush(() => {});
    expect(view.queryAll('.dsh-invest-trade-muted').length).toBeGreaterThan(2);
    view.unmount();
    const noClient = mount(<PortfolioPage t={t} />);
    await flush(() => {});
    const button = noClient.query('form.dsh-invest-trade-form button');
    expect(button).toBeNull();
    noClient.unmount();
  });

  test('shows a report read failure and renders intent/signal activity', async () => {
    const { api } = fakeApi();
    api.readRunReport = async () => { throw new Error('report failed'); };
    const failing = mount(<PortfolioPage t={t} api={api} />);
    await flush(() => {});
    expect(failing.text()).toContain('report failed');
    failing.unmount();
    const fallback = fakeApi();
    fallback.api.readRunJournal = async () => ({ records: [
      { type: 'intent', intent: { clientOrderId: 'i1' } },
      { type: 'admission', signalId: 's1' },
    ], lastSeq: 2, badTail: false });
    const view = mount(<PortfolioPage t={t} api={fallback.api} />);
    await flush(() => {});
    expect(view.text()).toContain('i1');
    expect(view.text()).toContain('s1');
    view.unmount();
  });

  test('renders fallback metrics and an event without ids', async () => {
    const { api } = fakeApi();
    api.readRunReport = async () => ({});
    api.readRunJournal = async () => ({ records: [{}], lastSeq: 0, badTail: false });
    const view = mount(<PortfolioPage t={t} api={api} />);
    await flush(() => {});
    expect(view.text()).toContain('—');
    expect(view.text()).toContain('event');
    view.unmount();
  });

  test('shows a readable error when state cannot load', async () => {
    const view = mount(<PortfolioPage t={t} api={fakeApi({ fail: true }).api} />);
    await flush(() => {});
    expect(view.text()).toContain('offline');
    view.unmount();
  });
});
