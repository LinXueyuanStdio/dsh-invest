import { describe, expect, it } from 'vitest';
import { aggregateUrl, futuresAggregateUrl, massiveHistoryFacet } from '../src/host/history.ts';
import { MassiveError } from '../src/host/http.ts';
import { DAY, NOW, envAuth, openGate, portOf } from './helpers.ts';

const BASE = 'https://example.test';

/** 上游 `results`（desc 顺序由测试自己给）。 */
function aggs(rows: readonly { t: number; c: number }[]): unknown {
  return {
    results: rows.map((row) => ({ t: row.t, o: row.c - 1, h: row.c + 1, l: row.c - 2, c: row.c, v: 100, vw: row.c })),
  };
}

describe('aggregateUrl', () => {
  it('limit 按基础聚合换算：300 根 5 分钟线要 1500', () => {
    const url = aggregateUrl({ ticker: 'AAPL', timeframe: '5m', from: 1, to: 2, limit: 300, adjusted: true });
    expect(url).toContain('/range/5/minute/');
    expect(url).toContain('limit=1500');
    expect(url).toContain('sort=desc');
    expect(url).toContain('adjusted=true');
  });

  it('期货用 resolution 与纳秒窗口', () => {
    const url = futuresAggregateUrl({ ticker: 'GCZ6', timeframe: '1d', from: 1_000, to: 2_000, limit: 300 });
    expect(url).toContain('/futures/v1/aggs/GCZ6');
    expect(url).toContain('resolution=1session');
    expect(url).toContain('window_start.gte=1000000000');
    expect(url).toContain('window_start.lte=2000000000');
    expect(url).toContain('limit=300');
    expect(url).toContain('sort=window_start.desc');
  });
});

