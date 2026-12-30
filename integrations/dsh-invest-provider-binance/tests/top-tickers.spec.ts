/**
 * 首页加密榜的数据集：一次 `ticker/24hr` 全量，过滤 USDT 对、按参数排序。
 *
 * @module tests/top-tickers
 */

import { describe, expect, it } from 'vitest';
import type { DatasetReadContext, EgressPort } from 'dsh-invest';
import { createDatasetGate } from '../src/host/dataset-http.ts';
import { longShort, supportsRatio } from '../src/host/long-short.ts';
import { createTopTickersDataset, supportsRanking } from '../src/host/top-tickers.ts';

/** 24h ticker 的一行。 */
function ticker(symbol: string, lastPrice: string, changePct: string, quoteVolume: string): Record<string, string> {
  return { symbol, lastPrice, priceChangePercent: changePct, quoteVolume };
}

function portOf(body: unknown): { port: EgressPort; calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    port: {
      async fetchJson(url: string) {
        calls.push(url);
        return { status: 200, body };
      },
    },
  };
}

function read(params: Record<string, unknown>, port: EgressPort): Promise<unknown> {
  const ctx: DatasetReadContext = { params, port, signal: new AbortController().signal };
  return createTopTickersDataset().read(ctx);
}

const FIXTURE = [
  ticker('BTCUSDT', '96000', '2.5', '3e9'),
  ticker('BTCUSDC', '95000', '9.9', '5e8'),
  ticker('AAAUSDT', '1.5', '12.0', '1e8'),
  ticker('BBBUSDT', '2.5', '-4.0', '4e8'),
];

describe('binance:top-tickers', () => {
  it('即使只展示一行也要下载全市场，读取与出站都留足 12 秒且只发包一次', async () => {
    const calls: Array<number | undefined> = [];
    const dataset = createDatasetGate()(createTopTickersDataset());
    const result = await dataset.read({
      params: { limit: 1 },
      signal: new AbortController().signal,
      port: { async fetchJson(_url, init) {
        calls.push(init?.timeoutMs);
        return { status: 200, body: FIXTURE };
      } },
    });
    expect(result).toMatchObject({ rows: [{ symbol: 'AAA' }] });
    expect(dataset.readTimeoutMs).toBe(12_000);
    expect(calls).toEqual([12_000]);
  });

  it('区分空表、无目标交易对与全坏行，行数越界不出站', async () => {
    const fake = portOf([]);
    await expect(read({ limit: 0 }, fake.port)).rejects.toMatchObject({ code: 'bad-args' });
    expect(fake.calls).toHaveLength(0);
    await expect(read({}, fake.port)).resolves.toEqual({ rows: [] });
    await expect(read({}, portOf([FIXTURE[1]]).port)).resolves.toEqual({ rows: [] });
    await expect(read({}, portOf([{ symbol: 'BTCUSDT' }]).port)).rejects.toMatchObject({ code: 'upstream-error' });
  });

  it('过滤 USDT 对、按涨幅排序、同一币种只留一行', async () => {
    const fake = portOf(FIXTURE);
    const payload = await read({ limit: 50, sort: 'gainers' }, fake.port) as {
      rows: Array<Record<string, unknown>>;
    };
    expect(payload.rows.map((one) => one['symbol'])).toEqual(['AAA', 'BTC', 'BBB']);
    expect(payload.rows[0]).toMatchObject({ id: 'AAA', rank: 1, price: 1.5, changePct24h: 12 });
    expect(fake.calls[0]).toContain('/api/v3/ticker/24hr');
  });

  it('sort=volume 按成交额排', async () => {
    const fake = portOf(FIXTURE);
    const payload = await read({ limit: 2, sort: 'volume' }, fake.port) as {
      rows: Array<Record<string, unknown>>;
    };
    expect(payload.rows.map((one) => one['symbol'])).toEqual(['BTC', 'BBB']);
  });

  it('坏行丢掉，空表是合法载荷', async () => {
    const fake = portOf([{ symbol: 'X' }, ticker('CCCUSDT', '0', '0', '0')]);
    const payload = await read({}, fake.port) as { rows: Array<Record<string, unknown>> };
    expect(payload.rows.map((one) => one['symbol'])).toEqual(['CCC']);
  });
});

it('币安提供跌幅榜，不能接管默认市值榜', async () => {
  expect(supportsRanking({})).toBe(false);
  expect(supportsRanking({ sort: 'market_cap' })).toBe(false);
  expect(supportsRanking({ sort: 'losers' })).toBe(true);
  expect(await read({ sort: 'losers', limit: 1 }, portOf(FIXTURE).port)).toMatchObject({ rows: [{ symbol: 'BBB', rank: 1 }] });
});

it('合约账户多空比只覆盖本交易所，时间升序，百分数只换算一次', async () => {
  const params = { exchange: 'Binance', symbol: 'BTCUSDT', kind: 'global-account', interval: '1d', limit: 30 };
  expect(supportsRatio(params)).toBe(true);
  expect(supportsRatio({ ...params, exchange: 'OKX' })).toBe(false);
  const row = { symbol: params.symbol, longAccount: '0.6', shortAccount: '0.4', longShortRatio: '1.5' };
  const fake = portOf([{ ...row, timestamp: 2 }, { ...row, timestamp: 1 }, { ...row, timestamp: 3, symbol: 'ETHUSDT' }]);
  expect(await longShort.read({ params, port: fake.port, signal: new AbortController().signal })).toMatchObject({
    points: [{ time: 1 }, { time: 2, longPercent: 60, shortPercent: 40, ratio: 1.5 }],
  });
  expect(fake.calls[0]).toContain('globalLongShortAccountRatio?symbol=BTCUSDT&period=1d&limit=30');
});
