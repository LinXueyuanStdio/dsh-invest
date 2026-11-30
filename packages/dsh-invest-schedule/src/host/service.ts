/**
 * 自动化任务的服务与运行时。
 *
 * ## 它拥有什么
 *
 *  · 任务/运行记录的读写(经宿主 `storageDomain`,同步读、写链排队);
 *  · 一个宿主定时器,按 `nextAttemptAt ?? scheduledAt` 找最近的任务;
 *  · 每个任务一个运行槽(同一任务同时只跑一个实例)与一个超时上限;
 *  · 失败退避与停用阈值;工作区消失时停用但不删除。
 *
 * ## 它不拥有什么
 *
 *  · 对话投递 —— 那是宿主 `ctx.schedule` 的事;
 *  · 处理器实现 —— 功能包用 `registerHandler` 注册,本包只认名字与参数;
 *  · 跨表事务 —— 宿主的 domain 只给单条写链,所以 `run` 与 `task` 的两次写入
 *    不是原子的。崩在中间会留下一条 run 而没有推进 task;下一次 drive 会重跑
 *    同一个发生时点(处理器必须幂等)。
 *
 * @module dsh-invest-schedule/host/service
 */

import { randomUUID } from 'node:crypto';
import { isAbsolute } from 'node:path';
import type { Domain, KvTable } from '@deepseek-ai/dsh-storage-domain';
import type {
  DrivenSchedule,
  InvestScheduleService,
  ScheduleOutcome,
  ScheduleRunView,
  ScheduleSettledInput,
} from 'dsh-invest';
import type { ScheduleDomain } from './domain.ts';
import { firstFutureOccurrence, nextAfter, normalizeTiming, resolveOccurrence, TimingError } from './recurrence.ts';
import {
  BUILTIN_HANDLERS,
  matchesFilter,
  matchesSearch,
  taskView,
  timingKey,
  type CreateScheduleInput,
  type ScheduleFilter,
  type ScheduleHandlerInfo,
  type ScheduleRun,
  type ScheduleRunTrigger,
  type ScheduleTask,
  type ScheduleTaskView,
  type ScheduleTiming,
  type UpdateSchedulePatch,
} from '../shared/schedule.ts';

/** 任务同时只跑一个实例;单次执行上限。 */
export const DEFAULT_TIMEOUT_MS = 60_000;
/** 连续失败到这个数就停用。 */
export const DEFAULT_MAX_FAILURES = 5;
/** 第一次退避 30 秒,之后翻倍。 */
export const DEFAULT_BACKOFF_BASE_MS = 30_000;
/** 退避上限 6 小时。 */
export const DEFAULT_BACKOFF_MAX_MS = 6 * 60 * 60_000;
/** 每个任务保留的运行记录数。 */
export const DEFAULT_RUN_RETENTION = 50;
/** Node timer 能表示的最大延迟。 */
export const MAX_TIMER_DELAY_MS = 2_147_483_647;

/** 定时器端口;测试用假时钟替换。 */
export interface ScheduleTimers {
  set(run: () => void, delayMs: number): unknown;
  clear(handle: unknown): void;
}

const defaultTimers: ScheduleTimers = {
  set: (run, delayMs) => {
    const handle = setTimeout(run, delayMs);
    (handle as { unref?: () => void }).unref?.();
    return handle;
  },
  clear: (handle) => {
    clearTimeout(handle as ReturnType<typeof setTimeout>);
  },
};

/** 失败码。`schedule_conflict` 是对外稳定码,其余是本地归类。 */
export type ScheduleErrorCode =
  | 'not-found'
  | 'invalid-input'
  | 'no-future-occurrence'
  | 'schedule_conflict'
  | 'storage-unavailable'
  | 'workspace-missing'
  | 'handler-missing'
  | 'busy'
  | 'handler-failed'
  | 'timeout';

/** 一次操作的结论。 */
export type ScheduleResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly code: ScheduleErrorCode; readonly message: string };

/** 处理器收到的输入。`signal` 在超时或服务卸载时 abort。 */
export interface ScheduleHandlerInput {
  readonly task: ScheduleTask;
  readonly occurrenceAt: string;
  readonly trigger: ScheduleRunTrigger;
  readonly signal: AbortSignal;
}

/** 处理器。必须幂等:崩溃恢复时同一个 occurrenceAt 可能再来一次。 */
export type ScheduleHandler = (input: ScheduleHandlerInput) => void | Promise<void>;

/** 服务选项。 */
export interface ScheduleServiceOptions {
  readonly domain: Domain<ScheduleDomain>;
  readonly now?: () => number;
  readonly timers?: ScheduleTimers;
  /** 工作区是否仍存在;undefined 表示这个部署没有 workspace registry(fail open)。 */
  readonly isWorkspaceAvailable?: (workspace: string) => boolean | undefined;
  /** 发出内置处理器的 Cordis 事件。 */
  readonly emit?: (event: string, payload: unknown) => void;
  readonly warn?: (message: string) => void;
  readonly timeoutMs?: number;
  readonly maxFailures?: number;
  readonly backoffBaseMs?: number;
  readonly backoffMaxMs?: number;
  readonly runRetention?: number;
  readonly randomId?: () => string;
  /** core 的调度服务；缺席时退回旧的插件 timer。 */
  readonly scheduler?: InvestScheduleService;
}

/** CAS 失败。变换在 domain 写链上抛它,内存与介质都不会变。 */
class ConflictError extends Error {
  constructor() {
    super('schedule_conflict');
    this.name = 'ConflictError';
  }
}

