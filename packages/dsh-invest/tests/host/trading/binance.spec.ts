import { describe, expect, it } from 'vitest';
import { createHmac } from 'node:crypto';
import { binanceCredentialPrefix, binanceSymbol, createBinanceExecutor, type BinanceFetch } from '../../../src/host/trading/binance.ts';
import { DEFAULT_RISK_LIMITS, type TradingAccount } from '../../../src/shared/trading/index.ts';

function account(mode: TradingAccount['mode'] = 'testnet', credentialRef?: { testnet?: string; live?: string }): TradingAccount {
  return {
    id: 'a1', label: 'binance', executorId: 'binance', mode,
    ...(credentialRef === undefined ? {} : { credentialRef }),
    limits: DEFAULT_RISK_LIMITS, defaultRiskMode: 'autonomous', riskPolicyIds: ['core:limits'], state: 'connected', createdAt: 1, updatedAt: 1,
  } as TradingAccount;
}

const intent = {
  clientOrderId: 'c1', runId: 'r1', accountId: 'a1', instrumentId: 'BTC/USDT',
  side: 'buy' as const, type: 'limit' as const, qty: 0.01, limitPrice: 60_000, basis: 'sig',
};

function reply(body: unknown, status = 200): { ok: boolean; status: number; json(): Promise<unknown> } {
  return { ok: status >= 200 && status < 300, status, async json() { return body; } };
}

