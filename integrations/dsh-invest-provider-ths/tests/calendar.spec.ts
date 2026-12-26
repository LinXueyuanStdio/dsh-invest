import { expect, it, vi } from 'vitest';
import { ThsClient } from '../src/host/api-client.ts';
import { apiDatasets } from '../src/host/api-datasets.ts';
import { bindings } from '../src/host/api-scenes.ts';

function setup(scene: string, respond: (params: URLSearchParams) => unknown) {
  const client = new ThsClient(() => undefined, () => 'key');
  const binding = bindings(client).find(b => b.scene === scene)!;
  const source = apiDatasets(client).find(d => d.id === binding.source)!;
  const fetchJson = vi.fn(async (url: string) => ({ status: 200, body: respond(new URL(url).searchParams) }));
  const controller = new AbortController();
  async function read(params: Record<string, unknown> = {}) {
    const data = await source.read({ params, signal: controller.signal, port: { fetchJson } });
    return binding.adapt!(data);
  }
  return { fetchJson, controller, read };
}

const success = (...item: unknown[]) => ({ code: 0, data: { item } });

it('合并沪深京三种状态，保留申购代码和只有上市日的记录，发现申购卡按申购日过滤', async () => {
  const respond = (query: URLSearchParams) => {
    const row = { name: '甲', ticker: '600001', subscription_code: '730001' };
    if (query.get('market') === 'bj') {
      return success({ name: '乙', ticker: '920001', subscription_date: null, listing_date: '2027-01-05' });
    }
    return query.get('status') === 'upcoming'
      ? success({ ...row, subscription_date: '2027-01-01', listing_date: null })
      : success({ ...row, subscription_date: null, listing_date: '2027-01-02', issue_price: 10 });
  };
  const ipo = setup('calendar:ipo', respond);
  const from = '2027-01-01';
  await expect(ipo.read({ from })).resolves.toMatchObject({ count: 2, partial: false, rows: [
    { ticker: '600001', subscriptionCode: '730001', applyDate: from, listingDate: '2027-01-02', issuePrice: 10 },
    { ticker: '920001', listingDate: '2027-01-05' },
  ] });
  expect(ipo.fetchJson.mock.calls.map(([url]) => new URL(url).searchParams.toString()).sort()).toEqual(
    ['bj', 'sh_sz'].flatMap(market => ['awaiting_listing', 'subscribable', 'upcoming'].map(status =>
      'market=' + market + '&status=' + status)));
  await expect(setup('home:ipo-calendar', respond).read({ from })).resolves.toMatchObject({
    rows: [{ ticker: '600001' }], count: 1,
  });
  await expect(ipo.read({ from: '2027-02-29' })).rejects.toMatchObject({ code: 'bad-args' });
  expect(ipo.fetchJson).toHaveBeenCalledTimes(6);
});

it('港股单个状态失败时保留公开招股截止日和招股价区间，全部失败时向场景报错', async () => {
  const hk = setup('calendar:hk-ipo', query => query.get('status') === 'subscribable'
    ? success({ issue_code: 'HK6157', name: '甲', subscription_end_date: '2027-01-05',
      issue_price: null, issue_price_text: '3.92-5.07', entry_fee: 1024, listing_date: null })
    : { code: 5003 });
  await expect(hk.read()).resolves.toMatchObject({ partial: true, rows: [
    { issueCode: 'HK6157', name: '甲', closeDate: '2027-01-05', price: '3.92-5.07', entryFee: 1024 },
  ] });
  await expect(setup('calendar:hk-ipo', () => ({ code: 5003 })).read())
    .rejects.toMatchObject({ code: 'upstream-error' });
});

it('按北京时间取募集起止日，保留份额代码，取消或限流后停止后续请求', async () => {
  const fund = setup('calendar:fund', query => success({
    thscode: query.get('subscribe') === 'active' ? '025480.OF' : '025481.OF',
    subscription_start_ms: Date.parse('2026-12-31T16:00:00Z'), subscription_end_ms: Date.parse('2027-01-05T16:00:00Z'),
  }));
  await expect(fund.read()).resolves.toMatchObject({ rows: [
    { code: '025480.OF', startDate: '2027-01-01', endDate: '2027-01-06' }, { code: '025481.OF' },
  ] });
  fund.controller.abort();
  await expect(fund.read()).rejects.toMatchObject({ name: 'AbortError' });
  expect(fund.fetchJson).toHaveBeenCalledTimes(2);
  const limited = setup('calendar:ipo', () => ({ code: 4001 }));
  await expect(limited.read()).rejects.toMatchObject({ code: 'rate-limited' });
  expect(limited.fetchJson).toHaveBeenCalledTimes(1);
});