/** 超时。 */
class HandlerTimeoutError extends Error {
  constructor() {
    super(`handler did not settle within the timeout`);
    this.name = 'HandlerTimeoutError';
  }
}

/** 一次执行的结论(尚未落盘)。 */
interface ExecutionOutcome {
  readonly ok: boolean;
  readonly error?: string;
  readonly code?: ScheduleErrorCode;
  readonly durationMs: number;
}

/** 列表查询。 */
export interface ScheduleListQuery {
  readonly status?: ScheduleFilter;
  readonly search?: string;
}

/** 运行记录查询结果。 */
export interface ScheduleRunList {
  readonly task: ScheduleTaskView;
  readonly runs: readonly ScheduleRun[];
}

/**
 * 错误码按结构读,不按 `instanceof`。
 *
 * `@deepseek-ai/dsh-storage-domain` 可能同时存在于插件依赖与宿主依赖里,两份模块的
 * `DomainError` 不是同一个类;而 code 集合是稳定契约。`already-open` / `invalid-record`
 * / `missing-key` / `closed` 都直接来自宿主,不另造一套。
 */
function domainCodeOf(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null) return undefined;
  const code = (error as { code?: unknown }).code;
  return typeof code === 'string' ? code : undefined;
}

/** 把 domain/storage 错误折成结果码。 */
function mapError(error: unknown): { code: ScheduleErrorCode; message: string } {
  const message = error instanceof Error ? error.message : String(error);
  const code = domainCodeOf(error);
  if (code === 'missing-key') return { code: 'not-found', message };
  if (code === 'conflict') return { code: 'schedule_conflict', message: 'schedule_conflict' };
  return { code: 'storage-unavailable', message };
}

/** 单调不减的 updatedAt。 */
function nextUpdatedAt(previous: string, now: number): string {
  return new Date(Math.max(now, Date.parse(previous) + 1)).toISOString();
}

/** 退避时长。 */
function backoffMs(failures: number, base: number, max: number): number {
  const exponent = Math.max(0, failures - 1);
  return Math.min(base * 2 ** exponent, max);
}

/** 处理器事件的固定映射。 */
const BUILTIN_EVENTS: Readonly<Record<string, string>> = Object.freeze({
  'executor.tick': 'invest-schedule/tick',
  'market.alert': 'invest-schedule/alert',
  'review.judge': 'invest-schedule/review',
  'event.remind': 'invest-schedule/remind',
});

/**
 * 自动化任务服务。生命周期由调用方持有:`dispose()` 停表并等已接受的执行。
 */
export class ScheduleService {
  private readonly now: () => number;
  private readonly timers: ScheduleTimers;
  private readonly tasks: KvTable<string, ScheduleTask>;
  private readonly runs: KvTable<string, ScheduleRun>;
  private readonly timeoutMs: number;
  private readonly maxFailures: number;
  private readonly backoffBaseMs: number;
  private readonly backoffMaxMs: number;
  private readonly runRetention: number;
  private readonly randomId: () => string;
  private readonly handlers = new Map<string, ScheduleHandler>();
  private readonly handlerTitles = new Map<string, string>();
  private scheduler: InvestScheduleService | undefined;
  private readonly definitions = new Map<string, () => void>();
  private readonly startedAt = new Map<string, number>();
  private readonly running = new Set<string>();
  private readonly active = new Set<Promise<unknown>>();
  private readonly controllers = new Set<AbortController>();
  private readonly catchup = new Set<string>();
  private timer: unknown;
  private driving: Promise<void> | undefined;
  private again = false;
  private started = false;
  private stopping = false;

  /**
   * @param options - domain、时钟/定时器、工作区探测与处理器事件出口。
   */
  constructor(private readonly options: ScheduleServiceOptions) {
    this.now = options.now ?? (() => Date.now());
    this.timers = options.timers ?? defaultTimers;
    this.tasks = options.domain.table('tasks');
    this.runs = options.domain.table('runs');
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.maxFailures = options.maxFailures ?? DEFAULT_MAX_FAILURES;
    this.backoffBaseMs = options.backoffBaseMs ?? DEFAULT_BACKOFF_BASE_MS;
    this.backoffMaxMs = options.backoffMaxMs ?? DEFAULT_BACKOFF_MAX_MS;
    this.runRetention = options.runRetention ?? DEFAULT_RUN_RETENTION;
    this.randomId = options.randomId ?? (() => randomUUID());
    this.scheduler = options.scheduler;
  }

  /** 注册一个处理器。同名后注册的覆盖先注册的;返回撤销器。 */
  registerHandler(id: string, handler: ScheduleHandler, title?: string): () => void {
    const key = id.trim();
    if (key === '') throw new Error('handler id must not be empty');
    this.handlers.set(key, handler);
    const label = title?.trim() ?? '';
    if (label === '') this.handlerTitles.delete(key);
    else this.handlerTitles.set(key, label);
    return () => {
      if (this.handlers.get(key) !== handler) return;
      this.handlers.delete(key);
      this.handlerTitles.delete(key);
    };
  }

  /** 当前可选处理器:内置四个 + 已注册的。 */
  handlersList(): readonly ScheduleHandlerInfo[] {
    const known = new Map(BUILTIN_HANDLERS.map((handler) => [handler.id, handler]));
    for (const id of this.handlers.keys()) {
      if (!known.has(id)) known.set(id, { id, label: this.handlerTitles.get(id) ?? id });
    }
    return [...known.values()];
  }

