import { expect, it, vi } from 'vitest';
import type { BrokerContext } from 'dsh-invest-broker';
import { driver } from '../src/driver.ts';

function fixture(...rows: unknown[]) {
  const fetch = vi.fn<BrokerContext['fetch']>(async () => ({
    status: 200,
    text: async () => JSON.stringify({ ok: true, data: rows.shift() }),
  }));
  return { mode: 'live' as const, credentials: { market: 'HK' }, now: Date.now, fetch };
}
const funds = { enableBalance: '200', assetBalance: 300 };
const position = { stockCode: '01810.HK', exchangeType: 'K', currentAmount: 10, enableAmount: 8, costPrice: 10 };
const ref = { venueOrderId: '234', clientOrderId: 'a' };
it('reads a dedicated local HK gateway and refuses missing holdings', async () => {
  const ctx = fixture(funds, [position]);
  const snapshot = await driver.snapshot(ctx);
  expect(driver.ticker(snapshot.positions[0]!.ticker)).toBe('01810');
  expect(snapshot).toEqual({
    readOnly: true,
    cash: 200,
    availableCash: 200,
    equity: 300,
    positions: [{ ticker: '01810', qty: 10, availableQty: 8, avgPrice: 10 }],
  });
  const [url, options] = ctx.fetch.mock.calls[0]!;
  expect(url).toBe('http://127.0.0.1:11111/trade/TradeQueryMarginFundInfo');
  expect(JSON.parse(options!.body!)).toEqual({ timeout_sec: 10, params: { exchangeType: 'K' } });
  await expect(driver.snapshot(fixture(funds, {}))).rejects.toThrow();
  await expect(driver.snapshot(fixture(funds, [{ ...position, exchangeType: 'P' }]))).rejects.toThrow();
});
it('selects by entrustId and preserves cumulative amounts', async () => {
  const row = { ...position, entrustId: '234', status: '5', entrustAmount: 3, businessAmount: 2, businessBalance: 20 };
  const ctx = fixture({ data: [row] });
  expect(await driver.status(ctx, ref)).toEqual({ status: 'canceled', filledQty: 2, avgPrice: 10 });
  expect(JSON.parse(ctx.fetch.mock.calls[0]![1]!.body!).params.entrustId).toEqual(['234']);
  await expect(driver.status(fixture({ data: { ...row, entrustId: '235' } }), ref)).rejects.toThrow();
});
it('does not forward writes or simulation calls', async () => {
  const ctx = fixture();
  expect(driver.readOnly).toBe(true);
  await expect(driver.snapshot({ ...ctx, mode: 'testnet' })).rejects.toThrow();
  await expect(driver.place(ctx, { ...ref, ticker: '01810', qty: 1, side: 'buy', price: 22 })).rejects.toThrow();
  await expect(driver.cancel(ctx, ref)).rejects.toThrow();
  expect(ctx.fetch).not.toHaveBeenCalled();
});
