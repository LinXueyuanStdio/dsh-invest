import { describe, expect, it } from 'vitest';
import type { DatasetReadContext } from 'dsh-invest';
import { createPremiumIndexDataset, validatePremium } from '../src/host/premium-index.ts';
import { premiumDataOf, premiumFactsOf, premiumTickerOf } from '../src/client/premium-data.ts';

describe('premium dataset seam', () => {
  it('交易场景只接收非空合约与正、有限的两种价格', () => {
    const quote = { ticker: 'BTCUSDT', markPrice: 50_000, last: 50_010 };
    expect(validatePremium(quote)).toBe(true);
    expect(validatePremium({ ticker: 'BTCUSDT' })).not.toBe(true);
    expect(validatePremium({ ...quote, markPrice: Infinity })).not.toBe(true);
    expect(validatePremium({ ...quote, last: -1 })).not.toBe(true);
  });

  it.each([
    [{}, {}],
    [{ markPrice: '0' }, { price: '1' }],
    [{ markPrice: '1' }, { symbol: 'ETHUSDT', price: '10' }],
  ])('标记价或最新价缺失、非法或错配时拒绝整帧 %#', async (mark, last) => {
    const port = { fetchJson: async (url: string) => ({
      status: 200, body: url.includes('premiumIndex') ? mark : last,
    }) };
    await expect(createPremiumIndexDataset().read({
      params: { ticker: 'BTCUSDT' }, port, signal: new AbortController().signal,
    })).rejects.toMatchObject({ code: 'upstream-error' });
  });

  it('币本位的标记价与最新成交价从各自的 DAPI 数组按合约代码匹配', async () => {
    const urls: string[] = [];
    const ctx = {
      params: { ticker: 'BTCUSD_PERP' },
      port: { async fetchJson(url: string) {
        urls.push(url);
        return { status: 200, body: [
          { symbol: 'BTCUSD_261225', markPrice: '51000', price: '51005' },
          { symbol: 'BTCUSD_PERP', ...(url.includes('premiumIndex') ? { markPrice: '50000', time: 123 } : { price: '50010', time: 456 }) },
        ] };
      } },
    } as unknown as DatasetReadContext;
    expect(premiumFactsOf(await createPremiumIndexDataset().read(ctx))).toMatchObject({
      markPrice: 50000, last: 50010, markTime: 123, lastTime: 456, at: expect.any(Number),
    });
    expect(urls.map(url => new URL(url).pathname)).toEqual(['/dapi/v1/premiumIndex', '/dapi/v1/ticker/price']);
  });


  it('maps the ticker to the upstream symbol', () => {
    expect(premiumTickerOf('linear-usdt:BTC/USDT')).toBe('BTCUSDT');
    expect(premiumTickerOf('BTCUSDT')).toBe('BTCUSDT');
    expect(premiumTickerOf('BTC/USDT')).toBe('BTCUSDT');
    expect(premiumTickerOf('')).toBe('');
  });

  it('keeps the numeric fields and drops broken ones', () => {
    expect(premiumFactsOf({
      markPrice: '43194.9', indexPrice: '43193.9', fundingRate: '0.00008857',
      nextFundingTime: 1796515200000, last: 43180.8,
    })).toEqual({
      markPrice: 43194.9, indexPrice: 43193.9, fundingRate: 0.00008857,
      nextFundingTime: 1796515200000, last: 43180.8,
    });
    expect(premiumFactsOf({ markPrice: 'bad', fundingRate: '0.0001' })).toEqual({ fundingRate: 0.0001 });
    expect(premiumFactsOf(null)).toBeUndefined();
  });

  it('只有声明 datasets 能力并提供场景订阅时才接入', () => {
    const data = { scene: { subscribe: () => () => {} } };
    expect(premiumDataOf({ features: ['datasets'], data })).toBe(data.scene);
    expect(premiumDataOf({ features: [], data })).toBeUndefined();
    expect(premiumDataOf({ features: ['datasets'], data: {} })).toBeUndefined();
    expect(premiumDataOf(undefined)).toBeUndefined();
  });
});
