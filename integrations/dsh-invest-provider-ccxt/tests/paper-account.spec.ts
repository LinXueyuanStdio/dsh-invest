/**
 * ccxt paper 账户级只读数据：费率、杠杆档位、凭据传递。
 * @module tests/host/trading/ccxt-paper-account
 */

import { describe, expect, it, vi } from 'vitest';
import type { EgressFetch, EgressResponse } from 'dsh-invest';
import { createCcxtPaperAccountData } from '../src/host/paper-account.ts';
import type { CcxtExchangeLike } from '../src/host/venue.ts';

function egress(): () => Promise<EgressFetch> {
  return async () => async () => {
    const response: EgressResponse = {
      ok: true, status: 200,
      text: async () => '{}',
      json: async () => ({}),
    };
    return response;
  };
}

function exchangeOf(overrides: Partial<CcxtExchangeLike> = {}): CcxtExchangeLike {
  return {
    fetchTradingFee: async () => ({ maker: 0.0001, taker: 0.0004 }),
    fetchLeverageTiers: async () => [{
      symbol: 'BTC/USDT',
      tiers: [{ maxLeverage: 20 }, { maxLeverage: 50 }],
    }],
    ...overrides,
  } as CcxtExchangeLike;
}

describe('ccxt paper account data', () => {
  it('fetchTradingFee 分数 → bps；fetchLeverageTiers 取最大档位', async () => {
    const data = createCcxtPaperAccountData({
      egress: egress(),
      exchange: 'coinbase',
      load: async () => exchangeOf(),
    });
    await expect(data.fees('BTC/USDT')).resolves.toEqual({ makerBps: 1, takerBps: 4 });
    await expect(data.leverageBracket('BTC/USDT')).resolves.toEqual({ maxLeverage: 50 });
  });

  it('从 CCXT 分标的档位表取当前合约，不借用其他合约的档位', async () => {
    const data = createCcxtPaperAccountData({
      egress: egress(), exchange: 'gate',
      load: async () => exchangeOf({ fetchLeverageTiers: async () => ({
        'BTC/USDT:USDT': [{ maxLeverage: 125 }], 'ETH/USDT:USDT': [{ maxLeverage: 15, maintenanceMarginRate: '0.006' }, { maxLeverage: 5, maintenanceMarginRate: 0.02 }],
      }) }),
    });
    expect(await data.leverageBracket('ETH/USDT:USDT')).toEqual({ maxLeverage: 15, maintenanceMarginBps: 60 });
    expect(await data.leverageBracket('OTHER/USDT:USDT')).toBeUndefined();
  });

  it('只读凭据传进 ccxt 客户端配置', async () => {
    const seen: Record<string, unknown>[] = [];
    const data = createCcxtPaperAccountData({
      egress: egress(),
      exchange: 'coinbase',
      credentials: async () => ({ apiKey: 'k', apiSecret: 's' }),
      load: async (_exchange, _fetch, config) => {
        seen.push(config ?? {});
        return exchangeOf();
      },
    });
    await data.fees('BTC/USDT');
    expect(seen[0]).toEqual({ apiKey: 'k', secret: 's' });
  });

  it('没有能力/失败时返回 undefined，每类只告警一次', async () => {
    const warn = vi.fn();
    const data = createCcxtPaperAccountData({
      egress: egress(),
      exchange: 'coinbase',
      load: async () => ({
        fetchTradingFee: async () => { throw new Error('fee down'); },
        fetchLeverageTiers: async () => { throw new Error('tier down'); },
        fetchOHLCV: async () => [],
      } as CcxtExchangeLike),
      warn,
    });
    await expect(data.fees('BTC/USDT')).resolves.toBeUndefined();
    await expect(data.fees('BTC/USDT')).resolves.toBeUndefined();
    await expect(data.leverageBracket('BTC/USDT')).resolves.toBeUndefined();
    await expect(data.leverageBracket('BTC/USDT')).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalledTimes(2);
    expect(data.source).toBe('live');
  });
});
