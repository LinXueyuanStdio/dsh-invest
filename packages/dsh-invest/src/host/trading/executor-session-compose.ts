import {
  createComposeExecutor, restoreInboxItems,
  type ComposeExecutor, type Executor, type ExecutorRegistry, type PendingExecutorEvent,
} from 'dsh-invest-executor';
import type { InboxItem as ProjectedInboxItem } from 'dsh-invest-executor-session-projection';
import type { ExecutorSessionHandle } from 'dsh-invest-executor-session';
import type { ComposedExecutorRef } from 'dsh-invest-executor-session-format';
import { projectExecutorSession } from 'dsh-invest-executor-session-projection';
import type { OpenedExecution, SessionExecutorBinding } from './executor-host.ts';

export interface SessionSeed {
  readonly pending: readonly ProjectedInboxItem[];
  readonly lastTickAt: number | undefined;
  readonly tickSeq: number;
  /** 已停止的日志不再启动 clock，避免只读会话继续追加 turn。 */
  readonly terminal: boolean;
  /** 最后状态是 running：只有这类日志允许在 open 时重新 attach。 */
  readonly recoverable: boolean;
  /** paper/live 执行器自己持有的账本快照；按 executorId 取最新一条 plugin 记录。 */
  readonly executorStates: Readonly<Record<string, unknown>>;
}

export async function sessionSeedOf(handle: ExecutorSessionHandle): Promise<SessionSeed> {
  const events = [];
  for await (const event of handle.events()) events.push(event);
  const snapshot = projectExecutorSession(events);
  let tickSeq = 0;
  for (const event of events) {
    if (event.type === 'turn/start') {
      const trigger = (event.data as { trigger?: { tickSeq?: unknown } }).trigger;
      if (typeof trigger?.tickSeq === 'number' && Number.isSafeInteger(trigger.tickSeq)) {
        tickSeq = Math.max(tickSeq, trigger.tickSeq);
      }
    }
  }
  // 旧日志可能停在 session/paused：不再可恢复，但仍要识别为最后状态。
  const lastState = [...events].reverse().find((event) =>
    event.type === 'session/running' || event.type === 'session/paused'
    || event.type === 'session/stopped' || event.type === 'session/interrupted' || event.type === 'session/failed');
  const executorStates: Record<string, unknown> = {};
  for (const event of events) {
    if (event.type !== 'plugin:executor-state') continue;
    const data = event.data;
    if (data === null || typeof data !== 'object' || Array.isArray(data)) continue;
    const row = data as Record<string, unknown>;
    if (typeof row['executorId'] === 'string' && row['executorId'] !== '' && 'state' in row) {
      executorStates[row['executorId']] = row['state'];
    }
  }
  return {
    pending: snapshot.inbox.filter((item) => item.status === 'pending'),
    lastTickAt: snapshot.clock.lastTickAt ?? undefined,
    tickSeq,
    terminal: events.some((event) => event.type === 'session/stopped' || event.type === 'session/interrupted' || event.type === 'session/failed'),
    recoverable: lastState?.type === 'session/running',
    executorStates,
  };
}

export interface SessionComposeOptions {
  readonly registry: ExecutorRegistry;
  readonly handle: ExecutorSessionHandle;
  openExecution(entry: ComposedExecutorRef): OpenedExecution | Promise<OpenedExecution>;
  readonly restore?: readonly ProjectedInboxItem[];
  readonly restoreStates?: Readonly<Record<string, unknown>>;
  readonly bind?: (executorId: string, binding: SessionExecutorBinding) => () => void;
  readonly now?: () => number;
}

export async function createSessionCompose(options: SessionComposeOptions): Promise<ComposeExecutor> {
  const now = options.now ?? (() => Date.now());
  let nextSeq = options.handle.lastSeq + 1;
  let chain: Promise<void> = Promise.resolve();
  function append(event: PendingExecutorEvent): Promise<void> {
    const write = chain.then(async () => {
      await options.handle.append([{ ...event, seq: nextSeq++, time: now() }]);
    });
    chain = write.catch(() => undefined);
    return write;
  }
  const executors: Executor[] = [];
  for (const entry of options.handle.header.compose.executors) {
    const restore = restoreInboxItems(options.restore ?? [], {
      kind: 'executor', executorId: entry.executorId, accountId: entry.accountId,
    });
    const opened = await options.openExecution(entry);
    const state = options.restoreStates?.[entry.executorId];
    if (state !== undefined) opened.trading.restoreState?.(options.handle.id, state);
    const unbind = options.bind?.(entry.executorId, {
      append, executorSessionId: options.handle.id, opened,
    });
    try {
      executors.push(options.registry.create(entry.executorId, entry.pluginId, entry.kind, entry.mode, {
        accountId: entry.accountId, mode: entry.mode, venue: entry.venue, accountRef: entry.accountRef,
      }, restore));
    } finally {
      unbind?.();
    }
  }
  return createComposeExecutor({ ownActions: [], executors, append, restore: options.restore ?? [], now });
}
