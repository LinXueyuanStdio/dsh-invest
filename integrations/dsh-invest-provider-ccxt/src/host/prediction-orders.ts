import type { OrderIntent, OrderStatusView, RestingOrder, TradingAccount, TradingExecutor } from 'dsh-invest';
import { limitIssue } from './amount.ts';
import { executionError } from './execution-error.ts';
import { numberOf, recordOf, statusOf, stringOf } from './executors.ts';
import { loadPredictionMarkets, privateRead } from './prediction-client.ts';
import type { LiveMarket } from './prediction-execution.ts';
import { predictionParams } from './prediction-order-types.ts';
import type { PredictionExchange } from './prediction.ts';
import { instrumentSpecOf, type CcxtMarket } from './venue.ts';

type Row = Record<string, unknown>;

function uncertain(venueOrderId?: string): never {
  throw Object.assign(executionError('unknown', 'ccxt-prediction-order-unconfirmed'), { venueOrderId });
}

function validate(market: LiveMarket, account: TradingAccount, intent: OrderIntent | RestingOrder) {
  if (intent.accountId !== account.id) throw executionError('unauthorized', 'ccxt-prediction-account-mismatch');
  const { venue, ticker, market: family } = intent.instrument;
  if (venue !== market.venue || (family !== undefined && family !== 'prediction') || !market.matches(ticker)) {
    throw executionError('not-covered', 'ccxt-prediction-outcome-mismatch');
  }
  return ticker;
}

async function specOf(market: LiveMarket, client: PredictionExchange, ticker: string, refresh = false) {
  const cached = client.markets;
  const markets = await loadPredictionMarkets(client, market.exchangeId, refresh);
  for (const parent of Object.values(markets)) {
    const outcome = parent.outcomes?.find((one) => one.outcome === ticker);
    if (!outcome) continue;
    if (parent.active === false || parent.resolved || outcome.active === false || (parent.expiry != null && parent.expiry <= market.now())) {
      throw executionError('rejected', 'ccxt-prediction-inactive');
    }
    if (parent.executionModel === 'amm' || (parent.quote && parent.quote !== market.currency)) {
      throw executionError('not-covered', 'ccxt-prediction-unsupported-market');
    }
    const row: CcxtMarket = {
      symbol: ticker, precision: outcome.precision ?? parent.precision, limits: parent.limits,
    };
    return { row, ...instrumentSpecOf(row, client.precisionMode) };
  }
  // 公开目录和实盘客户端各有自己的缓存，新事件可能只在公开目录刷新过。
  if (!refresh && cached) return specOf(market, client, ticker, true);
  throw executionError('not-covered', 'ccxt-prediction-outcome-missing');
}

function aligned(value: number, step?: number) {
  return !step || Math.abs(value / step - Math.round(value / step)) < 1e-7;
}

function notional(market: LiveMarket, side: string, qty: number, price: number) {
  // Kalshi 卖出可开互补仓，风险是每份 1 - price。
  return Number((qty * (market.exchangeId === 'kalshi' && side === 'sell' ? 1 - price : price)).toPrecision(15));
}

