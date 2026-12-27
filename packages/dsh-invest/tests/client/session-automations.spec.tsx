import type { ExecutorView } from 'dsh-invest-executor-api';
import { afterEach, expect, it, vi } from 'vitest';
import { SessionAutomations } from '../../src/client/components/session-automations.tsx';
import { translatorFor } from '../../src/client/i18n.ts';
import type { AutomationStart, AutomationView } from '../../src/shared/trading/automation.ts';
import { flush, mount, type Mounted } from './helpers/kit.ts';

function render(mode: 'paper' | 'live', marketType = 'spot', locale: 'en' | 'zh' = 'en', tickers: string[] = [], stopped = false) {
  const executor: ExecutorView = {
    mode, executorId: mode + ':example:' + marketType, accountId: 'acct-A', venue: 'example',
    marketType, pluginId: 'example', kind: 'spot', health: 'ok',
  };
  const account = {
    ...executor, label: 'Example', equity: null, currency: null,
    instruments: tickers.map((ticker) => ({ venue: 'example', ticker, market: marketType })),
  };
  return <SessionAutomations t={translatorFor(locale)} selectedAccountIds={[]}
    view={{ executorSessionId: mode, status: stopped ? 'stopped' : 'running', executors: [executor], accounts: [account] }} />;
}

let page: Mounted;
afterEach(() => {
  page?.unmount();
  vi.unstubAllGlobals();
});

async function click(text: string) {
  const button = page.queryAll('button,[role=menuitem]').find((node) => node.textContent === text);
  expect(button, text).toBeTruthy();
  await flush(() => { (button as HTMLElement).click(); });
}

function fill(fields: Record<string, string>) {
  for (const [key, value] of Object.entries(fields)) {
    (page.query('input[name="' + key + '"]') as HTMLInputElement).value = value;
  }
}

async function setup(mode: 'paper' | 'live', failOnce = false) {
  const writes: Array<{ action: string } & Partial<AutomationStart>> = [];
  let items: AutomationView[] = [];
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    if (url !== '/dsh-invest/executor-sessions/' + mode + '/automations') throw new Error('unexpected-url');
    if (init.method !== 'POST') return Response.json({ items });
    const body = JSON.parse(String(init.body));
    writes.push(body);
    if (failOnce && writes.length === 1) throw new Error('timeout');
    const item = body.action === 'stop' ? { ...items[0], status: 'stopped' } : { ...body, status: 'running' };
    items = [item];
    return Response.json({ item });
  });
  page = mount(render(mode));
  await flush(() => {});
  await click('New strategy');
  return writes;
}

it('requires a separate live confirmation, preserves the retry id and stops only the chosen strategy', async () => {
  const writes = await setup('live', true);
  fill({ ticker: ' BTC/USDT ', lower: '100', upper: '120', levels: '2', cycles: '5', qty: '0.1' });
  await click('Review strategy');
  expect(writes).toEqual([]);
  const review = page.query('[data-auto-review]')?.textContent;
  expect(review).toContain('Live · example · spot · acct-A');
  expect(review).toContain('BTC/USDT');
  expect(review).toContain('21');
  expect(review).toContain('real funds');
  await click('Start live trading');
  expect(page.text()).toContain('timeout');
  await click('Start live trading');
  expect(writes[1]).toEqual(writes[0]);
  expect(writes[0]).toEqual({
    action: 'start', id: expect.any(String), accountId: 'acct-A', confirmLive: true,
    instrument: { venue: 'example', market: 'spot', ticker: 'BTC/USDT' },
    plan: { kind: 'grid', levels: 2, cycles: 5, qty: 0.1, lower: 100, upper: 120 },
  });
  expect(page.query('[data-auto-item=running]')).toBeTruthy();
  await click('Stop');
  expect(writes[2]).toEqual({ action: 'stop', id: writes[0]?.id });
  expect(page.query('[data-auto-item=stopped]')).toBeTruthy();
});

it.each([
  ['Price trigger', { threshold: '55' }, { kind: 'condition', side: 'buy', direction: 'above', threshold: 55 }],
  ['Recurring buy', { count: '4', interval: '60' }, { kind: 'dca', count: 4, intervalMs: 60000 }],
  ['TWAP slices', { count: '4', interval: '10' }, { kind: 'twap', side: 'sell', count: 4, intervalMs: 10000 }],
] as const)('previews and submits %s in paper mode', async (label, fields, expected) => {
  const writes = await setup('paper');
  await click('Grid');
  await click(label);
  if (label === 'TWAP slices') {
    await click('Buy');
    await click('Sell');
  }
  fill({ ticker: 'AAPL', qty: '7', price: '56', ...fields });
  await click('Review strategy');
  await click('Confirm start');
  expect(writes[0]?.plan).toEqual({ ...expected, qty: 7, price: 56 });
  expect(writes[0]?.confirmLive).toBeUndefined();
});

it('keeps invalid grid ranges local and hides unsupported accounts', async () => {
  const writes = await setup('paper');
  fill({ ticker: 'AAPL', lower: '110', upper: '100', levels: '2', cycles: '1', qty: '1' });
  await click('Review strategy');
  expect(page.query('[role=alert]')).toBeTruthy();
  expect(page.query('[data-auto-review]')).toBeNull();
  expect(writes).toEqual([]);
  page.rerender(render('paper', 'linear-usdt'));
  expect(page.query('[data-automation]')).toBeNull();
});

it('reads restored activity, restricts the ticket to the account instruments and clears it on stop', async () => {
  const row = {
    id: 'conditional', accountId: 'acct-A', status: 'running',
    instrument: { venue: 'example', market: 'spot', ticker: 'AAA' },
    plan: { kind: 'condition', threshold: 100, direction: 'below', side: 'sell', qty: 2, price: 99 },
    progress: { pending: 0, filled: 0 },
  };
  let items: unknown[] = [row];
  vi.stubGlobal('fetch', async () => Response.json({ items }));
  page = mount(render('live', 'spot', 'zh', ['AAA', 'BBB']));
  await flush(() => {});
  expect(page.text()).toContain('等待 1 分钟收盘价');
  items = [
    { ...row, progress: { pending: 1, filled: 0, lastPrice: 98.5, lastPriceAt: 60_000 } },
    { ...row, id: 'previous', status: 'completed', progress: { pending: 9, filled: 1 } },
    { ...row, id: 'rejected', status: 'blocked', reason: 'order-rejected' },
    { ...row, id: 'other', accountId: 'acct-B' },
  ];
  await click('刷新策略');
  expect(page.text()).toContain('1 分钟收盘价 98.5');
  expect(page.text()).toContain('待处理 1 笔');
  expect(page.text()).not.toContain('待处理 9 笔');
  expect(page.text()).toContain('已成交 1 笔');
  expect(page.text()).toContain('请查看审批和订单记录');
  expect(page.queryAll('[data-auto-item]')).toHaveLength(3);
  await click('新建策略');
  await click('选择标的');
  await click('BBB');
  expect(page.query('input[name=ticker]')).toBeNull();
  fill({ lower: '10', upper: '20', levels: '2', cycles: '1', qty: '1' });
  await click('核对策略');
  expect(page.query('[data-auto-review]')?.textContent).toContain('BBB');
  page.rerender(render('live', 'spot', 'zh', ['AAA', 'BBB'], true));
  expect(page.query('[data-automation]')).toBeNull();
});
