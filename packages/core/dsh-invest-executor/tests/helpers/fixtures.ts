import type {
  ActionCall, ActionDescriptor, Executor, ExecutorAccount, ExecutorReceipt,
  InboxItem, PendingExecutorEvent,
} from '../../src/contract.ts';
import type { InboxItem as ProjectedInboxItem } from 'dsh-invest-executor-session-projection';
import { createExecutorWorker } from '../../src/executor-inbox.ts';

export function account(accountId: string, mode: 'paper' | 'live' = 'paper'): ExecutorAccount {
  return { accountId, mode, venue: mode === 'paper' ? 'binance' : 'longbridge', accountRef: `vault:${accountId}`, currency: mode === 'paper' ? 'USDT' : 'HKD' };
}

export function desc(name: string, overrides: Partial<ActionDescriptor> = {}): ActionDescriptor {
  return { name, owner: 'executor', inputSchema: {}, riskClass: 'write', ...overrides };
}

export function ownDesc(name: string): ActionDescriptor {
  return { name, owner: 'compose', inputSchema: {}, riskClass: 'write' };
}

export function call(name: string, target: ActionCall['target'], overrides: Partial<ActionCall> = {}): ActionCall {
  return { actionId: 'a1', name, actor: 'human', admission: 'next-step', target, args: {}, ...overrides };
}

export function item(actionId: string, target: ActionCall['target'], overrides: Partial<InboxItem> = {}): InboxItem {
  return {
    actionId, name: 'order.place', target, actor: 'human', admission: 'next-step', args: {},
    status: 'pending', seq: 1, time: 1, owner: target.kind === 'compose' ? 'compose' : 'executor', ...overrides,
  };
}

export function projected(actionId: string, target: ActionCall['target'], overrides: Partial<ProjectedInboxItem> = {}): ProjectedInboxItem {
  return { actionId, name: 'order.place', target, actor: 'human', admission: 'next-step', args: {}, status: 'pending', seq: 1, time: 1, ...overrides };
}

export interface FakeExecutor extends Executor {
  readonly calls: readonly ActionCall[];
  readonly closed: number;
  receipt?: ExecutorReceipt;
  fail?: Error;
}

export function fakeExecutor(executorId: string, accountValue: ExecutorAccount, options: {
  pluginId?: string; kind?: string; actions?: readonly ActionDescriptor[];
  append?: (event: PendingExecutorEvent) => Promise<void>;
  receipt?: ExecutorReceipt; fail?: Error; restore?: readonly ProjectedInboxItem[]; now?: () => number;
} = {}): FakeExecutor {
  const calls: ActionCall[] = [];
  const state = { receipt: options.receipt, fail: options.fail, closed: 0 };
  const worker = createExecutorWorker({
    executorId,
    pluginId: options.pluginId ?? 'binance',
    kind: options.kind ?? 'perp',
    account: accountValue,
    actions: () => options.actions ?? [desc('order.place'), desc('order.cancel')],
    append: options.append,
    restore: options.restore,
    now: options.now ?? (() => 1_000),
    execute: async (actionCall) => {
      calls.push(actionCall);
      if (state.fail !== undefined) throw state.fail;
      return state.receipt ?? { requestId: `r-${calls.length}`, status: 'accepted' };
    },
  });
  return {
    ...worker,
    close: async () => { state.closed += 1; await worker.close(); },
    get calls() { return calls; },
    get closed() { return state.closed; },
    get receipt() { return state.receipt; },
    set receipt(value) { state.receipt = value; },
    get fail() { return state.fail; },
    set fail(value) { state.fail = value; },
  };
}
