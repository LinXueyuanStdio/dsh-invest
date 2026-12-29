import { afterEach, describe, expect, test, vi } from 'vitest';
import { createElement } from 'react';
import { BookBody } from '../../src/client/instrument/book-body.tsx';
import type { DetailContext } from '../../src/client/instrument/types.ts';
import {
  createNeedBus,
  installNeedBus,
  resetNeedBusForTest,
  type NeedTransport,
  type WireNeed,
} from '../../src/client/mux/needs.ts';
import { flush, mount } from './helpers/kit.ts';

interface Call {
  readonly need: WireNeed;
  readonly handlers: Parameters<NeedTransport['subscribe']>[1];
  readonly stop: ReturnType<typeof vi.fn>;
  readonly refresh: ReturnType<typeof vi.fn>;
}

function install() {
  const calls: Call[] = [];
  const transport: NeedTransport = {
    subscribe(need, handlers) {
      const stop = vi.fn();
      const refresh = vi.fn();
      calls.push({ need, handlers, stop, refresh });
      return { stop, refresh, get status() { return 'live' as const; } };
    },
  };
  const bus = createNeedBus({ transport: () => transport, debounceMs: 0, graceMs: 0 });
  installNeedBus(bus);
  return { calls, bus };
}

function callOf(calls: readonly Call[], kind: string): Call {
  const found = calls.find((one) => one.need.kind === kind);
  if (found === undefined) throw new Error(`没有 ${kind} 订阅`);
  return found;
}

function context(patch: Partial<DetailContext> = {}): DetailContext {
  return {
    locale: 'zh',
    target: { ticker: '600519', venue: 'tencent' },
    symbols: [],
    chrome: { back: false, search: false, pager: false, chart: true },
    colors: {},
    template: 'stock',
    variant: 'page',
    visible: true,
    tab: 'core:depth',
    sections: { news: { status: 'loading' }, announcements: { status: 'loading' }, profile: { status: 'loading' } },
    market: {} as DetailContext['market'],
    setTab: () => {},
    openSymbol: () => {},
    refresh: () => {},
    back: () => {},
    search: () => {},
    pager: () => {},
    loadMore: () => {},
    attachChart: () => {},
    toast: () => {},
    ...patch,
  };
}

async function settle(): Promise<void> {
  await flush(async () => { await new Promise((resolve) => setTimeout(resolve, 10)); });
}

/** 一条完整的五档快照。 */
const BOOK = {
  bids: [{ price: 9.99, volume: 800 }, { price: 9.98, volume: 200 }],
  asks: [{ price: 10.01, volume: 300 }],
  asOf: 1_700_000_000_000,
  currency: 'CNY',
};

afterEach(() => {
  resetNeedBusForTest();
});

