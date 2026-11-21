import {
  createExecutorWorker,
  type ActionCall, type ActionDescriptor, type Executor, type ExecutorAccount,
  type ExecutorReceipt, type PendingExecutorEvent,
} from 'dsh-invest-executor';
import type { InboxItem as ProjectedInboxItem } from 'dsh-invest-executor-session-projection';
import type { OrderIntent, TradingAccount } from '../../shared/trading/index.ts';
import type { TradingExecutor } from './executors.ts';

export interface AdaptTradingExecutorInput {
  readonly executorId: string;
  readonly executorSessionId: string;
  readonly pluginId: string;
  readonly kind: string;
  readonly mode: 'paper' | 'live';
  readonly account: ExecutorAccount;
  readonly tradingAccount: TradingAccount;
  readonly trading: TradingExecutor;
  readonly append?: (event: PendingExecutorEvent) => Promise<void>;
  readonly restore?: readonly ProjectedInboxItem[];
  readonly instrumentIdOf?: (symbol: string) => string;
  readonly now?: () => number;
  readonly onClose?: () => void;
}

const SECRET = /(token|api[_-]?key|secret|password|authorization|cookie)\s*[:=]\s*\S+/gi;

export function redactMessage(message: string): string {
  return message.replace(SECRET, '$1=[redacted]');
}

function record(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

function positive(value: unknown): number | undefined {
  if (typeof value === 'string' && !/^\d+(\.\d+)?$/.test(value)) return undefined;
  const parsed = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : Number.NaN;
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
}

function badArgs(message: string, actionId: string): ExecutorReceipt {
  return { requestId: actionId, status: 'rejected', data: { code: 'bad-args', message } };
}

export function adaptTradingExecutor(input: AdaptTradingExecutorInput): Executor {
  if (input.mode !== 'paper' && input.mode !== 'live') throw new Error('unsupported-mode');
  const instrumentIdOf = input.instrumentIdOf ?? ((symbol: string) => symbol);
  const actions: readonly ActionDescriptor[] = Object.freeze([
    { name: 'order.place', owner: 'executor', inputSchema: {}, riskClass: 'write' },
    ...(typeof input.trading.cancel === 'function'
      ? [{ name: 'order.cancel', owner: 'executor' as const, inputSchema: {}, riskClass: 'write' as const }]
      : []),
  ]);

  async function place(call: ActionCall): Promise<ExecutorReceipt> {
    const args = record(call.args);
    if (args === undefined) return badArgs('args must be an object', call.actionId);
    const instrument = args['instrument'];
    const side = args['side'];
    const type = args['type'];
    const qty = positive(args['qty']);
    if (typeof instrument !== 'string' || instrument === '') return badArgs('instrument is required', call.actionId);
    if (side !== 'buy' && side !== 'sell') return badArgs('side must be buy or sell', call.actionId);
    if (type !== 'market' && type !== 'limit') return badArgs('type must be market or limit', call.actionId);
    if (qty === undefined) return badArgs('qty must be a positive decimal', call.actionId);
    const price = positive(args['price']);
    if (type === 'limit' && price === undefined) return badArgs('limit price must be positive', call.actionId);
    const stopPrice = args['stopPrice'] === undefined ? undefined : positive(args['stopPrice']);
    if (args['stopPrice'] !== undefined && stopPrice === undefined) return badArgs('stopPrice must be positive', call.actionId);
    const leverage = args['leverage'] === undefined ? undefined : positive(args['leverage']);
    if (args['leverage'] !== undefined && leverage === undefined) return badArgs('leverage must be positive', call.actionId);
    if (args['reduceOnly'] !== undefined && typeof args['reduceOnly'] !== 'boolean') return badArgs('reduceOnly must be boolean', call.actionId);
    if (args['clientOrderId'] !== undefined && typeof args['clientOrderId'] !== 'string') return badArgs('clientOrderId must be a string', call.actionId);

    const base = {
      clientOrderId: typeof args['clientOrderId'] === 'string' ? args['clientOrderId'] : `${input.executorSessionId}-${call.actionId}`,
      executorSessionId: input.executorSessionId,
      accountId: input.tradingAccount.id,
      instrumentId: instrumentIdOf(instrument),
      side: side as 'buy' | 'sell',
      qty,
      basis: typeof args['basis'] === 'string' ? args['basis'] : (call.rationale ?? 'executor session action'),
      ...(args['reduceOnly'] === true ? { reduceOnly: true } : {}),
      ...(leverage === undefined ? {} : { leverage }),
    };
    const intent: OrderIntent = type === 'limit'
      ? { ...base, type: 'limit', limitPrice: price!, ...(stopPrice === undefined ? {} : { stopPrice }) }
      : { ...base, type: 'market', referencePrice: Number(args['referencePrice'] ?? args['price'] ?? 0) };
    try {
      const result = await input.trading.place(intent, input.tradingAccount);
      if (result === null || result === undefined) return { requestId: call.actionId, status: 'unknown' };
      if (typeof result === 'object' && (result as { resting?: unknown }).resting === true) {
        return { requestId: call.actionId, status: 'accepted' };
      }
      return { requestId: call.actionId, status: 'filled' };
    } catch (error) {
      return {
        requestId: call.actionId,
        status: 'unknown',
        data: { code: 'venue-error', message: redactMessage(error instanceof Error ? error.message : String(error)) },
      };
    }
  }

  async function cancel(call: ActionCall): Promise<ExecutorReceipt> {
    const args = record(call.args);
    const clientOrderId = args?.['clientOrderId'];
    if (typeof clientOrderId !== 'string' || clientOrderId === '') return badArgs('clientOrderId is required', call.actionId);
    try {
      const cancelled = await input.trading.cancel!(input.tradingAccount, clientOrderId);
      return cancelled
        ? { requestId: call.actionId, status: 'accepted', data: { cancelled: true } }
        : { requestId: call.actionId, status: 'rejected', data: { cancelled: false } };
    } catch (error) {
      return {
        requestId: call.actionId,
        status: 'unknown',
        data: { code: 'venue-error', message: redactMessage(error instanceof Error ? error.message : String(error)) },
      };
    }
  }

  const worker = createExecutorWorker({
    executorId: input.executorId,
    pluginId: input.pluginId,
    kind: input.kind,
    account: input.account,
    actions: () => actions,
    restore: input.restore,
    ...(input.now === undefined ? {} : { now: input.now }),
    ...(input.append === undefined ? {} : { append: input.append }),
    execute: (call) => call.name === 'order.cancel' ? cancel(call) : place(call),
  });
  let closePromise: Promise<void> | undefined;
  return {
    executorId: worker.executorId,
    pluginId: worker.pluginId,
    kind: worker.kind,
    account: worker.account,
    actions: () => actions,
    inbox: () => worker.inbox(),
    claim: (admission) => worker.claim(admission),
    submit: (call) => worker.submit(call),
    pumpOne: (authorize) => worker.pumpOne(authorize),
    close: () => {
      if (closePromise === undefined) {
        closePromise = (async () => { await worker.close(); input.onClose?.(); })();
      }
      return closePromise;
    },
  };
}
