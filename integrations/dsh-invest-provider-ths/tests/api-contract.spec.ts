import { expect, it, vi } from 'vitest';
import type { DatasetProvider, EgressPort } from 'dsh-invest';
import { KEY_REF, ThsClient } from '../src/host/api-client.ts';
import { apiDatasets } from '../src/host/api-datasets.ts';
import { examples } from './api-examples.ts';

const idOf = (slug: string) => 'ths:api-' + slug;
const calendars = ['ipo-calendar', 'hk-ipo-calendar', 'fund-calendar'];

it('官方 REST 和聚合日历均有独立夹具，注册 ID 不遗漏、不重复', () => {
  const ids = apiDatasets(new ThsClient(() => undefined)).map(provider => provider.id);
  const expected = [...examples.map(([slug]) => idOf(slug)), ...calendars.map(idOf)];
  expect(new Set(expected).size).toBe(expected.length);
  expect(ids.sort()).toEqual(expected.sort());
});

function fixture(slug: string) {
  let now = 0;
  const client = new ThsClient(() => ({
    resolve: async (ref, workspace) => ref === KEY_REF && workspace === 'demo' ? { value: 'fake-key' } : undefined,
    set: async () => {},
  }), () => undefined, () => now, 6);
  const provider = apiDatasets(client).find(d => d.id === idOf(slug))!;
  const fetchJson = vi.fn<EgressPort['fetchJson']>();
  const read = (params: Record<string, unknown>, workspace = 'demo') => provider.read({
    params, workspace, signal: new AbortController().signal, port: { fetchJson },
  });
  return { provider, read, fetchJson, advance(ms = 1_000) { now += ms; } };
}

async function failure(provider: DatasetProvider, read: Promise<unknown>, code: string) {
  const error = await read.catch((e: unknown) => e);
  expect(error).toMatchObject({ code });
  expect(provider.classifyError?.(error)).toBe(code);
}

it.each(examples)('ths:api-%s 的请求参数、响应容器、缺配、业务错误和额度', async (slug, path, params, field, record) => {
  const { provider, read, fetchJson, advance } = fixture(slug);
  await expect(read({ ...params, unknown_field: 1 })).rejects.toMatchObject({ code: 'bad-args' });
  for (const key of Object.keys(params)) {
    await expect(read({ ...params, [key]: null })).rejects.toMatchObject({ code: 'bad-args' });
  }
  await failure(provider, read(params, 'no-key'), 'unconfigured');
  expect(fetchJson).not.toHaveBeenCalled();

  const wire = (rows: unknown[]) => field === 'array' ? rows : { [field]: rows };
  const supply = (data: unknown) => {
    advance();
    fetchJson.mockResolvedValueOnce({ status: 200, body: { code: 0, data } });
    return read(params);
  };
  const normal = field === 'detail' ? record : wire([record]);
  expect(await supply(normal)).toEqual(field === 'array' ? { item: [record] } : normal);
  const [raw, init] = fetchJson.mock.calls[0]!;
  const url = new URL(raw);
  expect(url.origin + url.pathname).toBe('https://fuyao.aicubes.cn' + path);
  expect(init).toMatchObject({ method: 'GET', redirect: 'manual', headers: { 'X-api-key': 'fake-key' } });
  expect(Object.fromEntries(url.searchParams)).toEqual(
    Object.fromEntries(Object.entries(params).map(([key, value]) => [key, String(value)])),
  );
  if (field !== 'detail') {
    expect(await supply(wire([]))).toEqual(field === 'array' ? { item: [] } : wire([]));
    await failure(provider, supply(wire([null])), 'upstream-error');
    await failure(provider, supply(wire([{}])), 'upstream-error');
    if (field === 'array') await failure(provider, supply({ item: [] }), 'upstream-error');
  } else if (slug === 'futures-contract' || slug === 'options-contract') {
    expect(await supply({ thscode: null })).toEqual({ thscode: null });
  }
  await failure(provider, supply({}), 'upstream-error');
  for (const [code, expected] of [[2003, 'unconfigured'], [2004, 'not-covered'], [5003, 'upstream-error']] as const) {
    advance();
    fetchJson.mockResolvedValueOnce({ status: 200, body: { code, data: normal } });
    await failure(provider, read(params), expected);
  }
  advance();
  fetchJson.mockResolvedValueOnce({ status: 429, body: { code: 4001 } });
  await failure(provider, read(params), 'rate-limited');
  const calls = fetchJson.mock.calls.length;
  await failure(provider, read(params), 'rate-limited');
  expect(fetchJson).toHaveBeenCalledTimes(calls);
  await supply(normal);
  expect(fetchJson).toHaveBeenCalledTimes(calls + 1);
});