describe('BookBody', () => {
  test('同时订 orderbook 与 trades；五档与逐笔各自渲染，股票保留买一卖一', async () => {
    const { calls } = install();
    const view = mount(createElement(BookBody, { ctx: context() }));
    await settle();
    expect(calls.map((one) => one.need.kind).sort()).toEqual(['orderbook', 'trades']);
    expect(callOf(calls, 'orderbook').need).toMatchObject({
      kind: 'orderbook',
      key: { venue: 'tencent', symbol: '600519' },
    });
    expect(callOf(calls, 'trades').need).toMatchObject({
      kind: 'trades',
      key: { venue: 'tencent', symbol: '600519' },
    });

    await flush(() => { callOf(calls, 'orderbook').handlers.onFrame(BOOK); });
    expect(view.query('[data-testid="stock-detail-bid-1"]')?.textContent).toContain('9.99');
    expect(view.query('[data-testid="stock-detail-ask-1"]')?.textContent).toContain('10.01');
    expect(view.query('[data-testid="stock-detail-best-bid"]')?.textContent).toContain('9.99');
    expect(view.query('[data-testid="stock-detail-spread"]')?.textContent).toContain('0.02');
    const head = view.query('[data-testid="stock-detail-depth-head"]')?.textContent ?? '';
    expect(head).toContain('价格(元)');
    expect(head).toContain('数量(股)');
    expect(head).toContain('合计(股)');
    expect(view.query('[data-testid="stock-detail-last"]')).toBeNull();

    await flush(() => {
      callOf(calls, 'trades').handlers.onFrame({
        id: 't1',
        price: 10.01,
        amount: 200,
        side: 'buy',
        timestamp: Date.parse('2026-11-05T14:32:05+08:00'),
      });
    });
    expect(view.query('[data-testid="stock-detail-trades-count"]')?.textContent).toBe('1');
    const row = view.query('[data-testid="stock-detail-trade"]');
    expect(row?.getAttribute('data-side')).toBe('buy');
    expect(row?.textContent).toContain('14:32:05');
    expect(row?.textContent).toContain('10.01');
    expect(row?.textContent).toContain('200.00');
    view.unmount();
  });

  test('永续盘口中央独立更新最新价和标记价，不用买卖盘或过期标记价补位', async () => {
    const { calls } = install();
    const target = { ticker: 'BTC/USDT:USDT', venue: 'binance', assetClass: 'crypto', market: 'linear-usdt' } as const;
    const view = mount(createElement(BookBody, { ctx: context({ target }) }));
    await settle();
    await flush(() => { callOf(calls, 'orderbook').handlers.onFrame(BOOK); });
    await settle();
    const mark = callOf(calls, 'markPrice');
    const ticker = callOf(calls, 'ticker');
    expect(mark.need.key).toMatchObject({
      symbol: target.ticker, family: 'perp', contract: { margin: 'linear', settle: 'USDT' },
    });
    expect(mark.need.key).toEqual(ticker.need.key);
    expect(callOf(calls, 'fundingRate').need.key).toEqual(ticker.need.key);
    expect(callOf(calls, 'orderbook').need.key.depth).toBe(10);
    const mid = view.query('[data-testid="stock-detail-depth-mid"]')!;
    const lastText = () => mid.querySelector('[data-testid="stock-detail-last"]')?.textContent;
    const markText = () => mid.querySelector('[data-testid="stock-detail-mark"]')?.textContent;
    await flush(() => { ticker.handlers.onFrame({ bid: 9.99, ask: 10.01, timestamp: 1 }); });
    expect(lastText()).toContain('—');
    expect(markText()).toBe('标记价 —');
    await flush(() => {
      callOf(calls, 'fundingRate').handlers.onFrame({ fundingRate: 0.0001, nextFundingTime: Date.now() + 60000 });
      ticker.handlers.onFrame({ last: 47825.8, timestamp: 2 });
      mark.handlers.onFrame({ markPrice: 47806.8, timestamp: 3 });
    });
    expect(view.text()).toContain('0.01000%');
    expect(lastText()).toBe('47,825.80');
    expect(markText()).toBe('标记价 47,806.80');
    await flush(() => {
      callOf(calls, 'trades').handlers.onFrame({ price: 47826, timestamp: 4, amount: 1 });
      callOf(calls, 'trades').handlers.onFrame({ price: 47822, timestamp: 1, amount: 1 });
      mark.handlers.onFrame({ markPrice: 47800, timestamp: 1 }, { stale: true });
    });
    expect(lastText()).toContain('47,826.00');
    expect(markText()).toBe('标记价 —');
    await flush(() => { ticker.handlers.onFrame({ last: 47827, timestamp: 5 }); });
    expect(lastText()).toContain('47,827.00');
    view.unmount();
    await settle();
    expect(mark.stop).toHaveBeenCalledTimes(1);
    expect(ticker.stop).toHaveBeenCalledTimes(1);
  });

  test('加密现货复用下单盘口的价格和单档金额，支持聚合与深度开关', async () => {
    const { calls } = install();
    const view = mount(createElement(BookBody, { ctx: context({ target: { ticker: 'BTCUSDT', venue: 'binance', assetClass: 'crypto' } }) }));
    await settle();
    await flush(() => {
      callOf(calls, 'orderbook').handlers.onFrame({
        bids: [{ price: 60706, volume: 0.5 }, { price: 60705, volume: 1 }],
        asks: [{ price: 60707, volume: 0.2 }, { price: 60708, volume: 2 }],
        asOf: 1_700_000_000_000,
      });
    });
    const head = view.query('[data-testid="stock-detail-depth-head"]')?.textContent ?? '';
    expect(head).toBe('价格(USDT)订单金额(USDT)');
    expect(view.query('[data-testid="stock-detail-mark"]')).toBeNull();
    expect(view.query('[data-testid="stock-detail-ask-1"]')?.textContent).toBe('60,70712.14K');
    expect(view.query('[data-testid="stock-detail-ask-2"]')?.textContent).toBe('60,708121.42K');
    expect(view.query('[data-testid="stock-detail-bid-1"]')?.textContent).toBe('60,70630.35K');
    expect(view.query('[data-book-ratio]')?.textContent).toBe('41%59%');
    const toggle = view.query('[data-ticket-depth-toggle]') as HTMLButtonElement;
    await flush(() => { toggle.click(); });
    expect(toggle.getAttribute('aria-pressed')).toBe('false');
    expect(view.query('[data-book-row] i')).toBeNull();
    const step = view.query('[data-ticket-aggregation]') as HTMLSelectElement;
    await flush(() => {
      step.value = '10';
      step.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(view.queryAll('[data-ob-asks] [data-book-row]')).toHaveLength(1);
    expect(view.query('[data-testid="stock-detail-ask-1"]')?.textContent).toContain('60,710');
    view.unmount();
  });

  test('卸载即退订；隐藏实例不订阅', async () => {
    const first = install();
    const view = mount(createElement(BookBody, { ctx: context() }));
    await settle();
    expect(first.calls).toHaveLength(2);
    view.unmount();
    await settle();
    expect(first.calls[0]!.stop).toHaveBeenCalledTimes(1);
    expect(first.calls[1]!.stop).toHaveBeenCalledTimes(1);

    resetNeedBusForTest();
    const second = install();
    const hidden = mount(createElement(BookBody, { ctx: context({ visible: false }) }));
    await settle();
    expect(second.calls).toHaveLength(0);
    hidden.unmount();
  });

  test('逐笔 not-covered：隐藏逐笔列，五档占满宽度并给说明', async () => {
    const { calls } = install();
    const view = mount(createElement(BookBody, { ctx: context() }));
    await settle();
    await flush(() => { callOf(calls, 'orderbook').handlers.onFrame(BOOK); });
    await flush(() => { callOf(calls, 'trades').handlers.onError?.('not-covered', '没有逐笔'); });
    await settle();
    expect(view.query('[data-testid="stock-detail-trades"]')).toBeNull();
    expect(view.query('[data-testid="stock-detail-trades-note"]')?.textContent).toContain('不提供逐笔成交');
    expect(view.query('[data-testid="stock-detail-trades-retry"]')).toBeNull();
    expect(view.query('[data-testid="stock-detail-depth"]')?.getAttribute('data-tape')).toBe('off');
    expect(view.query('[data-testid="stock-detail-bid-1"]')?.textContent).toContain('9.99');
    view.unmount();
  });

  test('逐笔其它错误：只影响逐笔列，五档仍然渲染；重试走逐笔自己的句柄', async () => {
    const { calls } = install();
    const view = mount(createElement(BookBody, { ctx: context() }));
    await settle();
    await flush(() => { callOf(calls, 'orderbook').handlers.onFrame(BOOK); });
    await flush(() => { callOf(calls, 'trades').handlers.onError?.('upstream-error', '上游崩了'); });
    expect(view.query('[data-testid="stock-detail-trades-error"]')?.textContent).toContain('上游崩了');
    expect(view.query('[data-testid="stock-detail-bid-1"]')?.textContent).toContain('9.99');
    const retry = view.query('[data-testid="stock-detail-trades-retry"]') as HTMLElement | null;
    expect(retry).not.toBeNull();
    await flush(() => { retry?.click(); });
    expect(callOf(calls, 'trades').refresh).toHaveBeenCalledTimes(1);
    expect(callOf(calls, 'orderbook').refresh).not.toHaveBeenCalled();
    view.unmount();
  });

  test('盘口失败不影响已有逐笔', async () => {
    const { calls } = install();
    const view = mount(createElement(BookBody, { ctx: context() }));
    await settle();
    await flush(() => {
      callOf(calls, 'trades').handlers.onFrame({
        id: 't1', price: 9.9, amount: 100, side: 'sell', timestamp: 1_700_000_000_000,
      });
    });
    await flush(() => { callOf(calls, 'orderbook').handlers.onError?.('upstream-error', '盘口崩了'); });
    expect(view.query('[data-testid="stock-detail-error"]')?.textContent).toContain('盘口崩了');
    expect(view.query('[data-testid="stock-detail-trade"]')?.textContent).toContain('9.90');
    view.unmount();
  });

  test('逐笔最新在上，并按 id 去重', async () => {
    const { calls } = install();
    const view = mount(createElement(BookBody, { ctx: context() }));
    await settle();
    await flush(() => { callOf(calls, 'orderbook').handlers.onFrame(BOOK); });
    const first = { id: 'a', price: 9.99, amount: 100, side: 'sell' as const, timestamp: 1_700_000_000_000 };
    const second = { id: 'b', price: 10.02, amount: 50, side: 'buy' as const, timestamp: 1_700_000_001_000 };
    await flush(() => {
      callOf(calls, 'trades').handlers.onFrame(first);
      callOf(calls, 'trades').handlers.onFrame(second);
      callOf(calls, 'trades').handlers.onFrame(second);
    });
    const rows = view.queryAll('[data-testid="stock-detail-trade"]');
    expect(rows).toHaveLength(2);
    expect(rows[0]?.textContent).toContain('10.02');
    expect(rows[1]?.textContent).toContain('9.99');
    expect(view.query('[data-testid="stock-detail-trades-count"]')?.textContent).toBe('2');
    view.unmount();
  });

  test('切标的重置逐笔', async () => {
    const { calls } = install();
    const view = mount(createElement(BookBody, { ctx: context() }));
    await settle();
    await flush(() => { callOf(calls, 'orderbook').handlers.onFrame(BOOK); });
    await flush(() => {
      callOf(calls, 'trades').handlers.onFrame({
        id: 'a', price: 9.99, amount: 100, side: 'buy', timestamp: 1_700_000_000_000,
      });
    });
    expect(view.queryAll('[data-testid="stock-detail-trade"]')).toHaveLength(1);

    view.rerender(createElement(BookBody, { ctx: context({ target: { ticker: '000001', venue: 'tencent' } }) }));
    await settle();
    expect(view.queryAll('[data-testid="stock-detail-trade"]')).toHaveLength(0);
    view.unmount();
  });

  test('not-covered 显示不支持 + 重试', async () => {
    const { calls } = install();
    const view = mount(createElement(BookBody, { ctx: context() }));
    await settle();
    await flush(() => { callOf(calls, 'orderbook').handlers.onError?.('not-covered', '没有盘口'); });
    expect(view.text()).toContain('暂不支持盘口');
    expect(view.query('[data-testid="stock-detail-retry"]')).not.toBeNull();
    view.unmount();
  });

  test('空载荷显示暂无盘口', async () => {
    const { calls } = install();
    const view = mount(createElement(BookBody, { ctx: context() }));
    await settle();
    await flush(() => { callOf(calls, 'orderbook').handlers.onFrame({}); });
    expect(view.text()).toContain('暂无盘口数据');
    view.unmount();
  });
});
