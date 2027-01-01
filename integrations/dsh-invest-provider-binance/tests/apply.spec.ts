/**
 * 入口：首页加密两榜的 dataset 与场景绑定。
 *
 * @module tests/apply
 */

import { describe, expect, it } from 'vitest';
import type { InvestHostCtx } from 'dsh-invest';
import { usdmSettlements } from '../src/host/usdm-market.ts';
import { apply } from '../src/index.ts';
import { BINANCE_TOP_TICKERS_DATASET } from '../src/host/top-tickers.ts';

/** 只记录注册的宿主替身。 */
function host() {
  const datasets: Array<{ id: string }> = [];
  const bindings: Array<{ scene: string; source: string; sceneVersion: number }> = [];
  const ctx = {
    effect: (fn: () => (() => void) | void) => { fn(); },
    invest: {
      provideVenues: () => () => {},
      provideDatasets: (batch: readonly { id: string }[]) => {
        datasets.push(...batch);
        return () => {};
      },
      provideSceneBinding: (binding: { scene: string; source: string; sceneVersion: number }) => {
        bindings.push(binding);
        return () => {};
      },
    },
    logger: () => ({ warn: () => {}, info: () => {} }),
  } as unknown as InvestHostCtx;
  return { ctx, datasets, bindings };
}

describe('binance apply', () => {
  it('注册 24h ticker dataset 与首页加密两榜', () => {
    const fake = host();
    apply(fake.ctx);
    expect(fake.datasets.map(one => one.id)).toEqual(expect.arrayContaining([
      BINANCE_TOP_TICKERS_DATASET, 'binance:usdm-settlements', 'binance:usdm-public', 'binance:usdm-testnet',
      'binance:instrument-context', 'binance:underlyings',
    ]));
    const rankings = fake.bindings.filter(one => one.scene.startsWith('home:ranking:'));
    // 成交额与涨幅两榜：涨幅榜的市值列 Binance 没有，消费端会按实际数据隐藏。
    expect(rankings.map((one) => one.scene)).toEqual([
      'home:ranking:dsh-invest-home.crypto-volume',
      'home:ranking:dsh-invest-home.crypto-gainers',
    ]);
    expect(rankings.every((one) => one.source === BINANCE_TOP_TICKERS_DATASET)).toBe(true);
  });
});

it('公开结算流用一份全市场数据，按标的保留最后一笔真实结算', async () => {
  const urls: string[] = [];
  const payload = await usdmSettlements.read({
    signal: new AbortController().signal, params: {},
    port: { fetchJson: async url => {
      urls.push(url);
      return { status: 200, body: [
        { symbol: 'AAA', fundingTime: 5, fundingRate: '0.003' },
        { symbol: 'BBB', fundingTime: 2, fundingRate: '-0.001' },
        { symbol: 'AAA', fundingTime: 1, fundingRate: '0.7' },
      ] };
    } },
  });
  expect(usdmSettlements.strategyPublic).toBe(true);
  expect(urls).toHaveLength(1);
  expect(new URL(urls[0]!).searchParams.has('symbol')).toBe(false);
  expect(payload).toEqual({ rates: { AAA: { time: 5, rate: 0.003 }, BBB: { time: 2, rate: -0.001 } } });
});
