import { expect, it } from 'vitest';
import { predictions } from '../src/host/predictions.ts';
import { ADDRESS, MARKET, TICKER, fakePort } from './helpers.ts';

it('结果按代币 id 跳转，保留原始 USDT 价格并跳过缺价的结果', async () => {
  const port = fakePort(() => ({ status: 200, body: { data: [
    { ...MARKET, categories: ['Crypto', 'TGE', null, ''], outcomes: [
      { ...MARKET.outcomes[0], price: undefined },
      { ...MARKET.outcomes[1], price: 1.25 },
      { ...MARKET.outcomes[2], price: 0 },
    ] },
  ] } }));
  const data = await predictions.read({ port, signal: new AbortController().signal, params: {} });
  expect(data).toEqual({ rows: [expect.objectContaining({
    topics: ['Crypto', 'TGE'],
    volume: MARKET.volume,
    outcomes: [
      { ticker: TICKER, label: 'Argentina', price: 1.25 },
      { ticker: `${ADDRESS}.4`, label: 'Australia', price: 0 },
    ],
  })] });
});

function readPage(body: unknown, status = 200) {
  const port = fakePort(() => ({ status, body }));
  return predictions.read({ port, signal: new AbortController().signal, params: {} });
}

it('空页和全被业务条件过滤的市场都能正常返回空榜', async () => {
  await expect(readPage({ data: [] })).resolves.toEqual({ rows: [] });
  await expect(readPage({ data: [{ ...MARKET, status: 'closed' }] })).resolves.toEqual({ rows: [] });
});

it('缺列表、整页记录无效或限流时不返回空榜', async () => {
  await expect(readPage({})).rejects.toMatchObject({ code: 'upstream-error' });
  await expect(readPage({ data: [{ ...MARKET, outcomes: [{}] }] })).rejects.toMatchObject({ code: 'upstream-error' });
  await expect(readPage(null, 429)).rejects.toMatchObject({ code: 'rate-limited' });
});

it('按原始记录数推进偏移，过滤和去重不影响下一页', async () => {
  const port = fakePort(() => ({ status: 200, body: {
    data: [MARKET, null, MARKET], pagination: { hasMore: true },
  } }));
  const read = (cursor: string) => predictions.read({ port, signal: new AbortController().signal, params: { cursor } });
  await expect(read('100')).resolves.toMatchObject({ rows: [{ id: ADDRESS }], nextCursor: '103' });
  expect(new URL(port.calls[0]!.url).searchParams.get('offset')).toBe('100');
  await expect(read('-1')).rejects.toMatchObject({ code: 'bad-args' });
  expect(port.calls).toHaveLength(1);
});
