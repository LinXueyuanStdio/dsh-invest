/**
 * CCXT 现货 / 永续执行器共用的下单表单。
 *
 * 数量与价格约束来自 ccxt 的 unified 市场规格（`PaperInstrument`）；读不到时
 * 当作未知规格，界面不取整、不做本地步长检查。
 *
 * @module dsh-invest-provider-ccxt/host/order-form
 */

import { marketOfKey } from 'dsh-invest/identity';
import type { OrderForm, OrderFormEntry, OrderFormField, PaperInstrument } from 'dsh-invest';

const LIMIT_LIKE = new Set(['limit', 'stop-limit', 'take-profit-limit']);
const MARKET_LIKE = new Set(['market', 'stop-market', 'take-profit-market', 'trailing-stop']);
const KNOWN_TYPES = new Set([
  'limit', 'market', 'stop-limit', 'stop-market', 'take-profit-limit', 'take-profit-market', 'trailing-stop',
]);

export interface CcxtOrderFormInput {
  readonly marketType: string;
  readonly symbol: string;
  readonly quote?: string;
  readonly entryTypes: readonly string[];
  readonly timeInForces: readonly ('GTC' | 'IOC' | 'FOK')[];
  readonly postOnly: boolean;
  readonly reduceOnly: boolean;
  readonly derivative: boolean;
  readonly instrument?: PaperInstrument;
  readonly leverage?: ReturnType<typeof leverageRange>;
}

function positive(value: number | undefined): number | undefined {
  return value !== undefined && Number.isFinite(value) && value > 0 ? value : undefined;
}

export function leverageRange(
  limits: { readonly min?: number; readonly max?: number } | undefined, tierMax?: number,
) {
  const min = Math.max(1, Math.ceil(positive(limits?.min) ?? 1));
  const max = Math.floor(Math.min(positive(limits?.max) ?? Infinity, positive(tierMax) ?? Infinity));
  return { min, max: Number.isFinite(max) ? max : 125, step: 1, estimated: !Number.isFinite(max) };
}

function fieldsFor(type: string, input: CcxtOrderFormInput): OrderFormField[] {
  const limitLike = LIMIT_LIKE.has(type);
  const tif: OrderFormField[] = limitLike && input.timeInForces.length > 1 ? ['timeInForce'] : [];
  const postOnly: OrderFormField[] = type === 'limit' && input.postOnly ? ['postOnly'] : [];
  const reduceOnly: OrderFormField[] = input.reduceOnly ? ['reduceOnly'] : [];
  const leverage: OrderFormField[] = input.leverage ? ['leverage'] : [];
  if (type === 'limit') return ['price', ...tif, ...postOnly, ...reduceOnly, ...leverage];
  if (type === 'stop-limit' || type === 'take-profit-limit') return ['price', 'triggerPrice', ...tif, ...reduceOnly, ...leverage];
  if (type === 'stop-market' || type === 'take-profit-market') return ['triggerPrice', ...reduceOnly, ...leverage];
  if (type === 'trailing-stop') return ['trailingPercent', ...reduceOnly, ...leverage];
  if (type === 'market') return [...reduceOnly, ...leverage];
  return [];
}

/** 只有已声明的结算币可用于账户和票据。unknown 是发现阶段的占位符。 */
export function settlementOf(market: string): string | undefined {
  const settle = marketOfKey(market)?.contract?.settle;
  return settle === 'UNKNOWN' ? undefined : settle;
}

export function ccxtOrderFormOf(input: CcxtOrderFormInput): OrderForm | undefined {
  // CCXT unified symbol 中冒号之后是结算段。仅在上游缺 quote 时读取明示的币对。
  const currency = (input.quote?.trim() || /^[^/:\s]+\/([^/:\s]+)(?::[^/:\s]+)?$/.exec(input.symbol)?.[1])?.toUpperCase();
  if (!currency) return undefined;
  const contract = input.derivative ? marketOfKey(input.marketType)?.contract : undefined;
  const settlement = input.derivative ? settlementOf(input.marketType) : undefined;
  const entries: OrderFormEntry[] = [];
  for (const type of input.entryTypes) {
    if (!KNOWN_TYPES.has(type)) continue;
    entries.push({
      type,
      fields: fieldsFor(type, input),
      ...(MARKET_LIKE.has(type) ? { reference: 'last' as const } : {}),
      ...(LIMIT_LIKE.has(type) && input.timeInForces.length > 1 ? { timeInForces: input.timeInForces } : {}),
    });
  }
  const tick = positive(input.instrument?.tickSize);
  const step = positive(input.instrument?.stepSize);
  const minQty = positive(input.instrument?.minQty) ?? 0;
  const minNotional = positive(input.instrument?.minNotional);
  return {
    currency,
    entries,
    quantity: {
      unit: input.derivative ? 'contract' : 'coin',
      ...(contract ? {
        inverse: contract.margin === 'inverse',
        contractSize: positive(input.instrument?.contractSize),
      } : {}),
      minQty,
      step: step ?? 0,
      ...(minNotional === undefined ? {} : { minNotional }),
    },
    price: {
      ...(tick === undefined ? {} : { tick }),
    },
    settlement: { days: 0, ...(settlement && { currency: settlement }) },
    ...(input.leverage && {
      leverage: { min: input.leverage.min, max: input.leverage.max, step: input.leverage.step },
      ...(input.leverage.estimated && { hints: [{
        zh: '未取得此合约的杠杆档位，显示的是执行器上限。',
        en: 'Leverage tiers unavailable for this contract. The maximum shown is the executor limit.',
      }] }),
    }),
    feeds: input.derivative
      ? ['book', 'ticker', 'markPrice', 'fundingRate']
      : ['book', 'ticker'],
  };
}
