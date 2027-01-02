import { expect, it, vi } from 'vitest';
import { worldSnapshots } from '../src/host/datasets.ts';

it('汇率使用现价和昨收，单一币种缺失保留其余价格', async () => {
  const fetchJson = vi.fn(async () => ({ status: 200, body:
    'var hq_str_fx_susdcnh="09:00:01,7.123,7.124,7.1,0,7.12,7.13,7.10,7.1234,CNH,,,,,,,,2026-12-31";' }));
  const dataset = worldSnapshots().find(d => d.id === 'sina:world-fx')!;
  const data = await dataset.read({ params: {}, port: { fetchJson }, signal: new AbortController().signal });
  expect(data).toMatchObject({ quotes: [{ id: 'cnh', price: 7.1234, previousClose: 7.1 }],
    unavailable: expect.arrayContaining(['cny']) });
  expect(fetchJson).toHaveBeenCalledOnce();
});

it('指数只接受本组标的，空响应和无效数值触发换源', async () => {
  const dataset = worldSnapshots().find(d => d.id === 'sina:world-extra')!;
  const read = (body: string) => dataset.read({ params: {}, signal: new AbortController().signal,
    port: { async fetchJson() { return { status: 200, body }; } } });
  await expect(read('var hq_str_b_KOSPI="KOSPI,3220,10,0.31";')).resolves.toMatchObject({ quotes: [{ id: 'kospi', price: 3220 }] });
  await expect(read('')).rejects.toThrow();
  await expect(read('var hq_str_b_KOSPI="KOSPI,NaN,10,0.31";')).rejects.toThrow();
});
