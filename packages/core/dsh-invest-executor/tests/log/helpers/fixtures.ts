import { expect } from 'vitest';
import { assertExecutorLogEvent } from 'dsh-invest-executor-session-format';
import type { InboxItem as ProjectedInboxItem } from 'dsh-invest-executor-session-projection';
import type {
  ActionCallLog, ActionDescriptor, Executor, ExecutorAccount, ExecutorReceipt,
  InboxItem, PendingExecutorEventLog,
} from '../../../src/log/contract.ts';
import { createExecutorWorkerLog } from '../../../src/log/executor-inbox.ts';

export function account(accountId: string, mode: 'paper' | 'live' = 'paper'): ExecutorAccount {
  return { accountId, mode, venue: mode === 'paper' ? 'binance' : 'longbridge', accountRef: `vault:${accountId}`, currency: mode === 'paper' ? 'USDT' : 'HKD' };
}

export function desc(name: string, overrides: Partial<ActionDescriptor> = {}): ActionDescriptor {
  return { name, owner: 'executor', inputSchema: {}, riskClass: 'write', ...overrides };
}

export function ownDesc(name: string): ActionDescriptor {
  return { name, owner: 'compose', inputSchema: {}, riskClass: 'write' };
}

export function call(name: string, target: ActionCallLog['target'], overrides: Partial<ActionCallLog> = {}): ActionCallLog {
  return { actionId: 'a1', name, actor: 'human', admission: 'next-step', target, args: {}, ...overrides };
}

export function item(actionId: string, target: ActionCallLog['target'], overrides: Partial<InboxItem> = {}): InboxItem {
  return {
    actionId, name: 'order.place', target, actor: 'human', admission: 'next-step', args: {},
    status: 'pending', seq: 1, time: 1, owner: target.kind === 'compose' ? 'compose' : 'executor', ...overrides,
  };
}

export function projected(actionId: string, target: ActionCallLog['target'], overrides: Partial<ProjectedInboxItem> = {}): ProjectedInboxItem {
  return { actionId, name: 'order.place', target, actor: 'human', admission: 'next-step', args: {}, status: 'pending', seq: 1, time: 1, ...overrides };
}

/** 给 pending 事件补上信封的 seq/at，才能过 v2 格式校验。 */
export function stamped(
  events: readonly PendingExecutorEventLog[],
): Array<PendingExecutorEventLog & { readonly seq: number; readonly at: number }> {
  return events.map((event, index) => ({ ...event, seq: index + 1, at: 100 + index }));
}

/** compose 写出的每条事件都必须能过 v2 的 payload guard。 */
export function expectValidLog(events: readonly PendingExecutorEventLog[]): void {
  for (const event of stamped(events)) {
    expect(() => { assertExecutorLogEvent(event); }).not.toThrow();
  }
}

export interface FakeExecutor extends Executor {
  readonly calls: readonly ActionCallLog[];
  readonly closed: number;
  receipt?: ExecutorReceipt;
  fail?: Error;
}

export function fakeExecutor(executorId: string, accountValue: ExecutorAccount, options: {
  pluginId?: string; kind?: string; actions?: readonly ActionDescriptor[];
  append?: (event: PendingExecutorEventLog) => Promise<void>;
  receipt?: ExecutorReceipt; fail?: Error; restore?: readonly ProjectedInboxItem[]; now?: () => number;
} = {}): FakeExecutor {
  const calls: ActionCallLog[] = [];
  const state = { receipt: options.receipt, fail: options.fail, closed: 0 };
  const worker = createExecutorWorkerLog({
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
