import { createHash } from 'node:crypto';
import type { OrderForm, OrderIntent, TradingExecutor } from 'dsh-invest';
import { hasFlag } from './discovery.ts';
import { recordOf } from './executors.ts';
import { executionError } from './execution-error.ts';
import type { PredictionExchange } from './prediction.ts';

type Immediate = 'IOC' | 'FOK';
type Tif = 'GTC' | 'GTD' | Immediate;
interface Policy {
  limit: readonly Tif[];
  postOnly?: boolean;
  // 必须有已验证的参数映射，不能让交易所忽略未知字段后挂成无期限订单。
  expiry?: (seconds: number) => Record<string, unknown>;
  minExpirySeconds?: number;
  // undefined 不支持；空数组只使用平台默认撮合，不向交易所传有效期。
  market?: readonly Immediate[];
}

const gtd = (seconds: number) => ({ timeInForce: 'GTD', expiration: String(seconds) });

// CCXT 4.5.98 预测适配器的 has.createMarketOrder / createLimitOrder 指便利方法，
// 均继承 false。以下是各自 createOrder 的 type 和 params.timeInForce 语义。
// 首项为默认值；不把带到期时间的 GTD 当成 DAY，也不把只挂单 ALO 当成 GTC。
const CREATE_ORDER: Readonly<Record<string, Policy>> = {
  binance:     { limit: ['GTC'], market: ['FOK'] },
  hyperliquid: { limit: ['GTC', 'IOC'], market: ['IOC'], postOnly: true },
  kalshi:      { expiry: seconds => ({ expiration_time: seconds }), limit: ['GTC', 'IOC', 'FOK'], market: ['IOC', 'FOK'] },
  limitless:   { limit: ['GTC', 'IOC'], market: ['FOK'], postOnly: true },
  myriad:      { expiry: gtd, limit: ['GTC', 'IOC', 'FOK'], market: ['FOK', 'IOC'], postOnly: true },
  opinion:     { limit: ['GTC'], market: [], postOnly: true },
  // Polymarket 提前 60 秒停止撮合，提交时签名期限需至少 180 秒。
  // https://docs.polymarket.com/trading/place-orders
  polymarket:  { expiry: seconds => gtd(seconds + 60), minExpirySeconds: 120, limit: ['GTC', 'IOC', 'FOK'], market: ['FOK', 'IOC'], postOnly: true },
  predictfun:  { expiry: seconds => ({ expiration: seconds }), limit: ['GTC', 'FOK'], market: ['FOK'], postOnly: true },
  sxbet:       { expiry: seconds => ({ expiry: seconds }), limit: ['GTC', 'IOC', 'FOK'], market: ['IOC', 'FOK'] },
};

