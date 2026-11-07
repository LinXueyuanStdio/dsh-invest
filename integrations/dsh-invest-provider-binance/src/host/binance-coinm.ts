/**
 * Binance COIN-M 永续执行器(`dapi`)。
 *
 * 与 USDⓈ-M 执行器共用 {@link ./binance-rest.ts} 的签名、凭据、过滤器与订单状态映射,
 * 但协议本身是另一套:
 *   · 端点前缀 `/dapi/v1`;live 是 `https://dapi.binance.com`,testnet 与 USDⓈ-M
 *     测试网**共用** `https://testnet.binancefuture.com` 主机,靠 `/dapi` 前缀区分;
 *   · 账户快照是 `/dapi/v1/account`,返回 `assets[]` 与 `positions[]`,没有
 *     USDT-M 的 `totalWalletBalance` / `totalMarginBalance` 顶层汇总;
 *   · 数量按「张」计,`positionAmt` 也是有符号的张数;名义价值要乘 exchangeInfo
 *     的 `contractSize`(每张多少 USD),不是 `qty * markPrice`;
 *   · 仓位没有 markPrice/强平价,这些在 `/dapi/v1/positionRisk` 里。
 *
 * 刻意**不支持**条件单/止损单:COIN-M 把它们放在 `/dapi/v1/algoOrder`(CM 迁移后
 * `/dapi/v1/order` 也不再接受 `STOP*`)。核心今天没有 COIN-M 条件单的账本语义,
 * 所以带 `stopPrice` 的单会明确拒绝(`binance-coinm-conditional-unsupported`),
 * 不假装发出去,也不把条件单混进普通挂单列表。
 *
 * 凭据用独立的 `BINANCE_COINM*` 前缀,不与 USDT-M 的 `BINANCE_FUTURES*` 混用。
 *
 * @module dsh-invest/host/trading/binance-coinm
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
  createBinanceRest,
  credentialPrefixOf,
  feesFromTrades,
  formatStep,
  orderStatusOf,
  type BinanceCredentials,
  type BinanceFetch,
  type CredentialPrefixDefaults,
  type SymbolFilters,
} from './binance-rest.ts';

/** 订单的参考价(与核心 `shared/trading` 的同类函数同义)。 */
const orderPrice = (intent: OrderIntent): number =>
  intent.type === 'limit' ? intent.limitPrice : intent.referencePrice;

/** 正式环境 COIN-M origin。 */
const LIVE_BASE = 'https://dapi.binance.com';
/**
 * COIN-M 测试网 origin。
 *
 * 币安没有单独的 COIN-M 测试网主机:USDⓈ-M 与 COIN-M 共用
 * `testnet.binancefuture.com`,路径分别是 `/fapi/v1` 与 `/dapi/v1`。
 * 这里显式保留同一个常量,避免有人误改成 `testnet.binance.vision`(那是现货)。
 */
const TESTNET_BASE = 'https://testnet.binancefuture.com';

/** COIN-M 的出厂环境变量前缀,与 USDT-M / 现货各一套。 */
const COINM_PREFIXES: CredentialPrefixDefaults = {
  live: 'BINANCE_COINM',
  testnet: 'BINANCE_COINM_TESTNET',
};

/** 从账户里找凭据前缀。 */
export function binanceCoinmCredentialPrefix(account: TradingAccount): string {
  return credentialPrefixOf(account, COINM_PREFIXES);
}

/** DAPI 的原生合约符号(已经带 `_PERP` / `_YYMMDD` 时原样保留)。 */
const DAPI_SYMBOL = /^[A-Z0-9]+_(?:PERP|\d{6})$/;

/**
 * 把核心/ccxt 的标折成 DAPI 合约符号。
 *
 * ccxt 的 binancecoinm 用 `BTC/USD:BTC`(永续)与 `BTC/USD:BTC-250328`(交割);
 * DAPI 用 `BTCUSD_PERP` / `BTCUSD_250328`。这里也接受已经写好的 DAPI 符号,
 * 避免调用方还得判断当前是哪一种。
 */
