import type { ComposedExecutorRef, ExecutorEvent, ExecutorSessionHeader } from 'dsh-invest-executor-session-format';

export const PAPER_PERP: ComposedExecutorRef = {
  executorId: 'paper:binance:usdm', pluginId: 'binance', kind: 'perp', mode: 'paper', accountId: 'a1', venue: 'binance', accountRef: 'vault:paper',
};

export const LIVE_HK: ComposedExecutorRef = {
  executorId: 'live:longbridge:stock', pluginId: 'longbridge', kind: 'hk', mode: 'live', accountId: 'a2', venue: 'longbridge', accountRef: 'vault:live',
};

export function headerWith(executors: readonly ComposedExecutorRef[]): ExecutorSessionHeader {
  return {
    type: 'executor-session',
    version: 1,
    executorSessionId: 'es_1',
    createdAt: 1_760_000_000_000,
    origin: 'agent',
    clock: { schedule: { kind: 'every', everyMs: 60_000 } },
    compose: { executors },
    risk: { mode: 'human-approval', limits: {} },
  };
}

export function ev(seq: number, type: string, data: unknown): ExecutorEvent {
  return { seq, time: 1_760_000_000_000 + seq, type: type as ExecutorEvent['type'], data };
}