export function predictionOrderTypes(id: string, metadata: PredictionExchange) {
  const has = metadata.has ?? {};
  const feature = recordOf(recordOf(metadata.features?.prediction).createOrder);
  const tifs = recordOf(feature.timeInForce);
  const supported = (tif: Tif) => tifs[tif] !== false;
  const known = CREATE_ORDER[id];
  const immediate = (['IOC', 'FOK'] as const).filter((tif) => tifs[tif] === true);
  const limit = (known?.limit ?? (has.createLimitOrder === false && hasFlag(has, 'createMarketOrder')
    ? [] : ['GTC' as const, ...immediate])).filter(supported);
  if (known?.expiry && supported('GTD') && (limit.includes('GTC') || tifs.GTD === true)) limit.push('GTD');
  const declared = known?.market ?? (hasFlag(has, 'createMarketOrder') ? immediate : undefined);
  const market = declared?.filter(supported);
  const postOnly = limit.includes('GTC') && tifs.PO !== false && (known?.postOnly === true || hasFlag(has, 'createPostOnlyOrder') || tifs.PO === true);
  const liveMarketOrder = market && (!declared?.length || market.length) ? { timeInForces: market } : undefined;
  const types: OrderIntent['type'][] = [];
  const entries: OrderForm['entries'][number][] = [];
  if (limit.length) {
    types.push('limit');
    const fields: ('price' | 'timeInForce' | 'postOnly')[] = ['price'];
    if (limit.length > 1 || limit.includes('GTD')) fields.push('timeInForce');
    if (postOnly) fields.push('postOnly');
    entries.push({ type: 'limit', fields, timeInForces: limit,
      ...(limit.includes('GTD') && known?.minExpirySeconds ? { minExpirySeconds: known.minExpirySeconds } : {}),
      ...(postOnly && limit.length > 1 ? { requiredTimeInForce: { postOnly: 'GTC' } } : {}) });
  }
  if (liveMarketOrder) {
    const { timeInForces } = liveMarketOrder;
    types.push('market');
    entries.push({ type: 'market', reference: 'last', fields: timeInForces.length > 1 ? ['timeInForce'] : [],
      ...(timeInForces.length ? { timeInForces } : {}) });
  }
  const caps = {
    orderTypes: types, orderEntryTypes: types, timeInForces: limit, postOnly, liveMarketOrder,
  } satisfies Partial<TradingExecutor>;
  function resolve(intent: OrderIntent, now: number): Tif | undefined {
    const allowed: readonly Tif[] = intent.type === 'limit' ? limit : market ?? [];
    const selected = intent.timeInForce === undefined ? allowed[0] : allowed.find((tif) => tif === intent.timeInForce);
    if (!types.includes(intent.type) || (intent.timeInForce !== undefined && !selected)
      || (intent.postOnly && (!postOnly || selected !== 'GTC'))) {
      throw executionError('not-covered', 'ccxt-prediction-order-type-or-tif');
    }
    const at = intent.expiresAt;
    if (selected === 'GTD' ? (at === undefined || !Number.isSafeInteger(at) || at % 1000 !== 0
      || at > 8_640_000_000_000_000 || at <= now + (known?.minExpirySeconds ?? 0) * 1000) : at !== undefined) {
      throw executionError('rejected', 'ccxt-prediction-invalid-expiry');
    }
    return selected;
  }
  return { caps, entries, resolve };
}

export function predictionParams(id: string, intent: OrderIntent, tif: Tif | undefined, cost: number) {
  const params: Record<string, unknown> = {};
  // Opinion 不接受 timeInForce 参数。其余平台默认限价为挂单。
  if (tif === 'GTD') {
    const encode = CREATE_ORDER[id]?.expiry;
    if (!encode || intent.expiresAt === undefined) throw executionError('not-covered', 'ccxt-prediction-invalid-expiry');
    Object.assign(params, encode(intent.expiresAt / 1000));
  } else if (tif && tif !== 'GTC') {
    params.timeInForce = tif === 'IOC' && (id === 'myriad' || id === 'limitless') ? 'FAK' : tif;
  }
  if (intent.postOnly) {
    if (id === 'myriad') params.timeInForce = 'PO';
    else params.postOnly = true;
  }
  if (id === 'binance') {
    params.accountType = 'SPOT';
    if (intent.type === 'market' && intent.side === 'buy') params.cost = cost;
  }
  // Predict.fun 的 CCXT 缺省签名仅有效一小时。仅显式选 GTC 时按官方 SDK 编码无到期日。
  // https://github.com/PredictDotFun/sdk-python/blob/main/src/predict_sdk/order_builder.py#L481
  if (id === 'predictfun' && intent.type === 'limit' && intent.timeInForce === 'GTC') {
    params.expiration = Date.UTC(2100, 0, 1) / 1000;
  }
  if (id === 'kalshi') params.client_order_id = intent.clientOrderId;
  if (id === 'hyperliquid') params.clientOrderId = '0x' + createHash('sha256').update(intent.clientOrderId).digest('hex').slice(0, 32);
  if (id === 'sxbet') params.clientOrderId = intent.clientOrderId;
  return params;
}