export function binanceCoinmSymbol(instrumentId: string): string {
  const stripped = instrumentId.replace(/^[A-Za-z0-9_-]+:/, '').trim().toUpperCase();
  if (stripped === '') return '';
  if (DAPI_SYMBOL.test(stripped)) return stripped;
  const [pair = '', settle = ''] = stripped.split(':');
  const compact = pair.replace(/[/_-]/g, '');
  if (compact === '') return stripped;
  const [, expiry] = settle.split('-');
  return expiry === undefined || expiry === '' ? `${compact}_PERP` : `${compact}_${expiry}`;
}

/**
 * DAPI 合约符号折回 venue 用的标的:`BTCUSD_PERP` → `BTC/USD:BTC`。
 *
 * 与 ccxt 的 binancecoinm 约定一致(结算币是基础币);认不出的符号原样返回,
 * 不编一个看似合理的 base/quote。
 */
export function binanceCoinmInstrument(symbol: string): string {
  const match = /^(.*)USD(?:_(PERP|\d{6}))?$/.exec(symbol.toUpperCase());
  const base = match?.[1] ?? '';
  if (base === '') return symbol;
  const expiry = match?.[2];
  return `${base}/USD:${base}${expiry === undefined || expiry === 'PERP' ? '' : `-${expiry}`}`;
}

/** 从一个标的拆出基础币/计价币/结算币,给手续费折算用。 */
function coinmAssetsOf(instrumentId: string): { base: string; quote: string; settle: string } {
  const canonical = binanceCoinmInstrument(binanceCoinmSymbol(instrumentId));
  const [pair = '', rawSettle = ''] = canonical.split(':');
  const [base = '', quote = ''] = pair.split('/');
  const settle = rawSettle.split('-')[0] ?? base;
  return { base, quote, settle: settle === '' ? base : settle };
}

/** 名义价值:COIN-M 的数量是「张」,一张的 USD 价值来自 exchangeInfo。 */
function coinmNotional(contracts: number, markPrice: number, contractSize: number | undefined): number {
  return Math.abs(contracts) * (contractSize ?? markPrice);
}

