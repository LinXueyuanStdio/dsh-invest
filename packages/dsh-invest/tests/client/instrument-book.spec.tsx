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
}

function install() {
  const calls: Call[] = [];
  const transport: NeedTransport = {
    subscribe(need, handlers) {
      const stop = vi.fn();
      calls.push({ need, handlers, stop });
      return { stop, refresh: () => {}, get status() { return 'live' as const; } };
    },
  };
  const bus = createNeedBus({ transport: () => transport, debounceMs: 0, graceMs: 0 });
  installNeedBus(bus);
  return { calls, bus };
}

function context(patch: Partial<DetailContext> = {}): DetailContext {
  return {
    locale: 'zh',
    target: { instrumentId: 'tencent:600519' },
    symbols: [],
    chrome: { back: false, search: false, pager: false },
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

afterEach(() => {
  resetNeedBusForTest();
});

describe('BookBody', () => {
  test('只画档位：买一/卖一/价差 + 时间，不画最新价', async () => {
    const { calls } = install();
    const view = mount(createElement(BookBody, { ctx: context() }));
    await settle();
    expect(calls).toHaveLength(1);
    expect(calls[0]!.need).toMatchObject({ kind: 'orderbook', key: { venue: 'tencent', symbol: '600519' } });

    await flush(() => {
      calls[0]!.handlers.onFrame({
        bids: [{ price: 9.99, volume: 800 }, { price: 9.98, volume: 200 }],
        asks: [{ price: 10.01, volume: 300 }],
        asOf: 1_700_000_000_000,
      });
    });
    expect(view.query('[data-testid="stock-detail-bid-1"]')?.textContent).toContain('9.99');
    expect(view.query('[data-testid="stock-detail-ask-1"]')?.textContent).toContain('10.01');
    expect(view.query('[data-testid="stock-detail-best-bid"]')?.textContent).toContain('9.99');
    expect(view.query('[data-testid="stock-detail-spread"]')?.textContent).toContain('0.02');
    expect(view.query('[data-testid="stock-detail-last"]')).toBeNull();
    view.unmount();
  });

  test('卸载即退订；隐藏实例不订阅', async () => {
    const first = install();
    const view = mount(createElement(BookBody, { ctx: context() }));
    await settle();
    expect(first.calls).toHaveLength(1);
    view.unmount();
    await settle();
    expect(first.calls[0]!.stop).toHaveBeenCalledTimes(1);

    resetNeedBusForTest();
    const second = install();
    const hidden = mount(createElement(BookBody, { ctx: context({ visible: false }) }));
    await settle();
    expect(second.calls).toHaveLength(0);
    hidden.unmount();
  });

  test('not-covered 显示不支持 + 重试', async () => {
    const { calls } = install();
    const view = mount(createElement(BookBody, { ctx: context() }));
    await settle();
    await flush(() => { calls[0]!.handlers.onError?.('not-covered', '没有盘口'); });
    expect(view.text()).toContain('暂不支持盘口');
    expect(view.query('[data-testid="stock-detail-retry"]')).not.toBeNull();
    view.unmount();
  });

  test('空载荷显示暂无盘口', async () => {
    const { calls } = install();
    const view = mount(createElement(BookBody, { ctx: context() }));
    await settle();
    await flush(() => { calls[0]!.handlers.onFrame({}); });
    expect(view.text()).toContain('暂无盘口数据');
    view.unmount();
  });
});
