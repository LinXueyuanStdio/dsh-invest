import { describe, expect, test } from 'vitest';
import { ActivityPage } from '../../src/client/components/activity-page.tsx';
import { DICT_EN } from '../../src/client/i18n.ts';
import type { TradingApi, TradingState } from '../../src/client/trading-api.ts';
import { flush, mount } from './helpers/kit.ts';

const t = (key: string): string => (DICT_EN as Record<string, string>)[key] ?? key;

function api(options: { fail?: boolean; attachedSessionId?: string } = {}): TradingApi {
  const state = {
    accounts: { items: [], revision: 0 },
    portfolios: { items: options.attachedSessionId === undefined ? [] : [{ id: 'p1', name: 'Main', slug: 'main', accountIds: [], attachedSessionId: options.attachedSessionId }], revision: 0 },
    runs: [{ id: 'r1', name: 'BTC', status: 'running', riskMode: 'autonomous', portfolioId: 'p1' }],
  } as unknown as TradingState;
  return {
    async readAudit() {
      if (options.fail === true) throw new Error('offline');
      return [{ type: 'account.removed', accountId: 'a1' }, { type: 'kill_switch', latched: true }];
    },
    async readState() { return state; },
    async readRunJournal() { return { records: [{ type: 'signal', signal: { digest: 'B crossed 100' } }], lastSeq: 1, badTail: false }; },
    async listTriggers() { return []; },
    async listTriggerStates() { return []; },
    async listApprovals() { return []; },
    async cancelApproval() { return true; },
  } as unknown as TradingApi;
}

