import { expect, it } from 'vitest';
import { predictions } from '../src/host/predictions.ts';
import { BTC_MARKET, fakePort } from './helpers.ts';

it('只列活跃、非组合、有报价的 YES 合约，保留行权价与张数', async () => {
  const port = fakePort(() => ({ status: 200, body: { markets: [
    BTC_MARKET, { ...BTC_MARKET, ticker: 'KXMVE-1' },
    { ...BTC_MARKET, ticker: 'KX-2', status: 'closed' },
    { ticker: 'KX-3', title: 'No quote' },
  ] } }));
  const data = await predictions.read({ port, signal: new AbortController().signal, params: {} });
  expect(data).toEqual({ rows: [{
    topics: ['crypto'],
    id: BTC_MARKET.ticker, question: BTC_MARKET.title, volume: 60453.5,
    endsAt: Date.parse(BTC_MARKET.close_time),
    outcomes: [{ ticker: BTC_MARKET.ticker, label: BTC_MARKET.yes_sub_title, price: 0.905 }],
  }] });
});

function readPage(body: unknown, status = 200) {
  const port = fakePort(() => ({ status, body }));
  return predictions.read({ port, signal: new AbortController().signal, params: {} });
}

it('空页和全被业务条件过滤的市场都能正常返回空榜', async () => {
  await expect(readPage({ markets: [] })).resolves.toEqual({ rows: [] });
  await expect(readPage({ markets: [{ ...BTC_MARKET, status: 'closed' }] })).resolves.toEqual({ rows: [] });
});

it('缺列表、整页记录无效或限流时不返回空榜', async () => {
  await expect(readPage({})).rejects.toMatchObject({ code: 'upstream-error' });
  await expect(readPage({ markets: [{ title: 'missing ticker' }] })).rejects.toMatchObject({ code: 'upstream-error' });
  await expect(readPage(null, 429)).rejects.toMatchObject({ code: 'rate-limited' });
});

it('根据事件系列区分气温、体育和币价，未识别的系列不猜测', async () => {
  const markets = ['KXTEMPNYCHS', 'KXNBATOTAL', 'KXBTCMAXH', 'KXUNKNOWN'].map(series => ({
    ...BTC_MARKET, ticker: series + '-1-A', event_ticker: series + '-1',
  }));
  const port = fakePort(() => ({ status: 200, body: { markets } }));
  const data = await predictions.read({ port, signal: new AbortController().signal, params: {} });
  expect(data).toMatchObject({ rows: [
    { topics: ['weather'] }, { topics: ['sports'] }, { topics: ['crypto'] }, { id: 'KXUNKNOWN-1-A' },
  ] });
  expect((data as { rows: unknown[] }).rows[3]).not.toHaveProperty('topics');
});

it('按原样转发游标，短页保留有效续页，重复游标停止', async () => {
  const port = fakePort(() => ({ status: 200, body: { markets: [BTC_MARKET, BTC_MARKET], cursor: 'next' } }));
  const read = (cursor: unknown) => predictions.read({ port, signal: new AbortController().signal, params: { cursor } });
  await expect(read('a/+')).resolves.toMatchObject({ rows: [{ id: BTC_MARKET.ticker }], nextCursor: 'next' });
  expect(new URL(port.calls[0]!.url).searchParams.get('cursor')).toBe('a/+');
  await expect(read('next')).resolves.not.toHaveProperty('nextCursor');
  await expect(read(' ')).rejects.toMatchObject({ code: 'bad-args' });
  expect(port.calls).toHaveLength(2);
});
