// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { TicketUiProps } from 'dsh-invest-executor-ui';
import { BinancePerpTicket } from '../src/client/perp-ticket.tsx';
import { installPremiumData, type InvestDataLike } from '../src/client/premium-data.ts';

const old = { ticker: 'BTCUSDT', last: 48716.2, markPrice: 48717.4, fundingRate: 0.00001584,
  nextFundingTime: 1798531200000, at: 1798510482877 };
let root: Root;
let container: HTMLDivElement;
let premium: Parameters<InvestDataLike['subscribe']>[2];
type Sink<K extends 'subscribeTicker' | 'subscribeMarkPrice' | 'subscribeFundingRate' | 'subscribeBook'> =
  Parameters<NonNullable<TicketUiProps[K]>>[3];
let ticker: Sink<'subscribeTicker'>;
let mark: Sink<'subscribeMarkPrice'>;
let rate: Sink<'subscribeFundingRate'>;
let book: Sink<'subscribeBook'>;
const submit = vi.fn();
const preview = vi.fn(async () => null);
const price = () => container.querySelector<HTMLInputElement>('[data-ticket-price]')!;
const buy = () => container.querySelector<HTMLButtonElement>('[data-ticket-submit-long]')!;
const mid = () => container.querySelector('[data-ob-mid]')?.textContent;

function mount(type: 'limit' | 'market' = 'limit', cap?: number) {
  act(() => root.render(<BinancePerpTicket
    executor={{ executorId: 'e1', pluginId: 'binance', kind: 'perp', mode: 'paper', accountId: 'a1', venue: 'binance', health: 'ok', marketType: 'linear-usdt' }}
    account={{ accountId: 'a1', executorId: 'e1', label: 'Binance', mode: 'paper', venue: 'binance', equity: '1000', currency: 'USDT', leverage: 75 }}
    action={{ name: 'order.place', pluginId: 'binance', kind: 'perp' } as never}
    form={{ currency: 'USDT', ...(cap && { leverage: { min: 1, max: cap, step: 1 } }), entries: [
      { type: 'limit', fields: ['price', 'timeInForce', 'protection', ...(cap ? ['leverage' as const] : [])], timeInForces: ['GTC', 'IOC'] },
      { type: 'market', reference: 'last', fields: ['protection'] },
    ], quantity: { unit: 'coin', minQty: 0.001, step: 0.001 }, price: { tick: 0.1, maxSlippageRate: 0.05 },
    feeds: ['book', 'ticker', 'markPrice', 'fundingRate'] }}
    seed={{ instrument: 'BTCUSDT', type, side: 'buy', qty: '0.01', nonce: 1 }}
    instruments={[{ symbol: 'BTCUSDT' }]} submit={submit} loadOrderPreview={preview}
    subscribeTicker={(_v, _s, _m, cb) => { ticker = cb; return () => {}; }}
    subscribeMarkPrice={(_v, _s, _m, cb) => { mark = cb; return () => {}; }}
    subscribeFundingRate={(_v, _s, _m, cb) => { rate = cb; return () => {}; }}
    subscribeBook={(_v, _s, _m, cb) => { book = cb; return () => {}; }}
  />));
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-30T02:19:36+08:00'));
  container = document.createElement('div');
  root = createRoot(container);
  installPremiumData({ subscribe(_scene, _params, cb) { premium = cb; return () => {}; } });
});
afterEach(() => {
  act(() => root.unmount());
  installPremiumData(undefined);
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it('订单类型帮助通过宿主弹窗打开，Escape 取消，选择后更新下单类型', () => {
  mount();
  const info = container.querySelector<HTMLButtonElement>('.dsh-invest-binance-perp-type-info')!;
  const dialog = () => document.querySelector('[role="dialog"][aria-modal="true"]');
  act(() => info.click());
  expect(dialog()?.querySelector('[data-ticket-type-choice="limit"]')?.getAttribute('aria-pressed')).toBe('true');
  act(() => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); });
  expect(dialog()).toBeNull();
  act(() => info.click());
  act(() => dialog()!.querySelector<HTMLButtonElement>('[data-ticket-type-choice="market"]')!.click());
  expect(dialog()).toBeNull();
  expect(container.querySelector('[data-ticket-type]')?.getAttribute('data-ticket-type')).toBe('market');
  expect(submit).not.toHaveBeenCalled();
});

it('止盈触发价选择只更新选中的来源，关闭弹窗后保留草稿', () => {
  mount();
  act(() => container.querySelector<HTMLInputElement>('[data-ticket-tpsl-toggle]')!.click());
  const source = (key: string) => container.querySelector<HTMLButtonElement>('[data-ticket-source="' + key + '"]')!;
  const stop = source('stopLossSource').textContent;
  const take = source('takeProfitSource').textContent;
  act(() => source('takeProfitSource').click());
  act(() => document.querySelector<HTMLButtonElement>('[role="dialog"] [data-ticket-source-choice="mark"]')!.click());
  expect(document.querySelector('[role="dialog"]')).toBeNull();
  expect(source('takeProfitSource').textContent).not.toBe(take);
  expect(source('stopLossSource').textContent).toBe(stop);
  expect(submit).not.toHaveBeenCalled();
});

