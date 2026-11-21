import type { ActionCall, PendingExecutorEvent } from 'dsh-invest-executor';
import type { InboxItem as ProjectedInboxItem } from 'dsh-invest-executor-session-projection';
import type { ExecutorSessionHandle } from 'dsh-invest-executor-session';
import type { ExecutorEvent, ExecutorSessionHeader } from 'dsh-invest-executor-session-format';
import type { ClockTimers } from 'dsh-invest-executor-clock';
import type { ExecutorFactory, TradingExecutor } from '../../../../src/host/trading/executors.ts';
import type { TradingAccount } from '../../../../src/shared/trading/index.ts';

export const EVERY_MINUTE = { kind: 'every', everyMs: 60_000 } as const;
export const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));
export const targetOf = (executorId: string, accountId: string) => ({ kind: 'executor' as const, executorId, accountId });

export function event(seq: number, type: string, data: unknown): ExecutorEvent {
  return { seq, time: seq, type, data } as ExecutorEvent;
}
export function projected(actionId: string, target: ActionCall['target'], overrides: Partial<ProjectedInboxItem> = {}): ProjectedInboxItem {
  return { actionId, name: 'order.place', target, actor: 'human', admission: 'next-step', args: {}, status: 'pending', seq: 1, time: 1, ...overrides } as ProjectedInboxItem;
}
export function headerOf(executors = [{ executorId: 'paper:binance:usdm', accountId: 'a1' }]): ExecutorSessionHeader {
  return {
    type: 'executor-session', version: 1, executorSessionId: 'es_1', createdAt: 1, origin: 'agent',
    clock: { schedule: EVERY_MINUTE },
    compose: { executors: executors.map(({ executorId, accountId }) => ({ executorId, pluginId: 'binance', kind: 'perp', mode: 'paper', accountId, venue: 'binance', accountRef: `vault:${accountId}` })) },
    risk: { mode: 'human-approval', limits: {} },
  } as ExecutorSessionHeader;
}
export interface TestHandle { readonly handle: ExecutorSessionHandle; readonly appended: Array<PendingExecutorEvent & { seq: number; time: number }> }
export function handleOf(events: readonly ExecutorEvent[] = [], header = headerOf()): TestHandle {
  const appended: TestHandle['appended'] = [];
  const handle = {
    id: header.executorSessionId, header, lastSeq: 0,
    async append(batch: TestHandle['appended']) { appended.push(...batch); },
    async *events() { for (const entry of events) yield entry; },
    async flush() {}, async close() {},
  } as unknown as ExecutorSessionHandle;
  return { handle, appended };
}
export const TRADING_ACCOUNT: TradingAccount = {
  id: 'a1', label: 'Paper', executorId: 'paper:binance:usdm', mode: 'paper',
  defaultRiskRuleId: 'full-access', createdAt: 0, updatedAt: 0,
};
export function legacyFactory(id = 'paper:binance:usdm'): ExecutorFactory {
  return { id, venue: 'binance', mode: 'paper', create: () => ({ id, modes: ['paper'], place: async () => ({ orderId: 'o-1' }) } as unknown as TradingExecutor) };
}
export function fakeTimers(start = 1_000_000) {
  let current = start;
  let id = 0;
  const jobs = new Map<number, { at: number; run: () => void }>();
  const timers: ClockTimers = {
    setTimer: (run, delay) => { const handle = ++id; jobs.set(handle, { at: current + delay, run }); return handle; },
    clearTimer: (handle) => { jobs.delete(handle as number); },
  };
  const fire = async () => {
    for (;;) {
      const due = [...jobs.entries()].filter(([, job]) => job.at <= current).sort((left, right) => left[1].at - right[1].at)[0];
      if (due === undefined) break;
      jobs.delete(due[0]!); due[1].run(); await flush();
    }
    await flush();
  };
  return {
    now: () => current,
    timers,
    armed: () => [...jobs.values()].map((job) => job.at - current),
    fire,
    advance: async (ms: number) => { current += ms; await fire(); },
  };
}
