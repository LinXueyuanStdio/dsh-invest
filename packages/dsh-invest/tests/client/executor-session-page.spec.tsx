import { expect, it, vi } from 'vitest';
import { translatorFor } from 'dsh-invest-executor-session-ui';
import { fallbackTranslate } from '../../src/client/i18n.ts';
import { ExecutorSessionPage } from '../../src/client/executor-session-page.tsx';
import { flush, mount } from './helpers/kit.ts';

const view = {
  executorSessionId: 'es_1', asOfSeq: 0, status: 'running', title: '迁移后的会话',
  clock: { status: 'idle', scheduleKind: null, nextAt: null, lastTickAt: null, lastCause: null, coalescedCount: 0, barCount: 0 },
  executors: [{ executorId: 'paper:binance:usdm', pluginId: 'binance', kind: 'perp', mode: 'paper', accountId: 'a1', venue: 'binance', health: 'ok' }],
  accounts: [{ accountId: 'a1', executorId: 'paper:binance:usdm', label: 'Binance Perp', mode: 'paper', venue: 'binance', equity: '1000', currency: 'USDT' }],
  actions: [], inbox: [], orders: [], fills: [], positions: [],
  portfolio: { asOfSeq: 0, currency: 'USDT', equity: '1000', unrealizedPnl: '0', exposure: '0', openOrders: 0, pendingApprovals: 0, byAccount: [] },
  approvals: [], reconcile: [], subscriptions: [], injects: [], link: { status: 'none' }, activity: [],
};

it('loads the migrated session and renders the new five-tab surface', async () => {
  const fetchMock = vi.fn(async () => new Response(JSON.stringify(view), { status: 200, headers: { 'content-type': 'application/json' } }));
  vi.stubGlobal('fetch', fetchMock);
  const page = mount(<ExecutorSessionPage executorSessionId="es_1" t={translatorFor('zh')} />);
  await flush(async () => { await Promise.resolve(); });
  expect(fetchMock).toHaveBeenCalledWith('/dsh-invest/executor-sessions/es_1', expect.anything());
  expect(page.text()).toContain('迁移后的会话');
  for (const label of ['对话', '轨迹', '交易详情', '订单历史', '成交历史']) expect(page.text()).toContain(label);
  vi.unstubAllGlobals();
});

it('renders the read failure and the retry button in English', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline'); }));
  const page = mount(<ExecutorSessionPage executorSessionId="es_1" t={fallbackTranslate} />);
  await flush(async () => { await Promise.resolve(); });
  expect(page.text()).toContain('Could not read the executor session: offline');
  expect(page.text()).toContain('Retry');
  expect(page.text()).not.toContain('执行会话读取失败');
  vi.unstubAllGlobals();
});

it('keeps the session page and shows an inline error when a decision fails', async () => {
  const pendingView = { ...view, approvals: [{ actionId: 'act-2', target: { kind: 'executor' as const, executorId: 'paper:binance:usdm', accountId: 'a1' }, remainingMs: 60_000, policy: 'auto-reject' }] };
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    if (String(input).includes('/approvals/act-2') && init?.method === 'POST') {
      return new Response(JSON.stringify({ ok: false, message: 'decide failed' }), { status: 500, headers: { 'content-type': 'application/json' } });
    }
    return new Response(JSON.stringify(pendingView), { status: 200, headers: { 'content-type': 'application/json' } });
  }));
  const page = mount(<ExecutorSessionPage executorSessionId="es_1" t={translatorFor('zh')} />);
  await flush(async () => { await Promise.resolve(); });
  await flush(() => { (page.query('[data-approval-action="allow"]') as HTMLButtonElement).click(); });
  await flush(async () => { await Promise.resolve(); });
  expect(page.query('[data-session-shell]')).not.toBeNull();
  expect(page.text()).toContain('操作失败');
  expect(page.text()).not.toContain('执行会话读取失败');
  vi.unstubAllGlobals();
});

it('keeps the dock collapsed state and tab across top-tab switches', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(view), { status: 200, headers: { 'content-type': 'application/json' } })));
  const page = mount(<ExecutorSessionPage executorSessionId="es_1" t={translatorFor('zh')} />);
  await flush(async () => { await Promise.resolve(); });
  await flush(() => { (page.query('[data-dock-fold]') as HTMLButtonElement).click(); });
  await flush(() => { (page.query('[data-dock-tab="positions"]') as HTMLButtonElement).click(); });
  await flush(() => { (page.query('[data-dock-fold]') as HTMLButtonElement).click(); });
  expect(page.query('[data-dock]')?.getAttribute('data-collapsed')).toBe('true');
  await flush(() => { (page.query('[data-view-tab="trade"]') as HTMLButtonElement).click(); });
  expect(page.query('[data-dock]')?.getAttribute('data-collapsed')).toBe('true');
  expect(page.query('[data-dock-tab="positions"]')?.getAttribute('aria-selected')).toBe('true');
  vi.unstubAllGlobals();
});
