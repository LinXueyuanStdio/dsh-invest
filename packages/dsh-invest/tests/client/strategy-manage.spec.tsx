import { describe, expect, test, vi } from 'vitest';
import { StrategyManage } from '../../src/client/components/strategy-manage.tsx';
import type { TradingApi } from '../../src/client/trading-api.ts';
import { setSessionId } from '../../src/client/shell.ts';
import { flush, mount } from './helpers/kit.ts';

const t = (key: string): string => key;
const strategy = { id: 'p1', name: 'Main', slug: 'main', attachedSessionId: undefined };
const executorSession = { id: 'r1', name: 'Executor Session 1', slug: 'r1', strategyId: 'p1', execution: { kind: 'paper', accounts: [{ accountId: 'a1', executorId: 'paper:binance:spot', initialCash: 1000 }] }, status: 'created', riskRuleId: 'full-access', sessionId: '',  createdAt: 1 };
function api(overrides: Record<string, unknown> = {}): TradingApi {
  return {
    async readState() { return { accounts: { revision: 1, items: [{ id: 'a1', label: 'Binance testnet', executorId: 'testnet:binance:spot', mode: 'testnet', limits: { symbolAllowlist: ['BTC/USDT'] }, defaultRiskRuleId: 'full-access' }] }, strategies: { revision: 1, items: [strategy] }, executorSessions: [executorSession] } as never; },
    async createStrategy() { return {}; },
    async attachStrategy() { return {}; },
    async detachStrategy() { return {}; },
    async createExecutorSession() { return executorSession; },
    ...overrides,
  } as unknown as TradingApi;
}

