import type { OrderIntent, OrderStatusView, TradingAccount } from 'dsh-invest';
import { formatStep, type BinanceRest, type BinanceCredentials, type SymbolFilters } from './binance-rest.ts';
import { executionError } from './execution-error.ts';

/** 有触发条件（含追踪）。 */
export const conditionalOrder = (intent: OrderIntent): boolean =>
  (Number.isFinite(intent.stopPrice) && (intent.stopPrice ?? 0) > 0) || intent.trailingStop !== undefined;

/** 人读类型；与核心的 orderEntryTypeOf 同义。 */
function entryTypeOf(intent: OrderIntent): string {
  if (intent.trailingStop !== undefined) return 'trailing-stop';
  const trigger = Number.isFinite(intent.stopPrice) && (intent.stopPrice ?? 0) > 0;
  if (intent.type === 'market') {
    if (!trigger) return 'market';
    return intent.stopKind === 'take-profit' ? 'take-profit-market' : 'stop-market';
  }
  if (!trigger) return 'limit';
  return intent.stopKind === 'take-profit' ? 'take-profit-limit' : 'stop-limit';
}

/**
 * 条件单（`algoStatus`）折成核心认的状态。
 *
 * `TRIGGERED` 不等于成交：触发之后真正撮合的是它派生出的那张普通单
 * （`actualOrderId`）。所以这里只把「还没触发」和「已失去」两类说清楚，
 * `TRIGGERED` 交给调用方按 `actualOrderId` 去查真实成交 —— 猜一个 `filled`
 * 会在触发但没成交时把账本提前关掉。
 */
export function algoStatusOf(raw: unknown): OrderStatusView['status'] {
  switch (raw) {
    case 'NEW':
      return 'open';
    case 'CANCELED':
      return 'canceled';
    case 'EXPIRED':
      return 'expired';
    case 'REJECTED':
      return 'rejected';
    default:
      return 'unknown';
  }
}

/**
 * 把一条条件单映射成「交易所挂单行」的形状。
 *
 * 核心的 `venueOrderViewOf` 只认 `clientOrderId` / `side` / `origQty` / `price` /
 * `executedQty` / `orderId`，而条件单用的是 `clientAlgoId` / `quantity` /
 * `triggerPrice` / `algoId`。不归一化的话，**交易所侧真实存在的止损单在界面上
 * 是隐形的**，而账本会把它当成从未存在过的鬼单。
 */
export function algoOrderRow(row: Record<string, unknown>): Record<string, unknown> {
  return {
    ...row,
    clientOrderId: row['clientAlgoId'],
    orderId: row['algoId'],
    status: 'NEW',
    type: row['orderType'],
    origQty: row['quantity'],
    price: row['price'],
    stopPrice: row['triggerPrice'],
    ...(row['workingType'] === 'MARK_PRICE' ? { triggerSource: 'mark' }
      : row['workingType'] === 'CONTRACT_PRICE' ? { triggerSource: 'last' } : {}),
    executedQty: '0',
  };
}

export async function placeConditionalOrder(input: {
  api: '/fapi/v1' | '/dapi/v1';
  rest: BinanceRest;
  account: TradingAccount;
  credentials: BinanceCredentials;
  intent: OrderIntent;
  filters: SymbolFilters;
  symbol: string;
  quantity: string;
  price: string;
  positionSide?: string;
  now: () => number;
}) {
  const { api, rest, account, credentials, intent, filters, symbol, quantity, price, positionSide, now } = input;
  const referencePrice = intent.type === 'limit' ? intent.limitPrice : intent.referencePrice;
  const triggerPrice = Number.isFinite(intent.stopPrice) && (intent.stopPrice ?? 0) > 0
    ? formatStep(intent.stopPrice!, filters.tickSize)
    : undefined;
  const algoType = intent.trailingStop !== undefined
    ? 'TRAILING_STOP_MARKET'
    : intent.type === 'limit'
      ? (intent.stopKind === 'take-profit' ? 'TAKE_PROFIT' : 'STOP')
      : (intent.stopKind === 'take-profit' ? 'TAKE_PROFIT_MARKET' : 'STOP_MARKET');
  if (intent.trailingStop === undefined && triggerPrice === undefined) {
    throw executionError('rejected', 'binance-trigger-price-required');
  }
  if (intent.trailingStop !== undefined && (intent.trailingStop.percent <= 0 || intent.trailingStop.percent > 20)) {
    throw executionError('rejected', 'binance-trailing-percent-invalid');
  }
  const timeInForce = intent.postOnly === true ? 'GTX' : (intent.timeInForce ?? 'GTC');
  const accepted = await rest.request(account, 'POST', api + '/algoOrder', {
    algoType: 'CONDITIONAL',
    symbol,
    side: intent.side.toUpperCase(),
    type: algoType,
    quantity,
    ...(intent.trailingStop === undefined ? {} : {
      callbackRate: String(intent.trailingStop.percent),
      ...(intent.trailingStop.activationPrice === undefined
        ? {}
        : { activatePrice: formatStep(intent.trailingStop.activationPrice, filters.tickSize) }),
    }),
    ...(intent.type === 'limit'
      ? { timeInForce, price }
      : intent.trailingStop ? {} : { priceProtect: 'TRUE' }),
    ...(triggerPrice === undefined ? {} : { triggerPrice }),
    workingType: intent.protection?.triggerSource === 'last' ? 'CONTRACT_PRICE' : 'MARK_PRICE',
    clientAlgoId: intent.clientOrderId,
    newOrderRespType: 'ACK',
    ...(positionSide === undefined ? {} : { positionSide }),
    ...(intent.reduceOnly === true && positionSide === undefined ? { reduceOnly: 'true' } : {}),
  }, credentials);
  const algo = typeof accepted === 'object' && accepted !== null ? accepted as Record<string, unknown> : {};
  const algoId = algo['algoId'] == null ? undefined : String(algo['algoId']);
  if (!algoId || ['REJECTED', 'EXPIRED', 'CANCELED'].includes(String(algo['algoStatus']))) {
    throw executionError(algoId ? 'rejected' : 'unknown', 'binance-algo-order-unconfirmed');
  }
  return {
    resting: true as const,
    clientOrderId: intent.clientOrderId,
    accountId: account.id,
    instrument: intent.instrument,
    side: intent.side,
    type: intent.type,
    entryType: entryTypeOf(intent),
    qty: intent.qty,
    price: intent.type === 'limit' ? referencePrice : (triggerPrice === undefined ? referencePrice : Number(triggerPrice)),
    ...(triggerPrice === undefined ? {} : { triggerPrice: Number(triggerPrice) }),
    ...(intent.timeInForce === undefined ? {} : { timeInForce: intent.timeInForce }),
    ...(intent.postOnly === true ? { postOnly: true } : {}),
    ...(intent.trailingStop === undefined ? {} : { trailingStop: intent.trailingStop }),
    filledQty: 0,
    ...(algoId === undefined ? {} : { venueOrderId: algoId }),
    createdAt: now(),
  };
}
