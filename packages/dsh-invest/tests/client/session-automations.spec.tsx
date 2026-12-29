import type { ExecutorView } from 'dsh-invest-executor-api';
import { afterEach, expect, it, vi } from 'vitest';
import { SessionAutomations } from '../../src/client/components/session-automations.tsx';
import { fallbackTranslate, translatorFor } from '../../src/client/i18n.ts';
import type { AutomationStart, AutomationView } from '../../src/shared/trading/automation.ts';
import type { AutomationPreview } from '../../src/shared/trading/automation-preview.ts';
import { flush, mount, type Mounted } from './helpers/kit.ts';

function render(mode: 'paper' | 'live', marketType = 'spot', locale: 'en' | 'zh' | 'fallback' = 'en', tickers: string[] = [], stopped = false) {
  const executor: ExecutorView = {
    mode, executorId: mode + ':example:' + marketType, accountId: 'acct-A', venue: 'example',
    marketType, pluginId: 'example', kind: 'spot', health: 'ok',
  };
  const account = {
    ...executor, label: 'Example', equity: null, currency: null,
    instruments: tickers.map((ticker) => ({ venue: 'example', ticker, market: marketType })),
  };
  return <SessionAutomations t={locale === 'fallback' ? fallbackTranslate : translatorFor(locale)} selectedAccountIds={[]}
    view={{ executorSessionId: mode, status: stopped ? 'stopped' : 'running', executors: [executor], accounts: [account] }} />;
}

let page: Mounted;
afterEach(() => {
  page?.unmount();
  vi.useRealTimers();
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

async function setup(mode: 'paper' | 'live', failOnce = false, market = 'spot', mismatched = false) {
  const writes: Array<{ action: string; reviewed?: AutomationPreview } & Partial<AutomationStart>> = [];
  let items: AutomationView[] = [];
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    if (url !== '/dsh-invest/executor-sessions/' + mode + '/automations') throw new Error('unexpected-url');
    if (init.method !== 'POST') return Response.json({ items });
    const body = JSON.parse(String(init.body));
    writes.push(body);
    if (body.action === 'preview') {
      const { accountId, contract, instrument, plan, budget } = body;
      return Response.json({ preview: {
        accountId: mismatched ? 'other' : accountId, contract, instrument,
        plan: plan.kind === 'vwap' ? { ...plan, slices: [1, 2] } : plan,
        budget: budget ?? 300, notional: 300, reserved: contract?.reduceOnly ? 0 : 0.003, currency: 'USD',
        reserveCurrency: 'BTC', unit: 'contract', step: 1, priceStep: 0.5, leverageMax: 25,
      } });
    }
    if (failOnce && writes.length === 1) throw new Error('timeout');
    const item = body.action === 'stop' ? { ...items[0], status: 'stopped' } : { ...body, status: 'running' };
    items = [item];
    return Response.json({ item });
  });
  page = mount(render(mode, market));
  await flush(() => {});
  await click('New plan');
  return writes;
}

it('opens a preset as an editable draft and never submits on selection', async () => {
  const request = vi.fn(async () => Response.json({ items: [] }));
  vi.stubGlobal('fetch', request);
  page = mount(render('paper'));
  await flush(() => {});
  expect(page.queryAll('[data-auto-presets] button')).toHaveLength(5);
  await click('Price trigger');
  expect(page.query('input[name="threshold"]')).toBeTruthy();
  expect(page.query('input[name="lower"]')).toBeNull();
  expect(page.query('[data-auto-start]')).toBeNull();
  expect(request).toHaveBeenCalledTimes(1);
});

