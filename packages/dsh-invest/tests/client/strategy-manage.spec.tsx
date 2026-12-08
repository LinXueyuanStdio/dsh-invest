import { describe, expect, test, vi } from 'vitest';
import { StrategyManage } from '../../src/client/components/strategy-manage.tsx';
import type { TradingApi } from '../../src/client/trading-api.ts';
import type { ExecutorSessionSummaryView } from 'dsh-invest-executor-api';
import { setSessionId } from '../../src/client/shell.ts';
import { flush, mount } from './helpers/kit.ts';

const t = (key: string): string => key;
const strategy = { id: 'p1', name: 'Main', slug: 'main', attachedSessionId: undefined };
const summary: ExecutorSessionSummaryView = {
  executorSessionId: 'r1',
  createdAt: 1,
  lastSeq: 0,
  title: 'Executor Session 1',
  status: 'created',
  strategyId: 'p1',
  mode: 'paper',
  riskRuleId: 'full-access',
};

function api(overrides: Record<string, unknown> = {}): TradingApi {
  return {
    async readState() {
      return {
        accounts: { revision: 1, items: [{ id: 'a1', label: 'Binance testnet', executorId: 'testnet:binance:spot', mode: 'testnet', limits: { symbolAllowlist: [{ venue: 'binance', ticker: 'BTC/USDT' }] }, defaultRiskRuleId: 'full-access' }] },
        strategies: { revision: 1, items: [strategy] },
        executorSessions: [],
      } as never;
    },
    async createStrategy() { return {}; },
    async attachStrategy() { return {}; },
    async detachStrategy() { return {}; },
    ...overrides,
  } as unknown as TradingApi;
}

function setInput(view: ReturnType<typeof mount>, testid: string, value: string): void {
  const input = view.query(`[data-testid="${testid}"]`) as HTMLInputElement;
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

function setSelect(view: ReturnType<typeof mount>, testid: string, value: string): void {
  const input = view.query(`[data-testid="${testid}"]`) as HTMLSelectElement;
  Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(input, value);
  input.dispatchEvent(new Event('change', { bubbles: true }));
}

describe('StrategyManage', () => {
  test('creates a strategy, attaches it, creates a v2 executor session and opens it', async () => {
    const createStrategy = vi.fn(async () => ({}));
    const attach = vi.fn(async () => ({}));
    const createSession = vi.fn(async () => ({ executorSessionId: 'r1' }));
    const listSessions = vi.fn(async () => [summary]);
    const open = vi.fn();
    setSessionId('s1');
    const view = mount(
      <StrategyManage
        t={t}
        api={api({ createStrategy, attachStrategy: attach, async listExecutors() { return []; } })}
        createSession={createSession}
        listSessions={listSessions}
        onOpenExecutorSession={open}
      />,
    );
    await flush(() => {});
    expect(view.text()).toContain('Main');
    // 新执行会话没有 name/slug 输入：header 里没有这两个字段。
    expect(view.query('[data-testid="session-name"]')).toBeNull();
    expect(view.query('[data-testid="session-slug"]')).toBeNull();

    await flush(() => { setInput(view, 'strategy-id', 'p2'); setInput(view, 'strategy-name', 'Second'); });
    await flush(() => { (view.query('[data-testid="strategy-create"]') as HTMLButtonElement).click(); });
    expect(createStrategy).toHaveBeenCalled();
    expect(view.query('[data-testid="strategy-p1-add"]')).toBeNull();
    expect(view.query('[data-testid="strategy-p1-remove"]')).toBeNull();
    await flush(() => { (view.query('[data-testid="strategy-p1-attach"]') as HTMLButtonElement).click(); });
    expect(attach).toHaveBeenCalled();

    await flush(() => { setSelect(view, 'session-strategy', 'p1'); setSelect(view, 'session-risk', 'human-approval'); });
    await flush(() => { (view.query('[data-testid="session-create"]') as HTMLButtonElement).click(); });
    expect(createSession).toHaveBeenCalledWith(expect.objectContaining({
      strategyId: 'p1',
      riskMode: 'human-approval',
      accounts: [expect.objectContaining({ executorId: 'testnet:binance:spot', mode: 'testnet', accountId: 'a1' })],
      policies: { risk: { version: 1, value: expect.objectContaining({ mode: 'human-approval' }) } },
      sessionId: expect.stringMatching(/^es_/),
    }));
    expect(open).toHaveBeenCalledWith('r1', 'p1');

    await flush(() => { (view.query('[data-testid="manage-session-open-r1"]') as HTMLButtonElement).click(); });
    expect(open).toHaveBeenCalledWith('r1', 'p1');
    view.unmount();
    setSessionId(undefined);
  });

  test('creates a paper executor session from a paper executor without a global paper account', async () => {
    const createSession = vi.fn(async () => ({ executorSessionId: 'r1' }));
    const view = mount(
      <StrategyManage
        t={t}
        api={api({
          async listExecutors() { return [{ id: 'paper:binance:linear-usdt', modes: ['paper'], mode: 'paper', market: 'perp' }]; },
        })}
        createSession={createSession}
        listSessions={async () => []}
        onOpenExecutorSession={vi.fn()}
      />,
    );
    await flush(() => {});
    await flush(() => { (view.query('#manage-target-paper') as HTMLButtonElement).click(); });
    await flush(() => { (view.query('[data-testid="session-paper-executor-paper:binance:linear-usdt"]') as HTMLInputElement).click(); });
    expect(view.query('[data-testid="session-paper-cash"]')).not.toBeNull();
    await flush(() => { setInput(view, 'session-paper-cash', '2500'); setInput(view, 'session-paper-leverage', '3'); });
    await flush(() => { (view.query('[data-testid="session-create"]') as HTMLButtonElement).click(); });
    expect(createSession).toHaveBeenCalledWith(expect.objectContaining({
      strategyId: 'p1',
      sessionId: expect.stringMatching(/^es_/),
      accounts: [expect.objectContaining({
        executorId: 'paper:binance:linear-usdt',
        kind: 'perp',
        mode: 'paper',
        initialCash: 2500,
        leverage: 3,
      })],
    }));
    view.unmount();
  });

  test('surfaces a create failure', async () => {
    const view = mount(<StrategyManage t={t} api={api({ async createStrategy() { throw 'create failed'; } })} onOpenExecutorSession={vi.fn()} />);
    await flush(() => {});
    await flush(() => { setInput(view, 'strategy-id', 'p2'); setInput(view, 'strategy-name', 'Second'); });
    await flush(() => { (view.query('[data-testid="strategy-create"]') as HTMLButtonElement).click(); });
    expect(view.text()).toContain('create failed');
    view.unmount();
  });

  test('detaches, reports a missing session, and stringifies read errors', async () => {
    const attached = { ...strategy, attachedSessionId: 's1' };
    const detach = vi.fn(async () => ({}));
    setSessionId('s1');
    const view = mount(<StrategyManage t={t} api={api({ async readState() { return { accounts: { revision: 1, items: [] }, strategies: { revision: 1, items: [attached] }, executorSessions: [] } as never; }, detachStrategy: detach })} onOpenExecutorSession={vi.fn()} />);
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
    expect(empty.text()).toContain('trading.strategies.empty');
    empty.unmount();
  });

  test('surfaces a read error', async () => {
    const broken = mount(<StrategyManage t={t} api={api({ async readState() { throw new Error('offline'); } })} onOpenExecutorSession={vi.fn()} />);
    await flush(() => {});
    expect(broken.text()).toContain('offline');
    broken.unmount();
  });
});