/** 构造参数。 */
export interface BinanceCoinmExecutorOptions {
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

/**
 * 造一个 Binance COIN-M 永续执行器。
 * @param options - 注入点;生产环境用默认值。
 * @returns 执行器。
 */
export function createBinanceCoinmExecutor(options: BinanceCoinmExecutorOptions = {}): TradingExecutor {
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
    credentialPrefixOf: binanceCoinmCredentialPrefix,
  });

  /*
   * 杠杆/保证金/持仓模式只需在变化时对齐一次:每单都发三条 POST 会把延迟翻倍,
   * 而交易所对「已经是这个设置」的请求会回 -4046 / -4059,那不是错误。
   */
  const applied = new Map<string, string>();
  const leverageCaps = new Map<string, number | undefined>();

  async function leverageCapOf(
    account: TradingAccount,
    credentials: BinanceCredentials,
    symbol: string,
  ): Promise<number | undefined> {
    const key = `${account.id}:${symbol}`;
    if (leverageCaps.has(key)) return leverageCaps.get(key);
    let cap: number | undefined;
    try {
      const body = await rest.request(account, 'GET', '/dapi/v1/leverageBracket', { symbol }, credentials);
      const rows = Array.isArray(body) ? body : [];
      const row = rows.find((item): item is Record<string, unknown> => typeof item === 'object' && item !== null
        && String(item['symbol'] ?? '').toUpperCase() === symbol);
      const brackets = Array.isArray(row?.['brackets']) ? row['brackets'] as unknown[] : [];
      const first = brackets.find((item): item is Record<string, unknown> => typeof item === 'object' && item !== null);
      cap = first === undefined ? undefined : rest.numberField(first, 'initialLeverage');
    } catch {
      // 读不到档位就按账户设定发,让交易所自己判 —— 不能因此阻断下单。
      cap = undefined;
    }
    leverageCaps.set(key, cap);
    return cap;
  }

  async function alignAccount(
    account: TradingAccount,
    credentials: BinanceCredentials,
    symbol: string,
    requestedLeverage?: number,
  ): Promise<void> {
    if (requestedLeverage === undefined && account.marginMode === undefined && account.positionMode === undefined) return;
    const cap = requestedLeverage === undefined ? undefined : await leverageCapOf(account, credentials, symbol);
    const leverage = requestedLeverage === undefined ? undefined : Math.min(requestedLeverage, cap ?? requestedLeverage);
    const signature = `${leverage ?? ''}:${account.marginMode ?? ''}:${account.positionMode ?? ''}`;
    const key = `${account.id}:${symbol}`;
    if (applied.get(key) === signature) return;
    if (account.positionMode !== undefined) {
      try {
        await rest.request(account, 'POST', '/dapi/v1/positionSide/dual', {
          dualSidePosition: account.positionMode === 'hedge' ? 'true' : 'false',
        }, credentials);
      } catch (error) {
        const message = error instanceof Error ? error.message : '';
        if (!message.includes('binance-error--4059') && !message.includes('binance-error--4046')) throw error;
      }
    }
    if (account.marginMode !== undefined) {
      try {
        await rest.request(account, 'POST', '/dapi/v1/marginType', {
          symbol,
          marginType: account.marginMode === 'isolated' ? 'ISOLATED' : 'CROSSED',
        }, credentials);
      } catch (error) {
        const message = error instanceof Error ? error.message : '';
        if (!message.includes('binance-error--4046')) throw error;
      }
    }
    if (leverage !== undefined) {
      await rest.request(account, 'POST', '/dapi/v1/leverage', {
        symbol,
        leverage: String(leverage),
      }, credentials);
    }
    applied.set(key, signature);
  }

  /** 读一次仓位风险;失败不影响账户快照的其余部分。 */
  async function positionRiskOf(
    account: TradingAccount,
    credentials: BinanceCredentials,
  ): Promise<Record<string, unknown>[]> {
    try {
      return rest.arrayOf(await rest.request(account, 'GET', '/dapi/v1/positionRisk', {}, credentials));
    } catch {
      return [];
    }
  }

  return {
    id: 'binancecoinm',
    modes: ['testnet', 'live'],
    market: 'perp',
    orderTypes: ['limit', 'market'],
    venue: 'binancecoinm',
    credentialFields: [
      { key: 'apiKey', label: 'API Key', required: true },
      { key: 'apiSecret', label: 'API Secret', secret: true, required: true },
    ],

    async place(intent: OrderIntent, account: TradingAccount, supplied?: Readonly<Record<string, string>>): Promise<unknown> {
      const credentials = rest.credentialsOf(account, supplied);
      if (credentials === undefined) throw new Error('binance-credentials-missing');
      /*
       * COIN-M 的条件单在另一本账上(CM 迁移后 `/dapi/v1/order` 也拒 `STOP*`)。
       * 核心没有 COIN-M 条件单的账本模型,所以这里明确拒绝,而不是把 `stopPrice`
       * 丢掉后发一张普通限价单 —— 那会让用户以为止损已经挂上了。
       */
      if (intent.type === 'limit' && Number.isFinite(intent.stopPrice) && (intent.stopPrice ?? 0) > 0) {
        throw new Error('binance-coinm-conditional-unsupported');
      }
      const symbol = binanceCoinmSymbol(intent.instrumentId);
      if (symbol === '') throw new Error('binance-coinm-symbol-missing');
      const filters = await rest.filtersFor(account, symbol, '/dapi/v1/exchangeInfo');
      const stepSize = intent.type === 'market' ? filters.marketStepSize ?? filters.stepSize : filters.stepSize;
      const minQty = intent.type === 'market' ? filters.marketMinQty ?? filters.minQty : filters.minQty;
      const quantity = formatStep(intent.qty, stepSize);
      const referencePrice = orderPrice(intent);
      const price = formatStep(referencePrice, filters.tickSize);
      if (Number(quantity) <= 0) throw new Error('binance-order-too-small');
      if (minQty !== undefined && Number(quantity) < minQty) throw new Error('binance-order-too-small');
      if (filters.minNotional !== undefined) {
        // 数量是张数;名义价值 = 张数 × 每张 USD,不是 张数 × 币价。
        const notional = filters.contractSize === undefined
          ? Number(quantity) * Number(price)
          : Number(quantity) * filters.contractSize;
        if (notional < filters.minNotional) throw new Error('binance-order-too-small');
      }
      await alignAccount(account, credentials, symbol, intent.leverage ?? account.leverage);
      const positionSide = account.positionMode === 'hedge'
        ? (intent.reduceOnly === true
          ? (intent.side === 'sell' ? 'LONG' : 'SHORT')
          : (intent.side === 'buy' ? 'LONG' : 'SHORT'))
        : undefined;
      const body = await rest.request(account, 'POST', '/dapi/v1/order', intent.type === 'market'
        ? {
          symbol,
          side: intent.side.toUpperCase(),
          type: 'MARKET',
          quantity,
          newClientOrderId: intent.clientOrderId,
          // COIN-M 的 RESULT 才会带 cumBase/avgPrice;ACK 只有 orderId。
          newOrderRespType: 'RESULT',
          ...(positionSide === undefined ? {} : { positionSide }),
          ...(intent.reduceOnly === true && positionSide === undefined ? { reduceOnly: 'true' } : {}),
        }
        : {
          symbol,
          side: intent.side.toUpperCase(),
          type: 'LIMIT',
          timeInForce: 'GTC',
          quantity,
          price,
          newClientOrderId: intent.clientOrderId,
          newOrderRespType: 'RESULT',
          ...(positionSide === undefined ? {} : { positionSide }),
          ...(intent.reduceOnly === true && positionSide === undefined ? { reduceOnly: 'true' } : {}),
        }, credentials);
      const record = typeof body === 'object' && body !== null ? body as Record<string, unknown> : {};
      const qty = rest.numberField(record, 'executedQty') ?? 0;
      const averagePrice = rest.numberField(record, 'avgPrice');
      const cumBase = rest.numberField(record, 'cumBase');
      /*
       * COIN-M 的「成交额」有两种口径:
       *   · cumBase 是成交的基础币数量(BTC),乘 avgPrice(USD/BTC)才是 USD 名义;
       *   · executedQty 是张数,乘 contractSize(USD/张)也是 USD 名义。
       * 先认 cumBase×avgPrice,再退到 contractSize;两者都没有时才退回参考价,
       * 不在这里假装读到了真实成交额。
       */
      const quote = (cumBase !== undefined && averagePrice !== undefined ? cumBase * averagePrice : undefined)
        ?? (filters.contractSize === undefined ? undefined : qty * filters.contractSize)
        ?? qty * referencePrice;
      const fillPrice = averagePrice ?? referencePrice;
      const { base, quote: quoteAsset } = coinmAssetsOf(intent.instrumentId);
      const fills = Array.isArray(record['fills']) ? record['fills'] : [];
      const feeNotional = feesFromTrades(
        fills.filter((row): row is Record<string, unknown> => typeof row === 'object' && row !== null),
        base,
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
      const symbol = binanceCoinmSymbol(order.instrumentId);
      const body = await rest.request(account, 'GET', '/dapi/v1/order', {
        symbol,
        origClientOrderId: order.clientOrderId,
      }, credentials);
      const record = typeof body === 'object' && body !== null ? body as Record<string, unknown> : {};
      const filledQty = rest.numberField(record, 'executedQty') ?? 0;
      const averagePrice = rest.numberField(record, 'avgPrice');
      const cumBase = rest.numberField(record, 'cumBase');
      let contractSize: number | undefined;
      if (filledQty > 0 && (cumBase === undefined || averagePrice === undefined)) {
        const filters = await rest.filtersFor(account, symbol, '/dapi/v1/exchangeInfo').catch(() => undefined as SymbolFilters | undefined);
        contractSize = filters?.contractSize;
      }
      const filledNotional = (cumBase !== undefined && averagePrice !== undefined ? cumBase * averagePrice : undefined)
        ?? (contractSize === undefined ? undefined : filledQty * contractSize)
        ?? filledQty * order.price;
      const venueOrderId = typeof record['orderId'] === 'number' ? String(record['orderId']) : order.venueOrderId;
      let feeNotional: number | undefined;
      if (filledQty > 0 && venueOrderId !== undefined) {
        try {
          const trades = await rest.request(account, 'GET', '/dapi/v1/userTrades', { symbol, orderId: venueOrderId }, credentials);
          const { base, quote } = coinmAssetsOf(order.instrumentId);
          feeNotional = feesFromTrades(rest.arrayOf(trades), base, quote);
        } catch {
          // 手续费只是附加信息:读不到就留空,不影响成交与终态。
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
      const symbol = binanceCoinmSymbol(instrumentId);
      const body = await rest.request(account, 'GET', '/dapi/v1/premiumIndex', { symbol });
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
      const body = await rest.request(account, 'GET', '/dapi/v1/account', {}, credentials);
      const record = typeof body === 'object' && body !== null ? body as Record<string, unknown> : {};
      /*
       * COIN-M 账户按资产分账(assets[]),没有 USDⓈ-M 的顶层 totalWalletBalance。
       * 核心的现金/权益是单标量,这里优先读顶层汇总(如果交易所哪天给了),否则
       * 对 assets[] 求和。多资产账户的求和不是严格 USD 口径 —— 但这是现有契约
       * 能表达的全部;读不到就留 0,不回落到 paper 的 10_000。
       */
      const assets = rest.rowsOf(record, 'assets');
      const assetCash = assets.reduce((sum, row) => sum + (rest.numberField(row, 'walletBalance') ?? 0), 0);
      const assetMargin = assets.reduce((sum, row) => sum + (rest.numberField(row, 'marginBalance') ?? 0), 0);
      const cash = rest.numberField(record, 'totalWalletBalance') ?? (assets.length === 0 ? 0 : assetCash);
      const equity = rest.numberField(record, 'totalMarginBalance')
        ?? (assets.length === 0
          ? cash + (rest.numberField(record, 'totalUnrealizedProfit') ?? 0)
          : assetMargin);
      const risks = await positionRiskOf(account, credentials);
      const riskByKey = new Map<string, Record<string, unknown>>();
      for (const risk of risks) {
        const symbol = typeof risk['symbol'] === 'string' ? risk['symbol'] : '';
        if (symbol === '') continue;
        const side = typeof risk['positionSide'] === 'string' ? risk['positionSide'] : 'BOTH';
        riskByKey.set(`${symbol}:${side}`, risk);
        if (!riskByKey.has(symbol)) riskByKey.set(symbol, risk);
      }
      const rows = Array.isArray(record['positions']) ? record['positions'] : [];
      const positions: HoldingView[] = [];
      for (const row of rows) {
        if (positions.length >= maxPositions) break;
        if (typeof row !== 'object' || row === null) continue;
        const position = row as Record<string, unknown>;
        const symbol = typeof position['symbol'] === 'string' ? position['symbol'] : '';
        const qty = rest.numberField(position, 'positionAmt') ?? 0;
        // 空仓的 positionAmt 是 0;它们不是「持仓」。
        if (symbol === '' || qty === 0) continue;
        const side = typeof position['positionSide'] === 'string' ? position['positionSide'] : 'BOTH';
        const risk = riskByKey.get(`${symbol}:${side}`) ?? riskByKey.get(symbol);
        const avgPrice = rest.numberField(position, 'entryPrice') ?? 0;
        const markPrice = (risk === undefined ? undefined : rest.numberField(risk, 'markPrice'))
          ?? rest.numberField(position, 'markPrice')
          ?? avgPrice;
        const liquidationPrice = (risk === undefined ? undefined : rest.numberField(risk, 'liquidationPrice'))
          ?? rest.numberField(position, 'liquidationPrice');
        const leverage = (risk === undefined ? undefined : rest.numberField(risk, 'leverage'))
          ?? rest.numberField(position, 'leverage');
        const marginType = risk?.['marginType'] ?? position['marginType'];
        const filters = await rest.filtersFor(account, symbol, '/dapi/v1/exchangeInfo').catch(() => undefined as SymbolFilters | undefined);
        positions.push({
          instrumentId: binanceCoinmInstrument(symbol),
          qty,
          avgPrice,
          markPrice,
          // 张数 × 每张 USD 才是名义价值;没有 contractSize 时退回 markPrice,
          // 与 USDⓈ-M 的口径一致,但只是降级值。
          notional: coinmNotional(qty, markPrice, filters?.contractSize),
          // 强平价 0 表示这个仓位没有强平风险,不画成 "0.00"。
          ...(liquidationPrice === undefined || liquidationPrice <= 0 ? {} : { liquidationPrice }),
          ...(leverage === undefined ? {} : { leverage }),
          ...(typeof position['isolated'] === 'boolean'
            ? { marginMode: position['isolated'] ? 'isolated' as const : 'cross' as const }
            : marginType === 'isolated' ? { marginMode: 'isolated' as const }
              : marginType === 'cross' ? { marginMode: 'cross' as const } : {}),
        });
      }
      return { cash, equity, positions };
    },

    async openOrders(account: TradingAccount, supplied?: Readonly<Record<string, string>>): Promise<readonly unknown[]> {
      const credentials = rest.credentialsOf(account, supplied);
      if (credentials === undefined) throw new Error('binance-credentials-missing');
      // COIN-M 的 openOrders 也是裸数组;条件单不在这个账上(本执行器不支持)。
      return rest.arrayOf(await rest.request(account, 'GET', '/dapi/v1/openOrders', {}, credentials));
    },

    async cancel(account: TradingAccount, clientOrderId: string, supplied?: Readonly<Record<string, string>>): Promise<boolean> {
      const credentials = rest.credentialsOf(account, supplied);
      if (credentials === undefined) throw new Error('binance-credentials-missing');
      const open = rest.arrayOf(await rest.request(account, 'GET', '/dapi/v1/openOrders', {}, credentials));
      const order = open.find((row) => row['clientOrderId'] === clientOrderId);
      if (order === undefined || typeof order['symbol'] !== 'string') return false;
      await rest.request(account, 'DELETE', '/dapi/v1/order', {
        symbol: order['symbol'],
        origClientOrderId: clientOrderId,
      }, credentials);
      return true;
    },

    async reconcile(account: TradingAccount, supplied?: Readonly<Record<string, string>>): Promise<{ ok: boolean; message?: string }> {
      const credentials = rest.credentialsOf(account, supplied);
      if (credentials === undefined) return { ok: false, message: 'binance coinm credentials are not configured' };
      try {
        await rest.request(account, 'GET', '/dapi/v1/account', {}, credentials);
        return { ok: true };
      } catch (error) {
        return { ok: false, message: error instanceof Error ? error.message : 'binance coinm reconcile failed' };
      }
    },

    async probe(account: TradingAccount, supplied?: Readonly<Record<string, string>>): Promise<{ state: 'connected' | 'read-only' | 'unauthorized' | 'unreachable'; message?: string }> {
      const credentials = rest.credentialsOf(account, supplied);
      if (credentials === undefined) return { state: 'unauthorized', message: 'binance coinm credentials are not configured' };
      try {
        const accountInfo = await rest.request(account, 'GET', '/dapi/v1/account', {}, credentials);
        const info = typeof accountInfo === 'object' && accountInfo !== null ? accountInfo as Record<string, unknown> : {};
        // 与现货/USDⓈ-M 同一口径:只看能不能交易,提现权限不参与判定。
        if (info['canTrade'] === false) return { state: 'read-only', message: 'trading is disabled on this API key' };
        return { state: 'connected' };
      } catch (error) {
        return { state: 'unreachable', message: error instanceof Error ? error.message : 'binance coinm probe failed' };
      }
    },
  };
}
