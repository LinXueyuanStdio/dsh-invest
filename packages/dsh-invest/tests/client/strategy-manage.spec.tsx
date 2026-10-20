import { describe, expect, test, vi } from 'vitest';
import { StrategyManage } from '../../src/client/components/strategy-manage.tsx';
import type { TradingApi } from '../../src/client/trading-api.ts';
import { setSessionId } from '../../src/client/shell.ts';
import { flush, mount } from './helpers/kit.ts';

const t = (key: string): string => key;
const portfolio = { id: 'p1', name: 'Main', slug: 'main', accountIds: ['a1'], attachedSessionId: undefined, activeAccountId: 'a1' };
const run = { id: 'r1', name: 'Run 1', slug: 'r1', portfolioId: 'p1', accountId: 'a1', status: 'created', riskMode: 'autonomous', executionMode: 'paper', sessionId: '', riskPolicies: [], createdAt: 1 };
function api(overrides: Record<string, unknown> = {}): TradingApi {
  return {
    async readState() { return { accounts: { revision: 1, items: [{ id: 'a1', label: 'Paper', executorId: 'paper', mode: 'paper', limits: { symbolAllowlist: ['BTC/USDT'] }, defaultRiskMode: 'autonomous' }] }, portfolios: { revision: 1, items: [portfolio] }, runs: [run] } as never; },
    async createPortfolio() { return {}; },
    async addAccountToPortfolio() { return {}; },
    async attachPortfolio() { return {}; },
    async detachPortfolio() { return {}; },
    async createRun() { return run; },
    async setActiveAccount() { return {}; },
    async removeAccountFromPortfolio() { return {}; },
    ...overrides,
  } as unknown as TradingApi;
}

describe('StrategyManage', () => {
  test('creates a strategy, adds and attaches an account, creates and opens a run', async () => {
    const createPortfolio = vi.fn(async () => ({}));
    const add = vi.fn(async () => ({}));
    const attach = vi.fn(async () => ({}));
    const createRun = vi.fn(async () => run);
    const open = vi.fn();
    setSessionId('s1');
    const view = mount(<StrategyManage t={t} api={api({ createPortfolio, addAccountToPortfolio: add, attachPortfolio: attach, createRun })} onOpenRun={open} />);
    await flush(() => {});
    expect(view.text()).toContain('Main');
    // Run 名与 slug 都不预填一个与用户无关的常量。
    expect((view.query('[data-testid="run-name"]') as HTMLInputElement).value).toBe('');
    expect((view.query('[data-testid="run-slug"]') as HTMLInputElement).value).toBe('');

    const set = (testid: string, value: string): void => {
      const input = view.query(`[data-testid="${testid}"]`) as HTMLInputElement;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    };
    await flush(() => { set('portfolio-id', 'p2'); set('portfolio-name', 'Second'); });
    await flush(() => { (view.query('[data-testid="portfolio-create"]') as HTMLButtonElement).click(); });
    expect(createPortfolio).toHaveBeenCalled();
    await flush(() => { (view.query('[data-testid="portfolio-p1-add"]') as HTMLButtonElement).click(); });
    expect(add).toHaveBeenCalledWith('p1', 'a1');
    await flush(() => { (view.query('[data-testid="portfolio-p1-remove"]') as HTMLButtonElement).click(); });
    await flush(() => { (view.query('[data-testid="portfolio-p1-attach"]') as HTMLButtonElement).click(); });
    expect(attach).toHaveBeenCalled();
    await flush(() => {
      set('run-name', 'Run 2');
    });
    // slug 跟随名字生成,用户不必自己想一个。
    expect((view.query('[data-testid="run-slug"]') as HTMLInputElement).value).toBe('run-2');
    await flush(() => {
      set('run-slug', '');
    });
    await flush(() => {
      const portfolio = view.query('[data-testid="run-portfolio"]') as HTMLSelectElement;
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(portfolio, 'p1');
      portfolio.dispatchEvent(new Event('change', { bubbles: true }));
      const risk = view.query('[data-testid="run-risk"]') as HTMLSelectElement;
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(risk, 'human-approval');
      risk.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await flush(() => {});
    await flush(() => { (view.query('[data-testid="run-create"]') as HTMLButtonElement).click(); });
    expect(createRun).toHaveBeenCalled();
    await flush(() => { (view.query('[data-testid="manage-run-open-r1"]') as HTMLButtonElement).click(); });
    expect(open).toHaveBeenCalledWith('r1', 'p1');
    view.unmount();
    setSessionId(undefined);
  });

  test('surfaces a create failure', async () => {
    const view = mount(<StrategyManage t={t} api={api({ async createPortfolio() { throw 'create failed'; } })} onOpenRun={vi.fn()} />);
    await flush(() => {});
    const id = view.query('[data-testid="portfolio-id"]') as HTMLInputElement;
    const name = view.query('[data-testid="portfolio-name"]') as HTMLInputElement;
    await flush(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(id, 'p2');
      id.dispatchEvent(new Event('input', { bubbles: true }));
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(name, 'Second');
      name.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await flush(() => { (view.query('[data-testid="portfolio-create"]') as HTMLButtonElement).click(); });
    expect(view.text()).toContain('create failed');
    view.unmount();
  });

  test('detaches, reports a missing session, and stringifies read errors', async () => {
    const attached = { ...portfolio, attachedSessionId: 's1' };
    const detach = vi.fn(async () => ({}));
    setSessionId('s1');
    const view = mount(<StrategyManage t={t} api={api({ async readState() { return { accounts: { revision: 1, items: [{ id: 'a1', label: 'Paper', executorId: 'paper', mode: 'paper', limits: {}, defaultRiskMode: 'autonomous' }] }, portfolios: { revision: 1, items: [attached] }, runs: [] } as never; }, detachPortfolio: detach })} onOpenRun={vi.fn()} />);
    await flush(() => {});
    expect(view.text()).toContain('attached');
    await flush(() => { (view.query('[data-testid="portfolio-p1-attach"]') as HTMLButtonElement).click(); });
    expect(detach).toHaveBeenCalled();
    view.unmount();
    setSessionId(undefined);
    const noSession = mount(<StrategyManage t={t} api={api()} onOpenRun={vi.fn()} />);
    await flush(() => {});
    await flush(() => { (noSession.query('[data-testid="portfolio-p1-attach"]') as HTMLButtonElement).click(); });
    expect(noSession.text()).toContain('trading.noSession');
    noSession.unmount();
    const stringError = mount(<StrategyManage t={t} api={api({ async readState() { throw 'offline'; } })} onOpenRun={vi.fn()} />);
    await flush(() => {});
    expect(stringError.text()).toContain('offline');
    stringError.unmount();
  });

  test('fails open without a client and renders the empty list', async () => {
    const none = mount(<StrategyManage t={t} onOpenRun={vi.fn()} />);
    await flush(() => {});
    expect(none.text()).toContain('trading.unavailable');
    none.unmount();
    const empty = mount(<StrategyManage t={t} api={api({ async readState() { return { accounts: { revision: 0, items: [] }, portfolios: { revision: 0, items: [] }, runs: [] } as never; } })} onOpenRun={vi.fn()} />);
    await flush(() => {});
    expect(empty.text()).toContain('trading.empty');
    empty.unmount();
  });

  test('surfaces a read error', async () => {
    const broken = mount(<StrategyManage t={t} api={api({ async readState() { throw new Error('offline'); } })} onOpenRun={vi.fn()} />);
    await flush(() => {});
    expect(broken.text()).toContain('offline');
    broken.unmount();
  });
});