describe('Binance Spot executor', () => {
  it('maps symbols and credential prefixes', () => {
    expect(binanceSymbol('BTC/USDT')).toBe('BTCUSDT');
    expect(binanceSymbol('BINANCE:BTCUSDT')).toBe('BTCUSDT');
    expect(binanceCredentialPrefix(account('testnet'))).toBe('BINANCE_TESTNET');
    expect(binanceCredentialPrefix(account('live'))).toBe('BINANCE');
    expect(binanceCredentialPrefix(account('live', { live: 'MY_KEY' }))).toBe('MY_KEY');
    expect(binanceCredentialPrefix(account('testnet', { testnet: '' }))).toBe('BINANCE_TESTNET');
  });

  it('places a signed testnet limit order and returns a fill', async () => {
    const calls: Array<{ url: string; init?: { method?: string; headers?: Record<string, string> } }> = [];
    const fetchImpl: BinanceFetch = async (url, init) => {
      calls.push({ url, init });
      return reply({ orderId: 7, status: 'FILLED', executedQty: '0.01', cummulativeQuoteQty: '600', fills: [{ price: '60000', commission: '0.00001', commissionAsset: 'BTC' }] });
    };
    const executor = createBinanceExecutor({
      env: { BINANCE_TESTNET_API_KEY: 'key', BINANCE_TESTNET_API_SECRET: 'secret' },
      fetch: fetchImpl, now: () => 1000,
    });
    await expect(executor.place(intent, account('testnet'))).resolves.toMatchObject({
      clientOrderId: 'c1', qty: 0.01, price: 60000, notional: 600, feeNotional: expect.closeTo(0.6, 10), at: 1000, venueOrderId: 7,
    });
    const call = calls.find((entry) => entry.init?.method === 'POST')!;
    expect(call.url.startsWith('https://testnet.binance.vision/api/v3/order?')).toBe(true);
    expect(call.init?.method).toBe('POST');
    expect(call.init?.headers?.['X-MBX-APIKEY']).toBe('key');
    const query = new URL(call.url).searchParams;
    const signature = query.get('signature')!;
    query.delete('signature');
    const expected = createHmac('sha256', 'secret').update(query.toString()).digest('hex');
    expect(signature).toBe(expected);
    expect(query.get('newClientOrderId')).toBe('c1');
    expect(query.get('timeInForce')).toBe('GTC');
  });

  it('sends a MARKET order and reads the exchange fill', async () => {
    const calls: Array<{ url: string; init?: { method?: string } }> = [];
    const executor = createBinanceExecutor({
      env: { BINANCE_TESTNET_API_KEY: 'key', BINANCE_TESTNET_API_SECRET: 'secret' },
      fetch: async (url, init) => {
        calls.push({ url, init });
        return reply({
          orderId: 9, status: 'FILLED', executedQty: '0.01', cummulativeQuoteQty: '600.5',
          fills: [{ price: '60050', qty: '0.01', commission: '0.06', commissionAsset: 'USDT' }],
        });
      },
      now: () => 1000,
    });
    const fill = await executor.place({
      clientOrderId: 'c-market', runId: 'r1', accountId: 'a1', instrumentId: 'BTC/USDT',
      side: 'buy', type: 'market', qty: 0.01, referencePrice: 60000, basis: 'sig',
    }, account('testnet'));
    const post = calls.find((entry) => entry.init?.method === 'POST')!;
    const query = new URL(post.url).searchParams;
    expect(query.get('type')).toBe('MARKET');
    expect(query.get('quantity')).toBe('0.01');
    expect(query.has('price')).toBe(false);
    expect(query.has('timeInForce')).toBe(false);
    expect(fill).toMatchObject({ qty: 0.01, price: 60050, notional: 600.5 });
  });

  it('does not leave a resting order when a market response is not FILLED', async () => {
    const calls: Array<{ url: string; init?: { method?: string } }> = [];
    const executor = createBinanceExecutor({
      env: { BINANCE_TESTNET_API_KEY: 'key', BINANCE_TESTNET_API_SECRET: 'secret' },
      fetch: async (url, init) => {
        calls.push({ url, init });
        return reply({ status: 'PARTIALLY_FILLED', executedQty: '0', cummulativeQuoteQty: '0' });
      },
      now: () => 1000,
    });
    await expect(executor.place({
      clientOrderId: 'c-market', runId: 'r1', accountId: 'a1', instrumentId: 'BTC/USDT',
      side: 'buy', type: 'market', qty: 0.01, referencePrice: 60000, basis: 'sig',
    }, account('testnet'))).rejects.toThrow('binance-order-not-filled');
    expect(calls.some((entry) => entry.init?.method === 'DELETE')).toBe(true);
  });

  it('rejects a market reference far from the exchange ticker', async () => {
    const calls: string[] = [];
    const executor = createBinanceExecutor({
      env: { BINANCE_TESTNET_API_KEY: 'key', BINANCE_TESTNET_API_SECRET: 'secret' },
      fetch: async (url) => {
        calls.push(url);
        return url.includes('/ticker/price')
          ? reply({ price: '60000' })
          : reply({ status: 'FILLED', executedQty: '0.01', cummulativeQuoteQty: '600' });
      },
      now: () => 1000,
    });
    await expect(executor.place({
      clientOrderId: 'c-market', runId: 'r1', accountId: 'a1', instrumentId: 'BTC/USDT',
      side: 'buy', type: 'market', qty: 0.01, referencePrice: 30000, basis: 'sig',
    }, account('testnet'))).rejects.toThrow('market-reference-out-of-band');
    expect(calls.some((url) => url.includes('/ticker/price'))).toBe(true);
    expect(calls.some((url) => url.includes('/api/v3/order'))).toBe(false);
  });

  it('accepts a market reference inside the exchange ticker band', async () => {
    const executor = createBinanceExecutor({
      env: { BINANCE_TESTNET_API_KEY: 'key', BINANCE_TESTNET_API_SECRET: 'secret' },
      fetch: async (url) => url.includes('/ticker/price')
        ? reply({ price: '60000' })
        : reply({ status: 'FILLED', executedQty: '0.01', cummulativeQuoteQty: '600' }),
      now: () => 1000,
    });
    await expect(executor.place({
      clientOrderId: 'c-market', runId: 'r1', accountId: 'a1', instrumentId: 'BTC/USDT',
      side: 'buy', type: 'market', qty: 0.01, referencePrice: 60000, basis: 'sig',
    }, account('testnet'))).resolves.toMatchObject({ qty: 0.01, price: 60000 });
  });

  it('reports the filled part of a partial market response and cancels the rest', async () => {
    const calls: Array<{ url: string; init?: { method?: string } }> = [];
    const executor = createBinanceExecutor({
      env: { BINANCE_TESTNET_API_KEY: 'key', BINANCE_TESTNET_API_SECRET: 'secret' },
      fetch: async (url, init) => {
        calls.push({ url, init });
        return reply({ status: 'PARTIALLY_FILLED', executedQty: '0.005', cummulativeQuoteQty: '300' });
      },
      now: () => 1000,
    });
    const fill = await executor.place({
      clientOrderId: 'c-market', runId: 'r1', accountId: 'a1', instrumentId: 'BTC/USDT',
      side: 'buy', type: 'market', qty: 0.01, referencePrice: 60000, basis: 'sig',
    }, account('testnet'));
    expect(fill).toMatchObject({ qty: 0.005, price: 60000, notional: 300 });
    expect(calls.some((entry) => entry.init?.method === 'DELETE')).toBe(true);
  });

  it('uses the live base URL and a custom credential prefix', async () => {
    const urls: string[] = [];
    const executor = createBinanceExecutor({
      env: { MY_KEY_API_KEY: 'k', MY_KEY_API_SECRET: 's' },
      fetch: async (url) => { urls.push(url); return reply({ executedQty: '1', cummulativeQuoteQty: '2' }); },
      now: () => 1,
    });
    await executor.place({ ...intent, qty: 1, limitPrice: 2 }, account('live', { live: 'MY_KEY' }));
    expect(urls.some((url) => url.startsWith('https://api.binance.com/api/v3/order?'))).toBe(true);
  });

  it('prefers credentials supplied by the account store', async () => {
    const headers: string[] = [];
    const executor = createBinanceExecutor({
      env: {}, now: () => 1,
      fetch: async (_url, init) => {
        if (init?.method === 'POST') headers.push(init.headers?.['X-MBX-APIKEY'] ?? '');
        return reply({ status: 'FILLED', executedQty: '0.01', cummulativeQuoteQty: '600' });
      },
    });
    await expect(executor.place(intent, account('testnet'), { apiKey: 'stored-key', apiSecret: 'stored-secret' })).resolves.toMatchObject({ qty: 0.01 });
    expect(headers).toEqual(['stored-key']);
  });

  it('rejects a missing credential and an unfilled order', async () => {
    const executor = createBinanceExecutor({ env: {}, fetch: async () => reply({}) });
    await expect(executor.place(intent, account('testnet'))).rejects.toThrow('binance-credentials-missing');
    const unfilled = createBinanceExecutor({
      env: { BINANCE_TESTNET_API_KEY: 'k', BINANCE_TESTNET_API_SECRET: 's' },
      fetch: async () => reply({ executedQty: '0' }),
    });
    await expect(unfilled.place(intent, account('testnet'))).rejects.toThrow('binance-order-not-filled');
  });

  it('still reports an unfilled order when the compensating cancel fails', async () => {
    const executor = createBinanceExecutor({
      env: { BINANCE_TESTNET_API_KEY: 'k', BINANCE_TESTNET_API_SECRET: 's' },
      fetch: async (_url, init) => init?.method === 'DELETE' ? reply({ code: -2011, msg: 'unknown order' }, 400) : reply({ executedQty: '0' }),
    });
    await expect(executor.place(intent, account('testnet'))).rejects.toThrow('binance-order-not-filled');
  });

  it('normalizes quantity and price to exchange filters', async () => {
    let orderUrl = '';
    const executor = createBinanceExecutor({
      env: { BINANCE_TESTNET_API_KEY: 'k', BINANCE_TESTNET_API_SECRET: 's' },
      fetch: async (url, init) => {
        if (url.includes('/api/v3/exchangeInfo')) {
          return reply({ symbols: [{ filters: [
            { filterType: 'LOT_SIZE', stepSize: '0.001', minQty: '0.001' },
            { filterType: 'PRICE_FILTER', tickSize: '0.1' },
            { filterType: 'NOTIONAL', minNotional: '5' },
          ] }] });
        }
        orderUrl = url;
        return reply({ status: 'FILLED', executedQty: '0.012', cummulativeQuoteQty: '720' });
      },
    });
    await expect(executor.place({ ...intent, qty: 0.0123, limitPrice: 60000.05 }, account('testnet'))).resolves.toMatchObject({ qty: 0.012 });
    const query = new URL(orderUrl).searchParams;
    expect(query.get('quantity')).toBe('0.012');
    expect(query.get('price')).toBe('60000.0');
    await expect(executor.place({ ...intent, qty: 0.0005, limitPrice: 60000 }, account('testnet'))).rejects.toThrow('binance-order-too-small');
  });

  it('floors to the exchange step without losing a step to binary float error', async () => {
    let orderUrl = '';
    const executor = createBinanceExecutor({
      env: { BINANCE_TESTNET_API_KEY: 'k', BINANCE_TESTNET_API_SECRET: 's' },
      fetch: async (url) => {
        if (url.includes('/api/v3/exchangeInfo')) {
          return reply({ symbols: [{ filters: [{ filterType: 'LOT_SIZE', stepSize: '0.001', minQty: '0.001' }] }] });
        }
        orderUrl = url;
        return reply({ status: 'FILLED', executedQty: '1.9', cummulativeQuoteQty: '114000' });
      },
    });
    // 1.9 / 0.001 在二进制浮点里是 1899.999…;直接 floor 会少一个步长。
    await expect(executor.place({ ...intent, qty: 1.9 }, account('testnet'))).resolves.toMatchObject({ qty: 1.9 });
    expect(new URL(orderUrl).searchParams.get('quantity')).toBe('1.900');
  });

  it('handles integer exchange steps', async () => {
    let orderUrl = '';
    const executor = createBinanceExecutor({
      env: { BINANCE_TESTNET_API_KEY: 'k', BINANCE_TESTNET_API_SECRET: 's' },
      fetch: async (url) => {
        if (url.includes('/api/v3/exchangeInfo')) return reply({ symbols: [{ filters: [
          { filterType: 'LOT_SIZE', stepSize: '1', minQty: '1' },
          { filterType: 'PRICE_FILTER', tickSize: '1' },
        ] }] });
        orderUrl = url;
        return reply({ status: 'FILLED', executedQty: '1', cummulativeQuoteQty: '60000' });
      },
    });
    await expect(executor.place({ ...intent, qty: 1.9, limitPrice: 60000.9 }, account('testnet'))).resolves.toMatchObject({ qty: 1 });
    const query = new URL(orderUrl).searchParams;
    expect(query.get('quantity')).toBe('1');
    expect(query.get('price')).toBe('60000');
  });

  it('tolerates malformed exchange filters and enforces minNotional', async () => {
    let minNotional = '5';
    const executor = createBinanceExecutor({
      env: { BINANCE_TESTNET_API_KEY: 'k', BINANCE_TESTNET_API_SECRET: 's' },
      fetch: async (url, init) => {
        if (url.includes('/api/v3/exchangeInfo')) {
          return reply({ symbols: [{ filters: [
            null,
            { filterType: 'LOT_SIZE', minQty: '0.001' },
            { filterType: 'LOT_SIZE', stepSize: 'abc' },
            { filterType: 'LOT_SIZE', stepSize: '0' },
            { filterType: 'PRICE_FILTER' },
            { filterType: 'NOTIONAL', minNotional },
          ] }] });
        }
        if (init?.method === 'POST') return reply({ status: 'FILLED', executedQty: '0.01', cummulativeQuoteQty: '600' });
        return reply({ balances: [{}], openOrders: [] });
      },
    });
    await expect(executor.place(intent, account('testnet'))).resolves.toMatchObject({ qty: 0.01 });
    minNotional = '1000';
    const strict = createBinanceExecutor({
      env: { BINANCE_TESTNET_API_KEY: 'k', BINANCE_TESTNET_API_SECRET: 's' },
      fetch: async (url, init) => {
        if (url.includes('/api/v3/exchangeInfo')) return reply({ symbols: [{ filters: [{ filterType: 'NOTIONAL', minNotional: '1000' }] }] });
        if (init?.method === 'POST') return reply({ status: 'FILLED', executedQty: '0.01', cummulativeQuoteQty: '600' });
        return reply({});
      },
    });
    await expect(strict.place(intent, account('testnet'))).rejects.toThrow('binance-order-too-small');
  });

  it('cancels the remainder of a partial fill and keeps the filled qty', async () => {
    const methods: string[] = [];
    const executor = createBinanceExecutor({
      env: { BINANCE_TESTNET_API_KEY: 'k', BINANCE_TESTNET_API_SECRET: 's' },
      fetch: async (_url, init) => {
        methods.push(init?.method ?? 'GET');
        return init?.method === 'DELETE'
          ? reply({ status: 'CANCELED' })
          : reply({ status: 'PARTIALLY_FILLED', executedQty: '0.005', cummulativeQuoteQty: '300' });
      },
    });
    await expect(executor.place(intent, account('testnet'))).resolves.toMatchObject({ qty: 0.005, price: 60000, notional: 300 });
    expect(methods.filter((method) => method !== 'GET')).toEqual(['POST', 'DELETE']);
  });

  it('surfaces a Binance API error', async () => {
    const executor = createBinanceExecutor({
      env: { BINANCE_TESTNET_API_KEY: 'k', BINANCE_TESTNET_API_SECRET: 's' },
      fetch: async () => reply({ code: -2010, msg: 'insufficient balance' }, 400),
    });
    await expect(executor.place(intent, account('testnet'))).rejects.toThrow('binance-error--2010: insufficient balance');
  });

  it('reads balances as cash and priced positions', async () => {
    const executor = createBinanceExecutor({
      env: { BINANCE_TESTNET_API_KEY: 'k', BINANCE_TESTNET_API_SECRET: 's' },
      fetch: async (url) => {
        if (url.includes('/api/v3/account')) {
          return reply({ balances: [{ asset: 'USDT', free: '100', locked: '0' }, { asset: 'BTC', free: '2', locked: '0' }] });
        }
        return reply({ symbol: 'BTCUSDT', price: '50' });
      },
    });
    await expect(executor.snapshot?.(account('testnet'))).resolves.toEqual({
      cash: 100,
      positions: [{ instrumentId: 'BTC/USDT', qty: 2, avgPrice: 50, markPrice: 50, notional: 100 }],
    });
  });

  it('lists and cancels an open order', async () => {
    const calls: string[] = [];
    const executor = createBinanceExecutor({
      env: { BINANCE_TESTNET_API_KEY: 'k', BINANCE_TESTNET_API_SECRET: 's' },
      fetch: async (url, init) => {
        calls.push(`${init?.method ?? 'GET'} ${url}`);
        if ((init?.method ?? 'GET') === 'DELETE') return reply({ status: 'CANCELED' });
        return reply({ openOrders: [{ clientOrderId: 'c1', symbol: 'BTCUSDT' }] });
      },
    });
    await expect(executor.openOrders?.(account('testnet'))).resolves.toEqual([{ clientOrderId: 'c1', symbol: 'BTCUSDT' }]);
    await expect(executor.cancel?.(account('testnet'), 'c1')).resolves.toBe(true);
    expect(calls.some((call) => call.startsWith('DELETE '))).toBe(true);
    await expect(executor.cancel?.(account('testnet'), 'missing')).resolves.toBe(false);
  });

  it('handles malformed upstream payloads', async () => {
    const executor = createBinanceExecutor({
      env: { BINANCE_TESTNET_API_KEY: 'k', BINANCE_TESTNET_API_SECRET: 's' },
      fetch: async (url, init) => {
        if (init?.method === 'POST') return reply(undefined, 500);
        if (url.includes('/api/v3/openOrders')) return reply({ notOrders: [] });
        if (url.includes('/api/v3/ticker/price')) return reply({ price: 'not-a-number' });
        return reply({ balances: [{ asset: 'USDT' }, { asset: 'ETH', free: '1' }] });
      },
    });
    await expect(executor.snapshot?.(account('testnet'))).resolves.toEqual({ cash: 0, positions: [] });
    await expect(executor.openOrders?.(account('testnet'))).resolves.toEqual([]);
    await expect(executor.place(intent, account('testnet'))).rejects.toThrow('binance-error-500: request failed');
  });

  it('skips a position when the ticker request fails', async () => {
    const executor = createBinanceExecutor({
      env: { BINANCE_TESTNET_API_KEY: 'k', BINANCE_TESTNET_API_SECRET: 's' },
      fetch: async (url) => {
        if (url.includes('/api/v3/ticker/price')) return reply({ code: -1121, msg: 'bad symbol' }, 400);
        return reply({ balances: [{ asset: 'USDT', free: '5' }, { asset: 'ETH', free: '1' }] });
      },
    });
    await expect(executor.snapshot?.(account('testnet'))).resolves.toEqual({ cash: 5, positions: [] });
  });

  it('reads numeric balances and ignores an uncancellable order', async () => {
    const executor = createBinanceExecutor({
      env: { BINANCE_TESTNET_API_KEY: 'k', BINANCE_TESTNET_API_SECRET: 's' },
      fetch: async (url) => {
        if (url.includes('/api/v3/openOrders')) return reply({ openOrders: [{ clientOrderId: 'c1' }] });
        if (url.includes('/api/v3/ticker/price')) return reply({ price: 50 });
        return reply({ balances: [{ asset: 'USDT', free: 1, locked: 2 }, { asset: 'BTC', free: '1', locked: 0 }] });
      },
    });
    await expect(executor.snapshot?.(account('testnet'))).resolves.toMatchObject({ cash: 3 });
    await expect(executor.cancel?.(account('testnet'), 'c1')).resolves.toBe(false);
  });

  it('falls back to the status when the error body is not JSON', async () => {
    const executor = createBinanceExecutor({
      env: { BINANCE_TESTNET_API_KEY: 'k', BINANCE_TESTNET_API_SECRET: 's' },
      fetch: async () => ({ ok: false, status: 503, async json() { throw new Error('not json'); } }),
    });
    await expect(executor.place(intent, account('testnet'))).rejects.toThrow('binance-error-503: request failed');
  });

  it('handles null and empty upstream bodies', async () => {
    const executor = createBinanceExecutor({
      env: { BINANCE_TESTNET_API_KEY: 'k', BINANCE_TESTNET_API_SECRET: 's' },
      fetch: async (url, init) => {
        if (init?.method === 'POST') return reply(null);
        if (url.includes('/api/v3/openOrders')) return reply(null);
        return reply(null);
      },
    });
    await expect(executor.place(intent, account('testnet'))).rejects.toThrow('binance-order-not-filled');
    await expect(executor.openOrders?.(account('testnet'))).resolves.toEqual([]);
    await expect(executor.snapshot?.(account('testnet'))).resolves.toEqual({ cash: 0, positions: [] });
    const empty = createBinanceExecutor({
      env: { BINANCE_TESTNET_API_KEY: 'k', BINANCE_TESTNET_API_SECRET: 's' },
      fetch: async () => reply({ balances: [null] }),
    });
    await expect(empty.snapshot?.(account('testnet'))).resolves.toEqual({ cash: 0, positions: [] });
  });

  it('falls back to the limit price and a null ticker', async () => {
    const executor = createBinanceExecutor({
      env: { BINANCE_TESTNET_API_KEY: 'k', BINANCE_TESTNET_API_SECRET: 's' },
      fetch: async (url, init) => {
        if (init?.method === 'POST') return reply({ executedQty: '1' });
        if (url.includes('/api/v3/ticker/price')) return reply(null);
        return reply({ balances: [{ asset: 'USDT', free: '0' }, { asset: 'BTC', free: '1' }] });
      },
    });
    await expect(executor.place({ ...intent, qty: 1, limitPrice: 2 }, account('testnet'))).resolves.toMatchObject({ price: 2, notional: 2 });
    await expect(executor.snapshot?.(account('testnet'))).resolves.toEqual({ cash: 0, positions: [] });
  });

  it('degrades a probe when withdrawals are enabled', async () => {
    const executor = createBinanceExecutor({
      env: { BINANCE_TESTNET_API_KEY: 'k', BINANCE_TESTNET_API_SECRET: 's' },
      fetch: async (url) => url.includes('/sapi/v1/account/apiRestrictions')
        ? reply({ enableWithdrawals: true })
        : reply({ balances: [] }),
    });
    await expect(executor.probe?.(account('testnet'))).resolves.toMatchObject({ state: 'degraded' });
  });

  it('reports read-only and withdrawal-enabled API keys', async () => {
    const readOnly = createBinanceExecutor({
      env: { BINANCE_TESTNET_API_KEY: 'k', BINANCE_TESTNET_API_SECRET: 's' },
      fetch: async (url) => url.includes('/sapi/v1/account/apiRestrictions') ? reply({}) : reply({ balances: [], canTrade: false }),
    });
    await expect(readOnly.probe?.(account('testnet'))).resolves.toMatchObject({ state: 'read-only' });
    const withdrawing = createBinanceExecutor({
      env: { BINANCE_TESTNET_API_KEY: 'k', BINANCE_TESTNET_API_SECRET: 's' },
      fetch: async (url) => url.includes('/sapi/v1/account/apiRestrictions') ? reply({}) : reply({ balances: [], canWithdraw: true }),
    });
    await expect(withdrawing.probe?.(account('testnet'))).resolves.toMatchObject({ state: 'degraded' });
  });

  it('keeps a probe connected when the restrictions endpoint is unavailable', async () => {
    const executor = createBinanceExecutor({
      env: { BINANCE_TESTNET_API_KEY: 'k', BINANCE_TESTNET_API_SECRET: 's' },
      fetch: async (url) => { if (url.includes('/sapi/')) throw new Error('no sapi'); return reply({ balances: [] }); },
    });
    await expect(executor.probe?.(account('testnet'))).resolves.toMatchObject({ state: 'connected' });
  });

  it('falls back when the probe throws a non-error', async () => {
    const executor = createBinanceExecutor({
      env: { BINANCE_TESTNET_API_KEY: 'k', BINANCE_TESTNET_API_SECRET: 's' },
      fetch: async () => { throw 'offline'; },
    });
    await expect(executor.probe?.(account('testnet'))).resolves.toMatchObject({ state: 'unreachable', message: 'binance probe failed' });
    await expect(executor.reconcile?.(account('testnet'))).resolves.toMatchObject({ ok: false, message: 'binance reconcile failed' });
  });

  it('requires credentials for snapshots and order queries', async () => {
    const executor = createBinanceExecutor({ env: {}, fetch: async () => reply({}) });
    await expect(executor.snapshot?.(account('testnet'))).rejects.toThrow('binance-credentials-missing');
    await expect(executor.openOrders?.(account('testnet'))).rejects.toThrow('binance-credentials-missing');
    await expect(executor.cancel?.(account('testnet'), 'c1')).rejects.toThrow('binance-credentials-missing');
  });

  it('probes, reconciles and explains missing credentials', async () => {
    const executor = createBinanceExecutor({
      env: { BINANCE_TESTNET_API_KEY: 'k', BINANCE_TESTNET_API_SECRET: 's' },
      fetch: async () => reply({ balances: [] }),
    });
    await expect(executor.probe?.(account('testnet'))).resolves.toEqual({ state: 'connected' });
    await expect(executor.reconcile?.(account('testnet'))).resolves.toEqual({ ok: true });
    const missing = createBinanceExecutor({ env: {}, fetch: async () => reply({}) });
    await expect(missing.probe?.(account('testnet'))).resolves.toMatchObject({ state: 'unauthorized' });
    await expect(missing.reconcile?.(account('testnet'))).resolves.toMatchObject({ ok: false });
    const unreachable = createBinanceExecutor({
      env: { BINANCE_TESTNET_API_KEY: 'k', BINANCE_TESTNET_API_SECRET: 's' },
      fetch: async () => { throw new Error('offline'); },
    });
    await expect(unreachable.probe?.(account('testnet'))).resolves.toMatchObject({ state: 'unreachable' });
    await expect(unreachable.reconcile?.(account('testnet'))).resolves.toMatchObject({ ok: false, message: 'offline' });
  });
});
