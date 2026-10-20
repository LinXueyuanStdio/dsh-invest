/**
 * Binance USDⓈ-M 永续执行器(`fapi`)。
 *
 * 与现货执行器共用签名/凭据/过滤器(见 {@link ./binance-rest.ts}),差异是协议本身:
 *   · 端点前缀 `/fapi/v1`(`/fapi/v2/account` 读权益);
 *   · 订单响应用 `cumQuote` / `avgPrice`,不是现货的 `cummulativeQuoteQty`;
 *   · 仓位是**有符号**的(`positionAmt` 为负是空头),并且有 `reduceOnly`;
 *   · 市价单用 `MARKET_LOT_SIZE`,现货只有 `LOT_SIZE`。
 *
 * 刻意**不做**的事(核心契约今天表达不了,塞进去只会是半套):
 *   · 不切逐仓/全仓、不改杠杆倍数 —— 账户用它在 Binance 上的现有设置;
 *   · 不做一键全平、资金费率、强平价展示;
 *   · 不指定 `positionSide`:账户处于单向持仓(默认)时省略它;双向持仓模式需要
 *     `positionSide=LONG/SHORT`,那要求账户上有这个配置,而 `TradingAccount` 没有。
 *
 * 凭据同样只从环境变量或账户存储读取,不进入 journal/审计/界面。
 *
 * @module dsh-invest/host/trading/binance-futures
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

/** 构造参数。 */
export interface BinanceFuturesExecutorOptions {
  readonly env?: Record<string, string | undefined>;
  readonly fetch?: BinanceFetch;
  readonly now?: () => number;
  readonly liveBaseUrl?: string;
  readonly testnetBaseUrl?: string;
  /** 只读快照里最多取多少个仓位。 */
  readonly maxPositions?: number;
}

const LIVE_BASE = 'https://fapi.binance.com';
const TESTNET_BASE = 'https://testnet.binancefuture.com';

/** 永续的出厂环境变量前缀,与现货的 `BINANCE*` 分开,免得两套 key 互相冒充。 */
const FUTURES_PREFIXES: CredentialPrefixDefaults = {
  live: 'BINANCE_FUTURES',
  testnet: 'BINANCE_FUTURES_TESTNET',
};

/** 从账户里找凭据前缀。 */
export function binanceFuturesCredentialPrefix(account: TradingAccount): string {
  return credentialPrefixOf(account, FUTURES_PREFIXES);
}

/** 永续合约的计价资产;`BTCUSDT` → `BTC/USDT`。 */
export function binanceFuturesInstrument(symbol: string): string {
  for (const quote of ['USDT', 'USDC', 'BUSD']) {
    if (symbol.length > quote.length && symbol.endsWith(quote)) {
      return `${symbol.slice(0, symbol.length - quote.length)}/${quote}`;
    }
  }
  return symbol;
}

/**
 * 造一个 Binance 永续执行器。
 * @param options - 注入点;生产环境用默认值。
 * @returns 执行器。
 */
