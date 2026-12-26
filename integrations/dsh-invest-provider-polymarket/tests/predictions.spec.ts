import { expect, it } from 'vitest';
import { predictions } from '../src/host/predictions.ts';
import { gammaMarket, portOf } from './helpers.ts';

it('按日成交额读一页，只有首个结果带绝对概率变化', async () => {
  const port = portOf(() => ({
    status: 200,
    body: [gammaMarket({ closed: true, id: '1' }), gammaMarket({ tags: [null, { slug: 'elections' }, { slug: ' ' }] }), gammaMarket()],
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
