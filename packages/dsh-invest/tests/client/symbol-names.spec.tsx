import { afterEach, expect, it, vi } from 'vitest';
import type { ReactElement } from 'react';
import type { ExecutorSessionView, InstrumentRef } from 'dsh-invest-executor-api';
import {
  resolveInstrumentName,
  symbolNameCandidates,
  useNamedExecutorView,
  withInstrumentNames,
} from '../../src/client/symbol-names.ts';
import { flush, mount } from './helpers/kit.ts';

const tickerOf = (name: string) => `name-${name}`;

function viewOf(positions: readonly InstrumentRef[] = []): ExecutorSessionView {
  return {
    executorSessionId: 'es_1', asOfSeq: 0, status: 'running', title: 't',
    clock: { status: 'idle', scheduleKind: null, nextAt: null, lastTickAt: null, lastCause: null, coalescedCount: 0, barCount: 0 },
    executors: [{ executorId: 'paper:tencent:stock', pluginId: 'tencent', kind: 'stock', mode: 'paper', accountId: 'a1', venue: 'tencent', health: 'ok' }],
    accounts: [{ accountId: 'a1', executorId: 'paper:tencent:stock', label: 'a', mode: 'paper', venue: 'tencent', equity: '1000', currency: 'CNY' }],
    actions: [], inbox: [], orders: [], fills: [],
    positions: positions.map((instrument) => ({
      executorId: 'paper:tencent:stock', accountId: 'a1', instrument, mode: 'paper' as const,
      qty: '100', avg: '10',
    })),
    portfolio: { asOfSeq: 0, currency: 'CNY', equity: '1000', unrealizedPnl: '0', exposure: '0', openOrders: 0, pendingApprovals: 0, byAccount: [] },
    approvals: [], reconcile: [], subscriptions: [], injects: [], link: { status: 'none' }, activity: [],
  } as unknown as ExecutorSessionView;
}

afterEach(() => { vi.unstubAllGlobals(); });

it('resolveInstrumentName 读 /catalog/symbol 的 name，并按标的缓存', async () => {
  const fetchMock = vi.fn(async (_input: RequestInfo | URL) => new Response(JSON.stringify({ ok: true, name: '富春股份' }), { status: 200 }));
  vi.stubGlobal('fetch', fetchMock);
  const instrument = { venue: 'tencent', market: 'stock', ticker: tickerOf('cache') };
  await expect(resolveInstrumentName(instrument)).resolves.toBe('富春股份');
  await expect(resolveInstrumentName(instrument)).resolves.toBe('富春股份');
  expect(fetchMock).toHaveBeenCalledTimes(1);
  expect(String(fetchMock.mock.calls[0]?.[0])).toContain('/dsh-invest/catalog/symbol?');
  expect(String(fetchMock.mock.calls[0]?.[0])).toContain('ticker=name-cache');
});

it('symbolNameCandidates 去重持仓、账户出生名单与缺 label 的票据行', () => {
  const position = { venue: 'tencent', market: 'stock', ticker: tickerOf('p') };
  const birth = { venue: 'tencent', market: 'stock', ticker: tickerOf('b') };
  const ticket = { venue: 'tencent', market: 'stock', ticker: tickerOf('t') };
  const base = viewOf([position]);
  const view = { ...base, accounts: [{ ...base.accounts[0]!, instruments: [birth, position] }] };
  const lists = { x: [
    { symbol: ticket.ticker, venue: ticket.venue, market: ticket.market, ticker: ticket.ticker, label: undefined },
    { symbol: tickerOf('labelled'), venue: 'tencent', market: 'stock', ticker: tickerOf('labelled'), label: '已有名字' },
  ] };
  expect(symbolNameCandidates(view, lists)).toEqual([position, birth, ticket]);
});

it('withInstrumentNames 把名字写进副本，原视图不变', () => {
  const position = { venue: 'tencent', market: 'stock', ticker: tickerOf('copy') };
  const view = viewOf([position]);
  const named = withInstrumentNames(view, new Map([[`tencent\u0000stock\u0000${position.ticker}`, '富春股份']]));
  expect(named.positions[0]!.instrument.name).toBe('富春股份');
  expect(view.positions[0]!.instrument.name).toBeUndefined();
  expect(named).not.toBe(view);
});

it('useNamedExecutorView 查完目录名后补进持仓，视图更新即重画', async () => {
  const ticker = tickerOf('hook');
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ ok: true, name: '富春股份' }), { status: 200 })));
  function Probe(): ReactElement {
    const named = useNamedExecutorView(viewOf([{ venue: 'tencent', market: 'stock', ticker }]), {});
    return <span data-testid="probe">{named.view?.positions[0]?.instrument.name ?? 'none'}</span>;
  }
  const page = mount(<Probe />);
  expect(page.text()).toBe('none');
  await flush(() => {});
  await flush(() => {});
  expect(page.text()).toBe('富春股份');
  page.unmount();
});
