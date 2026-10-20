/**
 * Binance Spot 执行器。
 *
 * 现货 REST + HMAC-SHA256 签名,不引入任何第三方依赖。API Key/Secret **不进入
 * 账户文件**:账户里的 `credentialRef` 只是一个环境变量前缀,真正的值在进程环境里
 * 按 `<prefix>_API_KEY` / `<prefix>_API_SECRET` 读取。这样 journal、审计、UI 都不会
 * 持有凭据。
 *
 * live 与 testnet 使用同一个实现,只换 base URL;`testnet` 走 Binance Spot Testnet。
 *
 * 签名/凭据/过滤器这些与市场无关的部分在 {@link ./binance-rest.ts};永续执行器
 * (`binancefutures`)共用同一层,所以两者的错误映射与精度处理不会各自漂移。
 *
 * @module dsh-invest/host/trading/binance
 */

import { orderPrice } from '../../shared/trading/index.ts';
import type { OrderIntent, PositionView, TradingAccount } from '../../shared/trading/index.ts';
import {
  binanceSymbol,
  createBinanceRest,
  credentialPrefixOf,
  formatStep,
  type BinanceFetch,
  type CredentialPrefixDefaults,
} from './binance-rest.ts';
import type { TradingExecutor } from './executors.ts';

export { binanceSymbol, type BinanceFetch, type BinanceFetchResponse } from './binance-rest.ts';

/** 构造参数。 */
export interface BinanceExecutorOptions {
  readonly env?: Record<string, string | undefined>;
  readonly fetch?: BinanceFetch;
  readonly now?: () => number;
  readonly liveBaseUrl?: string;
  readonly testnetBaseUrl?: string;
  /** 只读快照里最多取多少个资产的价格。 */
  readonly maxPositions?: number;
}

const LIVE_BASE = 'https://api.binance.com';
const TESTNET_BASE = 'https://testnet.binance.vision';

/** 现货的出厂环境变量前缀。 */
const SPOT_PREFIXES: CredentialPrefixDefaults = { live: 'BINANCE', testnet: 'BINANCE_TESTNET' };

/** 从账户里找凭据前缀。 */
export function binanceCredentialPrefix(account: TradingAccount): string {
  return credentialPrefixOf(account, SPOT_PREFIXES);
}

/**
 * 造一个 Binance Spot 执行器。
 * @param options - 注入点;生产环境用默认值。
 * @returns 执行器。
 */