async function terms(market: LiveMarket, account: TradingAccount, intent: OrderIntent) {
  const ticker = validate(market, account, intent);
  const tif = market.orders.resolve(intent, market.now());
  if (intent.orderClass || intent.stopPrice !== undefined || intent.stopKind ||
    intent.takeProfit || intent.stopLoss || intent.protection || intent.trailingStop || intent.reduceOnly ||
    intent.leverage !== undefined || intent.notional !== undefined || intent.session !== undefined) {
    throw executionError('not-covered', 'ccxt-prediction-unsupported-order-options');
  }
  const { qty } = intent;
  const price = intent.type === 'limit' ? intent.limitPrice : intent.referencePrice;
  if (!intent.clientOrderId || !['buy', 'sell'].includes(intent.side) || !Number.isFinite(qty) || qty <= 0 ||
    !Number.isFinite(price) || price <= 0 || price >= 1) throw executionError('rejected', 'ccxt-prediction-invalid-order');
  // SX Bet 的 sell 是另押对手方，不是减持。必须明确选择要承担风险的结果。
  const stake = market.exchangeId === 'sxbet';
  if (stake && intent.side === 'sell') throw executionError('not-covered', 'ccxt-sxbet-select-opposite-outcome');
  const client = await market.client(account);
  const spec = await specOf(market, client, ticker);
  const cost = notional(market, intent.side, qty, price);
  // Opinion 的市价买入 amount 是 USDT。Limitless 和 Binance 由 CCXT 在内部换算。
  const quoteBuy = intent.type === 'market' && intent.side === 'buy' && market.exchangeId === 'opinion';
  const amount = stake || quoteBuy ? cost : qty;
  const size = stake ? cost : qty;
  const issue = limitIssue(spec.row, size, price, cost);
  if (issue) throw executionError('rejected', issue);
  const priced = intent.type === 'limit' || stake || ['kalshi', 'polymarket', 'myriad'].includes(market.exchangeId);
  if (!aligned(size, spec.stepSize) || (priced && !aligned(price, spec.tickSize))) throw executionError('rejected', 'ccxt-prediction-invalid-increment');
  return { ticker, price, qty, amount, cost, client, tif, params: predictionParams(market.exchangeId, intent, tif, cost) };
}

async function query(market: LiveMarket, client: PredictionExchange, id: string, ticker: string): Promise<Row | undefined> {
  if (market.has('fetchOrder')) return client.fetchOrder(id, ticker);
  if (market.has('fetchOrders')) return (await client.fetchOrders(ticker)).find((one) => stringOf(one, 'id') === id);
  return undefined;
}

function stakeToShares(market: LiveMarket, amount: number, price: number) {
  return market.exchangeId === 'sxbet' ? Number((amount / price).toPrecision(14)) : amount;
}

function checkIdentity(order: Row, id: string, ticker: string, side: string) {
  if (stringOf(order, 'id') !== id || (order.outcome && order.outcome !== ticker) || (order.side && order.side !== side)) uncertain();
}

// safePredictionOrder 会用限价补 cost，但不会据此补 average。缺少实际成交价时只用同订单的成交明细。
function executedCost(exchangeId: string, order: Row, filled: number) {
  if (filled === 0 || exchangeId === 'sxbet') return filled;
  const raw = recordOf(order.info);
  if (exchangeId === 'binance') return numberOf(raw, 'filledUsdtAmount');
  const average = numberOf(order, 'average');
  if (average !== undefined) return average * filled;
  if (exchangeId === 'hyperliquid') {
    const statuses = recordOf(recordOf(raw.response).data).statuses;
    const fill = Array.isArray(statuses) ? recordOf(recordOf(statuses[0]).filled) : {};
    const avgPx = numberOf(fill, 'avgPx');
    if (avgPx && stringOf(fill, 'oid') === stringOf(order, 'id')) return avgPx * filled;
  }
  return undefined;
}

async function costFromTrades(
  market: LiveMarket, client: PredictionExchange, id: string, ticker: string, side: string, filledQty: number,
) {
  let total = 0;
  let quantity = 0;
  function add(fill: Row, amountKey: string) {
    const size = numberOf(fill, amountKey);
    const price = numberOf(fill, 'price');
    if (!size || size <= 0 || !price || price <= 0 || price > 1) uncertain();
    quantity += size;
    total += size * price;
  }
  for (const trade of await client.fetchMyTrades(ticker)) {
    if (stringOf(trade, 'order') === id && (!trade.outcome || trade.outcome === ticker) && (!trade.side || trade.side === side)) {
      add(trade, 'amount');
    } else if (market.exchangeId === 'polymarket') {
      // CLOB 的顶层 order 是吃单方。一笔成交可对应多个挂单，只计本单的份额。
      const makers = recordOf(trade.info).maker_orders;
      if (!Array.isArray(makers)) continue;
      for (const maker of makers.map(recordOf)) {
        if (stringOf(maker, 'order_id') === id) add(maker, 'matched_amount');
      }
    }
  }
  if (Math.abs(quantity - filledQty) > 1e-9) uncertain();
  return total;
}