  /** 列表。同步读内存;按下次触发升序,无下次触发的排最后。 */
  list(query: ScheduleListQuery = {}): readonly ScheduleTaskView[] {
    const filter = query.status ?? 'all';
    const search = query.search ?? '';
    return [...this.tasks.entries()]
      .map(([, task]) => taskView(task))
      .filter((task) => matchesFilter(task.status, filter) && matchesSearch(task, search))
      .sort((left, right) => {
        const a = left.nextAt === undefined ? Number.POSITIVE_INFINITY : Date.parse(left.nextAt);
        const b = right.nextAt === undefined ? Number.POSITIVE_INFINITY : Date.parse(right.nextAt);
        if (a !== b) return a - b;
        return left.createdAt.localeCompare(right.createdAt);
      });
  }

  /** 读一个任务。 */
  view(id: string): ScheduleTaskView | undefined {
    const task = this.tasks.get(id);
    return task === undefined ? undefined : taskView(task);
  }

  /** 读一个任务的运行记录(新到旧)。 */
  runsOf(id: string, limit = 50): ScheduleRunList | undefined {
    const task = this.tasks.get(id);
    if (task === undefined) return undefined;
    const all = [...this.runs.entries()]
      .map(([, run]) => run)
      .filter((run) => run.taskId === id)
      .sort((left, right) => right.startedAt.localeCompare(left.startedAt))
      .slice(0, Math.max(1, Math.min(limit, this.runRetention)));
    return { task: taskView(task), runs: all };
  }

  /** 接上 core 调度器；已启动时把现有任务全部登记为 define。 */
  attachScheduler(scheduler: InvestScheduleService): void {
    this.scheduler = scheduler;
    if (this.started && !this.stopping) {
      for (const id of this.tasks.keys()) this.syncTask(id);
    }
  }

  /** 外部状态变了，重排 core 的 timer。 */
  touch(): void {
    this.scheduler?.touch();
  }

  private definitionOf(task: ScheduleTask): DrivenSchedule {
    const id = task.id;
    return {
      id: `task:${id}`,
      owner: 'dsh-invest-schedule',
      origin: 'task',
      title: { zh: task.title, en: task.title },
      cadence: { zh: '按任务规则', en: 'Per task rule' },
      scope: { kind: 'workspace', root: task.workspace },
      timeoutMs: this.timeoutMs,
      dueAt: (now) => {
        const current = this.tasks.get(id);
        if (current === undefined || current.status !== 'active') return undefined;
        const at = Date.parse(current.nextAttemptAt ?? current.scheduledAt);
        return Number.isFinite(at) ? at : undefined;
      },
      run: (input) => this.invokeTask(id, input),
      onSettled: (input) => this.settleTask(id, input),
      status: () => this.tasks.get(id)?.status ?? 'ended',
      lastRun: () => runViewOf(this.tasks.get(id)?.lastResult),
      pause: async () => { await this.writeStatus(id, 'paused'); },
      resume: async () => { await this.resumeTask(id); },
    };
  }

  private syncTask(id: string): void {
    const scheduler = this.scheduler;
    if (scheduler === undefined) {
      this.requestDrive();
      return;
    }
    const existing = this.definitions.get(id);
    if (existing !== undefined) {
      this.definitions.delete(id);
      try { existing(); } catch { /* 已清理 */ }
    }
    const task = this.tasks.get(id);
    if (this.started && !this.stopping && task !== undefined && (task.status === 'active' || task.status === 'paused')) {
      this.definitions.set(id, scheduler.define(this.definitionOf(task)));
    }
    scheduler.touch();
  }

  private undefineTask(id: string): void {
    const existing = this.definitions.get(id);
    if (existing === undefined) return;
    this.definitions.delete(id);
    try { existing(); } catch { /* 已清理 */ }
    this.scheduler?.touch();
  }

  private async writeStatus(id: string, status: 'paused' | 'active'): Promise<void> {
    const at = this.now();
    try {
      await this.tasks.update(id, (stored) => ({
        ...stored,
        status,
        nextAttemptAt: undefined,
        ...(status === 'active' ? { disabledReason: undefined, failures: 0 } : {}),
        updatedAt: nextUpdatedAt(stored.updatedAt, at),
      }));
      this.syncTask(id);
    } catch (error) {
      this.options.warn?.(`task ${id} status was not saved: ${String(error)}`);
    }
  }

  private async resumeTask(id: string): Promise<void> {
    const current = this.tasks.get(id);
    if (current === undefined) return;
    let scheduledAt: string;
    try {
      scheduledAt = firstFutureOccurrence(current.timing, this.now());
    } catch {
      await this.disable(id, 'invalid-timing');
      return;
    }
    const at = this.now();
    try {
      await this.tasks.update(id, (stored) => ({
        ...stored,
        scheduledAt,
        status: 'active',
        disabledReason: undefined,
        failures: 0,
        nextAttemptAt: undefined,
        updatedAt: nextUpdatedAt(stored.updatedAt, at),
      }));
      this.syncTask(id);
    } catch (error) {
      this.options.warn?.(`task ${id} resume was not saved: ${String(error)}`);
    }
  }

  private async invokeTask(
    id: string,
    input: { readonly at: number; readonly scheduledAt: number; readonly cause: 'due' | 'catchup' | 'manual' | 'wake'; readonly signal: AbortSignal },
  ): Promise<ScheduleOutcome> {
    const task = this.tasks.get(id);
    if (task === undefined) return { ok: false, code: 'not-found', error: `task ${id} was not found` };
    const handler = this.handlers.get(task.handler);
    if (handler === undefined) {
      return { ok: false, code: 'handler-missing', error: `no handler registered for "${task.handler}"` };
    }
    const trigger: ScheduleRunTrigger = input.cause === 'manual'
      ? 'manual'
      : input.cause === 'catchup' ? 'catchup' : 'schedule';
    this.startedAt.set(id, this.now());
    try {
      await handler({ task, occurrenceAt: new Date(input.scheduledAt).toISOString(), trigger, signal: input.signal });
      return { ok: true };
    } catch (error) {
      return { ok: false, code: 'handler-failed', error: error instanceof Error ? error.message : String(error) };
    }
  }

