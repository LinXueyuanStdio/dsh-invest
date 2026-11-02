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
 *   · 不做一键全平、资金费率、强平价展示;
 *   · 不猜持仓模式:账户上没写 `positionMode` 就沿用交易所现状,写了才对齐
 *     (双向下必须带 `positionSide`,而 `reduceOnly` 会被拒 —— 见 {@link place})。
 *
 * 杠杆与保证金模式按账户设定对齐,**但杠杆要收敛到标的上限**(`leverageBracket`):
 * 账户上只有一个倍数,而 BTC 能给 125、DOGE 只给 75,不收敛就必然被 `-4028` 拒。
 *
 * 凭据同样只从环境变量或账户存储读取,不进入 journal/审计/界面。
 *
 * @module dsh-invest/host/trading/binance-futures
 */

import type {
  FundingView,
  HoldingView,
  OrderIntent,
  OrderStatusView,
  RestingOrder,
  TradingAccount,
  TradingExecutor,
} from 'dsh-invest';
import {
  binanceSymbol,
  createBinanceRest,
  credentialPrefixOf,
  feesFromTrades,
  formatStep,
  orderStatusOf,
  type BinanceFetch,
  type CredentialPrefixDefaults,
} from './binance-rest.ts';

/** 订单的参考价(与核心 `shared/trading` 的同类函数同义)。 */
const orderPrice = (intent: OrderIntent): number =>
  intent.type === 'limit' ? intent.limitPrice : intent.referencePrice;