it.each([true, false])('creates a stable UUID for retries without randomUUID (getRandomValues %s)', async (available) => {
  const writes = await setup('paper', true);
  vi.stubGlobal('crypto', available ? { getRandomValues: (bytes: Uint8Array) => bytes.fill(0x23) } : {});
  fill({ ticker: 'BTC/USDT', lower: '100', upper: '120', levels: '2', cycles: '5', qty: '0.1' });
  await click('Review plan');
  await click('Confirm start');
  await click('Confirm start');
  expect(writes[0]?.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  if (available) expect(writes[0]?.id).toBe('23232323-2323-4323-a323-232323232323');
  expect(writes[1]?.id).toBe(writes[0]?.id);
});

it('follows external starts after empty and completed lists, recovers after an error and stops polling on exit', async () => {
  vi.useFakeTimers();
  const row = {
    id: 'external', accountId: 'acct-A', instrument: { venue: 'example', market: 'spot', ticker: 'AAA' },
    status: 'running', plan: { kind: 'dca', qty: 1, price: 20, count: 2, intervalMs: 1000 },
  };
  const fetchList = vi.fn()
    .mockResolvedValueOnce(Response.json({ items: [] }))
    .mockResolvedValueOnce(Response.json({ items: [row] }))
    .mockResolvedValueOnce(Response.json({ items: [{ ...row, status: 'completed' }] }))
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce(Response.json({ items: [{ ...row, id: 'next' }] }));
  vi.stubGlobal('fetch', fetchList);
  const advance = (ms: number) => flush(async () => { await vi.advanceTimersByTimeAsync(ms); });
  page = mount(render('live'));
  await advance(0);
  expect(page.query('[data-auto-presets]')?.textContent).toContain('TWAP slices');
  await advance(5000);
  expect(page.query('[data-auto-item=running]')?.textContent).toContain('AAA');
  await advance(5000);
  expect(page.query('[data-auto-item=completed]')).toBeTruthy();
  await advance(5000);
  expect(page.query('[role=alert]')?.textContent).toContain('offline');
  await advance(5000);
  expect(page.query('[role=alert]')).toBeNull();
  expect(page.query('[data-auto-item=running]')).toBeTruthy();
  page.rerender(render('live', 'spot', 'en', [], true));
  await advance(15_000);
  expect(fetchList).toHaveBeenCalledTimes(5);
});

it('shows localized position, available funds and leverage errors from a restored session', async () => {
  const items = ['insufficient-position', 'balance-unavailable', 'leverage-unavailable'].map((reason) => ({
    id: reason, reason, accountId: 'acct-A', status: 'blocked',
    instrument: { venue: 'example', market: 'spot', ticker: 'AAA' },
    plan: { kind: 'twap', side: 'sell', qty: 1, price: 20, count: 2, intervalMs: 1000 },
  }));
  vi.stubGlobal('fetch', async () => Response.json({ items }));
  page = mount(render('paper', 'spot', 'zh'));
  await flush(() => {});
  expect(page.text()).toContain('可卖持仓不足');
  expect(page.text()).toContain('可用资金信息不完整');
  expect(page.text()).toContain('与已有仓位不符');
  page.rerender(render('paper'));
  expect(page.text()).toContain('Not enough holdings available to sell');
  expect(page.text()).toContain('available funds data is incomplete');
  expect(page.text()).toContain('differs from an existing position');
});

it('requires a separate live confirmation, preserves the retry id and stops only the chosen strategy', async () => {
  const writes = await setup('live', true);
  fill({ ticker: ' BTC/USDT ', lower: '100', upper: '120', levels: '2', cycles: '5', qty: '0.1' });
  await click('Review plan');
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
  await click('Review plan');
  await click('Confirm start');
  expect(writes[0]?.plan).toEqual({ ...expected, qty: 7, price: 56 });
  expect(writes[0]?.confirmLive).toBeUndefined();
});

it('keeps invalid grid ranges local and hides unsupported accounts', async () => {
  const writes = await setup('paper');
  fill({ ticker: 'AAPL', lower: '110', upper: '100', levels: '2', cycles: '1', qty: '1' });
  await click('Review plan');
  expect(page.query('[role=alert]')).toBeTruthy();
  expect(page.query('[data-auto-review]')).toBeNull();
  expect(writes).toEqual([]);
  page.rerender(render('paper', 'prediction'));
  expect(page.query('[data-automation]')).toBeNull();
});

it.each([
  ['inverse-btc', 'Grid', { lower: '100', upper: '120', levels: '3', cycles: '2' }, 'grid', false],
  ['linear-usdt', 'Recurring entry', { price: '100', count: '3', interval: '60' }, 'dca', false],
  ['perp', 'Price trigger', { price: '100', threshold: '101' }, 'condition', true],
  ['linear-usdc', 'TWAP slices', { price: '100', count: '3', interval: '60' }, 'twap', true],
  ['inverse-btc', 'VWAP slices', { price: '100', count: '2', interval: '5' }, 'vwap', true],
] as const)('reviews %s %s using the correct short position intent before live start', async (market, label, values, kind, reduceOnly) => {
  const writes = await setup('live', false, market);
  if (label !== 'Grid') {
    await click('Grid');
    await click(label);
  }
  await click('Long');
  await click('Short');
  const toggle = page.query('[role=switch]') as HTMLElement | null;
  if (reduceOnly) await flush(() => { toggle!.click(); });
  else expect(toggle).toBeNull();
  fill({ ticker: 'BTC/USD', qty: kind === 'vwap' ? '3' : '1', leverage: '5', budget: '400', ...values });
  await click('Review plan');
  expect(writes).toHaveLength(1);
  expect(writes[0]).toMatchObject({
    action: 'preview', budget: 400, contract: { direction: 'short', reduceOnly, leverage: 5 },
    plan: { kind, ...(reduceOnly ? { side: 'buy' } : {}) },
  });
  expect(writes[0]?.confirmLive).toBeUndefined();
  const review = page.query('[data-auto-review]')?.textContent;
  expect(review).toContain('300 USD');
  expect(review).toContain(reduceOnly ? '0 BTC' : '0.003 BTC');
  expect(review).toContain('Qty unit contracts');
  expect(review).toContain(reduceOnly ? 'Short · 5× · Reduce only · Buy' : 'Short · 5× · Open · Sell');
  if (kind === 'vwap') {
    expect(writes[0]?.plan).toMatchObject({ intervalMs: 300000 });
    expect(page.query('[data-auto-slices]')?.textContent).toBe('1 · 2');
  }
  await click('Start live trading');
  expect(writes[1]).toMatchObject({ action: 'start', confirmLive: true, id: writes[0]?.id, reviewed: {
    accountId: 'acct-A', budget: 400, plan: { kind, ...(kind === 'vwap' ? { slices: [1, 2] } : {}) },
  } });
  expect(writes[1]?.plan).not.toHaveProperty('slices');
});

it('requires an explicit contract budget and refuses a preview from a different account', async () => {
  const writes = await setup('live', false, 'linear-usdt', true);
  fill({ ticker: 'BTC/USDT', lower: '50', upper: '55', levels: '1', cycles: '1', qty: '1', leverage: '3' });
  await click('Review plan');
  expect(writes).toHaveLength(0);
  fill({ budget: '350' });
  await click('Review plan');
  expect(writes).toHaveLength(1);
  expect(page.query('[role=alert]')?.textContent).toContain('Preview mismatch');
  expect(page.query('[data-auto-review]')).toBeNull();
});

it('checks spot VWAP budget and keeps host-calculated slices out of the request plan', async () => {
  const writes = await setup('paper');
  await click('Grid');
  await click('VWAP slices');
  fill({ ticker: 'AAPL', price: '100', qty: '3', count: '2', budget: '200' });
  await click('Review plan');
  expect(writes).toHaveLength(0);
  expect(page.query('[role=alert]')?.textContent).toContain('exceeds the budget');
  fill({ budget: '300' });
  await click('Review plan');
  await click('Confirm start');
  expect(writes[1]).toMatchObject({
    action: 'start', budget: 300,
    plan: { kind: 'vwap', qty: 3, count: 2, price: 100, side: 'buy', intervalMs: 60_000 },
    reviewed: { plan: { slices: [1, 2] } },
  });
  expect(writes[1]).not.toHaveProperty('contract');
});

it('keeps the draft editable when a required volume preview is unavailable', async () => {
  const writes = await setup('paper');
  await click('Grid');
  await click('VWAP slices');
  fill({ ticker: 'AAPL', price: '100', qty: '3', count: '2' });
  vi.stubGlobal('fetch', async () => Response.json({ code: 'volume-unavailable' }, { status: 400 }));
  await click('Review plan');
  expect(page.query('[role=alert]')?.textContent).toContain('Not enough closed bars');
  expect(page.query('[data-auto-review]')).toBeNull();
  expect((page.query('input[name=ticker]') as HTMLInputElement).value).toBe('AAPL');
  expect(writes).toHaveLength(0);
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
  await click('刷新');
  expect(page.text()).toContain('1 分钟收盘价 98.5');
  expect(page.text()).toContain('待处理 1 笔');
  expect(page.text()).not.toContain('待处理 9 笔');
  expect(page.text()).toContain('已成交 1 笔');
  expect(page.text()).toContain('请查看审批和订单记录');
  expect(page.queryAll('[data-auto-item]')).toHaveLength(3);
  page.rerender(render('live', 'spot', 'fallback', ['AAA', 'BBB']));
  await flush(() => {});
  expect(page.text()).toContain(new Date(60_000).toLocaleString('en'));
  page.rerender(render('live', 'spot', 'zh', ['AAA', 'BBB']));
  await click('新建计划');
  await click('选择标的');
  await click('BBB');
  expect(page.query('input[name=ticker]')).toBeNull();
  fill({ lower: '10', upper: '20', levels: '2', cycles: '1', qty: '1' });
  await click('核对计划');
  expect(page.query('[data-auto-review]')?.textContent).toContain('BBB');
  page.rerender(render('live', 'spot', 'zh', ['AAA', 'BBB'], true));
  expect(page.query('[data-automation]')).toBeNull();
});
