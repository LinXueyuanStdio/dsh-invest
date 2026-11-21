import type { ComposeExecutor, ExecutorRegistry, PumpAuthorize } from 'dsh-invest-executor';
import type { ExecutorSessionHandle } from 'dsh-invest-executor-session';
import { createExecutorSession, openExecutorSession } from 'dsh-invest-executor-session';
import type { ExecutorSessionPersistence } from 'dsh-invest-executor-session-persistence';
import type { ComposedExecutorRef, ExecutorSessionHeader } from 'dsh-invest-executor-session-format';
import type { ClockTimers } from 'dsh-invest-executor-clock';
import type { ApprovalGate, MarketObservationPort, MarketSeries, RiskGate } from 'dsh-invest-executor-loop';
import type { ExecutorSessionRecord, ExecutorSessionSource } from 'dsh-invest-executor-api';
import type { ExecutionHost, OpenedExecution } from './executor-host.ts';
import { createSessionCompose } from './executor-session-compose.ts';
import { createExecutorSessionRuntime, type ExecutorSessionRuntime, type ExecutorSessionRuntimeOptions } from './executor-session-runtime.ts';

export interface ExecutorSessionServiceOptions {
  readonly persistence: ExecutorSessionPersistence;
  readonly registry: ExecutorRegistry;
  readonly market: MarketObservationPort;
  openExecution(entry: ComposedExecutorRef): OpenedExecution | Promise<OpenedExecution>;
  readonly bind?: ExecutionHost['bind'];
  readonly series?: (handle: ExecutorSessionHandle) => readonly MarketSeries[];
  readonly authorize?: PumpAuthorize;
  readonly risk?: RiskGate;
  readonly approval?: ApprovalGate;
  readonly now?: () => number;
  readonly timers?: ClockTimers;
  readonly onError?: (executorSessionId: string, error: unknown) => void;
  readonly createRuntime?: (options: ExecutorSessionRuntimeOptions) => ExecutorSessionRuntime;
}

export interface ExecutorSessionService {
  create(header: ExecutorSessionHeader): Promise<ExecutorSessionHandle>;
  open(executorSessionId: string): Promise<ExecutorSessionHandle | undefined>;
  close(executorSessionId: string): Promise<void>;
  composeOf(executorSessionId: string): ComposeExecutor | undefined;
  readonly runtime: ExecutorSessionRuntime;
  readonly size: number;
}

export function createExecutorSessionService(options: ExecutorSessionServiceOptions): ExecutorSessionService {
  const handles = new Map<string, ExecutorSessionHandle>();
  const composes = new Map<string, ComposeExecutor>();
  const runtime = (options.createRuntime ?? createExecutorSessionRuntime)({
    composeOf: async (handle, seed) => {
      const existing = composes.get(handle.id);
      if (existing !== undefined) return existing;
      const compose = await createSessionCompose({
        registry: options.registry,
        handle,
        restore: seed.pending,
        openExecution: options.openExecution,
        ...(options.bind === undefined ? {} : { bind: options.bind }),
        ...(options.now === undefined ? {} : { now: options.now }),
      });
      composes.set(handle.id, compose);
      return compose;
    },
    market: options.market,
    ...(options.series === undefined ? {} : { series: options.series }),
    ...(options.authorize === undefined ? {} : { authorize: options.authorize }),
    ...(options.risk === undefined ? {} : { risk: options.risk }),
    ...(options.approval === undefined ? {} : { approval: options.approval }),
    ...(options.now === undefined ? {} : { now: options.now }),
    ...(options.timers === undefined ? {} : { timers: options.timers }),
    ...(options.onError === undefined ? {} : { onError: options.onError }),
  });

  return {
    async create(header) {
      const handle = await createExecutorSession({ header, persistence: options.persistence });
      handles.set(handle.id, handle);
      try {
        await runtime.created(handle);
        return handle;
      } catch (error) {
        handles.delete(handle.id);
        await handle.close().catch(() => undefined);
        throw error;
      }
    },
    async open(executorSessionId) {
      const existing = handles.get(executorSessionId);
      if (existing !== undefined) return existing;
      let handle: ExecutorSessionHandle | undefined;
      try {
        handle = await openExecutorSession({ executorSessionId, persistence: options.persistence });
      } catch (error) {
        if ((error as { code?: unknown }).code === 'not-found') return undefined;
        throw error;
      }
      handles.set(handle.id, handle);
      try {
        await runtime.opened(handle);
        return handle;
      } catch (error) {
        handles.delete(handle.id);
        await handle.close().catch(() => undefined);
        throw error;
      }
    },
    async close(executorSessionId) {
      const handle = handles.get(executorSessionId);
      if (handle === undefined) return;
      handles.delete(executorSessionId);
      await runtime.release(executorSessionId);
      await composes.get(executorSessionId)?.close();
      composes.delete(executorSessionId);
      for (const entry of handle.header.compose.executors) options.registry.release(entry.executorId);
      await handle.close();
    },
    composeOf: (id) => composes.get(id),
    runtime,
    get size() { return handles.size; },
  };
}

export function executorSessionRecordOf(handle: ExecutorSessionHandle): ExecutorSessionRecord {
  return {
    id: handle.id,
    header: handle.header,
    events: (options) => handle.events(options),
  };
}

export function createExecutorSessionSource(options: {
  open(executorSessionId: string): Promise<ExecutorSessionHandle | undefined>;
}): ExecutorSessionSource {
  return { get: async (id) => { const handle = await options.open(id); return handle === undefined ? undefined : executorSessionRecordOf(handle); } };
}
