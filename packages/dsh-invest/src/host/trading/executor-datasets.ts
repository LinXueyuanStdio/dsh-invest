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
import type {
  DatasetProvider,
  DatasetSubscribeContext,
  DatasetSubscription,
} from '../../shared/invest/dataset.ts';
import {
  SESSION_JOURNAL_DATASET_ID,
  SESSION_VIEW_DATASET_ID,
} from '../../shared/invest/session.ts';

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
  return [view, journal];
}
