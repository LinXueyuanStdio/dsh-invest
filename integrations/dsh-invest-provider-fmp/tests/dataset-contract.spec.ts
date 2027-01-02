import { describe, expect, it, vi } from 'vitest';
import type { EgressPort } from 'dsh-invest';
import { createFmpAuth } from '../src/host/auth.ts';
import { fmpDatasets } from '../src/host/datasets.ts';
import { createMoversDataset } from '../src/host/movers.ts';

const fixtures = [
  ['fmp:index-constituents', { index: '^GSPC' }, { index: 'BAD' }, 1],
  ['fmp:etf-holdings', { ticker: 'SPY' }, { ticker: '!!!' }, 1],
  ['fmp:movers', {}, { limit: 0 }, 2],
] as const;

describe.each(fixtures)('%s', (id, params, invalid, requests) => {
  function setup(body: unknown, status = 200, configured = true) {
    const resolve = vi.fn(() => configured ? { value: 'fixture-key' } : undefined);
    const auth = createFmpAuth({
      options: () => ({ credentialRef: 'FMP_API_KEY' }),
      credentials: () => ({ resolve }),
      environment: () => ({}),
    });
    const p = [...fmpDatasets({ auth }), createMoversDataset({ auth })].find(d => d.id === id)!;
    const fetchJson = vi.fn<EgressPort['fetchJson']>(async () => ({ status, body }));
    const controller = new AbortController();
    const ctx = { params, workspace: '/fixture', signal: controller.signal, port: { fetchJson } };
    return { p, ctx, fetchJson, controller, resolve };
  }
  it('合法空数组与子请求次数，按工作区读一次密钥且只走请求头', async () => {
    const { p, ctx, fetchJson, resolve } = setup([]);
    await expect(p.read(ctx)).resolves.toMatchObject(requests === 2 ? { gainers: [], losers: [] } : { rows: [] });
    expect(resolve).toHaveBeenCalledExactlyOnceWith('FMP_API_KEY', '/fixture');
    expect(fetchJson).toHaveBeenCalledTimes(requests);
    for (const [url, init] of fetchJson.mock.calls) {
      expect(url).not.toContain('fixture-key');
      expect(init?.headers).toMatchObject({ apikey: 'fixture-key' });
    }
  });
  it('缺凭据不计上游故障，错误参数和已取消读取均不出站', async () => {
    const { p, ctx, controller, fetchJson } = setup([], 200, false);
    expect(await p.read(ctx).catch(error => p.classifyError?.(error))).toBe('unconfigured');
    await expect(p.read({ ...ctx, params: invalid })).rejects.toMatchObject({
      code: requests === 2 ? 'bad-args' : 'not-covered',
    });
    controller.abort();
    await expect(p.read(ctx)).rejects.toMatchObject({ name: 'AbortError' });
    expect(fetchJson).not.toHaveBeenCalled();
  });
  it('传输失败不能回显密钥', async () => {
    const { p, ctx, fetchJson } = setup([]);
    fetchJson.mockRejectedValue(new Error('invalid fixture-key'));
    await expect(p.read(ctx)).rejects.toMatchObject({ message: expect.not.stringContaining('fixture-key') });
  });
  it.each([
    { body: {}, status: 200, code: 'upstream-error' },
    { body: [{}], status: 200, code: 'upstream-error' },
    { body: null, status: 401, code: 'unconfigured' },
    { body: null, status: 429, code: 'rate-limited' },
  ])('$status / $code', async ({ body, status, code }) => {
    const { p, ctx, fetchJson } = setup(body, status);
    expect(await p.read(ctx).catch(error => p.classifyError?.(error))).toBe(code);
    expect(fetchJson).toHaveBeenCalledTimes(requests);
  });
});
