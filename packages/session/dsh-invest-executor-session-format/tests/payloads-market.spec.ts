import { expect, test } from 'vitest';
import {
  assertAccountSnapshot,
  assertErrorEvent,
  assertMarketBar,
  assertPositionSnapshot,
  assertRiskAssess,
  assertTitleEvent,
  assertTurnEvent,
  assertVenueCall,
} from '../src/payloads-market.ts';

test('market/bar requires a closed bar with a finite price', () => {
  const bar = {
    venue: 'binance', instrument: 'BTCUSDT', timeframe: '1m', closeTime: 100, price: 68420.5,
  };
  expect(() => assertMarketBar(bar)).not.toThrow();
  expect(() => assertMarketBar({ ...bar, timeframe: '' })).toThrow('market');
  expect(() => assertMarketBar({ ...bar, price: Number.NaN })).toThrow('market');
  expect(() => assertMarketBar({ ...bar, closeTime: 1.5 })).toThrow('market');
});

test('venue/call carries the request identity', () => {
  const call = { requestId: 'r', executorId: 'e', accountId: 'a', mode: 'paper' };
  expect(() => assertVenueCall({ ...call, actionId: 'a1' })).not.toThrow();
  expect(() => assertVenueCall({ ...call, mode: 'testnet' })).toThrow('venue');
});

test('risk/assess and error/error use closed vocabularies', () => {
  expect(() => assertRiskAssess({ actionId: 'a1', verdict: 'ask', policy: 'human-approval', deadline: 1_000 })).not.toThrow();
  expect(() => assertRiskAssess({ actionId: 'a1', verdict: 'maybe', policy: 'human-approval', deadline: 1_000 })).toThrow('risk');
  expect(() => assertErrorEvent({ code: 'timeout', retryable: true, unknown: false })).not.toThrow();
  expect(() => assertErrorEvent({ code: 'timeout', retryable: 'yes', unknown: false })).toThrow('error');
});

test('title/title keeps the two title sources', () => {
  expect(() => assertTitleEvent({ text: '执行会话 · binance/perp · paper', source: 'auto' })).not.toThrow();
  expect(() => assertTitleEvent({ text: 'x', source: 'llm' })).toThrow('title');
  expect(() => assertTitleEvent({ text: '', source: 'manual' })).toThrow('title');
});

test('snapshots carry executor/account identity', () => {
  expect(() => assertPositionSnapshot({
    executorId: 'e', accountId: 'a', instrument: 'BTCUSDT', mode: 'paper', qty: 1, avg: 2,
  })).not.toThrow();
  expect(() => assertPositionSnapshot({ executorId: 'e', accountId: 'a', mode: 'paper' })).toThrow(
    'position',
  );
  expect(() => assertAccountSnapshot({
    executorId: 'e', accountId: 'a', mode: 'paper', venue: 'binance', currency: 'USDT', balances: {}, margin: {}, equity: 0,
  })).not.toThrow();
  expect(() => assertAccountSnapshot({ executorId: 'e', accountId: 'a', mode: 'paper' })).toThrow(
    'account',
  );
});

test('turn/start references a clock tick and never carries bars or cause', () => {
  expect(() => assertTurnEvent({ turn: 1, trigger: { kind: 'clock', tickSeq: 7 } })).not.toThrow();
  expect(() => assertTurnEvent({ turn: 1, reason: 'bar' })).not.toThrow();
  expect(() => assertTurnEvent({ turn: 1, trigger: 'bar' })).toThrow('turn');
  expect(() => assertTurnEvent({ turn: 1, trigger: { kind: 'bar', tickSeq: 7 } })).toThrow('turn');
  expect(() => assertTurnEvent({ turn: 1, trigger: { kind: 'clock', tickSeq: 0 } })).toThrow('turn');
  expect(() => assertTurnEvent({ turn: 1, trigger: { kind: 'clock', tickSeq: 7 }, bars: [] })).toThrow(
    'turn',
  );
  expect(() => assertTurnEvent({ turn: 1, cause: 'schedule' })).toThrow('turn');
});
