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
  const normal = field === 'detail' || field === 'object' ? record : wire([record]);
  expect(await supply(normal)).toEqual(field === 'array' ? { item: [record] } : normal);
  const [raw, init] = fetchJson.mock.calls[0]!;
  const url = new URL(raw);
  expect(url.origin + url.pathname).toBe('https://fuyao.aicubes.cn' + path);
  expect(init).toMatchObject({ method: 'GET', redirect: 'manual', headers: { 'X-api-key': 'fake-key' } });
  expect(Object.fromEntries(url.searchParams)).toEqual(
    Object.fromEntries(Object.entries(params).map(([key, value]) => [key, String(value)])),
  );
  if (field === 'object') {
    const empty = slug === 'fund-indicators-line' ? { data: [], time_range: [] } : { data: [] };
    expect(await supply(empty)).toEqual(empty);
    await failure(provider, supply([]), 'upstream-error');
  } else if (field !== 'detail') {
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

it('竞价机会保留同一标的多条记录和分页信息，合法日期由上游提供', async () => {
  const dates = fixture('auction-opportunity-dates');
  const data = { dates: ['2026-10-12'], latest_date: '2026-10-12', source_updated_at: null };
  dates.fetchJson.mockResolvedValueOnce({ status: 200, body: { code: 0, data } });
  expect(await dates.read({})).toEqual(data);
  dates.fetchJson.mockResolvedValueOnce({ status: 200, body: { code: 0, data: { dates: ['2026-02-29'] } } });
  await failure(dates.provider, dates.read({}), 'upstream-error');

  const { read, fetchJson } = fixture('auction-opportunities');
  const page = {
    trade_date: data.latest_date, mode: 'history', pagination: { page: 1, size: 2, total: null, has_next: true },
    item: ['68710', '68711'].map(warn_type => ({ thscode: '603190.SH', warn_type, related_block: null })),
  };
  fetchJson.mockResolvedValueOnce({ status: 200, body: { code: 0, data: page } });
  expect(await read({ date: data.latest_date, size: 2, thscodes: Array(50).fill('603190.SH').join(',') })).toEqual(page);
  expect(fetchJson).toHaveBeenCalledTimes(1);
});

it('竞价筛选和基金指标参数不合法时不消耗额度', async () => {
  const cases: Record<string, Record<string, unknown>[]> = {
    'auction-opportunities': [
      { date: '2026-02-29' }, { warn_types: '68710,68728' }, { market: 'hk' }, { exclude_st: 1 },
      { thscodes: Array(51).fill('603190.SH').join(',') }, { thscodes: '000001.OF' },
      { sort_by: 'price' }, { sort_order: 'up' }, { page: 0 }, { size: 21 },
    ],
    'fund-indicators-line': [
      { indexes: undefined }, { time_range: undefined }, { time_range: '{}' }, { indexes: 'not-json' },
      { indexes: '[{"thscodes":["000001"],"index_info":[]}]' },
      { indexes: '[{"thscodes":["000001.OF"],"index_info":[{}]}]' },
      { time_range: '{"time_type":"DAY_1","offset":false}' },
      { time_range: '{"time_type":"DAY_1","start":2,"end":1}' },
    ],
    'fund-indicators-table': [
      { code_selectors: '{"include":[{"type":"fund_code","values":["000001.OF"]}]}' },
      { code_selectors: '{"include":[{"type":"category","values":[1]}]}' },
      { indexes: '[{"index_id":"rsi_pct","timestamp":false}]' }, { indexes: '[null]' },
      { page_info: '{"page_size":1.5}' }, { sort: '[{"type":"desc"}]' }, { sort: '{}' },
    ],
  };
  for (const [slug, invalid] of Object.entries(cases)) {
    const { read, fetchJson } = fixture(slug);
    const valid = slug === 'fund-indicators-line' ? examples.find(([id]) => id === slug)![2] : {};
    for (const params of invalid) {
      await expect(read({ ...valid, ...params })).rejects.toMatchObject({ code: 'bad-args' });
    }
    expect(fetchJson).not.toHaveBeenCalled();
  }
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