describe('ActivityPage', () => {
  test('renders audit entries and runs', async () => {
    const view = mount(<ActivityPage t={t} api={api()} />);
    await flush(() => {});
    expect(view.text()).toContain('account.removed');
    expect(view.text()).toContain('kill_switch');
    expect(view.text()).toContain('BTC');
    expect(view.text()).toContain('B crossed 100');
    view.unmount();
  });

  test('switches the selected run', async () => {
    const switching = api();
    switching.readState = async () => ({
      accounts: { items: [], revision: 0 }, portfolios: { items: [], revision: 0 },
      runs: [
        { id: 'r1', name: 'A', status: 'running', riskMode: 'autonomous' },
        { id: 'r2', name: 'B', status: 'paused', riskMode: 'human-approval' },
      ],
    }) as unknown as TradingState;
    const view = mount(<ActivityPage t={t} api={switching} />);
    await flush(() => {});
    const select = view.query('.dsh-invest-activity-select') as HTMLSelectElement;
    await flush(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')?.set;
      setter?.call(select, 'r2');
      select.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(select.value).toBe('r2');
    view.unmount();
  });

  test('merges audit and event records into a timeline', async () => {
    const merged = api();
    merged.readAudit = async () => [{ type: 'later', at: 2000 }, { type: 'earlier', at: 1000 }];
    merged.readRunJournal = async () => ({ records: [{ type: 'event', seq: 4, at: 1500 }], lastSeq: 4, badTail: false });
    const view = mount(<ActivityPage t={t} api={merged} />);
    await flush(() => {});
    const labels = view.queryAll('.dsh-invest-trade-list li').slice(0, 3).map((node) => node.textContent ?? '');
    expect(labels[0]).toContain('later');
    expect(labels[1]).toContain('event #4');
    expect(labels[2]).toContain('earlier');
    const filter = view.query('.dsh-invest-activity-filter') as HTMLInputElement;
    await flush(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
      setter?.call(filter, 'later');
      filter.dispatchEvent(new Event('input', { bubbles: true }));
    });
    const timelineList = view.queryAll('.dsh-invest-trade-section')[0]!;
    expect([...timelineList.querySelectorAll('li')].filter((node) => node.textContent?.includes('later'))).toHaveLength(1);
    expect([...timelineList.querySelectorAll('li')].some((node) => node.textContent?.includes('event #4'))).toBe(false);
    await flush(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
      setter?.call(filter, '');
      filter.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await flush(() => { (view.query('.dsh-invest-activity-focus') as HTMLButtonElement).click(); });
    expect(view.text()).toContain('Focusing around event #');
    await flush(() => { (view.queryAll('.dsh-invest-activity-focus').at(-1) as HTMLButtonElement).click(); });
    expect(view.text()).not.toContain('Focusing around event #');
    view.unmount();
  });

  test('shows empty state', async () => {
    const empty = {
      ...api(),
      async readAudit() { return [{}]; },
      async readState() { return { accounts: { items: [], revision: 0 }, portfolios: { items: [], revision: 0 }, runs: [] }; },
    async readRunJournal() { return { records: [], lastSeq: 0, badTail: false }; },
    async listTriggers() { return []; },
    async listTriggerStates() { return []; },
    async listApprovals() { return []; },
    async cancelApproval() { return true; },
    } as unknown as TradingApi;
    const view = mount(<ActivityPage t={t} api={empty} />);
    await flush(() => {});
    expect(view.text()).toContain('No records yet.');
    expect(view.text()).toContain('event');
    view.unmount();
  });

  test('shows non-Error failures and an event without ids', async () => {
    const odd = api();
    odd.readState = async () => { throw 'plain failure'; };
    const first = mount(<ActivityPage t={t} api={odd} />);
    await flush(() => {});
    expect(first.text()).toContain('plain failure');
    first.unmount();
    const events = api();
    events.readRunJournal = async () => ({ records: [{ type: 'bar' }], lastSeq: 1, badTail: false });
    const second = mount(<ActivityPage t={t} api={events} />);
    await flush(() => {});
    expect(second.text()).toContain('bar');
    second.unmount();
  });

  test('approves a pending order from another page', async () => {
    const calls: string[] = [];
    const approving = api();
    const order = { runId: 'r1', instrumentId: 'BTC/USDT', side: 'buy' as const, qty: 1, limitPrice: 2 };
    approving.listApprovals = async () => [{ id: 'ap1', runId: 'r1', summary: 'buy 1', order, createdAt: 1, status: 'pending', expiresAt: Date.now() + 60_000 }];
    approving.decideApproval = async () => { calls.push('decide'); return { id: 'ap1', runId: 'r1', summary: 'buy 1', order, createdAt: 1, status: 'approved', expiresAt: Date.now() + 60_000 }; };
    approving.placeOrder = async () => { calls.push('place'); return {}; };
    const view = mount(<ActivityPage t={t} api={approving} />);
    await flush(() => {});
    await flush(() => { (view.query('.dsh-invest-trade-actions button') as HTMLButtonElement).click(); });
    expect(calls).toEqual(['decide', 'place']);
    view.unmount();
  });

  test('approves a pending market order with its reference price', async () => {
    const placed: unknown[] = [];
    const approving = api();
    const order = { runId: 'r1', instrumentId: 'BTC/USDT', side: 'buy' as const, qty: 1, type: 'market' as const, referencePrice: 60000 };
    approving.listApprovals = async () => [{ id: 'ap1', runId: 'r1', summary: 'buy 1 market', order, createdAt: 1, status: 'pending', expiresAt: Date.now() + 60_000 }];
    approving.decideApproval = async () => { return { id: 'ap1', runId: 'r1', summary: 'buy 1 market', order, createdAt: 1, status: 'approved', expiresAt: Date.now() + 60_000 }; };
    approving.placeOrder = async (input) => { placed.push(input); return {}; };
    const view = mount(<ActivityPage t={t} api={approving} />);
    await flush(() => {});
    await flush(() => { (view.query('.dsh-invest-trade-actions button') as HTMLButtonElement).click(); });
    expect(placed[0]).toMatchObject({ type: 'market', referencePrice: 60000, approvalId: 'ap1' });
    view.unmount();
  });

  test('disables an expired approval', async () => {
    const client = api();
    const order = { runId: 'r1', instrumentId: 'BTC/USDT', side: 'buy' as const, qty: 1, limitPrice: 2 };
    client.listApprovals = async () => [{ id: 'ap1', runId: 'r1', summary: 'buy 1', order, createdAt: 1, status: 'pending', expiresAt: Date.now() - 1000 }];
    const view = mount(<ActivityPage t={t} api={client} />);
    await flush(() => {});
    expect(view.text()).toContain('expired');
    const approve = [...view.queryAll('.dsh-invest-trade-actions button')].find((button) => button.textContent === 'Approve') as HTMLButtonElement;
    expect(approve.disabled).toBe(true);
    view.unmount();
  });

  test('disables approval controls for an observer session', async () => {
    const client = api({ attachedSessionId: 'other' });
    const order = { runId: 'r1', instrumentId: 'BTC/USDT', side: 'buy' as const, qty: 1, limitPrice: 2 };
    client.listApprovals = async () => [{ id: 'ap1', runId: 'r1', summary: 'buy 1', order, createdAt: 1, status: 'pending', expiresAt: Date.now() + 60_000 }];
    const view = mount(<ActivityPage t={t} api={client} />);
    await flush(() => {});
    expect(view.text()).toContain('Read-only');
    const approve = [...view.queryAll('.dsh-invest-trade-actions button')].find((button) => button.textContent === 'Approve') as HTMLButtonElement;
    expect(approve.disabled).toBe(true);
    view.unmount();
  });

  test('cancels a pending order', async () => {
    const calls: string[] = [];
    const client = api();
    const order = { runId: 'r1', instrumentId: 'BTC/USDT', side: 'buy' as const, qty: 1, limitPrice: 2 };
    client.listApprovals = async () => [{ id: 'ap1', runId: 'r1', summary: 'buy 1', order, createdAt: 1, status: 'pending', expiresAt: Date.now() + 60_000 }];
    client.cancelApproval = async () => { calls.push('cancel'); return true; };
    const view = mount(<ActivityPage t={t} api={client} />);
    await flush(() => {});
    await flush(() => { (view.queryAll('.dsh-invest-trade-actions button')[2] as HTMLButtonElement).click(); });
    await flush(() => {});
    expect(calls).toContain('cancel');
    view.unmount();
  });

  test('shows a cancel failure', async () => {
    const client = api();
    const order = { runId: 'r1', instrumentId: 'BTC/USDT', side: 'buy' as const, qty: 1, limitPrice: 2 };
    client.listApprovals = async () => [{ id: 'ap1', runId: 'r1', summary: 'buy 1', order, createdAt: 1, status: 'pending', expiresAt: Date.now() + 60_000 }];
    client.cancelApproval = async () => { throw new Error('cancel failed'); };
    const view = mount(<ActivityPage t={t} api={client} />);
    await flush(() => {});
    await flush(() => { (view.queryAll('.dsh-invest-trade-actions button')[2] as HTMLButtonElement).click(); });
    await flush(() => {});
    expect(view.text()).toContain('cancel failed');
    view.unmount();
  });

  test('rejects a pending order and shows decision failures', async () => {
    const rejecting = api();
    const order = { runId: 'r1', instrumentId: 'BTC/USDT', side: 'buy' as const, qty: 1, limitPrice: 2 };
    rejecting.listApprovals = async () => [{ id: 'ap1', runId: 'r1', summary: 'buy 1', order, createdAt: 1, status: 'pending', expiresAt: Date.now() + 60_000 }];
    rejecting.decideApproval = async () => { throw new Error('decide failed'); };
    const view = mount(<ActivityPage t={t} api={rejecting} />);
    await flush(() => {});
    await flush(() => { (view.queryAll('.dsh-invest-trade-actions button')[1] as HTMLButtonElement).click(); });
    await flush(() => {});
    expect(view.text()).toContain('decide failed');
    view.unmount();
  });

  test('shows a journal read failure', async () => {
    const failing = api();
    failing.readRunJournal = async () => { throw new Error('journal offline'); };
    const view = mount(<ActivityPage t={t} api={failing} />);
    await flush(() => {});
    expect(view.text()).toContain('journal offline');
    view.unmount();
  });

  test('shows a readable error and the unavailable state', async () => {
    const failed = mount(<ActivityPage t={t} api={api({ fail: true })} />);
    await flush(() => {});
    expect(failed.text()).toContain('offline');
    failed.unmount();
    const none = mount(<ActivityPage t={t} />);
    await flush(() => {});
    expect(none.text()).toContain('unavailable');
    none.unmount();
  });

  test('loads more audit rows', async () => {
    const client = api();
    const limits: number[] = [];
    client.readAudit = async (limit = 100) => { limits.push(limit); return []; };
    const view = mount(<ActivityPage t={t} api={client} />);
    await flush(() => {});
    const auditSection = [...view.queryAll('.dsh-invest-trade-section')].find((section) => section.querySelector('h3')?.textContent === 'Audit')!;
    await flush(() => { (auditSection.querySelector('button') as HTMLButtonElement).click(); });
    expect(limits).toEqual([100, 200]);
    view.unmount();
  });

  test('shows trigger fire state', async () => {
    const client = api();
    client.listTriggers = async () => [{ id: 't1', runId: 'r1', instrumentId: 'BTC/USDT', kind: 'price.cross', threshold: 100, cooldownMs: 0 }, { id: 't2', runId: 'r1', instrumentId: 'ETH/USDT', kind: 'pct.change', threshold: 5, cooldownMs: 0 }];
    client.listTriggerStates = async () => [{ id: 't1', fireCount: 2, recentFires: [0] }];
    const view = mount(<ActivityPage t={t} api={client} />);
    await flush(() => {});
    expect(view.text()).toContain('BTC/USDT · price.cross · 100 · fired {count}× · 00:00:00');
    view.unmount();
  });

  test('renders run audit separately and typed records', async () => {
    const client = api();
    client.readRunJournal = async (_id: string, kind?: string) => (kind === 'audit'
      ? { records: [{ type: 'risk_rejected', seq: 7, at: 1 }], lastSeq: 7, badTail: false }
      : { records: [{ type: 'bar', seq: 8, at: 2 }], lastSeq: 8, badTail: false });
    const view = mount(<ActivityPage t={t} api={client} />);
    await flush(() => {});
    expect(view.text()).toContain('#7 risk_rejected');
    expect(view.text()).toContain('bar #8');
    view.unmount();
  });

  test('renders run audit entries without seq or type', async () => {
    const client = api();
    client.readRunJournal = async (_id: string, kind?: string) => (kind === 'audit'
      ? { records: [{ at: 1 }], lastSeq: 1, badTail: false }
      : { records: [{ at: 2 }], lastSeq: 2, badTail: false });
    const view = mount(<ActivityPage t={t} api={client} />);
    await flush(() => {});
    expect(view.text()).toContain('#? audit');
    view.unmount();
  });
});