export function createBinanceFuturesExecutor(options: BinanceFuturesExecutorOptions = {}): TradingExecutor {
  const now = options.now ?? (() => Date.now());
  const liveBase = options.liveBaseUrl ?? LIVE_BASE;
  const testnetBase = options.testnetBaseUrl ?? TESTNET_BASE;
  const maxPositions = options.maxPositions ?? 20;
  const rest = createBinanceRest({
    env: options.env,
    fetch: options.fetch,
    now,
    baseUrlOf: (account) => account.mode === 'testnet' ? testnetBase : liveBase,
    credentialPrefixOf: binanceFuturesCredentialPrefix,
  });

  async function tickerPrice(account: TradingAccount, symbol: string): Promise<number | undefined> {
    try {
      const body = await rest.request(account, 'GET', '/fapi/v1/ticker/price', { symbol });
      const record = typeof body === 'object' && body !== null ? body as Record<string, unknown> : {};
      return rest.numberField(record, 'price');
    } catch {
      return undefined;
    }
  }

  return {
    id: 'binancefutures',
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
      const filters = await rest.filtersFor(account, symbol, '/fapi/v1/exchangeInfo');
      const stepSize = intent.type === 'market' ? filters.marketStepSize ?? filters.stepSize : filters.stepSize;
      const minQty = intent.type === 'market' ? filters.marketMinQty ?? filters.minQty : filters.minQty;
      const quantity = formatStep(intent.qty, stepSize);
      const referencePrice = orderPrice(intent);
      const price = formatStep(referencePrice, filters.tickSize);
      if (Number(quantity) <= 0) throw new Error('binance-order-too-small');
      if (minQty !== undefined && Number(quantity) < minQty) throw new Error('binance-order-too-small');
      if (filters.minNotional !== undefined && Number(quantity) * Number(price) < filters.minNotional) throw new Error('binance-order-too-small');
      if (intent.type === 'market') {
        const [, quoteAsset = ''] = intent.instrumentId.split('/');
        if (quoteAsset === 'USDT') {
          const ticker = await tickerPrice(account, symbol);
          if (ticker !== undefined && ticker > 0) {
            const deviationBps = Math.abs(referencePrice - ticker) / ticker * 10_000;
            if (deviationBps > account.limits.maxSlippageBps) throw new Error('market-reference-out-of-band');
          }
        }
      }
      const common = {
        symbol,
        side: intent.side.toUpperCase(),
        quantity,
        newClientOrderId: intent.clientOrderId,
        // 永续只有 RESULT/ACK;ACK 不带成交价与成交额,核心认不出「成交」。
        newOrderRespType: 'RESULT',
        ...(intent.reduceOnly === true ? { reduceOnly: 'true' } : {}),
      };
      const body = await rest.request(account, 'POST', '/fapi/v1/order', intent.type === 'market'
        ? { ...common, type: 'MARKET' }
        : { ...common, type: 'LIMIT', timeInForce: 'GTC', price }, credentials);
      const record = typeof body === 'object' && body !== null ? body as Record<string, unknown> : {};
      const qty = rest.numberField(record, 'executedQty') ?? 0;
      /*
       * 与现货同一条约定:核心只认成交。未成交或部分成交留下的 resting order
       * 必须撤掉,否则 journal 不知道它存在,下一次 reconcile 才会发现。
       */
      if (qty <= 0 || record['status'] !== 'FILLED') {
        try {
          await rest.request(account, 'DELETE', '/fapi/v1/order', { symbol, origClientOrderId: intent.clientOrderId }, credentials);
        } catch {
          // 撤单失败也只能报告未成交;残留订单仍会被 reconcile 看到。
        }
      }
      if (qty <= 0) throw new Error('binance-order-not-filled');
      const averagePrice = rest.numberField(record, 'avgPrice');
      const quote = rest.numberField(record, 'cumQuote')
        ?? rest.numberField(record, 'cummulativeQuoteQty')
        ?? (averagePrice === undefined ? undefined : averagePrice * qty)
        ?? qty * referencePrice;
      const fillPrice = quote / qty;
      let feeNotional = 0;
      // 永续的 RESULT 响应通常不带手续费;带了就按现货同一套规则折成计价币。
      const fills = Array.isArray(record['fills']) ? record['fills'] : [];
      if (fills.length > 0) {
        const [baseAsset = '', quoteAsset = ''] = intent.instrumentId.split('/');
        for (const row of fills) {
          if (typeof row !== 'object' || row === null) continue;
          const fill = row as Record<string, unknown>;
          const commission = rest.numberField(fill, 'commission') ?? 0;
          const asset = typeof fill['commissionAsset'] === 'string' ? fill['commissionAsset'] : '';
          const fillPriceValue = rest.numberField(fill, 'price') ?? fillPrice;
          if (asset === quoteAsset) feeNotional += commission;
          else if (asset === baseAsset) feeNotional += commission * fillPriceValue;
        }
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

    async snapshot(account: TradingAccount, supplied?: Readonly<Record<string, string>>): Promise<{ cash: number; positions: readonly PositionView[]; equity: number }> {
      const credentials = rest.credentialsOf(account, supplied);
      if (credentials === undefined) throw new Error('binance-credentials-missing');
      const body = await rest.request(account, 'GET', '/fapi/v2/account', {}, credentials);
      const record = typeof body === 'object' && body !== null ? body as Record<string, unknown> : {};
      /*
       * 现金取**钱包余额**(保证金余额里不含未实现盈亏);权益单独给出,因为
       * `cash + Σ|qty|×mark` 对衍生品是错的口径 —— 仓位是敞口,不是买下的资产。
       */
      const cash = rest.numberField(record, 'totalWalletBalance') ?? 0;
      const equity = rest.numberField(record, 'totalMarginBalance')
        ?? cash + (rest.numberField(record, 'totalUnrealizedProfit') ?? 0);
      const rows = Array.isArray(record['positions']) ? record['positions'] : [];
      const positions: PositionView[] = [];
      for (const row of rows) {
        if (positions.length >= maxPositions) break;
        if (typeof row !== 'object' || row === null) continue;
        const position = row as Record<string, unknown>;
        const symbol = typeof position['symbol'] === 'string' ? position['symbol'] : '';
        const qty = rest.numberField(position, 'positionAmt') ?? 0;
        // 空仓的 positionAmt 是 0;它们不是「持仓」,画出来只会是噪声。
        if (symbol === '' || qty === 0) continue;
        const avgPrice = rest.numberField(position, 'entryPrice') ?? 0;
        const markPrice = rest.numberField(position, 'markPrice') ?? avgPrice;
        positions.push({
          instrumentId: binanceFuturesInstrument(symbol),
          qty,
          avgPrice,
          markPrice,
          // 空头 qty 为负,但敞口是正的:notional 不跟着符号走。
          notional: Math.abs(qty) * markPrice,
        });
      }
      return { cash, equity, positions };
    },

    async openOrders(account: TradingAccount, supplied?: Readonly<Record<string, string>>): Promise<readonly unknown[]> {
      const credentials = rest.credentialsOf(account, supplied);
      if (credentials === undefined) throw new Error('binance-credentials-missing');
      // 永续的 openOrders 是裸数组,不是现货/测试替身那种 `{ openOrders: [] }`。
      return rest.arrayOf(await rest.request(account, 'GET', '/fapi/v1/openOrders', {}, credentials));
    },

    async cancel(account: TradingAccount, clientOrderId: string, supplied?: Readonly<Record<string, string>>): Promise<boolean> {
      const credentials = rest.credentialsOf(account, supplied);
      if (credentials === undefined) throw new Error('binance-credentials-missing');
      const open = rest.arrayOf(await rest.request(account, 'GET', '/fapi/v1/openOrders', {}, credentials));
      const order = open.find((row) => row['clientOrderId'] === clientOrderId);
      if (order === undefined || typeof order['symbol'] !== 'string') return false;
      await rest.request(account, 'DELETE', '/fapi/v1/order', {
        symbol: order['symbol'],
        origClientOrderId: clientOrderId,
      }, credentials);
      return true;
    },

    async reconcile(account: TradingAccount, supplied?: Readonly<Record<string, string>>): Promise<{ ok: boolean; message?: string }> {
      const credentials = rest.credentialsOf(account, supplied);
      if (credentials === undefined) return { ok: false, message: 'binance futures credentials are not configured' };
      try {
        await rest.request(account, 'GET', '/fapi/v2/account', {}, credentials);
        return { ok: true };
      } catch (error) {
        return { ok: false, message: error instanceof Error ? error.message : 'binance futures reconcile failed' };
      }
    },

    async probe(account: TradingAccount, supplied?: Readonly<Record<string, string>>): Promise<{ state: 'connected' | 'degraded' | 'read-only' | 'unauthorized' | 'unreachable'; message?: string }> {
      const credentials = rest.credentialsOf(account, supplied);
      if (credentials === undefined) return { state: 'unauthorized', message: 'binance futures credentials are not configured' };
      try {
        const accountInfo = await rest.request(account, 'GET', '/fapi/v2/account', {}, credentials);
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
          // 只有永续权限、没有 sapi 权限的 key 仍然可以交易;不要把 probe 判成失败。
        }
        return { state: 'connected' };
      } catch (error) {
        return { state: 'unreachable', message: error instanceof Error ? error.message : 'binance futures probe failed' };
      }
    },
  };
}