describe('massiveHistoryFacet', () => {
  it('美股：带 Bearer 头、取尾部、升序输出、日线折 UTC 零点', async () => {
    const fake = portOf(() => ({
      status: 200,
      body: aggs([
        { t: Date.UTC(2026, 11, 1, 2), c: 12 },
        { t: Date.UTC(2026, 10, 30, 2), c: 11 },
        { t: Date.UTC(2026, 10, 27, 2), c: 10 },
      ]),
    }));
    const facet = massiveHistoryFacet({ auth: envAuth('test-key'), gate: openGate(), base: BASE, now: () => NOW, kind: 'stock' });
    const page = await facet.fetch({
      series: { venue: 'massive', family: 'stock', symbol: 'aapl', timeframe: '1d' },
      from: NOW - 10 * DAY,
      to: NOW,
      limit: 2,
    }, fake.port);
    expect(page.bars.map((bar) => bar.eventTime)).toEqual([Date.UTC(2026, 10, 30), Date.UTC(2026, 11, 1)]);
    expect(page.bars.map((bar) => bar.close)).toEqual([11, 12]);
    expect(fake.calls[0]!.headers?.Authorization).toBe('Bearer test-key');
    expect(fake.calls[0]!.url).toContain('ticker/AAPL');
    expect(fake.calls[0]!.url).toContain('adjusted=false');
  });

  it('adjusted 选择：qfq → true', async () => {
    const fake = portOf(() => ({ status: 200, body: aggs([{ t: Date.UTC(2026, 10, 30), c: 1 }]) }));
    const facet = massiveHistoryFacet({ auth: envAuth('k'), gate: openGate(), base: BASE, now: () => NOW, kind: 'stock' });
    await facet.fetch({
      series: { venue: 'massive', family: 'stock', symbol: 'AAPL', timeframe: '1d', adjust: 'qfq' },
      to: NOW,
      limit: 1,
    }, fake.port);
    expect(fake.calls[0]!.url).toContain('adjusted=true');
  });

  it('没有 from 时按 limit × 周期回推', async () => {
    const fake = portOf(() => ({ status: 200, body: { results: [] } }));
    const facet = massiveHistoryFacet({ auth: envAuth('k'), gate: openGate(), base: BASE, now: () => NOW, kind: 'stock' });
    await facet.fetch({ series: { venue: 'massive', family: 'stock', symbol: 'AAPL', timeframe: '1h' }, to: NOW, limit: 2 }, fake.port);
    expect(fake.calls[0]!.url).toContain(`/${NOW - 2 * 3_600_000}/${NOW}`);
  });

  it('非法周期 / 非法代码直接拒', async () => {
    const facet = massiveHistoryFacet({ auth: envAuth('k'), gate: openGate(), base: BASE, now: () => NOW, kind: 'stock' });
    const port = portOf(() => ({ status: 200, body: {} })).port;
    await expect(facet.fetch({ series: { venue: 'massive', family: 'stock', symbol: 'AAPL', timeframe: '3s' } }, port))
      .rejects.toThrow(/不支持周期/);
    await expect(facet.fetch({ series: { venue: 'massive', family: 'stock', symbol: 'I:SPX', timeframe: '1d' } }, port))
      .rejects.toThrow(/不是 Massive/);
  });

  it('429 折 rate-limited，403 折 not-covered', async () => {
    const facet = massiveHistoryFacet({ auth: envAuth('k'), gate: openGate(), base: BASE, now: () => NOW, kind: 'stock' });
    const rate = portOf(() => ({ status: 429, body: {} }));
    const error = await facet.fetch({ series: { venue: 'massive', family: 'stock', symbol: 'AAPL', timeframe: '1d' } }, rate.port)
      .catch((thrown: unknown) => thrown);
    expect(error).toBeInstanceOf(MassiveError);
    expect(facet.classifyError!(error)).toBe('rate-limited');
    const forbidden = portOf(() => ({ status: 403, body: {} }));
    const deniedFacet = massiveHistoryFacet({ auth: envAuth('k'), gate: openGate(), base: BASE, now: () => NOW, kind: 'stock' });
    const denied = await deniedFacet.fetch({ series: { venue: 'massive', family: 'stock', symbol: 'AAPL', timeframe: '1d' } }, forbidden.port)
      .catch((thrown: unknown) => thrown);
    expect(deniedFacet.classifyError!(denied)).toBe('not-covered');
  });

  it('期货：session_end_date 折 UTC 零点', async () => {
    const fake = portOf(() => ({
      status: 200,
      body: {
        results: [{
          ticker: 'GCZ6',
          window_start: 1_798_070_400_000_000_000,
          session_end_date: '2026-12-24',
          open: 1, high: 2, low: 0.5, close: 1.5, volume: 10, dollar_volume: 15,
        }],
      },
    }));
    const facet = massiveHistoryFacet({ auth: envAuth('k'), gate: openGate(), base: BASE, now: () => NOW, kind: 'futures' });
    const page = await facet.fetch({
      series: { venue: 'massive.futures', family: 'stock', symbol: 'GCZ6', timeframe: '1d' },
      from: Date.UTC(2026, 11, 20),
      to: Date.UTC(2026, 11, 26),
      limit: 5,
    }, fake.port);
    expect(page.bars[0]!.eventTime).toBe(Date.UTC(2026, 11, 24));
    expect(page.bars[0]!.amount).toBe(15);
    expect(fake.calls[0]!.url).toContain('resolution=1session');
  });
});

it('期权历史保留 O: 前缀，拒绝不合法的到期日，出站异常不回显认证信息', async () => {
  const fake = portOf(() => { throw new Error('Authorization: Bearer test-secret'); });
  const history = massiveHistoryFacet({ auth: envAuth('test-secret'), kind: 'option', now: () => NOW });
  const series = { venue: 'massive.options', family: 'stock', symbol: 'o:spy280121c00750000', timeframe: '1d' } as const;
  await expect(history.fetch({ series }, fake.port)).rejects.toMatchObject({
    code: 'upstream', message: expect.not.stringContaining('test-secret'),
  });
  expect(fake.calls[0]!.url).toContain('/ticker/O%3ASPY280121C00750000/range/1/day/');
  await expect(history.fetch({ series: { ...series, symbol: 'O:SPY280230P00750000' } }, fake.port)).rejects.toThrow();
  expect(fake.calls).toHaveLength(1);
});