describe('StrategyManage', () => {
  test('creates a strategy, attaches it, creates and opens a executorSession', async () => {
    const createStrategy = vi.fn(async () => ({}));
    const attach = vi.fn(async () => ({}));
    const createExecutorSession = vi.fn(async () => executorSession);
    const open = vi.fn();
    setSessionId('s1');
    const view = mount(<StrategyManage t={t} api={api({ createStrategy, attachStrategy: attach, createExecutorSession })} onOpenExecutorSession={open} />);
    await flush(() => {});
    expect(view.text()).toContain('Main');
    // Executor Session 名与 slug 都不预填一个与用户无关的常量。
    expect((view.query('[data-testid="session-name"]') as HTMLInputElement).value).toBe('');
    expect((view.query('[data-testid="session-slug"]') as HTMLInputElement).value).toBe('');

    const set = (testid: string, value: string): void => {
      const input = view.query(`[data-testid="${testid}"]`) as HTMLInputElement;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    };
    await flush(() => { set('strategy-id', 'p2'); set('strategy-name', 'Second'); });
    await flush(() => { (view.query('[data-testid="strategy-create"]') as HTMLButtonElement).click(); });
    expect(createStrategy).toHaveBeenCalled();
    // 管理面不再有「加/移除/设为当前账户」:账户属于 Executor Session 的执行目标,不是策略的成员边。
    expect(view.query('[data-testid="strategy-p1-add"]')).toBeNull();
    expect(view.query('[data-testid="strategy-p1-remove"]')).toBeNull();
    await flush(() => { (view.query('[data-testid="strategy-p1-attach"]') as HTMLButtonElement).click(); });
    expect(attach).toHaveBeenCalled();
    await flush(() => {
      set('session-name', 'Executor Session 2');
    });
    // slug 跟随名字生成,用户不必自己想一个。
    expect((view.query('[data-testid="session-slug"]') as HTMLInputElement).value).toBe('executor-session-2');
    await flush(() => {
      set('session-slug', '');
    });
    await flush(() => {
      const strategy = view.query('[data-testid="session-strategy"]') as HTMLSelectElement;
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(strategy, 'p1');
      strategy.dispatchEvent(new Event('change', { bubbles: true }));
      const risk = view.query('[data-testid="session-risk"]') as HTMLSelectElement;
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(risk, 'human-approval');
      risk.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await flush(() => {});
    await flush(() => { (view.query('[data-testid="session-create"]') as HTMLButtonElement).click(); });
    // Executor Session 的执行目标携带账户:回测没有账户,paper/testnet/live 落在具体账户上。
    expect(createExecutorSession).toHaveBeenCalledWith(expect.objectContaining({
      strategyId: 'p1',
      name: 'Executor Session 2',
      execution: { kind: 'testnet', accountId: 'a1' },
      riskRuleId: 'human-approval',
    }));
    await flush(() => { (view.query('[data-testid="manage-session-open-r1"]') as HTMLButtonElement).click(); });
    expect(open).toHaveBeenCalledWith('r1', 'p1');
    view.unmount();
    setSessionId(undefined);
  });

  test('creates a paper executor session from a paper executor without a global paper account', async () => {
    const createExecutorSession = vi.fn(async () => executorSession);
    const view = mount(<StrategyManage
      t={t}
      api={api({
        createExecutorSession,
        async listExecutors() { return [{ id: 'paper:binance:usdm', modes: ['paper'], mode: 'paper', market: 'perp' }]; },
      })}
      onOpenExecutorSession={vi.fn()}
    />);
    await flush(() => {});
    const set = (testid: string, value: string): void => {
      const input = view.query(`[data-testid="${testid}"]`) as HTMLInputElement;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    };
    const select = (testid: string, value: string): void => {
      const input = view.query(`[data-testid="${testid}"]`) as HTMLSelectElement;
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(input, value);
      input.dispatchEvent(new Event('change', { bubbles: true }));
    };
    await flush(() => { set('session-name', 'Paper executorSession'); });
    await flush(() => { select('session-paper-executor', 'paper:binance:usdm'); });
    expect(view.query('[data-testid="session-paper-cash"]')).not.toBeNull();
    await flush(() => { set('session-paper-cash', '2500'); set('session-paper-leverage', '3'); });
    await flush(() => { (view.query('[data-testid="session-create"]') as HTMLButtonElement).click(); });
    expect(createExecutorSession).toHaveBeenCalledWith(expect.objectContaining({
      strategyId: 'p1',
      name: 'Paper executorSession',
      execution: { kind: 'paper', accounts: [{ executorId: 'paper:binance:usdm', initialCash: 2500, leverage: 3 }] },
    }));
    view.unmount();
  });

  test('surfaces a create failure', async () => {
    const view = mount(<StrategyManage t={t} api={api({ async createStrategy() { throw 'create failed'; } })} onOpenExecutorSession={vi.fn()} />);
    await flush(() => {});
    const id = view.query('[data-testid="strategy-id"]') as HTMLInputElement;
    const name = view.query('[data-testid="strategy-name"]') as HTMLInputElement;
    await flush(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(id, 'p2');
      id.dispatchEvent(new Event('input', { bubbles: true }));
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(name, 'Second');
      name.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await flush(() => { (view.query('[data-testid="strategy-create"]') as HTMLButtonElement).click(); });
    expect(view.text()).toContain('create failed');
    view.unmount();
  });

  test('detaches, reports a missing session, and stringifies read errors', async () => {
    const attached = { ...strategy, attachedSessionId: 's1' };
    const detach = vi.fn(async () => ({}));
    setSessionId('s1');
    const view = mount(<StrategyManage t={t} api={api({ async readState() { return { accounts: { revision: 1, items: [{ id: 'a1', label: 'Binance testnet', executorId: 'testnet:binance:spot', mode: 'testnet', limits: {}, defaultRiskRuleId: 'full-access' }] }, strategies: { revision: 1, items: [attached] }, executorSessions: [] } as never; }, detachStrategy: detach })} onOpenExecutorSession={vi.fn()} />);
    await flush(() => {});
    expect(view.text()).toContain('attached');
    await flush(() => { (view.query('[data-testid="strategy-p1-attach"]') as HTMLButtonElement).click(); });
    expect(detach).toHaveBeenCalled();
    view.unmount();
    setSessionId(undefined);
    const noSession = mount(<StrategyManage t={t} api={api()} onOpenExecutorSession={vi.fn()} />);
    await flush(() => {});
    await flush(() => { (noSession.query('[data-testid="strategy-p1-attach"]') as HTMLButtonElement).click(); });
    expect(noSession.text()).toContain('trading.noSession');
    noSession.unmount();
    const stringError = mount(<StrategyManage t={t} api={api({ async readState() { throw 'offline'; } })} onOpenExecutorSession={vi.fn()} />);
    await flush(() => {});
    expect(stringError.text()).toContain('offline');
    stringError.unmount();
  });

  test('fails open without a client and renders the empty list', async () => {
    const none = mount(<StrategyManage t={t} onOpenExecutorSession={vi.fn()} />);
    await flush(() => {});
    expect(none.text()).toContain('trading.unavailable');
    none.unmount();
    const empty = mount(<StrategyManage t={t} api={api({ async readState() { return { accounts: { revision: 0, items: [] }, strategies: { revision: 0, items: [] }, executorSessions: [] } as never; } })} onOpenExecutorSession={vi.fn()} />);
    await flush(() => {});
    expect(empty.text()).toContain('trading.empty');
    empty.unmount();
  });

  test('surfaces a read error', async () => {
    const broken = mount(<StrategyManage t={t} api={api({ async readState() { throw new Error('offline'); } })} onOpenExecutorSession={vi.fn()} />);
    await flush(() => {});
    expect(broken.text()).toContain('offline');
    broken.unmount();
  });
});