  private async settleTask(id: string, input: ScheduleSettledInput): Promise<void> {
    const task = this.tasks.get(id);
    if (task === undefined) return;
    const startedAt = this.startedAt.get(id) ?? input.at;
    this.startedAt.delete(id);
    const trigger: ScheduleRunTrigger = input.cause === 'manual'
      ? 'manual'
      : input.cause === 'catchup' ? 'catchup' : 'schedule';
    const advance = input.cause !== 'manual' && input.outcome.code !== 'handler-missing';
    let occurrenceAt = new Date(input.scheduledAt).toISOString();
    let nextScheduledAt: string | undefined;
    if (advance) {
      try {
        if (task.nextAttemptAt !== undefined) {
          occurrenceAt = task.scheduledAt;
          nextScheduledAt = nextAfter(task.timing, input.at);
        } else {
          const occurrence = resolveOccurrence(task.timing, task.scheduledAt, input.at);
          occurrenceAt = occurrence.occurrenceAt;
          nextScheduledAt = occurrence.nextScheduledAt;
        }
      } catch {
        await this.disable(id, 'invalid-timing');
        return;
      }
    }

    const finishedAt = input.at;
    const durationMs = Math.max(0, finishedAt - startedAt);
    const run: ScheduleRun = {
      id: `run-${this.randomId()}`,
      taskId: id,
      trigger,
      occurrenceAt,
      startedAt: new Date(startedAt).toISOString(),
      finishedAt: new Date(finishedAt).toISOString(),
      ok: input.outcome.ok,
      durationMs,
      ...(input.outcome.error === undefined ? {} : { error: input.outcome.error }),
    };
    try {
      await this.runs.put(run.id, run);
    } catch (error) {
      this.options.warn?.(`run record for ${id} was not saved: ${String(error)}`);
    }
    if (input.outcome.code === 'handler-missing') {
      await this.disable(id, 'handler-missing');
      await this.pruneRuns(id);
      return;
    }
    const code: ScheduleErrorCode | undefined = input.outcome.code === 'timeout'
      ? 'timeout'
      : input.outcome.code === 'handler-failed' ? 'handler-failed' : undefined;
    await this.commitOutcome(id, { ok: input.outcome.ok, durationMs, ...(code === undefined ? {} : { code }), ...(input.outcome.error === undefined ? {} : { error: input.outcome.error }) }, occurrenceAt, nextScheduledAt, advance);
    await this.pruneRuns(id);
  }

  private async disable(id: string, reason: 'handler-missing' | 'invalid-timing'): Promise<void> {
    const at = this.now();
    try {
      await this.tasks.update(id, (stored) => stored.status === 'disabled'
        ? stored
        : {
            ...stored,
            status: 'disabled',
            disabledReason: reason,
            nextAttemptAt: undefined,
            updatedAt: nextUpdatedAt(stored.updatedAt, at),
          });
      this.syncTask(id);
    } catch (error) {
      this.options.warn?.(`task ${id} could not be disabled: ${String(error)}`);
    }
  }

  /** 新建任务。 */
  async create(input: CreateScheduleInput): Promise<ScheduleResult<ScheduleTaskView>> {
    const title = input.title.trim();
    if (title === '' || title.length > 120) {
      return { ok: false, code: 'invalid-input', message: 'title must be 1..120 characters' };
    }
    const handler = input.handler.trim();
    if (handler === '') return { ok: false, code: 'invalid-input', message: 'handler must not be empty' };
    const workspace = input.workspace.trim();
    if (workspace === '' || !isAbsolute(workspace)) {
      return { ok: false, code: 'invalid-input', message: 'workspace must be an absolute path' };
    }
    let timing: ScheduleTiming;
    try {
      timing = normalizeTiming(input.timing);
    } catch (error) {
      if (error instanceof TimingError) return { ok: false, code: 'invalid-input', message: error.message };
      throw error;
    }
    let scheduledAt: string;
    try {
      scheduledAt = firstFutureOccurrence(timing, this.now());
    } catch (error) {
      if (error instanceof TimingError) return { ok: false, code: 'no-future-occurrence', message: error.message };
      throw error;
    }
    const at = new Date(this.now()).toISOString();
    const task: ScheduleTask = {
      id: `task-${this.randomId()}`,
      title,
      handler,
      payload: { ...(input.payload ?? {}) },
      workspace,
      timing,
      rule: input.timing,
      scheduledAt,
      status: 'active',
      failures: 0,
      createdAt: at,
      updatedAt: at,
    };
    try {
      await this.tasks.put(task.id, task);
    } catch (error) {
      return { ok: false, ...mapError(error) };
    }
    this.syncTask(task.id);
    return { ok: true, value: taskView(task) };
  }

