import type { ActionCall } from 'dsh-invest-executor-api';
import type { OrderSide, OrderType, TicketModel, TimeInForce } from './model.ts';
import { validateTicket, type TicketInput, type TicketValidation } from './validate.ts';

export interface TicketDraft {
  readonly instrument: string;
  readonly side: OrderSide;
  readonly type: OrderType;
  readonly qty: string;
  readonly price: string;
  readonly triggerPrice: string;
  readonly trailingPercent: string;
  readonly timeInForce: TimeInForce;
  readonly postOnly: boolean;
  readonly takeProfit: string;
  readonly stopLoss: string;
  readonly tpSlOpen: boolean;
  /** 只减仓；永续平仓用。现货/股票不显示这个开关。 */
  readonly reduceOnly: boolean;
}

export function createTicketDraft(model: TicketModel): TicketDraft {
  return {
    instrument: model.instruments[0]?.symbol ?? '',
    side: 'buy',
    type: 'limit',
    qty: '',
    price: '',
    triggerPrice: '',
    trailingPercent: '',
    timeInForce: 'GTC',
    postOnly: false,
    takeProfit: '',
    stopLoss: '',
    tpSlOpen: false,
    reduceOnly: false,
  };
}

export type TicketCallResult =
  | { readonly ok: true; readonly call: ActionCall }
  | { readonly ok: false; readonly code: 'missing-action-id' | import('./validate.ts').TicketErrorCode };

export function ticketActionCall(model: TicketModel, input: TicketInput, actionId: string): TicketCallResult {
  const validation: TicketValidation = validateTicket(model, input);
  if (!validation.ok) return validation;
  if (actionId === '') return { ok: false, code: 'missing-action-id' };
  return {
    ok: true,
    call: {
      actionId,
      name: 'order.place',
      actor: 'human',
      admission: 'next-step',
      target: { kind: 'executor', executorId: model.executorId, accountId: model.accountId },
      args: {
        instrument: { venue: model.pluginId, ticker: input.instrument },
        side: input.side,
        type: input.type,
        qty: input.qty,
        ...(input.type === 'limit' || input.type === 'stop-limit' || input.type === 'take-profit-limit' ? { price: input.price } : {}),
        ...(input.type === 'market' && input.referencePrice !== undefined && input.referencePrice !== ''
          ? { referencePrice: input.referencePrice }
          : {}),
        ...(input.triggerPrice === undefined || input.triggerPrice === '' ? {} : { stopPrice: input.triggerPrice }),
        ...(input.type === 'stop-market' || input.type === 'take-profit-market' || input.type === 'trailing-stop' ? { referencePrice: input.referencePrice } : {}),
        ...(input.trailingPercent === undefined || input.trailingPercent === '' ? {} : { trailingStop: { percent: Number(input.trailingPercent) } }),
        ...(input.timeInForce === undefined ? {} : { timeInForce: input.timeInForce }),
        ...(input.postOnly === true ? { postOnly: true } : {}),
        ...(input.takeProfit === undefined || input.takeProfit === '' ? {} : { takeProfit: input.takeProfit }),
        ...(input.stopLoss === undefined || input.stopLoss === '' ? {} : { stopLoss: input.stopLoss }),
        ...(input.reduceOnly === true ? { reduceOnly: true } : {}),
        ...(input.leverage === undefined ? {} : { leverage: input.leverage }),
      },
    },
  };
}
