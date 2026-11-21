import {
  createComposeExecutor, createExecutorWorker,
  type ActionCall, type ActionDescriptor, type ActionTarget, type ComposeExecutor,
  type Executor, type ExecutorReceipt, type OwnAction, type PendingExecutorEvent,
} from 'dsh-invest-executor';

export type RecordedEvent = PendingExecutorEvent & { readonly seq: number; readonly time: number };

export interface LoopExecutor extends Executor {
  readonly calls: readonly ActionCall[];
  respond?: (call: ActionCall) => Promise<ExecutorReceipt>;
}

export interface ExecutorSpec {
  readonly executorId: string;
  readonly accountId: string;
  readonly mode?: 'paper' | 'live';
  readonly pluginId?: string;
  readonly kind?: string;
}

export interface LoopCompose {
  readonly compose: ComposeExecutor;
  readonly appended: RecordedEvent[];
  readonly executors: Readonly<Record<string, LoopExecutor>>;
}

export function call(name: string, target: ActionTarget, overrides: Partial<ActionCall> = {}): ActionCall {
  return { actionId: 'a1', name, actor: 'human', admission: 'next-step', target, args: {}, ...overrides };
}

export const targetOf = (executorId: string, accountId: string): ActionTarget => ({ kind: 'executor', executorId, accountId });

export function loopCompose(options: { executors?: readonly ExecutorSpec[]; ownActions?: readonly OwnAction[] } = {}): LoopCompose {
  const appended: RecordedEvent[] = [];
  const append = async (event: PendingExecutorEvent): Promise<void> => {
    appended.push({ ...event, seq: appended.length + 1, time: appended.length + 1 });
  };
  const specs = options.executors ?? [{ executorId: 'paper:binance:usdm', accountId: 'a1' }];
  const executors: Record<string, LoopExecutor> = {};
  const list: Executor[] = specs.map((spec) => {
    const state: { calls: ActionCall[]; respond?: (call: ActionCall) => Promise<ExecutorReceipt> } = { calls: [] };
    const worker = createExecutorWorker({
      executorId: spec.executorId,
      pluginId: spec.pluginId ?? 'binance',
      kind: spec.kind ?? 'perp',
      account: { accountId: spec.accountId, mode: spec.mode ?? 'paper', venue: spec.pluginId ?? 'binance', accountRef: `vault:${spec.accountId}` },
      actions: (): readonly ActionDescriptor[] => [
        { name: 'order.place', owner: 'executor', inputSchema: {}, riskClass: 'write', available: true },
        { name: 'order.cancel', owner: 'executor', inputSchema: {}, riskClass: 'write', available: true },
      ],
      append,
      execute: async (actionCall) => {
        state.calls.push(actionCall);
        return state.respond === undefined
          ? { requestId: `r-${state.calls.length}`, status: 'accepted' }
          : state.respond(actionCall);
      },
    });
    const executor: LoopExecutor = {
      ...worker,
      get calls() { return state.calls; },
      get respond() { return state.respond; },
      set respond(value) { state.respond = value; },
    };
    executors[spec.executorId] = executor;
    return executor;
  });
  const compose = createComposeExecutor({ ownActions: options.ownActions ?? [], executors: list, append });
  return { compose, appended, executors };
}

export const dataOf = (events: readonly RecordedEvent[], type: string): unknown[] =>
  events.filter((event) => event.type === type).map((event) => event.data);

export const lastTurn = (events: readonly RecordedEvent[]): unknown => events.at(-1)?.data;