  /**
   * 编辑任务。`expectedUpdatedAt` 参与 CAS:不一致返回 `schedule_conflict`,
   * 不写介质。等价的 timing 保留已提交的 `scheduledAt`。
   */
  async update(
    id: string,
    patch: UpdateSchedulePatch,
    expectedUpdatedAt?: string,
  ): Promise<ScheduleResult<ScheduleTaskView>> {
    const current = this.tasks.get(id);
    if (current === undefined) return { ok: false, code: 'not-found', message: `task ${id} was not found` };
    const title = patch.title === undefined ? current.title : patch.title.trim();
    if (title === '' || title.length > 120) {
      return { ok: false, code: 'invalid-input', message: 'title must be 1..120 characters' };
    }
    const handler = patch.handler === undefined ? current.handler : patch.handler.trim();
    if (handler === '') return { ok: false, code: 'invalid-input', message: 'handler must not be empty' };
    let timing: ScheduleTiming = current.timing;
    if (patch.timing !== undefined) {
      try {
        // 先规范化再比较:05 09 与 5 9 是同一规则,不该移动已提交时点。
        timing = normalizeTiming(patch.timing);
      } catch (error) {
        if (error instanceof TimingError) return { ok: false, code: 'invalid-input', message: error.message };
        throw error;
      }
    }
    const changed = timingKey(timing) !== timingKey(current.timing);
    const at = this.now();
    let scheduledAt = current.scheduledAt;
    if (changed) {
      try {
        scheduledAt = firstFutureOccurrence(timing, at);
      } catch (error) {
        if (error instanceof TimingError) {
          if (current.status === 'paused' || current.status === 'disabled') {
            // 暂停/停用任务允许保存一个暂无未来时点的规则;恢复时再拒绝。
            scheduledAt = current.scheduledAt;
          } else {
            return { ok: false, code: 'no-future-occurrence', message: error.message };
          }
        } else {
          throw error;
        }
      }
    }
    let updated: ScheduleTask;
    try {
      updated = await this.tasks.update(id, (stored) => {
        if (expectedUpdatedAt !== undefined && stored.updatedAt !== expectedUpdatedAt) throw new ConflictError();
        const activate = changed && stored.status === 'ended';
        return {
          ...stored,
          title,
          handler,
          payload: { ...(patch.payload ?? stored.payload) },
          timing,
          ...(patch.timing === undefined ? {} : { rule: patch.timing }),
          scheduledAt,
          // 已结束任务换一条有未来时点的规则 = 重新武装;暂停/停用仍需显式恢复。
          status: activate ? 'active' : stored.status,
          // 停用任务改规则不自动复活,也不清掉停用原因;恢复走 resume。
          failures: changed && stored.status !== 'disabled' ? 0 : stored.failures,
          ...(changed ? {
            nextAttemptAt: undefined,
            ...(stored.status === 'disabled' ? {} : { disabledReason: undefined }),
          } : {}),
          updatedAt: nextUpdatedAt(stored.updatedAt, at),
        };
      });
    } catch (error) {
      if (error instanceof ConflictError) {
        return { ok: false, code: 'schedule_conflict', message: 'schedule_conflict' };
      }
      return { ok: false, ...mapError(error) };
    }
    this.syncTask(id);
    return { ok: true, value: taskView(updated) };
  }

  /** 暂停。已暂停/已结束/已停用重复调用不报错;`expectedUpdatedAt` 参与 CAS。 */
  async pause(id: string, expectedUpdatedAt?: string): Promise<ScheduleResult<ScheduleTaskView>> {
    if (this.scheduler !== undefined) {
      const current = this.tasks.get(id);
      if (current === undefined) return { ok: false, code: 'not-found', message: `task ${id} was not found` };
      if (expectedUpdatedAt !== undefined && current.updatedAt !== expectedUpdatedAt) {
        return { ok: false, code: 'schedule_conflict', message: 'schedule_conflict' };
      }
      try {
        await this.scheduler.pause(`task:${id}`);
      } catch (error) {
        return { ok: false, code: 'not-found', message: error instanceof Error ? error.message : String(error) };
      }
      const task = this.tasks.get(id);
      return task === undefined
        ? { ok: false, code: 'not-found', message: `task ${id} was not found` }
        : { ok: true, value: taskView(task) };
    }
    return this.transition(id, (stored, at) => {
      if (stored.status === 'paused') return stored;
      return {
        ...stored,
        status: 'paused',
        nextAttemptAt: undefined,
        updatedAt: nextUpdatedAt(stored.updatedAt, at),
      };
    }, expectedUpdatedAt);
  }

  /** 恢复。清空连续失败,从当前时刻重新求第一个未来时点;`expectedUpdatedAt` 参与 CAS。 */
  async resume(id: string, expectedUpdatedAt?: string): Promise<ScheduleResult<ScheduleTaskView>> {
    const current = this.tasks.get(id);
    if (current === undefined) return { ok: false, code: 'not-found', message: `task ${id} was not found` };
    if (this.scheduler !== undefined) {
      if (expectedUpdatedAt !== undefined && current.updatedAt !== expectedUpdatedAt) {
        return { ok: false, code: 'schedule_conflict', message: 'schedule_conflict' };
      }
      try {
        await this.scheduler.resume(`task:${id}`);
      } catch (error) {
        return { ok: false, code: 'not-found', message: error instanceof Error ? error.message : String(error) };
      }
      const task = this.tasks.get(id);
      return task === undefined
        ? { ok: false, code: 'not-found', message: `task ${id} was not found` }
        : { ok: true, value: taskView(task) };
    }
    const at = this.now();
    let scheduledAt: string;
    try {
      scheduledAt = firstFutureOccurrence(current.timing, at);
    } catch (error) {
      if (error instanceof TimingError) return { ok: false, code: 'no-future-occurrence', message: error.message };
      throw error;
    }
    return this.transition(id, (stored, now) => {
      // CAS 之外的第二道检查:恢复时工作区必须仍在。
      if (this.options.isWorkspaceAvailable?.(stored.workspace) === false) {
        throw new WorkspaceMissingError(stored.workspace);
      }
      return {
        ...stored,
        scheduledAt,
        status: 'active',
        disabledReason: undefined,
        failures: 0,
        nextAttemptAt: undefined,
        updatedAt: nextUpdatedAt(stored.updatedAt, now),
      };
    }, expectedUpdatedAt);
  }

