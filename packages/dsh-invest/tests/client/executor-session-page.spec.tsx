import { expect, it, vi } from 'vitest';
import { ExecutorSessionPage } from '../../src/client/executor-session-page.tsx';
import { flush, mount } from './helpers/kit.ts';

const view = {
  executorSessionId: 'es_1', asOfSeq: 0, status: 'running', title: '迁移后的会话',
  clock: { status: 'idle', scheduleKind: null, nextAt: null, lastTickAt: null, lastCause: null, coalescedCount: 0, barCount: 0 },
  executors: [{ executorId: 'paper:binance:usdm', pluginId: 'binance', kind: 'perp', mode: 'paper', accountId: 'a1', venue: 'binance', health: 'ok' }],
  accounts: [{ accountId: 'a1', executorId: 'paper:binance:usdm', label: 'Binance Perp', mode: 'paper', venue: 'binance', equity: '1000', currency: 'USDT' }],
  actions: [], inbox: [], orders: [], fills: [], positions: [],
  portfolio: { asOfSeq: 0, currency: 'USDT', equity: '1000', unrealizedPnl: '0', exposure: '0', openOrders: 0, pendingApprovals: 0, byAccount: [] },
  approvals: [], reconcile: [],
};

it('loads the migrated session and renders the new five-tab surface', async () => {
  const fetchMock = vi.fn(async () => new Response(JSON.stringify(view), { status: 200, headers: { 'content-type': 'application/json' } }));
  vi.stubGlobal('fetch', fetchMock);
  const page = mount(<ExecutorSessionPage executorSessionId="es_1" />);
  await flush(async () => { await Promise.resolve(); });
  expect(fetchMock).toHaveBeenCalledWith('/dsh-invest/executor-sessions/es_1', expect.anything());
  expect(page.text()).toContain('迁移后的会话');
  for (const label of ['对话', '轨迹', '交易详情', '订单历史', '成交历史']) expect(page.text()).toContain(label);
  vi.unstubAllGlobals();
});