it.each([
  ['ipo-calendar', 'ticker', { ticker: '001234', subscription_date: '2026-01-12' }, 6],
  ['hk-ipo-calendar', 'issue_code', { issue_code: 'HK001', listing_date: '2026-01-12' }, 2],
  ['fund-calendar', 'thscode', { thscode: '000001.OF', subscription_start_ms: 1767888000000 }, 2],
] as const)('ths:api-%s 的多状态聚合、同 Key 配额和缺配', async (slug, field, row, count) => {
  const { provider, read, fetchJson, advance } = fixture(slug);
  const params = slug === 'ipo-calendar' ? { from: '2026-01-01' } : {};
  await failure(provider, read(params, 'no-key'), 'unconfigured');
  await expect(read({ ...params, bad: 1 })).rejects.toMatchObject({ code: 'bad-args' });
  expect(fetchJson).not.toHaveBeenCalled();
  const reply = (item: unknown[]) => ({ status: 200, body: { code: 0, data: { item } } });
  fetchJson.mockResolvedValue(reply([row]));
  const response = await read(params) as { rows: unknown[]; partial: boolean };
  expect(response.rows).toHaveLength(1);
  expect(response.partial).toBe(false);
  expect(fetchJson).toHaveBeenCalledTimes(count);
  expect(new Set(fetchJson.mock.calls.map(([url]) => url)).size).toBe(count);

  advance();
  fetchJson.mockResolvedValue(reply([]));
  await expect(read(params)).resolves.toMatchObject({ rows: [], partial: false });
  advance();
  fetchJson.mockResolvedValue(reply([{ [field]: null }]));
  await failure(provider, read(params), 'upstream-error');
  advance();
  fetchJson.mockResolvedValueOnce(reply([row, {}])).mockResolvedValue(reply([]));
  await expect(read(params)).resolves.toMatchObject({ rows: [], partial: true });
  advance();
  fetchJson.mockClear().mockResolvedValue({ status: 429, body: { code: 4001 } });
  await failure(provider, read(params), 'rate-limited');
  await failure(provider, read(params), 'rate-limited');
  expect(fetchJson).toHaveBeenCalledTimes(1);
});

it.each([
  ['topics', { limit: 1 }, 'next_cursor', 'cursor', 'abc+/='],
  ['timeline', { thscode: '600519.SH', offset: 'first' }, 'offset', 'offset', '1793592163.347126'],
  ['notices', { thscode: '600519.SH' }, 'next_ctime', 'ctime', '1.788797014689449E9'],
  ['fund-news', { thscode: '510300.SH' }, 'offset', 'offset', 'next+page=/'],
] as const)('ths:api-%s 不改写分页游标，也不自动追页', async (slug, params, output, input, cursor) => {
  const { read, fetchJson } = fixture(slug);
  const field = slug === 'fund-news' ? 'item' : 'items';
  const data = { [field]: [{ title: 'news' }], [output]: cursor, has_more: true };
  fetchJson.mockResolvedValue({ status: 200, body: { code: 0, data } });
  expect(await read(params)).toEqual(data);
  expect(fetchJson).toHaveBeenCalledTimes(1);
  await read({ ...params, [input]: cursor });
  expect(new URL(fetchJson.mock.calls[1]![0]).searchParams.get(input)).toBe(cursor);
});