  /** 删除任务及其运行记录。运行记录删除失败不回滚任务删除。 */
  async remove(id: string): Promise<ScheduleResult<{ readonly deleted: boolean }>> {
    try {
      this.undefineTask(id);
      const deleted = await this.tasks.delete(id);
      const orphans = [...this.runs.entries()]
        .filter(([, run]) => run.taskId === id)
        .map(([key]) => key);
      if (orphans.length > 0) {
        try {
          await this.runs.deleteMany(orphans);
        } catch (error) {
          this.options.warn?.(`runs cleanup failed for ${id}: ${String(error)}`);
        }
      }
      this.requestDrive();
      return { ok: true, value: { deleted } };
    } catch (error) {
      return { ok: false, ...mapError(error) };
    }
  }

  /**
   * 立即执行。不移动已提交的 `scheduledAt`,也不改变生命周期。
   * 同一任务正在运行时返回 `busy`,不排队第二次。
   */
  async runNow(id: string): Promise<ScheduleResult<ScheduleRun>> {
    const task = this.tasks.get(id);
    if (task === undefined) return { ok: false, code: 'not-found', message: `task ${id} was not found` };
    if (this.scheduler !== undefined) {
      const outcome = await this.scheduler.runNow(`task:${id}`);
      const latest = this.runsOf(id, 1)?.runs[0];
      if (outcome.ok || outcome.code === 'timeout' || outcome.code === 'handler-failed' || outcome.code === 'handler-missing') {
        if (latest !== undefined) return { ok: true, value: latest };
      }
      if (outcome.code === 'busy') return { ok: false, code: 'busy', message: 'task is already running' };
      if (outcome.code === 'not-runnable') return { ok: false, code: 'not-found', message: `task ${id} is not runnable` };
      return { ok: false, code: 'handler-failed', message: outcome.error ?? 'task run failed' };
    }
    if (this.running.has(id)) return { ok: false, code: 'busy', message: 'task is already running' };
    const work = this.execute(id, 'manual', false);
    this.active.add(work);
    const run = await work.finally(() => { this.active.delete(work); });
    this.requestDrive();
    if (run.ok) return { ok: true, value: run.value };
    // 处理器失败/超时都已落盘成 run;把那条记录交给调用方,而不是只给一句错误。
    if (run.code === 'handler-failed' || run.code === 'timeout') {
      const latest = this.runsOf(id, 1)?.runs[0];
      if (latest !== undefined) return { ok: true, value: latest };
    }
    return { ok: false, code: run.code, message: run.message };
  }

  /** 启动:有 core 调度器时只登记 define，否则退回旧 timer。 */
  start(): void {
    if (this.started || this.stopping) return;
    this.started = true;
    if (this.scheduler !== undefined) {
      for (const id of this.tasks.keys()) this.syncTask(id);
      return;
    }
    const now = this.now();
    for (const [id, task] of this.tasks.entries()) {
      if (task.status === 'active' && Date.parse(task.scheduledAt) <= now) this.catchup.add(id);
    }
    void this.drive();
  }

  /** 停止:清表、等已接受的执行;之后不再接受新的 tick。 */
  async dispose(): Promise<void> {
    this.stopping = true;
    for (const id of [...this.definitions.keys()]) this.undefineTask(id);
    this.clearTimer();
    for (const controller of this.controllers) controller.abort();
    await Promise.allSettled([...this.active]);
  }

  /** 等当前这一轮调度结束(测试与关停前用)。 */
  async whenIdle(): Promise<void> {
    await this.driving?.catch(() => undefined);
  }

  /** 重算 timer。任何写入之后调用;重复调用只保留一个 timer。 */
  requestDrive(): void {
    if (this.stopping || !this.started) return;
    if (this.scheduler !== undefined) {
      this.scheduler.touch();
      return;
    }
    this.clearTimer();
    if (this.driving !== undefined) {
      this.again = true;
      return;
    }
    let next: number | undefined;
    try {
      next = this.nextDueAt();
    } catch (error) {
      this.options.warn?.(`schedule timer recompute failed: ${error instanceof Error ? error.message : String(error)}`);
      return;
    }
    if (next === undefined) return;
    const delay = Math.max(0, Math.min(next - this.now(), MAX_TIMER_DELAY_MS));
    this.timer = this.timers.set(() => {
      this.timer = undefined;
      void this.drive();
    }, delay);
  }

  /** 最近的 `nextAttemptAt ?? scheduledAt`(只算 active)。 */
  private nextDueAt(): number | undefined {
    let next: number | undefined;
    for (const [, task] of this.tasks.entries()) {
      if (task.status !== 'active') continue;
      const at = Date.parse(task.nextAttemptAt ?? task.scheduledAt);
      if (!Number.isFinite(at)) continue;
      next = next === undefined ? at : Math.min(next, at);
    }
    return next;
  }