/** 构造参数。 */
export interface BinanceFuturesExecutorOptions {
  readonly env?: Record<string, string | undefined>;
  readonly fetch?: BinanceFetch;
  /** 按账户取一次出站面(代理设置随时可改)。 */
  readonly fetchOf?: (account: TradingAccount) => Promise<BinanceFetch>;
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
    ...(options.fetch === undefined ? {} : { fetch: options.fetch }),
    ...(options.fetchOf === undefined ? {} : { fetchOf: options.fetchOf }),
    now,
    baseUrlOf: (account) => account.mode === 'testnet' ? testnetBase : liveBase,
    credentialPrefixOf: binanceFuturesCredentialPrefix,
  });

  /*
   * 杠杆/保证金/持仓模式只需在**变化时**对齐一次：每单都发三条 POST 会把延迟翻倍，
   * 而交易所对「已经是这个设置」的请求会回 -4046 / -4059，那不是错误。
   */
  const applied = new Map<string, string>();
  /*
   * 每个标的允许的最高杠杆。账户上只存一个数，而交易所是按标的给档位的：
   * BTC 能给 125、DOGE 只给 75。不收敛的话，设成 125 的账户在 DOGE 上每单都会被
   * `-4028` 拒 —— 那看起来像「杠杆不支持」，其实是「这个标的上限更低」。
   */
  const leverageCaps = new Map<string, number | undefined>();

  async function leverageCapOf(
    account: TradingAccount,
    credentials: { readonly key: string; readonly secret: string },
    symbol: string,
  ): Promise<number | undefined> {
    const key = `${account.id}:${symbol}`;
    if (leverageCaps.has(key)) return leverageCaps.get(key);
    let cap: number | undefined;
    try {
      const body = await rest.request(account, 'GET', '/fapi/v1/leverageBracket', { symbol }, credentials);
      const rows = Array.isArray(body) ? body : [];
      const row = rows.find((item): item is Record<string, unknown> => typeof item === 'object' && item !== null
        && String(item['symbol'] ?? '').toUpperCase() === symbol);
      const brackets = Array.isArray(row?.['brackets']) ? row['brackets'] as unknown[] : [];
      const first = brackets.find((item): item is Record<string, unknown> => typeof item === 'object' && item !== null);
      cap = first === undefined ? undefined : rest.numberField(first, 'initialLeverage');
    } catch {
      // 读不到档位就按账户设定发，让交易所自己判 —— 不能因此阻断下单。
      cap = undefined;
    }
    leverageCaps.set(key, cap);
    return cap;
  }

  async function alignAccount(
    account: TradingAccount,
    credentials: { readonly key: string; readonly secret: string },
    symbol: string,
    requestedLeverage?: number,
  ): Promise<void> {
    if (requestedLeverage === undefined && account.marginMode === undefined && account.positionMode === undefined) return;
    const requested = requestedLeverage;
    const cap = requested === undefined ? undefined : await leverageCapOf(account, credentials, symbol);
    const leverage = requested === undefined ? undefined : Math.min(requested, cap ?? requested);
    const signature = `${leverage ?? ''}:${account.marginMode ?? ''}:${account.positionMode ?? ''}`;
    const key = `${account.id}:${symbol}`;
    if (applied.get(key) === signature) return;
    /*
     * 持仓模式先对齐：它要求「没有持仓也没有挂单」，而切保证金模式/杠杆的失败原因
     * 与它重叠，先做约束最强的那一步，报错才指向真正的问题。
     */
    if (account.positionMode !== undefined) {
      try {
        await rest.request(account, 'POST', '/fapi/v1/positionSide/dual', {
          dualSidePosition: account.positionMode === 'hedge' ? 'true' : 'false',
        }, credentials);
      } catch (error) {
        // -4059 = No need to change position side；-4046 = 已对齐同类设置。
        const message = error instanceof Error ? error.message : '';
        if (!message.includes('binance-error--4059') && !message.includes('binance-error--4046')) throw error;
      }
    }
    if (account.marginMode !== undefined) {
      try {
        await rest.request(account, 'POST', '/fapi/v1/marginType', {
          symbol,
          marginType: account.marginMode === 'isolated' ? 'ISOLATED' : 'CROSSED',
        }, credentials);
      } catch (error) {
        // -4046 = No need to change margin type；其余错误必须让下单失败，不能假装对齐了。
        const message = error instanceof Error ? error.message : '';
        if (!message.includes('binance-error--4046')) throw error;
      }
    }
    if (leverage !== undefined) {
      await rest.request(account, 'POST', '/fapi/v1/leverage', {
        symbol,
        leverage: String(leverage),
      }, credentials);
    }
    applied.set(key, signature);
  }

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
    market: 'perp',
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
      // 杠杆：这张单自己带的（策略逐标的设置）优先，账户上的是建议值。
      await alignAccount(account, credentials, symbol, intent.leverage ?? account.leverage);
      if (intent.type === 'market') {
        const [, quoteAsset = ''] = intent.instrumentId.split('/');
        if (quoteAsset === 'USDT') {
          const ticker = await tickerPrice(account, symbol);
        }
      }
      /*
       * 双向持仓下每张单必须说明它属于哪条腿。平仓不是靠 `reduceOnly` 表达的
       * （双向模式里交易所会直接拒掉这个参数），而是「反方向 + 原本那条腿的
       * positionSide」：卖 LONG 就是平多，买 SHORT 就是平空。
       */
      const positionSide = account.positionMode === 'hedge'
        ? (intent.reduceOnly === true
          ? (intent.side === 'sell' ? 'LONG' : 'SHORT')
          : (intent.side === 'buy' ? 'LONG' : 'SHORT'))
        : undefined;
      const common = {
        symbol,
        side: intent.side.toUpperCase(),
        quantity,
        newClientOrderId: intent.clientOrderId,
        // 永续只有 RESULT/ACK;ACK 不带成交价与成交额,核心认不出「成交」。
        newOrderRespType: 'RESULT',
        ...(positionSide === undefined ? {} : { positionSide }),
        ...(intent.reduceOnly === true && positionSide === undefined ? { reduceOnly: 'true' } : {}),
      };
      /*
       * 带 `stopPrice` 的限价单发成币安的 `STOP`（止损限价）：价格穿过 stopPrice
       * 之后，这张限价单才进撮合。**它仍然是限价单**，所以 D-25（live 禁市价）
       * 依然成立 —— 区别只在「谁来盯着触发价」：宿主侧保护单需要 agent 的进程与
       * 网络活着，交易所侧 STOP 单托管在币安，与 agent 无关。
       */
      const stopPrice = intent.type === 'limit' && Number.isFinite(intent.stopPrice) && (intent.stopPrice ?? 0) > 0
        ? formatStep(intent.stopPrice!, filters.tickSize)
        : undefined;
      const body = await rest.request(account, 'POST', '/fapi/v1/order', intent.type === 'market'
        ? { ...common, type: 'MARKET' }
        : stopPrice === undefined
          ? { ...common, type: 'LIMIT', timeInForce: 'GTC', price }
          : { ...common, type: 'STOP', timeInForce: 'GTC', price, stopPrice, workingType: 'MARK_PRICE' },
        credentials);
      const record = typeof body === 'object' && body !== null ? body as Record<string, unknown> : {};
      const qty = rest.numberField(record, 'executedQty') ?? 0;
      const averagePrice = rest.numberField(record, 'avgPrice');
      const quote = rest.numberField(record, 'cumQuote')
        ?? rest.numberField(record, 'cummulativeQuoteQty')
        ?? (averagePrice === undefined ? undefined : averagePrice * qty)
        ?? qty * orderPrice(intent);
      const fillPrice = qty > 0 ? quote / qty : orderPrice(intent);
      const [baseAsset = '', quoteAsset = ''] = intent.instrumentId.split('/');
      const fills = Array.isArray(record['fills']) ? record['fills'] : [];
      const feeNotional = feesFromTrades(
        fills.filter((row): row is Record<string, unknown> => typeof row === 'object' && row !== null),
        baseAsset,
        quoteAsset,
      );
      const venueOrderId = typeof record['orderId'] === 'number' ? String(record['orderId']) : undefined;
      const complete = qty > 0 && (orderStatusOf(record['status']) === 'filled' || qty >= intent.qty);
      if (!complete && intent.type === 'limit') {
        return {
          resting: true,
          clientOrderId: intent.clientOrderId,
          accountId: account.id,
          instrumentId: intent.instrumentId,
          side: intent.side,
          type: 'limit',
          qty: intent.qty,
          price: intent.limitPrice,
          filledQty: qty,
          ...(qty > 0 ? { filledNotional: quote } : {}),
          ...(feeNotional === undefined ? {} : { feeNotional }),
          ...(venueOrderId === undefined ? {} : { venueOrderId }),
          createdAt: now(),
        };
      }
      if (qty <= 0) throw new Error('binance-order-not-filled');
      return {
        clientOrderId: intent.clientOrderId,
        accountId: account.id,
        instrumentId: intent.instrumentId,
        side: intent.side,
        qty,
        price: fillPrice,
        notional: quote,
        ...(feeNotional === undefined ? {} : { feeNotional }),
        at: now(),
        ...(venueOrderId === undefined ? {} : { venueOrderId }),
      };
    },

    async orderStatus(account: TradingAccount, order: RestingOrder, supplied?: Readonly<Record<string, string>>): Promise<OrderStatusView> {
      const credentials = rest.credentialsOf(account, supplied);
      if (credentials === undefined) throw new Error('binance-credentials-missing');
      const symbol = binanceSymbol(order.instrumentId);
      const body = await rest.request(account, 'GET', '/fapi/v1/order', {
        symbol,
        origClientOrderId: order.clientOrderId,
      }, credentials);
      const record = typeof body === 'object' && body !== null ? body as Record<string, unknown> : {};
      const filledQty = rest.numberField(record, 'executedQty') ?? 0;
      const averagePrice = rest.numberField(record, 'avgPrice');
      const filledNotional = rest.numberField(record, 'cumQuote')
        ?? (averagePrice === undefined ? filledQty * order.price : averagePrice * filledQty);
      const venueOrderId = typeof record['orderId'] === 'number' ? String(record['orderId']) : order.venueOrderId;
      let feeNotional: number | undefined;
      if (filledQty > 0 && venueOrderId !== undefined) {
        try {
          const trades = await rest.request(account, 'GET', '/fapi/v1/userTrades', { symbol, orderId: venueOrderId }, credentials);
          const [baseAsset = '', quoteAsset = ''] = order.instrumentId.split('/');
          feeNotional = feesFromTrades(rest.arrayOf(trades), baseAsset, quoteAsset);
        } catch {
          // 手续费只是附加信息：读不到就留空，不影响成交与终态。
          feeNotional = undefined;
        }
      }
      return {
        status: orderStatusOf(record['status']),
        filledQty,
        filledNotional,
        ...(feeNotional === undefined ? {} : { feeNotional }),
        ...(venueOrderId === undefined ? {} : { venueOrderId }),
      };
    },

    async funding(account: TradingAccount, instrumentId: string): Promise<FundingView> {
      // premiumIndex 是公开端点:不签名也能读,所以没有密钥时仍能看到资金费率。
      const symbol = binanceSymbol(instrumentId);
      const body = await rest.request(account, 'GET', '/fapi/v1/premiumIndex', { symbol });
      const record = typeof body === 'object' && body !== null ? body as Record<string, unknown> : {};
      const rate = rest.numberField(record, 'lastFundingRate');
      if (rate === undefined) throw new Error('binance-funding-unavailable');
      const markPrice = rest.numberField(record, 'markPrice');
      const nextFundingTime = rest.numberField(record, 'nextFundingTime');
      return {
        instrumentId,
        rate,
        ...(markPrice === undefined ? {} : { markPrice }),
        ...(nextFundingTime === undefined ? {} : { nextFundingTime }),
      };
    },

    async snapshot(account: TradingAccount, supplied?: Readonly<Record<string, string>>): Promise<{ cash: number; positions: readonly HoldingView[]; equity: number }> {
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
      const positions: HoldingView[] = [];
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
        const liquidationPrice = rest.numberField(position, 'liquidationPrice');
        const leverage = rest.numberField(position, 'leverage');
        const marginType = position['marginType'];
        positions.push({
          instrumentId: binanceFuturesInstrument(symbol),
          qty,
          avgPrice,
          markPrice,
          // 空头 qty 为负,但敞口是正的:notional 不跟着符号走。
          notional: Math.abs(qty) * markPrice,
          // 强平价 0 表示这个仓位没有强平风险,不画成 "0.00"。
          ...(liquidationPrice === undefined || liquidationPrice <= 0 ? {} : { liquidationPrice }),
          ...(leverage === undefined ? {} : { leverage }),
          ...(marginType === 'isolated' ? { marginMode: 'isolated' as const }
            : marginType === 'cross' ? { marginMode: 'cross' as const } : {}),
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

    async probe(account: TradingAccount, supplied?: Readonly<Record<string, string>>): Promise<{ state: 'connected' | 'read-only' | 'unauthorized' | 'unreachable'; message?: string }> {
      const credentials = rest.credentialsOf(account, supplied);
      if (credentials === undefined) return { state: 'unauthorized', message: 'binance futures credentials are not configured' };
      try {
        const accountInfo = await rest.request(account, 'GET', '/fapi/v2/account', {}, credentials);
        const info = typeof accountInfo === 'object' && accountInfo !== null ? accountInfo as Record<string, unknown> : {};
        // 与现货同一口径:只看能不能交易,提现权限不参与判定。
        if (info['canTrade'] === false) return { state: 'read-only', message: 'trading is disabled on this API key' };
        return { state: 'connected' };
      } catch (error) {
        return { state: 'unreachable', message: error instanceof Error ? error.message : 'binance futures probe failed' };
      }
    },
  };
}
