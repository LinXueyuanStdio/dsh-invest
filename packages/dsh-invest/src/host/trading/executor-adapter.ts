import {
  createExecutorWorker,
  type ActionCall, type ActionDescriptor, type Executor, type ExecutorAccount,
  type ExecutorMode, type ExecutorReceipt, type PendingExecutorEvent,
} from 'dsh-invest-executor';
import type { InboxItem as ProjectedInboxItem } from 'dsh-invest-executor-session-projection';
import type { OrderIntent, TradingAccount } from '../../shared/trading/index.ts';
import type { TradingExecutor } from './executors.ts';

export interface AdaptTradingExecutorInput {
  readonly executorId: string;
  readonly executorSessionId: string;
  readonly pluginId: string;
  readonly kind: string;
  readonly mode: ExecutorMode;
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

function nonNegative(value: unknown): number | undefined {
  const parsed = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : Number.NaN;
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : undefined;
}

function textField(value: unknown): string | undefined {
  return typeof value === 'string' && value !== '' ? value : undefined;
}

/**
 * 交易所执行器的原始返回形状（paper/live 共用）：
 * - 成交：`{clientOrderId, qty, price, at, venueOrderId?, feeNotional?}`
 * - 挂单：`{resting:true, qty, price, filledQty?, filledNotional?, venueOrderId?}`
 * 这里只做形状探测，不解释业务；探测失败就退回 intent 的 qty/price。
 */
function fillOf(result: unknown): { qty: number; price: number; fee: number; orderId?: string; fillId?: string } | undefined {
  const row = record(result);
  if (row === undefined) return undefined;
  const nested = record(row['fill']) ?? row;
  const qty = positive(nested['qty']) ?? positive(row['filledQty']);
  const notional = positive(nested['notional']) ?? positive(row['filledNotional']);
  const price = positive(nested['price']) ?? (qty === undefined || notional === undefined ? undefined : notional / qty);
  if (qty === undefined || price === undefined) return undefined;
  const fee = nonNegative(nested['feeNotional']) ?? nonNegative(nested['fee']) ?? 0;
  const orderId = textField(nested['venueOrderId']) ?? textField(row['venueOrderId']);
  const fillId = textField(nested['fillId']) ?? textField(row['fillId']);
  return {
    qty,
    price,
    fee,
    ...(orderId === undefined ? {} : { orderId }),
    ...(fillId === undefined ? {} : { fillId }),
  };
}

export function adaptTradingExecutor(input: AdaptTradingExecutorInput): Executor {
  if (input.mode !== 'paper' && input.mode !== 'live' && input.mode !== 'testnet') throw new Error('unsupported-mode');
  const instrumentIdOf = input.instrumentIdOf ?? ((symbol: string) => symbol);
  const actions: readonly ActionDescriptor[] = Object.freeze([
    { name: 'order.place', owner: 'executor', inputSchema: {}, riskClass: 'write' },
    ...(typeof input.trading.cancel === 'function'
      ? [{ name: 'order.cancel', owner: 'executor' as const, inputSchema: {}, riskClass: 'write' as const }]
      : []),
  ]);
  const fillCounts = new Map<string, number>();

  function write(event: PendingExecutorEvent): Promise<void> | undefined {
    return input.append?.(event);
  }

  function orderBase(clientOrderId: string): { executorId: string; accountId: string; mode: ExecutorMode; clientOrderId: string } {
    return {
      executorId: input.executorId,
      accountId: input.account.accountId,
      mode: input.account.mode,
      clientOrderId,
    };
  }

  function writeOrder(
    clientOrderId: string,
    status: 'intent' | 'submitted' | 'ack' | 'partial' | 'filled' | 'rejected' | 'canceled' | 'unknown',
    extra: {
      orderId?: string; qty?: number; price?: number; instrument?: string;
      side?: 'buy' | 'sell'; orderType?: 'market' | 'limit'; reduceOnly?: boolean;
      leverage?: number; filledQty?: number;
    } = {},
  ): Promise<void> | undefined {
    return write({
      type: `order/${status}` as PendingExecutorEvent['type'],
      data: {
        ...orderBase(clientOrderId),
        status,
        ...(extra.orderId === undefined ? {} : { orderId: extra.orderId }),
        ...(extra.qty === undefined ? {} : { qty: extra.qty }),
        ...(extra.price === undefined ? {} : { price: extra.price }),
        ...(extra.instrument === undefined ? {} : { instrument: extra.instrument }),
        ...(extra.side === undefined ? {} : { side: extra.side }),
        ...(extra.orderType === undefined ? {} : { orderType: extra.orderType }),
        ...(extra.reduceOnly === undefined ? {} : { reduceOnly: extra.reduceOnly }),
        ...(extra.leverage === undefined ? {} : { leverage: extra.leverage }),
        ...(extra.filledQty === undefined ? {} : { filledQty: extra.filledQty }),
      },
    });
  }

  /** 执行器自己持有的账本（paper/live）落一条可恢复的 plugin 记录。 */
  async function writeState(): Promise<void> {
    if (typeof input.trading.readState !== 'function') return;
    const state = input.trading.readState(input.executorSessionId);
    if (state === undefined) return;
    await write({
      type: 'plugin:executor-state',
      ignorable: true,
      data: { executorId: input.executorId, state },
    });
  }

  async function writeSnapshot(): Promise<void> {
    if (typeof input.trading.snapshot !== 'function') return;
    let snapshot;
    try { snapshot = await input.trading.snapshot(input.tradingAccount); } catch { return; }
    if (snapshot === undefined) return;
    const currency = (input.trading as { readonly settleCurrency?: string }).settleCurrency ?? 'USDT';
    await write({
      type: 'account/snapshot',
      data: {
        executorId: input.executorId, accountId: input.account.accountId, mode: input.account.mode,
        venue: input.account.venue, currency, balances: {},
        cash: snapshot.cash, equity: snapshot.equity ?? snapshot.cash,
      },
    });
    for (const position of snapshot.positions) {
      await write({
        type: 'position/snapshot',
        data: {
          executorId: input.executorId, accountId: input.account.accountId, mode: input.account.mode,
          instrument: position.instrumentId, qty: position.qty, avg: position.avgPrice,
        },
      });
    }
    await writeState();
  }

  function writeFill(clientOrderId: string, fill: { qty: number; price: number; fee: number; orderId?: string; fillId?: string }): Promise<void> | undefined {
    const next = (fillCounts.get(clientOrderId) ?? 0) + 1;
    fillCounts.set(clientOrderId, next);
    return write({
      type: 'fill/fill',
      data: {
        fillId: fill.fillId ?? `${clientOrderId}:${String((input.now ?? Date.now)())}:${String(next)}`,
        orderId: fill.orderId ?? clientOrderId,
        executorId: input.executorId,
        accountId: input.account.accountId,
        mode: input.account.mode,
        qty: fill.qty,
        price: fill.price,
        fee: fill.fee,
        source: 'session',
      },
    });
  }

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

    const clientOrderId = typeof args['clientOrderId'] === 'string' ? args['clientOrderId'] : `${input.executorSessionId}-${call.actionId}`;
    const base = {
      clientOrderId,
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
    const orderPrice = price ?? (type === 'market' ? positive(args['referencePrice']) ?? positive(args['price']) : undefined);
    const orderMeta = {
      instrument,
      side: side as 'buy' | 'sell',
      orderType: type as 'market' | 'limit',
      ...(args['reduceOnly'] === true ? { reduceOnly: true } : {}),
      ...(leverage === undefined ? {} : { leverage }),
    };
    // 先写 intent/submitted，再碰交易所：日志 append 自己 fsync，失败就不发单。
    await writeOrder(clientOrderId, 'intent', { qty, ...(orderPrice === undefined ? {} : { price: orderPrice }), ...orderMeta });
    await writeOrder(clientOrderId, 'submitted', { qty, ...(orderPrice === undefined ? {} : { price: orderPrice }), ...orderMeta });
    try {
      const result = await input.trading.place(intent, input.tradingAccount);
      if (result === null || result === undefined) {
        await writeOrder(clientOrderId, 'unknown', orderMeta);
        return { requestId: call.actionId, status: 'unknown' };
      }
      const row = record(result);
      const orderId = textField(row?.['venueOrderId']) ?? textField(row?.['orderId']);
      if (row?.['resting'] === true) {
        const restingQty = positive(row['qty']) ?? qty;
        const restingPrice = positive(row['price']) ?? price;
        await writeOrder(clientOrderId, 'ack', {
          ...(orderId === undefined ? {} : { orderId }),
          qty: restingQty,
          ...(restingPrice === undefined ? {} : { price: restingPrice }),
          ...orderMeta,
          filledQty: positive(row['filledQty']) ?? 0,
        });
        await writeState();
        const filledQty = positive(row['filledQty']);
        const filledNotional = positive(row['filledNotional']);
        if (filledQty !== undefined && filledNotional !== undefined) {
          await writeOrder(clientOrderId, 'partial', {
            ...(orderId === undefined ? {} : { orderId }),
            qty: restingQty,
            ...(restingPrice === undefined ? {} : { price: restingPrice }),
            ...orderMeta,
            filledQty,
          });
          const fee = nonNegative(row['feeNotional']) ?? 0;
          await writeFill(clientOrderId, { qty: filledQty, price: filledNotional / filledQty, fee, ...(orderId === undefined ? {} : { orderId }) });
          await writeSnapshot();
        }
        return { requestId: call.actionId, status: 'accepted' };
      }
      const fill = fillOf(result)
        ?? (orderPrice === undefined
          ? undefined
          : { qty, price: orderPrice, fee: 0, ...(orderId === undefined ? {} : { orderId }) });
      await writeOrder(clientOrderId, 'filled', {
        ...(orderId === undefined && fill?.orderId === undefined ? {} : { orderId: orderId ?? fill!.orderId! }),
        qty: fill?.qty ?? qty,
        ...(fill?.price === undefined ? (orderPrice === undefined ? {} : { price: orderPrice }) : { price: fill.price }),
        ...orderMeta,
        filledQty: fill?.qty ?? qty,
      });
      if (fill !== undefined) {
        await writeFill(clientOrderId, fill);
        await writeSnapshot();
      }
      return { requestId: call.actionId, status: 'filled' };
    } catch (error) {
      // 抛错时状态未知：写 order/unknown，由对账关闭，而不是猜成 rejected。
      await writeOrder(clientOrderId, 'unknown', orderMeta);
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
      if (cancelled) {
        await writeOrder(clientOrderId, 'canceled');
        await writeState();
      }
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
