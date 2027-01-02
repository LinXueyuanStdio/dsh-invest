import { describe, expect, it, vi } from 'vitest';
import { lixingerDatasetProviders } from '../src/host/datasets.ts';
import { bodyOf, fakePort, providerOf, read } from './helpers.ts';

const company = { stockCode: '600519', fsTableType: 'non_financial', name: '贵州茅台' };
const ok = (data: unknown) => ({ status: 200, body: { code: 1, data } });
const chained = ['lixinger:company-financials', 'lixinger:company-fundamental'];

describe.each(lixingerDatasetProviders())('$id', ({ id }) => {
  const params = id.startsWith('lixinger:index-') || id === 'lixinger:tracking-fund'
    ? { index: '000300' }
    : { ticker: id.startsWith('lixinger:fund-') ? '510300' : '600519' };
  const count = chained.includes(id) ? 2 : 1;
  it('工作区凭据只解一次，区分合法空表和未覆盖的资料', async () => {
    const resolve = vi.fn(() => ({ value: 'fixture-token' }));
    const p = providerOf(id, { credentials: () => ({ resolve }), environment: () => ({}) });
    const { port, calls } = fakePort((_, n) => ok(count === 2 && !n ? [company] : []));
    const result = read(p, params, port);
    if (id.endsWith('-profile')) await expect(result).rejects.toMatchObject({ code: 'not-covered' });
    else await expect(result).resolves.toMatchObject(params);
    expect(resolve).toHaveBeenCalledExactlyOnceWith('LIXINGER_TOKEN', '/tmp/workspace');
    expect(calls).toHaveLength(count);
    for (const call of calls) {
      expect(call.url).not.toContain('fixture-token');
      expect(bodyOf(call).token).toBe('fixture-token');
    }
  });
  it('缺凭据、缺参数、已取消都不出站', async () => {
    const { port, calls } = fakePort(() => ok([]));
    const absent = providerOf(id, { environment: () => ({}) });
    await expect(read(absent, params, port)).rejects.toMatchObject({ code: 'unconfigured' });
    const provider = providerOf(id);
    await expect(read(provider, {}, port)).rejects.toMatchObject({ code: 'bad-args' });
    await expect(provider.read({ params, port, signal: AbortSignal.abort() })).rejects.toMatchObject({ name: 'AbortError' });
    expect(calls).toHaveLength(0);
  });
  it.each([
    { reply: ok({}), code: 'upstream-error' },
    { reply: ok([null]), code: 'upstream-error' },
    { reply: { status: 401, body: null }, code: 'unconfigured' },
    { reply: { status: 429, body: null }, code: 'rate-limited' },
  ])('结果接口 $code', async ({ reply, code }) => {
    const p = providerOf(id);
    const { port, calls } = fakePort((_, n) => count === 2 && !n ? ok([company]) : reply);
    expect(await read(p, params, port).catch(e => p.classifyError?.(e))).toBe(code);
    expect(calls).toHaveLength(count);
  });
});
describe.each(chained)('%s 按财报口径串联', id => {
  const params = { ticker: '600519' };
  it('资料请求取消或 429 后不发第二次请求', async () => {
    const controller = new AbortController();
    const p = providerOf(id);
    const first = fakePort(() => {
      controller.abort();
      return ok([company]);
    });
    await expect(p.read({ params, port: first.port, signal: controller.signal })).rejects.toMatchObject({ name: 'AbortError' });
    expect(first.calls).toHaveLength(1);
    const second = fakePort(() => ({ status: 429, body: null }));
    await expect(read(p, params, second.port)).rejects.toMatchObject({ code: 'rate-limited' });
    expect(second.calls).toHaveLength(1);
  });
});

it.each([200, 400])('HTTP %i 上游回显的 Token 不出现在错误中', async status => {
  const { port } = fakePort(() => ({ status, body: { code: 2, message: 'invalid test-token' } }));
  await expect(read(providerOf('lixinger:index-fundamental'), { index: '000300' }, port))
    .rejects.toMatchObject({ code: 'upstream-error', message: expect.not.stringContaining('test-token') });
});