async function progress(
  market: LiveMarket, client: PredictionExchange, order: Row, id: string, ticker: string, side: string, price: number, qty: number,
  isMarket: boolean,
): Promise<OrderStatusView> {
  checkIdentity(order, id, ticker, side);
  const raw = recordOf(order.info);
  const binance = market.exchangeId === 'binance';
  const state = String(order.status).toLowerCase();
  let filled = numberOf(order, 'filled') ?? (binance ? numberOf(raw, 'filledShareQty') : undefined);
  const amount = numberOf(order, 'amount');
  const remaining = numberOf(order, 'remaining');
  if (amount !== undefined && remaining !== undefined) filled ??= amount - remaining;
  if (state === 'rejected' || (state === 'open' && market.exchangeId === 'hyperliquid')) filled ??= 0;
  if (filled === undefined || filled < 0) uncertain();
  const filledQty = stakeToShares(market, filled, price);
  const byCost = isMarket && side === 'buy' && ['binance', 'limitless', 'opinion'].includes(market.exchangeId);
  if (!byCost && filledQty > qty + 1e-9) uncertain();
  const status = statusOf(['partial', 'partially_filled'].includes(state) ? 'open' : state, filledQty, qty);
  if (status === 'unknown' || (status === 'filled' && filledQty <= 0)) uncertain();
  let cost = executedCost(market.exchangeId, order, filled);
  if (filled > 0 && !(cost && cost > 0) && market.has('fetchMyTrades')) {
    cost = await costFromTrades(market, client, id, ticker, side, filledQty);
  }
  if (cost === undefined || !Number.isFinite(cost) || (filledQty > 0 && cost <= 0) || cost > filledQty + 1e-9) uncertain();
  if (byCost && cost > price * qty + 1e-9) uncertain();
  if (!isMarket && (side === 'buy' ? cost > price * filledQty + 1e-9 : cost < price * filledQty - 1e-9)) uncertain();
  const fee = recordOf(order.fee);
  const feeNotional = fee.currency === market.currency ? numberOf(fee, 'cost') : undefined;
  return { status, filledQty, filledNotional: cost, venueOrderId: id, feeNotional };
}

async function submit(intent: OrderIntent, { client, ticker, amount, price, params }: Awaited<ReturnType<typeof terms>>) {
  try {
    return await client.createOrder(ticker, intent.type, intent.side, amount, price, params);
  } catch (error) {
    const name = error instanceof Error ? error.name : '';
    if (['InvalidOrder', 'InsufficientFunds', 'OrderNotFillable'].includes(name)) throw executionError('rejected', 'ccxt-prediction-rejected');
    if (['AuthenticationError', 'PermissionDenied'].includes(name)) throw executionError('unauthorized', 'ccxt-prediction-unauthorized');
    if (['NotSupported', 'BadSymbol'].includes(name)) throw executionError('not-covered', 'ccxt-prediction-not-supported');
    uncertain();
  }
}

