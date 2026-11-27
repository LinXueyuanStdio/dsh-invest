/**
 * 执行会话的 core-owned dataset：`session-view` / `session-journal`。
 *
 * `ExecutorSessionApi` 仍是上游；这里把它的两个异步迭代器包成 dataset，
 * 用 journal 投递语义保证 patch/事件不丢。旧 `exec-view`/`exec-journal` kind
 * 暂时保留给旧宿主/旧客户端。
 *
 * @module dsh-invest/host/trading/executor-datasets
 */

import type {
  ExecutorJournalFrame,
  ExecutorSessionApi,
  ExecutorViewEvent,
} from 'dsh-invest-executor-api';
import type { ExecutorEvent } from 'dsh-invest-executor-session-format';
import type {
  DatasetProvider,
  DatasetSubscribeContext,
  DatasetSubscription,
} from '../../shared/invest/dataset.ts';
import {
  SESSION_EXECUTION_EVENTS_DATASET_ID,
  SESSION_JOURNAL_DATASET_ID,
  SESSION_VIEW_DATASET_ID,
} from '../../shared/invest/session.ts';
import {
  ExecutionEventCoalescer,
  SESSION_EXECUTION_EVENT_SCHEMA,
  hintOf,
  sessionExecutionParams,
} from './execution-events.ts';

function text(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined;
}

function fromSeqOf(value: unknown): number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : 0;
}

function sessionOf(params: Readonly<Record<string, unknown>>): string {
  const id = text(params['sessionId']);
  if (id === undefined) throw Object.assign(new Error('sessionId 必须是非空字符串'), { code: 'bad-args' });
  return id;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => { setTimeout(resolve, ms); });
}

export interface ExecutorDatasetOptions {
  readonly sessionsFor: (hints: { readonly workspace: string }) => Promise<ExecutorSessionApi>;
  /**
   * 订阅会话 append（执行事件提示用）；缺省时该 dataset 仍注册，但订阅会报
   * `not-covered`。index 用 `executorHostFor(workspace).watchAppend` 接上。
   */
  readonly watchAppend?: (
    workspace: string,
    sessionId: string,
    listener: (event: ExecutorEvent) => void,
  ) => () => void;
  readonly warn?: (message: string) => void;
}

function follow<T>(
  ctx: DatasetSubscribeContext,
  sessionId: string,
  open: (api: ExecutorSessionApi) => AsyncIterable<T>,
  emit: (value: T) => void,
  options: ExecutorDatasetOptions,
  warn: (message: string) => void,
): DatasetSubscription {
  let stopped = false;
  void (async () => {
    let attempt = 0;
    while (!stopped && !ctx.signal.aborted) {
      try {
        const api = await options.sessionsFor({ workspace: ctx.workspace as string });
        attempt = 0;
        for await (const value of open(api)) {
          if (stopped || ctx.signal.aborted) return;
          emit(value);
        }
      } catch (error) {
        if (stopped || ctx.signal.aborted) return;
        warn(`executor dataset '${sessionId}' 断流:${error instanceof Error ? error.message : String(error)}`);
      }
      if (stopped || ctx.signal.aborted) return;
      attempt += 1;
      await delay(Math.min(10_000, 1_000 * 2 ** (attempt - 1)));
    }
  })();
  return { stop: () => { stopped = true; } };
}

function workspaceOf(ctx: DatasetSubscribeContext): string {
  if (ctx.workspace === undefined || ctx.workspace.trim() === '') {
    throw Object.assign(new Error('workspace 为空，无法打开执行会话 dataset'), { code: 'bad-args' });
  }
  return ctx.workspace;
}

/**
 * 造两个执行会话 dataset。
 * @param options - 会话 API 解析与诊断出口。
 * @returns dataset provider 数组。
 */
export function createExecutorDatasets(options: ExecutorDatasetOptions): readonly DatasetProvider[] {
  const warn = options.warn ?? (() => {});
  const view: DatasetProvider = {
    id: SESSION_VIEW_DATASET_ID,
    plugin: 'dsh-invest',
    title: { zh: '执行会话视图', en: 'Execution view' },
    description: { zh: '会话视图快照与补丁', en: 'Session view snapshot and patches' },
    delivery: 'journal',
    minIntervalMs: 1_000,
    async read(ctx) {
      const sessionId = sessionOf(ctx.params);
      const workspace = ctx.workspace;
      if (workspace === undefined) throw Object.assign(new Error('workspace 为空'), { code: 'bad-args' });
      const api = await options.sessionsFor({ workspace });
      return api.snapshot(sessionId);
    },
    subscribe(ctx, emit) {
      const sessionId = sessionOf(ctx.params);
      const workspace = workspaceOf(ctx);
      void workspace;
      return follow<ExecutorViewEvent>(
        ctx,
        sessionId,
        (api) => api.eventStream(sessionId, fromSeqOf(ctx.params['fromSeq'])),
        emit,
        options,
        warn,
      );
    },
  };
  const journal: DatasetProvider = {
    id: SESSION_JOURNAL_DATASET_ID,
    plugin: 'dsh-invest',
    title: { zh: '执行会话日志', en: 'Execution journal' },
    description: { zh: '会话事件日志', en: 'Session event journal' },
    delivery: 'journal',
    minIntervalMs: 1_000,
    async read() {
      throw Object.assign(new Error('session-journal 只支持订阅'), { code: 'not-implemented' });
    },
    subscribe(ctx, emit) {
      const sessionId = sessionOf(ctx.params);
      workspaceOf(ctx);
      return follow<ExecutorJournalFrame>(
        ctx,
        sessionId,
        (api) => api.journal(sessionId, fromSeqOf(ctx.params['fromSeq'])),
        emit,
        options,
        warn,
      );
    },
  };
  const executionEvents: DatasetProvider = {
    id: SESSION_EXECUTION_EVENTS_DATASET_ID,
    plugin: 'dsh-invest',
    title: { zh: '执行事件', en: 'Execution events' },
    description: {
      zh: '订单/成交的唤醒提示，只带身份与状态，不含量价费',
      en: 'Order/fill wake-up hints with identity and status only',
    },
    delivery: 'journal',
    current: 1,
    versions: { 1: { schema: SESSION_EXECUTION_EVENT_SCHEMA } },
    async read() {
      throw Object.assign(new Error('session-execution-events 只支持订阅'), { code: 'not-implemented' });
    },
    subscribe(ctx, emit) {
      if (options.watchAppend === undefined) {
        throw Object.assign(new Error('这个部署没有接执行事件监听'), { code: 'not-covered' });
      }
      const params = sessionExecutionParams(ctx.params);
      const workspace = workspaceOf(ctx);
      const coalescer = new ExecutionEventCoalescer(100, emit);
      let stopped = false;
      const unwatch = options.watchAppend(workspace, params.sessionId, (event) => {
        if (stopped) return;
        const hint = hintOf(event, params.accountId);
        if (hint !== undefined) coalescer.push(hint);
      });
      return {
        stop: () => {
          stopped = true;
          coalescer.stop();
          unwatch();
        },
      };
    },
  };
  return [view, journal, executionEvents];
}