  /**
   * 一轮调度:先核对工作区,再并发执行所有到期任务。
   * 并发只发生在任务之间;同一任务由 `running` 集合挡住第二次。
   */
  private drive(): Promise<void> {
    if (this.driving !== undefined) {
      this.again = true;
      return this.driving;
    }
    const loop = async (): Promise<void> => {
      do {
        this.again = false;
        if (this.stopping) return;
        await this.sweepWorkspaces();
        const now = this.now();
        const due = [...this.tasks.entries()]
          .filter(([id, task]) => task.status === 'active'
            && !this.running.has(id)
            && Date.parse(task.nextAttemptAt ?? task.scheduledAt) <= now)
          .map(([id]) => id);
        await Promise.allSettled(due.map((id) => {
          const work = this.execute(id, this.catchup.has(id) ? 'catchup' : 'schedule', true);
          this.active.add(work);
          return work.finally(() => { this.active.delete(work); });
        }));
        this.catchup.clear();
      } while (this.again && !this.stopping);
    };
    this.driving = loop()
      .catch((error: unknown) => {
        this.options.warn?.(`schedule drive failed: ${error instanceof Error ? error.message : String(error)}`);
      })
      .finally(() => {
        this.driving = undefined;
        this.requestDrive();
      });
    return this.driving;
  }

  /** 把工作区已不存在的 active 任务标成 disabled;不删除。 */
  private async sweepWorkspaces(): Promise<void> {
    if (this.options.isWorkspaceAvailable === undefined) return;
    for (const [id, task] of this.tasks.entries()) {
      if (task.status !== 'active') continue;
      if (this.options.isWorkspaceAvailable(task.workspace) !== false) continue;
      try {
        await this.tasks.update(id, (stored) => {
          if (stored.status !== 'active') return stored;
          return {
            ...stored,
            status: 'disabled',
            disabledReason: 'workspace-missing',
            nextAttemptAt: undefined,
            updatedAt: nextUpdatedAt(stored.updatedAt, this.now()),
          };
        });
      } catch (error) {
        this.options.warn?.(`could not disable task ${id}: ${String(error)}`);
      }
    }
  }

  /** 执行一次并把结果落盘。 */
  private async execute(
    id: string,
    trigger: ScheduleRunTrigger,
    advance: boolean,
  ): Promise<ScheduleResult<ScheduleRun>> {
    const task = this.tasks.get(id);
    if (task === undefined) return { ok: false, code: 'not-found', message: `task ${id} was not found` };
    if (this.running.has(id)) return { ok: false, code: 'busy', message: 'task is already running' };
    if (this.options.isWorkspaceAvailable?.(task.workspace) === false) {
      await this.markWorkspaceMissing(id);
      return { ok: false, code: 'workspace-missing', message: `workspace ${task.workspace} is gone` };
    }
    this.running.add(id);
    const startedAt = this.now();
    const startedAtIso = new Date(startedAt).toISOString();
    // 手动执行不消费计划时点,occurrenceAt 取当下;定时执行取最新到期时点。
    let occurrenceAt = startedAtIso;
    let nextScheduledAt: string | undefined;
    if (advance) {
      try {
        if (task.nextAttemptAt !== undefined) {
          // 退避重试钉住失败的那一拍;成功后再推进到 now 之后的第一个未来时点。
          occurrenceAt = task.scheduledAt;
          nextScheduledAt = nextAfter(task.timing, startedAt);
        } else {
          const occurrence = resolveOccurrence(task.timing, task.scheduledAt, startedAt);
          occurrenceAt = occurrence.occurrenceAt;
          nextScheduledAt = occurrence.nextScheduledAt;
        }
      } catch (error) {
        this.running.delete(id);
        const message = error instanceof Error ? error.message : String(error);
        return { ok: false, code: 'invalid-input', message };
      }
    }

    const controller = new AbortController();
    this.controllers.add(controller);
    const outcome = await this.invoke(task, occurrenceAt, trigger, controller);
    this.controllers.delete(controller);
    this.running.delete(id);
    const finishedAt = this.now();
    const run: ScheduleRun = {
      id: `run-${this.randomId()}`,
      taskId: id,
      trigger,
      occurrenceAt,
      startedAt: startedAtIso,
      finishedAt: new Date(finishedAt).toISOString(),
      ok: outcome.ok,
      durationMs: Math.max(0, finishedAt - startedAt),
      ...(outcome.error === undefined ? {} : { error: outcome.error }),
    };
    try {
      await this.runs.put(run.id, run);
    } catch (error) {
      this.options.warn?.(`run record for ${id} was not saved: ${String(error)}`);
    }
    await this.commitOutcome(id, { ...outcome, durationMs: run.durationMs }, occurrenceAt, nextScheduledAt, advance);
    await this.pruneRuns(id);
    return outcome.ok
      ? { ok: true, value: run }
      : { ok: false, code: outcome.code ?? 'handler-failed', message: outcome.error ?? 'handler failed' };
  }

  /** 调处理器并把它折成结论;超时用 timer 抢跑,不等待处理器退出。 */
  private async invoke(
    task: ScheduleTask,
    occurrenceAt: string,
    trigger: ScheduleRunTrigger,
    controller: AbortController,
  ): Promise<ExecutionOutcome> {
    const handler = this.handlers.get(task.handler);
    const started = this.now();
    let handle: unknown;
    const timeout = new Promise<never>((_resolve, reject) => {
      handle = this.timers.set(() => {
        controller.abort();
        reject(new HandlerTimeoutError());
      }, this.timeoutMs);
    });
    try {
      const work = handler !== undefined
        ? Promise.resolve().then(() => handler({ task, occurrenceAt, trigger, signal: controller.signal }))
        : Promise.resolve().then(() => this.emitBuiltin(task, occurrenceAt, trigger));
      work.catch(() => { /* 超时后 work 仍可能 reject;先观察,避免 unhandled rejection */ });
      await Promise.race([work, timeout]);
      return { ok: true, durationMs: Math.max(0, this.now() - started) };
    } catch (error) {
      const timedOut = error instanceof HandlerTimeoutError;
      return {
        ok: false,
        durationMs: Math.max(0, this.now() - started),
        code: timedOut ? 'timeout' : 'handler-failed',
        error: timedOut ? 'timeout' : error instanceof Error ? error.message : String(error),
      };
    } finally {
      if (handle !== undefined) this.timers.clear(handle);
    }
  }

