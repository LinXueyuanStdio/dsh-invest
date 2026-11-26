import { expect, it } from 'vitest';
import type { InboundBar } from 'dsh-invest-executor-loop';
import type { ExecutorSessionHandleLog } from 'dsh-invest-executor-session';
import type { ComposedAccountLog } from 'dsh-invest-executor-session-format';
import type { LiveBarEvent, LiveSubscription } from '../../../src/host/feed/live.ts';
import { buildExecutorSessionHeaderLog } from '../../../src/host/trading/executor-session-header-log.ts';
import { createExecutorSessionMarketLog } from '../../../src/host/trading/executor-session-market-log.ts';
import { flush } from './helpers/executor-session.ts';

const ACCOUNT: ComposedAccountLog = {
  executorId: 'paper:binance:spot',
  pluginId: 'binance',
  kind: 'spot',
  mode: 'paper',
  venue: 'binance',
  accountId: 'a1',
  accountRef: 'vault:a1',
  instruments: ['BTC/USDT', 'ETH/USDT'],
};

function handleOf(id: string, accounts: readonly ComposedAccountLog[] = [ACCOUNT]): ExecutorSessionHandleLog {
  const header = buildExecutorSessionHeaderLog({ sessionId: id, by: 'human', accounts });
  return { id, header } as unknown as ExecutorSessionHandleLog;
}

/** builder 会拒绝空标的，这里手造一份 header 来钉住适配器的防御分支。 */
function rawHandleOf(id: string, accounts: readonly ComposedAccountLog[]): ExecutorSessionHandleLog {
  return {
    id,
    header: {
      v: 2, kind: 'header', sessionId: id, seq: 0, createdAt: 1, by: 'human',
      timezone: 'UTC', restore: 'auto', agents: [], accounts, policies: {}, generation: 1,
    },
  } as unknown as ExecutorSessionHandleLog;
}

interface FakeSubscription {
  readonly query: { readonly venue: string; readonly ticker: string; readonly timeframe: string };
  readonly emit: (event: LiveBarEvent) => void;
  stopped: boolean;
}

function fakeLive(options: { readonly fail?: (query: FakeSubscription['query']) => boolean } = {}): {
  subscriptions: FakeSubscription[];
  live: { subscribe: (query: FakeSubscription['query'], onBar: (event: LiveBarEvent) => void) => LiveSubscription };
} {
  const subscriptions: FakeSubscription[] = [];
  return {
    subscriptions,
    live: {
      subscribe(query, onBar) {
        if (options.fail?.(query) === true) throw new Error('upstream unavailable');
        const entry: FakeSubscription = { query, emit: onBar, stopped: false };
        subscriptions.push(entry);
        return {
          query,
          transport: () => 'polling',
          stop() { entry.stopped = true; },
        };
      },
    },
  };
}

function fakeHost(): {
  calls: Array<{ id: string; bar: InboundBar }>;
  host: { onBar(id: string, bar: InboundBar): boolean };
} {
  const calls: Array<{ id: string; bar: InboundBar }> = [];
  return {
    calls,
    host: {
      onBar(id, bar) {
        calls.push({ id, bar });
        return true;
      },
    },
  };
}

function bar(time: number, close: number, volume?: number): LiveBarEvent {
  return {
    bar: { time, open: 1, high: close, low: 1, close, ...(volume === undefined ? {} : { volume }) },
    closed: false,
    transport: 'polling',
  };
}

it('subscribes every declared instrument once and lists them through seriesOf', () => {
  const { subscriptions, live } = fakeLive();
  const { host } = fakeHost();
  const market = createExecutorSessionMarketLog({ live: () => live, host });
  // 第二个账户点名同一标的：上游只该有一条。
  market.attach(handleOf('exs_1', [
    ACCOUNT,
    { ...ACCOUNT, executorId: 'paper:binance:spot-2', accountId: 'a2', accountRef: 'vault:a2' },
  ]));

  expect(subscriptions.map((entry) => entry.query)).toEqual([
    { venue: 'binance', ticker: 'BTCUSDT', timeframe: '1' },
    { venue: 'binance', ticker: 'ETHUSDT', timeframe: '1' },
  ]);
  expect(market.seriesOf('exs_1')).toEqual([
    { venue: 'binance', instrument: 'BTC/USDT', timeframe: '1' },
    { venue: 'binance', instrument: 'ETH/USDT', timeframe: '1' },
  ]);
  expect(market.seriesOf('exs_other')).toEqual([]);
  market.dispose();
});

