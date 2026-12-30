import { expect, it } from 'vitest';
import { createLimitPools, yesterdayReview } from '../src/host/limit-pools.ts';
import { okEnvelope, routedPort } from './helpers.ts';

async function read(previous: string, wrongDay = false) {
  const port = routedPort({
    daily: okEnvelope(['trade_date', 'ts_code', 'pct_chg'], [
      ['20261012', '600000.SH', 10], ['20261012', '600001.SH', -2], ['20261012', '600002.SH', null],
    ]),
    trade_cal: okEnvelope(['cal_date', 'pretrade_date'], [['20261012', previous]]),
    limit_list_d: ({ params }) => {
      const day = params.trade_date;
      const rows = day === '20261009'
        ? [['600000.SH', 1], ['600001.SH', 2], ['600002.SH', 1]]
        : params.limit_type === 'U' ? [['600000.SH', 2], ['600003.SH', 1]]
        : params.limit_type === 'Z' ? [['600004.SH', null]] : [];
      return okEnvelope(['trade_date', 'ts_code', 'limit_times'], rows.map(row => [wrongDay ? '20261008' : day, ...row]));
    },
  });
  const dataset = createLimitPools({ environment: () => ({ TUSHARE_TOKEN: 'test' }), now: () => Date.UTC(2026, 9, 12) });
  const result = await dataset.read({ port, params: { limit: 1 }, signal: new AbortController().signal });
  expect(port.calls.map(call => call.api)).toEqual([
    'daily', 'trade_cal', 'limit_list_d', 'limit_list_d', 'limit_list_d', 'limit_list_d',
  ]);
  return result;
}

it('从周一跨周末回看，按全池算晋级，缺失涨幅不计作平盘', async () => {
  const pools = await read('20261009');
  expect(pools).toMatchObject({
    date: '2026-10-12', limitUp: { count: 2 }, limitDown: { count: 0 }, broken: { count: 1 },
    sentiment: { maxStreak: 2, ladder: { 1: 1, 2: 1 }, breakRatePct: expect.closeTo(100 / 3) },
  });
  expect(yesterdayReview(pools)).toEqual({
    date: '2026-10-12', count: 3, promoted: 1, promotionPct: expect.closeTo(100 / 3),
    avgChangePct: 4, medianChangePct: 4, up: 1, flat: 0, down: 1,
  });
});

it('交易日历异常或池子日期错位时不提供混合快照', async () => {
  await expect(read('20261012')).rejects.toThrow();
  await expect(read('20261009', true)).rejects.toThrow();
});
