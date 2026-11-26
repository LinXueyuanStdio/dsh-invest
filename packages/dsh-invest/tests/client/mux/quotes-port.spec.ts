/**
 * 报价端口与 `ctx.invest.quotes` 门面：有端口就订阅，没端口就明确说「不支持」。
 * @module tests/client/mux/quotes-port
 */

import { describe, expect, test } from 'vitest';
import {
  createMuxQuotesPort,
  installMuxQuotesPort,
  muxQuotesPort,
} from '../../../src/client/mux/port.ts';
import { createInvestQuotesApi } from '../../../src/client/quotes-api.ts';
import type { MuxClient, MuxHandlers, MuxNeed, MuxStreamStatus, MuxSubscription } from '../../../src/client/mux/client.ts';
import type { WatchlistQuote } from '../../../src/shared/watchlist.ts';

class FakeClient implements MuxClient {
  pushVisibility(): void {}
  onConnError(): () => void { return () => {}; }
  onConnStatus(): () => void { return () => {}; }

  connected = true;
  readonly subs: Array<{ need: MuxNeed; handlers: MuxHandlers }> = [];
  private seq = 0;
  get ready(): boolean { return this.connected; }

  subscribe(need: MuxNeed, handlers: MuxHandlers): MuxSubscription {
    this.seq += 1;
    const entry = { need, handlers };
    this.subs.push(entry);
    return { id: `${need.kind}:${this.seq}`, stop: () => {}, refresh: () => {}, get status(): MuxStreamStatus { return 'retrying'; } };
  }

  onStatus(callback: (connected: boolean) => void): () => void { callback(this.connected); return () => {}; }
  dispose(): void {}
  last(): { need: MuxNeed; handlers: MuxHandlers } {
    const entry = this.subs.at(-1);
    if (entry === undefined) throw new Error('还没有订阅');
    return entry;
  }
}

const QUOTE = { instrumentId: 'cn:0', price: 9 } as unknown as WatchlistQuote;

describe('端口', () => {
  test('key 带 ids/refreshSec/global，kind 是 quotes dataset', () => {
    const client = new FakeClient();
    createMuxQuotesPort(client).subscribe(
      { ids: ['cn:1', 'cn:0'], refreshSec: 30, global: true },
      { onQuotes: () => {} },
    );
    expect(client.last().need).toEqual({
      kind: 'dataset',
      key: {
        dataset: 'dsh-invest:quotes',
        params: { ids: ['cn:1', 'cn:0'], refreshSec: 30, global: true },
      },
    });
  });

  test('dataset 不存在时回退 quotes kind', () => {
    const client = new FakeClient();
    const seen: string[] = [];
    createMuxQuotesPort(client).subscribe(
      { ids: ['cn:0'] },
      { onQuotes: (quotes) => { seen.push(quotes[0]?.instrumentId ?? ''); } },
    );
    client.last().handlers.onError?.('not-covered', '没有注册 dataset');
    expect(client.subs).toHaveLength(2);
    expect(client.last().need).toEqual({ kind: 'quotes', key: { ids: ['cn:0'] } });
    client.last().handlers.onFrame?.({ quotes: [QUOTE] }, {});
    expect(seen).toEqual(['cn:0']);
  });

  test('{quotes} 帧交给回调；不是数组就丢掉', () => {
    const client = new FakeClient();
    const seen: Array<readonly WatchlistQuote[]> = [];
    createMuxQuotesPort(client).subscribe({ ids: ['cn:0'] }, { onQuotes: (quotes) => seen.push(quotes) });
    const handlers = client.last().handlers;
    handlers.onFrame({ quotes: [QUOTE] }, {});
    handlers.onFrame({ quotes: 'nope' }, {});
    handlers.onFrame(QUOTE, {});
    expect(seen).toEqual([[QUOTE]]);
  });

  test('错误与状态原样转发（页面据此回退 HTTP）', () => {
    const client = new FakeClient();
    const errors: string[] = [];
    const states: string[] = [];
    createMuxQuotesPort(client).subscribe({ ids: ['cn:0'] }, {
      onQuotes: () => {},
      onError: (code) => errors.push(code),
      onStatus: (status) => states.push(status),
    });
    const handlers = client.last().handlers;
    handlers.onError?.('upstream-error', '慢点');
    handlers.onStatus?.('down');
    expect(errors).toEqual(['upstream-error']);
    expect(states).toEqual(['down']);
  });
});

describe('ctx.invest.quotes 门面', () => {
  test('没有端口时 subscribe 返回 undefined（调用方继续自己轮询）', () => {
    const api = createInvestQuotesApi({ port: () => undefined });
    expect(api.subscribe(['cn:0'], {}, () => {})).toBeUndefined();
  });

  test('端口晚到也能用：每次调用时再解析', () => {
    const client = new FakeClient();
    let port = muxQuotesPort();
    const api = createInvestQuotesApi({ port: () => port });
    expect(api.subscribe(['cn:0'], {}, () => {})).toBeUndefined();

    port = createMuxQuotesPort(client);
    const quotes: Array<readonly WatchlistQuote[]> = [];
    const stop = api.subscribe(['cn:0'], { refreshSec: 10 }, (list) => quotes.push(list));
    expect(stop).toBeTypeOf('function');
    expect(client.last().need).toEqual({
      kind: 'dataset',
      key: { dataset: 'dsh-invest:quotes', params: { ids: ['cn:0'], refreshSec: 10 } },
    });
    client.last().handlers.onFrame({ quotes: [QUOTE] }, {});
    expect(quotes).toEqual([[QUOTE]]);
  });

  test('装配：装上取得到，卸下就缺席', () => {
    const port = createMuxQuotesPort(new FakeClient());
    const remove = installMuxQuotesPort(port);
    expect(muxQuotesPort()).toBe(port);
    remove();
    expect(muxQuotesPort()).toBeUndefined();
  });
});