export function predictionOrders(market: LiveMarket): Pick<TradingExecutor, 'place' | 'riskNotional' | 'orderForm' |
  'previewOrder' | 'orderStatus' | 'cancel' | 'openOrders'> {
  const { has, venue } = market;
  const canQuery = has('fetchOrder') || has('fetchOrders');
  // cancel 的契约没有 ticker。重启后也可用交易所订单号回查，不能把本地编号当上游编号。
  type Ref = { id: string; ticker: string; isMarket: boolean };
  const accounts = new Map<string, Map<string, Ref>>();
  function ordersOf(account: TradingAccount) {
    const key = JSON.stringify([account.id, account.connectionId]);
    let orders = accounts.get(key);
    if (!orders) {
      orders = new Map<string, Ref>();
      accounts.set(key, orders);
    }
    return orders;
  }

  return {
    riskNotional: (_ticker, side, qty, price) => notional(market, side, qty, price),
    async orderForm({ account, ticker }) {
      const spec = await specOf(market, await market.client(account), ticker);
      const stake = market.exchangeId === 'sxbet';
      return {
        currency: market.currency, entries: market.orders.entries,
        quantity: { unit: 'share', minQty: stake ? 0 : spec.minQty ?? 0, step: stake ? 0 : spec.stepSize ?? 0, minNotional: spec.minNotional },
        price: { tick: spec.tickSize }, settlement: { days: 0 }, feeds: ['ticker'],
        hints: stake ? [{ zh: '只支持买入。份数乘限价或市价参考价为 USDC 投入。', en: 'Buy only. Stake equals shares times the limit or reference price.' }]
          : ['opinion', 'binance', 'limitless'].includes(market.exchangeId)
            ? [{ zh: '市价买入按份数乘参考价确定支付金额，实际成交份数可能变化。', en: 'Market buys spend shares times the reference price. Filled shares may vary.' }] : [],
      };
    },
    async previewOrder(intent, account) {
      try {
        const { qty, price, cost } = await terms(market, account, intent);
        return { qty, price, notional: cost, issues: [] };
      } catch (error) {
        return { qty: intent.qty, price: intent.type === 'limit' ? intent.limitPrice : intent.referencePrice, notional: 0,
          issues: [error instanceof Error && error.name === 'CcxtExecutionError' ? error.message : 'ccxt-prediction-unavailable'] };
      }
    },
    async place(intent, account) {
      const request = await terms(market, account, intent);
      const { client, ticker, qty, price, tif } = request;
      const isMarket = intent.type === 'market';
      const immediate = isMarket || tif === 'IOC' || tif === 'FOK';
      // 加载市场或凭据时可能已过期。
      if (tif === 'GTD') market.orders.resolve(intent, market.now());
      const order = await submit(intent, request);
      const id = stringOf(recordOf(order), 'id');
      if (String(order?.status).toLowerCase() === 'rejected') throw executionError('rejected', 'ccxt-prediction-rejected');
      if (!id) uncertain();
      checkIdentity(order, id, ticker, intent.side);
      const common = { clientOrderId: intent.clientOrderId, accountId: account.id, instrument: intent.instrument, side: intent.side, venueOrderId: id };
      // Binance、Predict.fun 的提交回执可能只有 id。保留受理事实，后续查单确认，不重发。
      let view: OrderStatusView | undefined;
      const terminal = ['closed', 'filled', 'canceled', 'cancelled', 'expired'].includes(String(order.status).toLowerCase());
      const missingFill = terminal && (numberOf(order, 'filled') === undefined || (order.status === 'closed' && order.filled === 0));
      const confirm = !order.status || missingFill || (immediate && !terminal);
      const confirmed = confirm ? await query(market, client, id, ticker).catch(() => undefined) : order;
      if (confirmed) {
        checkIdentity(confirmed, id, ticker, intent.side);
        view = await progress(market, client, confirmed, id, ticker, intent.side, price, qty, isMarket).catch(() => undefined);
      }
      if (!view && !canQuery) uncertain(id);
      if (view && ['filled', 'canceled', 'expired', 'rejected'].includes(view.status)) {
        ordersOf(account).delete(intent.clientOrderId);
        if (!view.filledQty) throw executionError('rejected', 'ccxt-prediction-not-filled');
        return { ...common, qty: view.filledQty, price: view.filledNotional / view.filledQty,
          notional: view.filledNotional, feeNotional: view.feeNotional, at: market.now() };
      }
      ordersOf(account).set(intent.clientOrderId, { id, ticker, isMarket });
      // 即时单的成交尚未证实时只留上游编号查证，不能把未成交部分挂成 GTC。
      if (immediate) uncertain(id);
      return { ...common, resting: true, type: 'limit', timeInForce: tif ?? 'GTC', qty, price, createdAt: market.now(),
        ...(tif === 'GTD' ? { expiresAt: intent.expiresAt } : {}),
        ...(intent.postOnly ? { postOnly: true } : {}),
        filledQty: view?.filledQty ?? 0, filledNotional: view?.filledNotional ?? 0, feeNotional: view?.feeNotional } satisfies RestingOrder;
    },
    ...(canQuery ? {
      async orderStatus(account: TradingAccount, order: RestingOrder) {
        const ticker = validate(market, account, order);
        const client = await market.client(account);
        const known = ordersOf(account);
        const ref = order.clientOrderId;
        const cached = known.get(ref);
        const id = order.venueOrderId ?? cached?.id;
        if (cached && (cached.id !== id || cached.ticker !== ticker)) uncertain();
        if (!id) uncertain();
        await loadPredictionMarkets(client, market.exchangeId);
        try {
          const row = await query(market, client, id, ticker);
          if (!row) uncertain();
          const isMarket = cached?.isMarket ?? (row.type === 'market' || order.type === 'market');
          const view = await progress(market, client, row, id, ticker, order.side, order.price, order.qty, isMarket);
          if (view.filledQty < order.filledQty || view.filledNotional < (order.filledNotional ?? 0)) uncertain();
          if (view.status !== 'open' && view.status !== 'partial') known.delete(ref);
          else known.set(ref, { id, ticker, isMarket });
          return view;
        } catch { uncertain(); }
      },
    } : {}),
    ...(has('fetchOpenOrders') ? {
      async openOrders(account: TradingAccount) {
        const client = await market.client(account);
        await loadPredictionMarkets(client, market.exchangeId);
        const known = ordersOf(account);
        const localIds = new Map([...known].map(([local, ref]) => [ref.id, local]));
        const rows: Row[] = [];
        if (market.exchangeId === 'limitless') {
          // Limitless 不支持全账户查询。逐个查询本连接跟踪的结果，按订单号去重。
          for (const ticker of new Set([...known.values()].map((ref) => ref.ticker))) {
            rows.push(...await privateRead(() => client.fetchOpenOrders(ticker)));
          }
        } else rows.push(...await privateRead(() => client.fetchOpenOrders()));
        const seen = new Set<string>();
        return rows.flatMap((row) => {
          const venueOrderId = stringOf(row, 'id');
          const ticker = stringOf(row, 'outcome');
          if (!venueOrderId || !ticker || !market.matches(ticker) || seen.has(venueOrderId)) return [];
          seen.add(venueOrderId);
          const price = numberOf(row, 'price');
          const raw = recordOf(row.info);
          const amount = numberOf(row, 'amount') ?? numberOf(raw, 'makerShareQty');
          const filled = numberOf(row, 'filled') ?? numberOf(raw, 'filledShareQty');
          const shares = (value?: number) => value === undefined || !price ? undefined : stakeToShares(market, value, price);
          return [{ clientOrderId: localIds.get(venueOrderId), venueOrderId,
            instrument: { venue, ticker, market: 'prediction' }, side: stringOf(row, 'side'), type: stringOf(row, 'type'), price,
            qty: shares(amount), filledQty: shares(filled) ?? 0, status: 'venue' }];
        });
      },
    } : {}),
    ...(has('cancelOrder') ? {
      async cancel(account: TradingAccount, clientOrderId: string, venueOrderId?: string) {
        const client = await market.client(account);
        const known = ordersOf(account);
        const cached = known.get(clientOrderId);
        if (cached && venueOrderId && cached.id !== venueOrderId) throw executionError('rejected', 'ccxt-prediction-order-mismatch');
        const id = venueOrderId ?? cached?.id;
        if (!id) return false;
        let ticker = cached?.ticker;
        if (!ticker && market.exchangeId === 'hyperliquid') {
          await loadPredictionMarkets(client, market.exchangeId);
          const row = await privateRead(() => client.fetchOrder(id));
          if (stringOf(row, 'id') !== id) return false;
          ticker = stringOf(row, 'outcome');
          if (!ticker || !market.matches(ticker)) return false;
        }
        try {
          const response = await client.cancelOrder(id, ticker);
          if (stringOf(response, 'id') !== id || !['canceled', 'cancelled'].includes(String(response.status))) return false;
          known.delete(clientOrderId);
          return true;
        } catch { uncertain(); }
      },
    } : {}),
  };
}
