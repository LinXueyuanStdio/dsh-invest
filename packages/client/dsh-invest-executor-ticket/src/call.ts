import type { ActionCall } from 'dsh-invest-executor-api';
import type { OrderSide, OrderType, TicketModel } from './model.ts';
import { validateTicket, type TicketInput, type TicketValidation } from './validate.ts';

export interface TicketDraft {
  readonly instrument: string;
  readonly side: OrderSide;
  readonly type: OrderType;
  readonly qty: string;
  readonly price: string;
  readonly takeProfit: string;
  readonly stopLoss: string;
  readonly tpSlOpen: boolean;
}

export function createTicketDraft(model: TicketModel): TicketDraft {
  return {
    instrument: model.instruments[0]?.symbol ?? '',
    side: 'buy',
    type: 'limit',
    qty: '',
    price: '',
    takeProfit: '',
    stopLoss: '',
    tpSlOpen: false,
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
        instrument: input.instrument,
        side: input.side,
        type: input.type,
        qty: input.qty,
        ...(input.type === 'limit' ? { price: input.price } : {}),
        ...(input.takeProfit === undefined || input.takeProfit === '' ? {} : { takeProfit: input.takeProfit }),
        ...(input.stopLoss === undefined || input.stopLoss === '' ? {} : { stopLoss: input.stopLoss }),
      },
    },
  };
}
