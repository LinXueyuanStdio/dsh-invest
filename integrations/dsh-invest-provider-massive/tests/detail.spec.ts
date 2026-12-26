import { describe, expect, it } from 'vitest';
import type { DetailQuery } from 'dsh-invest';
import { massiveDetailFacet, newsFeedOf, profileOf } from '../src/host/detail.ts';
import { detailPortsOf, envAuth, openGate } from './helpers.ts';

const BASE = 'https://example.test';

const query = (overrides: Partial<DetailQuery> = {}): DetailQuery => ({
  venue: 'massive',
  ticker: 'AAPL',
  locale: 'zh',
  ...overrides,
});

describe('newsFeedOf', () => {
  it('映射标题 / 摘要 / 来源 / 时间 / URL，并透传游标', () => {
    const feed = newsFeedOf({
      results: [{
        id: 'n1',
        title: 'Apple ships',
        description: 'A description',
        publisher: { name: 'Reuters' },
        published_utc: '2026-12-01T12:00:00Z',
        article_url: 'https://example.com/news',
      }, { id: 'n2', title: 'no time' }],
      next_url: 'https://api.massive.com/v2/reference/news?cursor=eyJabc',
    });
    expect(feed.items).toHaveLength(1);
    expect(feed.items[0]).toMatchObject({
      id: 'n1', title: 'Apple ships', summary: 'A description', source: 'Reuters', kind: 'news',
      url: 'https://example.com/news', publishedAt: Date.parse('2026-12-01T12:00:00Z'),
    });
    expect(feed.nextCursor).toBe('eyJabc');
  });
});

describe('profileOf', () => {
  it('把公司资料折成公司简介 / 基本信息 / 标识三段', () => {
    const profile = profileOf('AAPL', {
      ticker: 'AAPL', name: 'Apple Inc.', description: 'Apple designs devices.',
      primary_exchange: 'XNAS', type: 'CS', list_date: '1980-12-12',
      market_cap: 5_000_000_000_000, total_employees: 154_000,
      sic_description: 'ELECTRONIC COMPUTERS', homepage_url: 'https://apple.com',
      phone_number: '408 996 1010', cik: '0000320193',
      composite_figi: 'BBG000B9XRY4', share_class_figi: 'BBG001S5N8V8',
      address: { address1: '1 Apple Park', city: 'Cupertino', state: 'CA', postal_code: '95014' },
    });
    expect(profile.title).toBe('Apple Inc.');
    expect(profile.subtitle).toContain('AAPL');
    expect(profile.sections.map((one) => one.id)).toEqual(['about', 'facts', 'ids']);
    const facts = profile.sections[1]!;
    expect(facts.kind).toBe('facts');
    expect(profile.sections[2]!.kind).toBe('facts');
  });

  it('缺字段不补空值：只保留确实有值的代码一行', () => {
    const profile = profileOf('AAPL', { name: 'Apple Inc.' });
    expect(profile.sections).toHaveLength(1);
    const facts = profile.sections[0]!;
    expect(facts.kind).toBe('facts');
    if (facts.kind === 'facts') expect(facts.facts).toEqual([{ label: '代码', value: 'AAPL' }]);
  });
});

describe('massiveDetailFacet', () => {
  it('accepts 只认美股 venue 的美股代码', () => {
    const facet = massiveDetailFacet({ auth: envAuth('k'), gate: openGate(), base: BASE });
    expect(facet.accepts({ venue: 'massive', symbol: 'AAPL' })).toBe(true);
    expect(facet.accepts({ venue: 'massive', symbol: 'I:SPX' })).toBe(false);
    expect(facet.accepts({ venue: 'massive.index', symbol: 'I:SPX' })).toBe(false);
  });

  it('news 读 /v2/reference/news 并把 limit 夹到 100', async () => {
    const { calls, ports } = detailPortsOf(() => ({
      status: 200,
      body: { results: [{ id: 'n1', title: 'T', published_utc: '2026-12-01T00:00:00Z' }] },
    }));
    const facet = massiveDetailFacet({ auth: envAuth('k'), gate: openGate(), base: BASE });
    const result = await facet.news!(query({ limit: 500 }), ports);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.data.items[0]!.title).toBe('T');
    expect(calls[0]!.url).toContain('/v2/reference/news?');
    expect(calls[0]!.url).toContain('ticker=AAPL');
    expect(calls[0]!.url).toContain('limit=100');
    expect(calls[0]!.url).toContain('sort=published_utc');
  });

  it('news 透传 cursor', async () => {
    const { calls, ports } = detailPortsOf(() => ({ status: 200, body: { results: [] } }));
    const facet = massiveDetailFacet({ auth: envAuth('k'), gate: openGate(), base: BASE });
    await facet.news!(query({ cursor: 'abc' }), ports);
    expect(calls[0]!.url).toContain('cursor=abc');
  });

  it('profile 读 ticker overview；403 是 not-covered', async () => {
    const good = detailPortsOf(() => ({ status: 200, body: { results: { name: 'Apple Inc.' } } }));
    const facet = massiveDetailFacet({ auth: envAuth('k'), gate: openGate(), base: BASE });
    const result = await facet.profile!(query(), good.ports);
    expect(result.ok).toBe(true);
    expect(good.calls[0]!.url).toContain('/v3/reference/tickers/AAPL');
    const denied = detailPortsOf(() => ({ status: 403, body: {} }));
    const failed = await facet.profile!(query(), denied.ports);
    expect(failed.ok).toBe(false);
    if (!failed.ok) {
      expect(failed.code).toBe('not-covered');
      expect(failed.retryable).toBe(false);
    }
  });

  it('429 是 rate-limited，传输失败是 upstream-error', async () => {
    const rateFacet = massiveDetailFacet({ auth: envAuth('k'), gate: openGate(), base: BASE });
    const rate = await rateFacet.profile!(query(), detailPortsOf(() => ({ status: 429, body: {} })).ports);
    expect(rate.ok).toBe(false);
    if (!rate.ok) expect(rate.code).toBe('rate-limited');
    const brokenFacet = massiveDetailFacet({ auth: envAuth('k'), gate: openGate(), base: BASE });
    const broken = await brokenFacet.profile!(query(), detailPortsOf(async () => { throw new Error('boom'); }).ports);
    expect(broken.ok).toBe(false);
    if (!broken.ok) expect(broken.code).toBe('upstream-error');
  });
});
