import { describe, expect, it } from 'vitest';
import {
  createCcxtBarSource,
  decodeLakeSymbol,
  encodeLakeSymbol,
  weightPerMinuteOf,
} from '../src/host/lake.ts';
import type { CcxtExchangeLike } from '../src/host/venue.ts';

/** 固定时钟:让「形成中的那根」可复现。 */
const NOW = 1_700_000_000_000;
const HOUR = 3_600_000;

/** 出站面替身;湖驱动自己会把它包成 ccxt 的 fetch,测试里不真的发请求。 */
const http = async () => ({ status: 200, body: {} });

function fakeExchange(overrides: Partial<CcxtExchangeLike> = {}): CcxtExchangeLike {
  return {
    precisionMode: 2,
    markets: {
      'BTC/USDT': {
        symbol: 'BTC/USDT', base: 'BTC', quote: 'USDT', spot: true, active: true,
        precision: { price: 2 },
        limits: { amount: { min: 0.0001 }, cost: { min: 10 } },
      },
      'ETH/USDT:USDT': {
        symbol: 'ETH/USDT:USDT', base: 'ETH', quote: 'USDT', spot: false,
        contract: true, swap: true, active: true,
        precision: { price: 0.5 },
      },
      'OLD/USDT': { symbol: 'OLD/USDT', base: 'OLD', quote: 'USDT', spot: true, active: false },
    },
    async loadMarkets() { return this.markets; },
    async fetchOHLCV() {
      return [
        [NOW - 3 * HOUR, 1, 2, 0.5, 1.5, 100],
        [NOW - 2 * HOUR, 2, 3, 1.5, 2.5, 200],
        // 形成中的那根:eventTime + 1h > NOW,必须被丢掉。
        [NOW - 1 * HOUR + 1, 3, 4, 2.5, 3.5, 300],
      ];
    },
    ...overrides,
  };
}

function driver(exchange = fakeExchange()) {
  return createCcxtBarSource({
    id: 'gate',
    http,
    rateLimitMs: 200,
    now: () => NOW,
    load: async () => exchange,
  });
}

describe('符号编码', () => {
  it('把 ccxt 的 / 与 : 编成单个路径段,并能解回来', () => {
    expect(encodeLakeSymbol('BTC/USDC:USDC')).toBe('BTC%2FUSDC%3AUSDC');
    expect(decodeLakeSymbol('BTC%2FUSDC%3AUSDC')).toBe('BTC/USDC:USDC');
    expect(decodeLakeSymbol('bad%')).toBe('bad%');
  });
});

describe('节流权重', () => {
  it('rateLimit 200ms → 300 次/分钟;未知时保守 60', () => {
    expect(weightPerMinuteOf(200)).toBe(300);
    expect(weightPerMinuteOf(0)).toBe(60);
    expect(weightPerMinuteOf(undefined)).toBe(60);
    expect(weightPerMinuteOf(90_000)).toBe(1);
  });
});

describe('listInstruments', () => {
  it('一个驱动枚举 spot 与 perp、跳过下架,并带 tick/下限', async () => {
    const files = await driver().listInstruments();
    expect(files).toEqual([
      {
        schemaVersion: 1,
        instrumentId: 'gate:spot:BTC%2FUSDT',
        venue: 'gate',
        marketType: 'spot',
        symbol: 'BTC%2FUSDT',
        status: 'TRADING',
        tickSize: 0.01,
        minQty: 0.0001,
        minNotional: 10,
        listings: [{ validFrom: 0 }],
      },
      {
        schemaVersion: 1,
        instrumentId: 'gate:perp:ETH%2FUSDT%3AUSDT',
        venue: 'gate',
        marketType: 'perp',
        symbol: 'ETH%2FUSDT%3AUSDT',
        status: 'TRADING',
        // precisionMode=2 + price 0.5 是非整数小数位:不猜 tick。
        listings: [{ validFrom: 0 }],
      },
    ]);
  });

  it('期权（contract 但非 swap）不进 perp 名录', async () => {
    const base = fakeExchange();
    const exchange = fakeExchange({
      markets: {
        ...base.markets,
        'DOGE/USDT:USDT-261127-0.08-C': {
          symbol: 'DOGE/USDT:USDT-261127-0.08-C', base: 'DOGE', quote: 'USDT',
          spot: false, contract: true, swap: false, type: 'option', active: true,
        } as never,
      },
    });
    const files = await driver(exchange).listInstruments();
    expect(files.some((file) => file.marketType === 'perp' && file.symbol.includes('261127'))).toBe(false);
  });

  it('precisionMode 不可判定时不写 tickSize', async () => {
    const exchange = fakeExchange({ precisionMode: 3 });
    const [file] = await driver(exchange).listInstruments();
    expect(file).not.toHaveProperty('tickSize');
  });
});

describe('fetchBars', () => {
  it('解回 unified symbol、丢掉形成中的那根、返回 nextFrom', async () => {
    const calls: unknown[] = [];
    const exchange = fakeExchange({
      async fetchOHLCV(symbol, timeframe, since, limit) {
        calls.push({ symbol, timeframe, since, limit });
        return [
          [NOW - 3 * HOUR, 1, 2, 0.5, 1.5, 100],
          [NOW - 2 * HOUR, 2, 3, 1.5, 2.5, 200],
          [NOW - 1 * HOUR + 1, 3, 4, 2.5, 3.5, 300],
        ];
      },
    });
    const page = await driver(exchange).fetchBars({
      venue: 'gate',
      marketType: 'spot',
      symbol: 'BTC%2FUSDT',
      kind: 'trade',
      tf: '1h',
      from: NOW - 4 * HOUR,
      to: NOW,
      limit: 10,
    });
    expect(calls).toEqual([{ symbol: 'BTC/USDT', timeframe: '1h', since: NOW - 4 * HOUR, limit: 10 }]);
    expect(page.records.map((record) => record.eventTime)).toEqual([NOW - 3 * HOUR, NOW - 2 * HOUR]);
    expect(page.nextFrom).toBe(NOW - HOUR);
  });

  it('市场类型不符 / kind 不符直接拒绝', async () => {
    await expect(driver().fetchBars({
      venue: 'gate', marketType: 'future', symbol: 'BTC%2FUSDT', kind: 'trade', tf: '1h', from: 1, to: 2, limit: 1,
    })).rejects.toThrow(/spot\/perp/);
    await expect(driver().fetchBars({
      venue: 'gate', marketType: 'spot', symbol: 'BTC%2FUSDT', kind: 'markPrice', tf: '1h', from: 1, to: 2, limit: 1,
    })).rejects.toThrow(/trade/);
  });
});

describe('classifyError', () => {
  const classify = (error: unknown) => driver().classifyError(error);

  it('限速 / 未知标的 / 网络 / 其它', () => {
    expect(classify(Object.assign(new Error('x'), { name: 'RateLimitExceeded' }))).toEqual({
      kind: 'rate-limit', retryAfterMs: 60_000,
    });
    expect(classify(Object.assign(new Error('x'), { name: 'BadSymbol' }))).toEqual({ kind: 'fatal' });
    expect(classify(new Error('ETIMEDOUT'))).toEqual({ kind: 'transient' });
    expect(classify(new Error('boom'))).toEqual({ kind: 'fatal' });
  });
});
