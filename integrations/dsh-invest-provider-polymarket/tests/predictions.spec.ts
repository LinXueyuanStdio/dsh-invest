import { expect, it } from 'vitest';
import { predictions } from '../src/host/predictions.ts';
import { gammaMarket, portOf } from './helpers.ts';

it('按日成交额读一页，只有首个结果带绝对概率变化', async () => {
  const port = portOf(() => ({
    status: 200,
    body: { markets: [gammaMarket({ closed: true, id: '1' }), gammaMarket({ tags: [null, { slug: 'elections' }, { slug: ' ' }] }), gammaMarket()] },
  }));
  const data = await predictions.read({ port, signal: new AbortController().signal, params: {} });
  expect(port.calls).toHaveLength(1);
  expect(new URL(port.calls[0]!).searchParams.get('order')).toBe('volume24hr');
  expect(new URL(port.calls[0]!).searchParams.get('include_tag')).toBe('true');
  expect(data).toEqual({ rows: [expect.objectContaining({
    topics: ['elections'],
    volume: 12475.37,
    outcomes: [
      { ticker: '559652', label: 'Yes', price: 0.1025, delta: 0.0025 },
      { ticker: '559652.1', label: 'No', price: 0.8975 },
    ],
  })] });
});

function readPage(body: unknown, status = 200) {
  const port = portOf(() => ({ status, body: Array.isArray(body) ? { markets: body } : body }));
  return predictions.read({ port, signal: new AbortController().signal, params: {} });
}

it('空页和全被业务条件过滤的市场都能正常返回空榜', async () => {
  await expect(readPage([])).resolves.toEqual({ rows: [] });
  await expect(readPage([gammaMarket({ closed: true })])).resolves.toEqual({ rows: [] });
});

it('缺列表、整页记录无效或限流时不返回空榜', async () => {
  await expect(readPage({})).rejects.toMatchObject({ code: 'upstream-error' });
  await expect(readPage([{ question: 'missing id' }])).rejects.toMatchObject({ code: 'upstream-error' });
  await expect(readPage(null, 429)).rejects.toMatchObject({ code: 'rate-limited' });
});

it('成交额榜按 keyset 续读，单页过滤后仍保留下一页游标', async () => {
  const port = portOf(() => ({ status: 200, body: { markets: [gammaMarket({ closed: true })], next_cursor: 'following' } }));
  const ctx = { port, signal: new AbortController().signal };
  const page = await predictions.read({ ...ctx, params: { cursor: 'previous/+' } });
  expect(page).toEqual({ rows: [], nextCursor: 'following' });
  const url = new URL(port.calls[0]!);
  expect(url.pathname).toBe('/markets/keyset');
  expect(url.searchParams.get('after_cursor')).toBe('previous/+');
  expect(url.searchParams.has('offset')).toBe(false);
  await expect(predictions.read({ ...ctx, params: { cursor: 0 } })).rejects.toMatchObject({ code: 'bad-args' });
  expect(port.calls).toHaveLength(1);
});