it('skips empty instruments and unknown sessions stay unsubscribed', () => {
  const { subscriptions, live } = fakeLive();
  const { host } = fakeHost();
  const market = createExecutorSessionMarketLog({ live: () => live, host, timeframe: '5m' });
  market.attach(rawHandleOf('exs_1', [{ ...ACCOUNT, instruments: ['', '///', 'BTC/USDT'] }]));

  expect(subscriptions.map((entry) => entry.query)).toEqual([
    { venue: 'binance', ticker: 'BTCUSDT', timeframe: '5m' },
  ]);
  expect(market.seriesOf('exs_1')).toEqual([
    { venue: 'binance', instrument: 'BTC/USDT', timeframe: '5m' },
  ]);
  market.dispose();
});

it('skips the priming batch, then forwards new bars to host.onBar with the v2 session id', async () => {
  const { subscriptions, live } = fakeLive();
  const { calls, host } = fakeHost();
  const market = createExecutorSessionMarketLog({ live: () => live, host });
  market.attach(handleOf('exs_1'));

  // 一整批历史：只播种，不开 turn。
  subscriptions[0]!.emit(bar(1, 100));
  subscriptions[0]!.emit(bar(2, 101, 7));
  expect(calls).toEqual([]);
  await flush();

  subscriptions[0]!.emit(bar(3, 102));
  subscriptions[0]!.emit(bar(3, 102)); // 轮询重发同一根：丢弃
  subscriptions[0]!.emit(bar(4, 103, 9));
  expect(calls).toEqual([
    {
      id: 'exs_1',
      bar: { venue: 'binance', instrument: 'BTC/USDT', timeframe: '1', time: 3, open: 1, high: 102, low: 1, close: 102 },
    },
    {
      id: 'exs_1',
      bar: { venue: 'binance', instrument: 'BTC/USDT', timeframe: '1', time: 4, open: 1, high: 103, low: 1, close: 103, volume: 9 },
    },
  ]);
  market.dispose();
});

it('detach stops the session subscriptions and only the last listener stops the shared upstream', async () => {
  const { subscriptions, live } = fakeLive();
  const { calls, host } = fakeHost();
  const market = createExecutorSessionMarketLog({ live: () => live, host });
  market.attach(handleOf('exs_1'));
  market.attach(handleOf('exs_2'));
  expect(subscriptions).toHaveLength(2); // BTC + ETH，两个会话共用

  subscriptions[0]!.emit(bar(1, 100));
  await flush();
  subscriptions[0]!.emit(bar(2, 101));
  expect(calls.map((entry) => entry.id)).toEqual(['exs_1', 'exs_2']);

  market.detach('exs_1');
  expect(market.seriesOf('exs_1')).toEqual([]);
  expect(subscriptions[0]!.stopped).toBe(false);
  expect(subscriptions[1]!.stopped).toBe(false);

  market.detach('exs_2');
  expect(subscriptions[0]!.stopped).toBe(true);
  expect(subscriptions[1]!.stopped).toBe(true);
  market.dispose();
});

it('dispose stops every subscription and refuses later attaches', () => {
  const { subscriptions, live } = fakeLive();
  const { host } = fakeHost();
  const market = createExecutorSessionMarketLog({ live: () => live, host });
  market.attach(handleOf('exs_1'));
  market.attach(handleOf('exs_2'));

  market.dispose();
  expect(subscriptions.map((entry) => entry.stopped)).toEqual([true, true]);
  expect(market.seriesOf('exs_1')).toEqual([]);
  expect(market.seriesOf('exs_2')).toEqual([]);

  market.attach(handleOf('exs_3'));
  expect(subscriptions).toHaveLength(2);
});

it('warns once for a failing subscription and keeps the other instruments', () => {
  const { subscriptions, live } = fakeLive({ fail: (query) => query.ticker === 'ETHUSDT' });
  const { host } = fakeHost();
  const warnings: string[] = [];
  const market = createExecutorSessionMarketLog({ live: () => live, host, warn: (message) => { warnings.push(message); } });
  market.attach(handleOf('exs_1'));

  expect(subscriptions.map((entry) => entry.query.ticker)).toEqual(['BTCUSDT']);
  expect(warnings).toHaveLength(1);
  expect(warnings[0]).toContain('binance|ETHUSDT|1');
  // 订阅失败不影响会话的 series 声明：账户确实点了这个标的。
  expect(market.seriesOf('exs_1').map((entry) => entry.instrument)).toEqual(['BTC/USDT', 'ETH/USDT']);
  market.dispose();
});