export function createBinanceExecutor(options: BinanceExecutorOptions = {}): TradingExecutor {
  const now = options.now ?? (() => Date.now());
  const liveBase = options.liveBaseUrl ?? LIVE_BASE;
  const testnetBase = options.testnetBaseUrl ?? TESTNET_BASE;
  const maxPositions = options.maxPositions ?? 20;
  const rest = createBinanceRest({
    env: options.env,
    fetch: options.fetch,
    now,
    baseUrlOf: (account) => account.mode === 'testnet' ? testnetBase : liveBase,
    credentialPrefixOf: binanceCredentialPrefix,
  });

  async function tickerPrice(account: TradingAccount, asset: string): Promise<number | undefined> {
    try {
      const body = await rest.request(account, 'GET', '/api/v3/ticker/price', { symbol: `${asset}USDT` });
      const record = typeof body === 'object' && body !== null ? body as Record<string, unknown> : {};
      return rest.numberField(record, 'price');
    } catch {
      return undefined;
    }
  }

  return {
    id: 'binance',
    modes: ['testnet', 'live'],
    orderTypes: ['limit', 'market'],
    credentialFields: [
      { key: 'apiKey', label: 'API Key', required: true },
      { key: 'apiSecret', label: 'API Secret', secret: true, required: true },
    ],

    async place(intent: OrderIntent, account: TradingAccount, supplied?: Readonly<Record<string, string>>): Promise<unknown> {
      const credentials = rest.credentialsOf(account, supplied);
      if (credentials === undefined) throw new Error('binance-credentials-missing');
      const symbol = binanceSymbol(intent.instrumentId);
      const filters = await rest.filtersFor(account, symbol, '/api/v3/exchangeInfo');
      const quantity = formatStep(intent.qty, filters.stepSize);
      const referencePrice = orderPrice(intent);
      const price = formatStep(referencePrice, filters.tickSize);
      if (Number(quantity) <= 0) throw new Error('binance-order-too-small');
      if (filters.minQty !== undefined && Number(quantity) < filters.minQty) throw new Error('binance-order-too-small');
      if (filters.minNotional !== undefined && Number(quantity) * Number(price) < filters.minNotional) throw new Error('binance-order-too-small');
      if (intent.type === 'market') {
        const [baseAsset = '', quoteAsset = ''] = intent.instrumentId.split('/');
        if (quoteAsset === 'USDT') {
          const ticker = await tickerPrice(account, baseAsset);
          if (ticker !== undefined && ticker > 0) {
            const deviationBps = Math.abs(referencePrice - ticker) / ticker * 10_000;
            if (deviationBps > account.limits.maxSlippageBps) throw new Error('market-reference-out-of-band');
          }
        }
      }
      const body = await rest.request(account, 'POST', '/api/v3/order', intent.type === 'market'
        ? {
          symbol,
          side: intent.side.toUpperCase(),
          type: 'MARKET',
          quantity,
          newClientOrderId: intent.clientOrderId,
          newOrderRespType: 'FULL',
        }
        : {
          symbol,
          side: intent.side.toUpperCase(),
          type: 'LIMIT',
          timeInForce: 'GTC',
          quantity,
          price,
          newClientOrderId: intent.clientOrderId,
          newOrderRespType: 'FULL',
        }, credentials);
      const record = typeof body === 'object' && body !== null ? body as Record<string, unknown> : {};
      const qty = rest.numberField(record, 'executedQty') ?? 0;
      const status = typeof record['status'] === 'string' ? record['status'] : '';
      if (qty <= 0 || status !== 'FILLED') {
        /*
         * 核心只认「成交」这一种结果:未成交或只成交一部分时,把剩余挂单撤掉,
         * 否则会留下一个 journal 不知道的 resting order。部分成交仍按成交数量入账,
         * 剩余部分由交易所取消。
         */
        try {
          await rest.request(account, 'DELETE', '/api/v3/order', { symbol, origClientOrderId: intent.clientOrderId }, credentials);
        } catch {
          // 撤单失败也只能报告未成交;下一次 reconcile 仍能看到它。
        }
      }
      if (qty <= 0) throw new Error('binance-order-not-filled');
      const quote = rest.numberField(record, 'cummulativeQuoteQty') ?? qty * referencePrice;
      const fillPrice = quote / qty;
      const [baseAsset = '', quoteAsset = ''] = intent.instrumentId.split('/');
      let feeNotional = 0;
      const fills = Array.isArray(record['fills']) ? record['fills'] : [];
      for (const row of fills) {
        if (typeof row !== 'object' || row === null) continue;
        const fill = row as Record<string, unknown>;
        const commission = rest.numberField(fill, 'commission') ?? 0;
        const asset = typeof fill['commissionAsset'] === 'string' ? fill['commissionAsset'] : '';
        const fillPriceValue = rest.numberField(fill, 'price') ?? fillPrice;
        if (asset === quoteAsset) feeNotional += commission;
        else if (asset === baseAsset) feeNotional += commission * fillPriceValue;
      }
      return {
        clientOrderId: intent.clientOrderId,
        accountId: account.id,
        instrumentId: intent.instrumentId,
        side: intent.side,
        qty,
        price: fillPrice,
        notional: quote,
        feeNotional,
        at: now(),
        venueOrderId: typeof record['orderId'] === 'number' ? record['orderId'] : undefined,
      };
    },

    async snapshot(account: TradingAccount, supplied?: Readonly<Record<string, string>>): Promise<{ cash: number; positions: readonly PositionView[] }> {
      const credentials = rest.credentialsOf(account, supplied);
      if (credentials === undefined) throw new Error('binance-credentials-missing');
      const body = await rest.request(account, 'GET', '/api/v3/account', {}, credentials);
      const balances = rest.rowsOf(body, 'balances');
      let cash = 0;
      const assets: string[] = [];
      for (const balance of balances) {
        const asset = typeof balance['asset'] === 'string' ? balance['asset'] : '';
        if (asset === '') continue;
        const free = rest.numberField(balance, 'free') ?? 0;
        const locked = rest.numberField(balance, 'locked') ?? 0;
        const total = free + locked;
        if (asset === 'USDT') cash += total;
        else if (total > 0) assets.push(asset);
      }
      const positions: PositionView[] = [];
      for (const asset of assets.slice(0, maxPositions)) {
        const markPrice = await tickerPrice(account, asset);
        if (markPrice === undefined) continue;
        const entry = balances.find((balance) => balance['asset'] === asset);
        const qty = entry === undefined ? 0 : (rest.numberField(entry, 'free') ?? 0) + (rest.numberField(entry, 'locked') ?? 0);
        positions.push({ instrumentId: `${asset}/USDT`, qty, avgPrice: markPrice, markPrice, notional: qty * markPrice });
      }
      return { cash, positions };
    },

    async openOrders(account: TradingAccount, supplied?: Readonly<Record<string, string>>): Promise<readonly unknown[]> {
      const credentials = rest.credentialsOf(account, supplied);
      if (credentials === undefined) throw new Error('binance-credentials-missing');
      return rest.rowsOf(await rest.request(account, 'GET', '/api/v3/openOrders', {}, credentials), 'openOrders');
    },

    async cancel(account: TradingAccount, clientOrderId: string, supplied?: Readonly<Record<string, string>>): Promise<boolean> {
      const credentials = rest.credentialsOf(account, supplied);
      if (credentials === undefined) throw new Error('binance-credentials-missing');
      const open = rest.rowsOf(await rest.request(account, 'GET', '/api/v3/openOrders', {}, credentials), 'openOrders');
      const order = open.find((row) => row['clientOrderId'] === clientOrderId);
      if (order === undefined || typeof order['symbol'] !== 'string') return false;
      await rest.request(account, 'DELETE', '/api/v3/order', {
        symbol: order['symbol'],
        origClientOrderId: clientOrderId,
      }, credentials);
      return true;
    },

    async reconcile(account: TradingAccount, supplied?: Readonly<Record<string, string>>): Promise<{ ok: boolean; message?: string }> {
      const credentials = rest.credentialsOf(account, supplied);
      if (credentials === undefined) return { ok: false, message: 'binance credentials are not configured' };
      try {
        await rest.request(account, 'GET', '/api/v3/account', {}, credentials);
        return { ok: true };
      } catch (error) {
        return { ok: false, message: error instanceof Error ? error.message : 'binance reconcile failed' };
      }
    },

    async probe(account: TradingAccount, supplied?: Readonly<Record<string, string>>): Promise<{ state: 'connected' | 'degraded' | 'read-only' | 'unauthorized' | 'unreachable'; message?: string }> {
      const credentials = rest.credentialsOf(account, supplied);
      if (credentials === undefined) return { state: 'unauthorized', message: 'binance credentials are not configured' };
      try {
        const accountInfo = await rest.request(account, 'GET', '/api/v3/account', {}, credentials);
        const info = typeof accountInfo === 'object' && accountInfo !== null ? accountInfo as Record<string, unknown> : {};
        if (info['canTrade'] === false) return { state: 'read-only', message: 'trading is disabled on this API key' };
        if (info['canWithdraw'] === true) return { state: 'degraded', message: 'withdrawals are enabled on this API key' };
        try {
          const restrictions = await rest.request(account, 'GET', '/sapi/v1/account/apiRestrictions', {}, credentials);
          const record = typeof restrictions === 'object' && restrictions !== null ? restrictions as Record<string, unknown> : {};
          if (record['enableWithdrawals'] === true) {
            return { state: 'degraded', message: 'withdrawals are enabled on this API key' };
          }
        } catch {
          // 这个 key 没有 sapi 权限时仍可交易;不要把 probe 判成失败。
        }
        return { state: 'connected' };
      } catch (error) {
        return { state: 'unreachable', message: error instanceof Error ? error.message : 'binance probe failed' };
      }
    },
  };
}
