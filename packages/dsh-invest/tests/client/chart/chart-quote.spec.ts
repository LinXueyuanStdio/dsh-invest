/**
 * Vela 买卖价特征的数据接线。
 * @module tests/client/chart/chart-quote
 */

import { describe, expect, it } from 'vitest';
import { watchCellQuote } from '../../../src/client/chart/chart-quote.ts';
import { createLiveGate } from '../../../src/client/chart/live-gate.ts';
import type { PanelVisibility } from '../../../src/client/panel-visibility.ts';
import type { BidsAsksQuery } from '../../../src/client/stream-types.ts';
import type { StreamBidAsk } from '../../../src/shared/invest/stream.ts';

function visibilityOf(initial: boolean): PanelVisibility & { set(visible: boolean): void } {
  let visible = initial;
  const listeners = new Set<(visible: boolean) => void>();
  return {
    isVisible: () => visible,
    subscribe(listener) {
      listeners.add(listener);
      listener(visible);
      return () => { listeners.delete(listener); };
    },
    dispose() { listeners.clear(); },
    set(next) {
      visible = next;
      for (const listener of [...listeners]) listener(next);
    },
  };
}

function harness(initial: { visible?: boolean; replaying?: boolean; supported?: boolean } = {}) {
  const shown: Array<{ bid?: number | null; ask?: number | null } | null> = [];
  const listeners = new Set<(info: { symbol: string }) => void>();
  const chart = {
    renderer: {
      set(name: 'quote', value: { bid?: number | null; ask?: number | null } | null) {
        if (name === 'quote') shown.push(value);
      },
    },
    on(_event: 'market:changed', listener: (info: { symbol: string }) => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
  const queries: BidsAsksQuery[] = [];
  let onQuote: ((quote: StreamBidAsk) => void) | undefined;
  let opens = 0;
  let closes = 0;
  const feed = {
    subscribeBidsAsks(query: BidsAsksQuery, callback: (quote: StreamBidAsk) => void) {
      queries.push(query);
      opens += 1;
      onQuote = callback;
      return () => { closes += 1; };
    },
  };
  const visibility = visibilityOf(initial.visible ?? true);
  const gate = createLiveGate(visibility);
  let replaying = initial.replaying ?? false;
  let symbol = initial.supported === false ? undefined : 'BINANCE:BTCUSDT';
  const handle = watchCellQuote({
    chart,
    initialSymbol: symbol ?? 'BINANCE:BTCUSDT',
    feed,
    gate,
    replaying: () => replaying,
    queryOf: (wanted) => (symbol === undefined ? undefined : { venue: 'binance', ticker: wanted }),
  });
  return {
    handle,
    shown,
    queries,
    visibility,
    gate,
    emit(quote: StreamBidAsk) { onQuote?.(quote); },
    market(next: string) {
      symbol = next;
      for (const listener of [...listeners]) listener({ symbol: next });
    },
    opens: () => opens,
    closes: () => closes,
    setReplaying(next: boolean) { replaying = next; handle.refresh(); },
  };
}

describe('Vela 买卖价接线', () => {
  it('订阅当前标的,最新买一/卖一交给 renderer;缺失的一侧传 null', () => {
    const it2 = harness();
    expect(it2.queries).toEqual([{ venue: 'binance', ticker: 'BINANCE:BTCUSDT' }]);
    it2.emit({ bid: 101.5, ask: 102.5, timestamp: 1 });
    it2.emit({ bid: 101, timestamp: 2 });
    expect(it2.shown).toEqual([
      { bid: 101.5, ask: 102.5 },
      { bid: 101, ask: null },
    ]);
    it2.handle.stop();
    expect(it2.closes()).toBe(1);
    expect(it2.shown.at(-1)).toBeNull();
  });

  it('换标的后先撤旧订阅、清旧报价,再订阅新标的', () => {
    const it2 = harness();
    it2.emit({ bid: 1, ask: 2, timestamp: 1 });
    it2.market('600519');
    expect(it2.closes()).toBe(1);
    expect(it2.shown.at(-1)).toBeNull();
    expect(it2.queries.at(-1)).toEqual({ venue: 'binance', ticker: '600519' });
    it2.emit({ bid: 3, ask: 4, timestamp: 2 });
    expect(it2.shown.at(-1)).toEqual({ bid: 3, ask: 4 });
    it2.handle.stop();
  });

  it('不可见时撤订阅并清报价,可见时只重订一次', () => {
    const it2 = harness();
    it2.emit({ bid: 1, ask: 2, timestamp: 1 });
    it2.visibility.set(false);
    expect(it2.closes()).toBe(1);
    expect(it2.shown.at(-1)).toBeNull();
    it2.visibility.set(false);
    expect(it2.opens()).toBe(1);

    it2.visibility.set(true);
    expect(it2.opens()).toBe(2);
    it2.visibility.set(true);
    expect(it2.opens()).toBe(2);
    it2.handle.stop();
    it2.gate.dispose();
  });

  it('回放期间不订阅;结束后 refresh 才恢复', () => {
    const it2 = harness({ replaying: true });
    expect(it2.queries).toHaveLength(0);
    it2.setReplaying(false);
    expect(it2.queries).toHaveLength(1);
    it2.setReplaying(true);
    expect(it2.closes()).toBe(1);
    it2.handle.stop();
  });

  it('源没有这个通道时不订阅;能力晚到后 refresh 才接上', () => {
    const it2 = harness({ supported: false });
    expect(it2.queries).toHaveLength(0);
    it2.handle.refresh();
    expect(it2.queries).toHaveLength(0);
    it2.handle.stop();
  });
});