function depth(timestamp = Date.now()) {
  book([{ side: 'ask', price: '47935.1', qty: '1', timestamp }, { side: 'bid', price: '47934.9', qty: '1', timestamp }]);
}

it('杠杆按合约上限收敛，能选非预设倍数，预演与提交一致', async () => {
  mount('limit', 12);
  const select = container.querySelector<HTMLSelectElement>('[data-ticket-leverage-select]')!;
  expect(select.value).toBe('12');
  expect(Array.from(select.options, option => Number(option.value))).toEqual(Array.from({ length: 12 }, (_, i) => i + 1));
  act(() => {
    depth();
    select.value = '7';
    select.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await act(() => vi.advanceTimersByTimeAsync(310));
  expect(preview).toHaveBeenCalledWith(expect.objectContaining({ leverage: 7 }));
  act(() => buy().click());
  expect(submit).toHaveBeenCalledWith(expect.objectContaining({ args: expect.objectContaining({ leverage: 7 }) }));
});

it('独立报价可在无深度时点选，按 tick 填限价，过期后不覆盖用户选价', () => {
  mount();
  const buttons = () => container.querySelectorAll<HTMLButtonElement>('[data-ob-mid] button');
  expect(buttons()).toHaveLength(0);
  act(() => {
    ticker({ last: 47935.1, timestamp: Date.now() });
    mark({ markPrice: 47936.276, timestamp: Date.now() });
  });
  act(() => buttons()[1]!.click());
  expect(price().value).toBe('47936.3');
  act(() => buttons()[0]!.click());
  expect(price().value).toBe('47935.1');
  vi.setSystemTime(Date.now() + 7000);
  act(() => buttons()[1]!.click());
  expect(price().value).toBe('47935.1');
  act(() => depth());
  expect(buttons()).toHaveLength(0);
  expect(price().value).toBe('47935.1');
  expect(submit).not.toHaveBeenCalled();
});

const retryQuote = () => container.querySelector<HTMLButtonElement>('[data-ticket-retry-quote]');

it('场景晚到，超时后只刷新当前合约，断线立刻撤价，重新推送可恢复', () => {
  installPremiumData(undefined);
  mount('market');
  let status!: NonNullable<Parameters<InvestDataLike['subscribe']>[4]>;
  const off = vi.fn();
  const refresh = vi.fn();
  const subscribe = vi.fn<InvestDataLike['subscribe']>((_id, _params, cb, _error, state) => {
    premium = cb;
    status = state!;
    return off;
  });
  act(() => installPremiumData({ subscribe, refresh }));
  expect(retryQuote()).toBeNull();
  act(() => vi.advanceTimersByTime(12_000));
  expect(retryQuote()).not.toBeNull();
  act(() => retryQuote()!.click());
  expect(refresh).toHaveBeenCalledWith('ticket:binance-premium', { ticker: 'BTCUSDT' });
  expect(subscribe).toHaveBeenCalledTimes(1);
  const valid = { data: { ...old, at: Date.now() }, asOf: Date.now() };
  act(() => premium(valid));
  expect(mid()).toContain('48,717.4');
  act(() => status('down'));
  expect(mid()).not.toContain('48,717.4');
  expect(buy().disabled).toBe(true);
  expect(retryQuote()).not.toBeNull();
  act(() => premium(valid));
  expect(retryQuote()).toBeNull();
  expect(mid()).toContain('48,717.4');
  act(() => installPremiumData(undefined));
  expect(off).toHaveBeenCalledTimes(1);
  act(() => premium(valid));
  expect(mid()).not.toContain('48,717.4');
  expect(submit).not.toHaveBeenCalled();
});

it('重新订阅后拒绝错合约和缺失时间的帧，不能进入限价或预览', async () => {
  const subscribe = vi.fn<InvestDataLike['subscribe']>().mockImplementationOnce(() => {
    throw new Error('offline');
  }).mockImplementation((_id, _params, cb) => {
    premium = cb;
    return () => {};
  });
  installPremiumData({ subscribe });
  mount();
  act(() => retryQuote()!.click());
  expect(subscribe).toHaveBeenCalledTimes(2);
  const asOf = Date.now();
  act(() => premium({ data: { ...old, ticker: 'ETHUSDT', at: asOf }, asOf }));
  expect(price().value).toBe('');
  act(() => premium({ data: { ...old, at: undefined }, asOf }));
  await act(() => vi.advanceTimersByTimeAsync(400));
  expect(price().value).toBe('');
  expect(preview).not.toHaveBeenCalled();
  act(() => premium({ data: { ...old, at: asOf }, asOf }));
  expect(price().value).toBe('48716.2');
});

it('磁盘回放、旧数据换新信封和旧盘口都不能填入限价或发起预览', async () => {
  mount();
  const now = Date.now();
  act(() => premium({ stale: true, asOf: now, data: { ...old, at: now } }));
  expect(price().value).toBe('');
  act(() => premium({ asOf: now, data: old }));
  act(() => {
    depth(old.at);
    ticker({ last: old.last, timestamp: old.at });
  });
  await act(() => vi.advanceTimersByTimeAsync(400));
  expect(price().value).toBe('');
  expect(preview).not.toHaveBeenCalled();
  expect(buy().disabled).toBe(true);
  act(() => depth());
  expect(price().value).toBe('47935');
  expect(container.textContent).not.toContain('48,71');
  expect(container.textContent).not.toContain('0.00158%');
  act(() => vi.advanceTimersByTime(6000));
  expect(price().value).toBe('');
  expect(container.querySelector('[data-ob-price]')).toBeNull();
  expect(buy().disabled).toBe(true);
});

it('推送逐项优先，断流后只用仍有效的 REST，结算后不沿用上一期费率', () => {
  mount('market');
  const now = Date.now();
  act(() => {
    depth();
    ticker({ last: 47935.1, timestamp: now });
    mark({ markPrice: 47936.2, timestamp: now });
    rate({ fundingRate: 0.0001, nextFundingTime: now + 1000, timestamp: now });
  });
  act(() => vi.advanceTimersByTime(2000));
  expect(container.textContent).not.toContain('0.01000%');
  act(() => premium({ asOf: Date.now(), data: { ...old, at: Date.now(), nextFundingTime: now + 60000 } }));
  expect(mid()).toContain('47,935.1');
  expect(container.querySelector('[data-ob-mid] button')).toBeNull();
  expect(mid()).toContain('47,936.2');
  expect(container.textContent).toContain('0.00158%');
  act(() => vi.advanceTimersByTime(4000));
  act(() => depth());
  expect(mid()).toContain('48,716.2');
  expect(mid()).toContain('48,717.4');
  act(() => vi.advanceTimersByTime(2000));
  expect(mid()).not.toContain('48,71');
  expect(container.textContent).not.toContain('0.00158%');
});

it('市价单预览和提交使用实时值，后台挂起跨过有效期也不能提交，恢复推送后可重试', async () => {
  mount('market');
  act(() => {
    premium({ stale: true, asOf: old.at, data: old });
    ticker({ last: 47935.1, timestamp: Date.now() });
  });
  await act(() => vi.advanceTimersByTimeAsync(310));
  expect(preview).toHaveBeenCalledWith(expect.objectContaining({ referencePrice: '47935.1' }));
  vi.setSystemTime(Date.now() + 10000);
  act(() => buy().click());
  expect(submit).not.toHaveBeenCalled();
  expect(buy().disabled).toBe(true);
  act(() => ticker({ last: 47934.9, timestamp: Date.now() }));
  act(() => buy().click());
  expect(submit).toHaveBeenCalledWith(expect.objectContaining({ args: expect.objectContaining({ referencePrice: '47934.9' }) }));
});

function input(selector: string, value: string) {
  const field = container.querySelector<HTMLInputElement>(selector)!;
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, value);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

it('REST 两个接口按各自的交易所时间失效，不能用轮询时刻续期', () => {
  mount();
  const now = Date.now();
  act(() => premium({ asOf: now, data: { ...old, at: now, lastTime: old.at, markTime: now } }));
  expect(price().value).toBe('');
  expect(mid()).toContain('48,717.4');
  act(() => premium({ asOf: now, data: { ...old, at: now, lastTime: now, markTime: old.at } }));
  expect(price().value).toBe('48716.2');
  expect(mid()).toContain('标记价 —');
  act(() => premium({ stale: true, asOf: now, data: { ...old, at: now } }));
  expect(price().value).toBe('');
  expect(buy().disabled).toBe(true);
});

it('盘口继续更新也不能让失效标记价通过金额滑点校验', () => {
  mount('market');
  act(() => {
    depth();
    mark({ markPrice: 47935, timestamp: Date.now() - 5000 });
  });
  act(() => container.querySelector<HTMLInputElement>('[data-ticket-slippage-toggle]')!.click());
  const unit = container.querySelector<HTMLSelectElement>('[data-ticket-slippage-unit]')!;
  act(() => {
    unit.value = 'amount';
    unit.dispatchEvent(new Event('change', { bubbles: true }));
  });
  input('[data-ticket-slippage]', '5');
  expect(buy().disabled).toBe(false);
  act(() => vi.advanceTimersByTime(1000));
  act(() => depth());
  expect(mid()).toContain('标记价 —');
  expect(buy().disabled).toBe(true);
  act(() => mark({ markPrice: 47936, timestamp: Date.now() }));
  expect(buy().disabled).toBe(false);
});

it('手填的限价不会随行情过期被清除或被新行情替换', () => {
  mount();
  act(() => depth());
  input('[data-ticket-price]', '47000');
  act(() => vi.advanceTimersByTime(6500));
  act(() => ticker({ last: 48000, timestamp: Date.now() }));
  expect(price().value).toBe('47000');
});
