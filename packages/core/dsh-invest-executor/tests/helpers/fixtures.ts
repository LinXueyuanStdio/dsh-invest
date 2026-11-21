import type { ActionCall, ActionDescriptor, Executor, ExecutorAccount, ExecutorReceipt } from '../../src/contract.ts';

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

export function fakeExecutor(
  executorId: string,
  accountValue: ExecutorAccount,
  options: { pluginId?: string; kind?: string; actions?: readonly ActionDescriptor[] } = {},
): Executor & { readonly calls: readonly ActionCall[]; readonly closed: number } {
  const calls: ActionCall[] = [];
  let closed = 0;
  const stub = {
    executorId,
    pluginId: options.pluginId ?? 'binance',
    kind: options.kind ?? 'perp',
    account: accountValue,
    actions: () => options.actions ?? [desc('order.place'), desc('order.cancel')],
    inbox: () => [],
    claim: () => [],
    submit: async (actionCall: ActionCall): Promise<ExecutorReceipt> => ({ requestId: `q-${actionCall.actionId}`, actionId: actionCall.actionId, status: 'queued' as const }),
    pumpOne: async () => undefined,
    close: async () => { closed += 1; },
  };
  return { ...stub, get calls() { return calls; }, get closed() { return closed; } };
}
