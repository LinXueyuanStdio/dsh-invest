import { expect, it } from 'vitest';
import { takerFlow } from '../src/host/taker-flow.ts';
import { portOf } from './helpers.ts';

const buy = { side: 'BUY', size: 25, price: 0.4, timestamp: 1798789928, proxy_wallet: 'private' };
const sell = { side: 'SELL', size: 30, price: 0.1, timestamp: 1798789925 };
function request(data: unknown, status = 200) {
  const port = portOf(() => ({ status, body: { data } }));
  const signal = new AbortController().signal;
  return { port, read: (params = {}) => takerFlow.read({ port, signal, params }) };
}

it('只读最近一页吃单，按成交金额汇总并丢弃钱包，采样起止不依赖排序', async () => {
  const { port, read } = request([buy, sell, buy]);
  await expect(read()).resolves.toEqual({
    buy: 20, sell: 3, start: sell.timestamp * 1000, end: buy.timestamp * 1000, count: 3,
  });
  expect(port.calls).toEqual(['https://data-api.polymarket.com/v2/trades?taker_only=true&limit=500']);
  await expect(request(Array(500).fill(buy)).read()).resolves.toMatchObject({ count: 500, buy: 5000, sell: 0 });
  await expect(request([]).read()).resolves.toEqual({ count: 0 });
});

it('拒绝外部参数、缺字段和超长页，限流不能冒充没有成交', async () => {
  const { port, read } = request([]);
  await expect(read({ user: 'x' })).rejects.toMatchObject({ code: 'bad-args' });
  expect(port.calls).toHaveLength(0);
  for (const bad of [null, [sell, null], [{ ...buy, price: null }], [{ ...buy, size: -1 }],
    [{ ...buy, side: 'UNKNOWN' }], [{ ...buy, timestamp: 0 }], Array(501).fill(buy)]) {
    await expect(request(bad).read()).rejects.toMatchObject({ code: 'upstream-error' });
  }
  await expect(request([], 429).read()).rejects.toMatchObject({ code: 'rate-limited' });
});
