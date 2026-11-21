import type {
  ActionTarget,
  ClockSchedule,
  ExecutorEvent,
  ExecutorSessionHeader,
} from 'dsh-invest-executor-session-format';

export function ev(seq: number, type: string, data: unknown): ExecutorEvent {
  return { seq, time: 1_760_000_000_000 + seq, type: type as ExecutorEvent['type'], data };
}

export function actionCall(seq: number, actionId: string, target: ActionTarget, overrides: { admission?: string; name?: string } = {}): ExecutorEvent {
  return ev(seq, 'action/call', {
    actionId,
    name: overrides.name ?? 'order.place',
    actor: 'human',
    admission: overrides.admission ?? 'next-step',
    target,
    args: { qty: 1 },
    rationale: 'test',
  });
}

export const EVERY_MINUTE: ClockSchedule = { kind: 'every', everyMs: 60_000 };

export function clockStarted(seq: number, nextAt: number, schedule: ClockSchedule = EVERY_MINUTE): ExecutorEvent {
  return ev(seq, 'clock/started', { schedule, nextAt });
}

export function clockTick(
  seq: number,
  at: number,
  overrides: {
    scheduledAt?: number;
    cause?: 'schedule' | 'bar' | 'restart' | 'manual';
    coalescedCount?: number;
    barCount?: number;
  } = {},
): ExecutorEvent {
  return ev(seq, 'clock/tick', {
    at,
    scheduledAt: overrides.scheduledAt ?? at,
    cause: overrides.cause ?? 'schedule',
    coalescedCount: overrides.coalescedCount ?? 0,
    barCount: overrides.barCount ?? 0,
  });
}

export const HEADER: ExecutorSessionHeader = {
  type: 'executor-session',
  version: 1,
  executorSessionId: 'es_1',
  createdAt: 1_760_000_000_000,
  origin: 'agent',
  clock: { schedule: EVERY_MINUTE },
  compose: {
    executors: [
      { executorId: 'paper:binance:usdm', pluginId: 'binance', kind: 'perp', mode: 'paper', accountId: 'a1', venue: 'binance', accountRef: 'vault:paper' },
      { executorId: 'live:longbridge:stock', pluginId: 'longbridge', kind: 'hk', mode: 'live', accountId: 'a2', venue: 'longbridge', accountRef: 'vault:live' },
    ],
  },
  risk: { mode: 'human-approval', limits: {} },
};