  /** 内置处理器只发事件;没有事件出口时算失败,不假装成功。 */
  private emitBuiltin(task: ScheduleTask, occurrenceAt: string, trigger: ScheduleRunTrigger): void {
    const event = BUILTIN_EVENTS[task.handler];
    if (event === undefined || this.options.emit === undefined) {
      throw new Error(`no handler registered for "${task.handler}"`);
    }
    this.options.emit(event, { task, occurrenceAt, trigger });
  }

  /** 成功推进 / 失败退避。读取在写链上重新取,用户的暂停/删除优先。 */
  private async commitOutcome(
    id: string,
    outcome: ExecutionOutcome,
    occurrenceAt: string,
    nextScheduledAt: string | undefined,
    advance: boolean,
  ): Promise<void> {
    const at = this.now();
    try {
      await this.tasks.update(id, (stored) => {
        const lastResult = {
          at: new Date(at).toISOString(),
          occurrenceAt,
          ok: outcome.ok,
          durationMs: outcome.durationMs,
          ...(outcome.error === undefined ? {} : { error: outcome.error }),
        };
        const base = { ...stored, lastResult, updatedAt: nextUpdatedAt(stored.updatedAt, at) };
        if (outcome.ok) {
          if (!advance) return { ...base, ...(stored.status === 'disabled' ? {} : { failures: 0 }) };
          return {
            ...base,
            scheduledAt: nextScheduledAt ?? occurrenceAt,
            status: nextScheduledAt === undefined ? 'ended' : stored.status,
            failures: 0,
            nextAttemptAt: undefined,
            ...(stored.status === 'disabled' ? {} : { disabledReason: undefined }),
          };
        }
        const failures = stored.failures + 1;
        const giveUp = failures >= this.maxFailures;
        const retryable = advance && stored.status === 'active';
        return {
          ...base,
          failures,
          ...(giveUp
            ? { status: 'disabled' as const, disabledReason: 'failures' as const, nextAttemptAt: undefined }
            : retryable
              ? { nextAttemptAt: new Date(at + backoffMs(failures, this.backoffBaseMs, this.backoffMaxMs)).toISOString() }
              : {}),
        };
      });
    } catch (error) {
      this.options.warn?.(`task ${id} outcome was not saved: ${String(error)}`);
    }
  }

  /** 工作区消失:标 disabled,不清 scheduledAt。 */
  private async markWorkspaceMissing(id: string): Promise<void> {
    const at = this.now();
    try {
      await this.tasks.update(id, (stored) => stored.status === 'disabled'
        ? stored
        : {
            ...stored,
            status: 'disabled',
            disabledReason: 'workspace-missing',
            nextAttemptAt: undefined,
            updatedAt: nextUpdatedAt(stored.updatedAt, at),
          });
    } catch (error) {
      this.options.warn?.(`task ${id} could not be disabled: ${String(error)}`);
    }
  }

  /** 每个任务只保留最近 N 条运行记录。 */
  private async pruneRuns(taskId: string): Promise<void> {
    const keys = [...this.runs.entries()]
      .filter(([, run]) => run.taskId === taskId)
      .map(([key, run]) => ({ key, at: run.startedAt }))
      .sort((left, right) => right.at.localeCompare(left.at))
      .slice(this.runRetention)
      .map((entry) => entry.key);
    if (keys.length === 0) return;
    try {
      await this.runs.deleteMany(keys);
    } catch (error) {
      this.options.warn?.(`run pruning failed for ${taskId}: ${String(error)}`);
    }
  }

  /** 统一的状态变更:读 -> 变换 -> 写链 CAS。 */
  private async transition(
    id: string,
    change: (stored: ScheduleTask, at: number) => ScheduleTask,
    expectedUpdatedAt?: string,
  ): Promise<ScheduleResult<ScheduleTaskView>> {
    const at = this.now();
    try {
      const updated = await this.tasks.update(id, (stored) => {
        if (expectedUpdatedAt !== undefined && stored.updatedAt !== expectedUpdatedAt) throw new ConflictError();
        return change(stored, at);
      });
      this.requestDrive();
      return { ok: true, value: taskView(updated) };
    } catch (error) {
      if (error instanceof ConflictError) {
        return { ok: false, code: 'schedule_conflict', message: 'schedule_conflict' };
      }
      if (error instanceof WorkspaceMissingError) {
        return { ok: false, code: 'workspace-missing', message: error.message };
      }
      return { ok: false, ...mapError(error) };
    }
  }

  private clearTimer(): void {
    if (this.timer === undefined) return;
    this.timers.clear(this.timer);
    this.timer = undefined;
  }
}

function runViewOf(last: { readonly at: string; readonly ok: boolean; readonly durationMs: number; readonly error?: string } | undefined): ScheduleRunView | undefined {
  if (last === undefined) return undefined;
  return {
    at: last.at,
    ok: last.ok,
    durationMs: last.durationMs,
    ...(last.error === undefined ? {} : { error: last.error }),
  };
}

/** 恢复时工作区已消失。 */
class WorkspaceMissingError extends Error {
  constructor(readonly workspace: string) {
    super(`workspace ${workspace} is gone`);
    this.name = 'WorkspaceMissingError';
  }
}
