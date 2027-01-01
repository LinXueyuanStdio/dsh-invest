import { z } from 'zod';
import { ruleInputSchema } from '../shared/schedule.ts';

/**
 * 事件提醒的 `me.schedule.event-alert.*` 动作 —— 列订阅、暂停/恢复、立即触发、看上次结果。
 *
 * 执行体在 invest 的 schedule 服务上,不碰对话、不碰 Session。动作失败用封闭集合里的码
 * 抛给核心,由代理翻成 `ActionResult`;本包不 import 核心的运行期。
 *
 * @module dsh-invest-schedule/host/actions
 */

import type { ActionRegistry, ActionRunContext, InvestAction } from 'dsh-invest';
import type { ScheduleService, ScheduleErrorCode } from './service.ts';
import { ruleInputOf } from './rule-input.ts';
import type { ScheduleFilter, ScheduleRuleInput, UpdateSchedulePatch, ScheduleTaskView, ScheduleRun } from '../shared/schedule.ts';
import { EVENT_ALERT_HANDLER, eventAlertPayloadSchema, eventTargetsOf, eventWatchSpecSchema } from '../shared/event-alert.ts';

/** 能原样交给核心的动作码。 */
type ActionCode =
  | 'bad-args'
  | 'stale-revision'
  | 'data-unavailable'
  | 'strategy-in-use'
  | 'script-error'
  | 'timeout'
  | 'not-implemented';

/** 带码的失败。 */
class ScheduleActionError extends Error {
  constructor(
    readonly code: ActionCode,
    message: string,
  ) {
    super(message);
    this.name = 'ScheduleActionError';
  }
}

/** 本地失败码 → 动作码。 */
function actionCodeOf(code: ScheduleErrorCode): ActionCode {
  switch (code) {
    case 'not-found':
    case 'invalid-input':
    case 'no-future-occurrence':
    case 'workspace-missing':
    case 'handler-missing':
      return 'bad-args';
    case 'schedule_conflict':
      return 'stale-revision';
    case 'busy':
      return 'strategy-in-use';
    case 'handler-failed':
      return 'script-error';
    case 'timeout':
      return 'timeout';
    case 'storage-unavailable':
      return 'data-unavailable';
    default:
      return 'not-implemented';
  }
}

function recordOf(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}

/** 从动作参数里读 id。 */
function idOf(args: unknown): string {
  if (typeof args !== 'object' || args === null || Array.isArray(args)) {
    throw new ScheduleActionError('bad-args', 'args must be an object');
  }
  const id = (args as { taskId?: unknown }).taskId;
  if (typeof id !== 'string' || id.trim() === '') {
    throw new ScheduleActionError('bad-args', 'taskId must be a non-empty string');
  }
  return id.trim();
}

/** 一次动作结果或抛错。 */
function settled<T>(result: { ok: true; value: T } | { ok: false; code: ScheduleErrorCode; message: string }): T {
  if (result.ok) return result.value;
  throw new ScheduleActionError(actionCodeOf(result.code), result.message);
}

/** 一个动作的公共元数据。 */
function actionMeta(name: string, title: string, idempotency: 'pure' | 'mutable'): Pick<InvestAction, 'name' | 'side' | 'class' | 'title' | 'idempotency'> {
  return { name, side: 'host', class: 'headless', title, idempotency };
}

// 调度服务共享存储中的 spec 与动作契约分别维护，约束由同一份 Zod 字段派生。
const specFields = eventWatchSpecSchema.shape;
const judgeFields = specFields.judge.unwrap().shape;
const modelFields = judgeFields.model.unwrap().shape;
const eventInput = z.strictObject({
  spec: z.strictObject({
    title: specFields.title, query: specFields.query, instruments: specFields.subjects,
    sourceIds: specFields.sources, everyMs: specFields.every, lookbackMs: specFields.lookbackMs,
    locale: specFields.locale, agentSessionIds: specFields.agentSessionIds,
    judge: z.strictObject({
      keywords: judgeFields.keywords, prompt: judgeFields.prompt,
      modelProvider: modelFields.provider, modelName: modelFields.model,
    }).partial({ modelProvider: true, modelName: true }).optional(),
  }),
});
const payloadSchema = z.toJSONSchema(eventInput, { io: 'input' });

function eventPayload(input: unknown) {
  const parsed = eventInput.safeParse(input);
  if (!parsed.success) throw new ScheduleActionError('bad-args', 'payload.' + parsed.error.issues[0]?.path.join('.') + ' 不合法');
  const { instruments, sourceIds, everyMs, judge, ...fields } = parsed.data.spec;
  const { modelProvider, modelName, ...options } = judge ?? {};
  if (!!modelProvider !== !!modelName) throw new ScheduleActionError('bad-args', 'modelProvider 和 modelName 需要一起填写');
  const model = modelProvider && modelName ? { provider: modelProvider, model: modelName } : undefined;
  return { spec: {
    ...fields, every: everyMs, ...(instruments && { subjects: instruments }), ...(sourceIds && { sources: sourceIds }),
    ...(judge && { judge: { ...options, ...(model && { model }) } }),
  } };
}

function taskResult({ id, sessionId, payload, ...fields }: ScheduleTaskView) {
  const parsed = eventAlertPayloadSchema.safeParse(payload);
  const task = { ...fields, taskId: id, ...(sessionId && { agentSessionId: sessionId }) };
  if (!parsed.success) return task;
  const { subjects, sources, every, judge, delivery: _, ...spec } = parsed.data.spec;
  const { model, ...options } = judge ?? {};
  return { ...task, payload: { spec: {
    ...spec, everyMs: every, ...(subjects && { instruments: subjects }), ...(sources && { sourceIds: sources }),
    ...(judge && { judge: { ...options, ...(model && { modelProvider: model.provider, modelName: model.model }) } }),
  } } };
}

function runResult({ id, ...run }: ScheduleRun) {
  return { ...run, runId: id };
}

const timingSchema = z.toJSONSchema(ruleInputSchema, { io: 'input' });

const ID_ARGS = {
  type: 'object',
  properties: { taskId: { type: 'string', description: 'Task id' } },
  required: ['taskId'],
} as const;

const EDIT_ARGS = {
  type: 'object',
  properties: {
    taskId: { type: 'string', description: 'Task id' },
    expectedUpdatedAt: { type: 'string', description: 'Last observed updatedAt for optimistic concurrency' },
  },
  required: ['taskId'],
} as const;

/** 读可选的 expectedUpdatedAt。 */
function expectedOf(args: unknown): string | undefined {
  if (typeof args !== 'object' || args === null || Array.isArray(args)) return undefined;
  const value = (args as { expectedUpdatedAt?: unknown }).expectedUpdatedAt;
  return typeof value === 'string' && value !== '' ? value : undefined;
}

/**
 * 省略 agentSessionIds 时用调用方会话作默认目标；显式空数组表示只记录命中。
 * @param payload - 动作收到的 payload。
 * @param sessionId - 调用方会话。
 * @returns 补齐默认目标的 payload。
 */
function withDefaultTargets(
  payload: Readonly<Record<string, unknown>>,
  sessionId: string | undefined,
): Readonly<Record<string, unknown>> {
  if (sessionId === undefined) return payload;
  const spec = typeof payload['spec'] === 'object' && payload['spec'] !== null && !Array.isArray(payload['spec'])
    ? payload['spec'] as Record<string, unknown>
    : undefined;
  if (spec === undefined || spec['agentSessionIds'] !== undefined) return payload;
  return { ...payload, spec: { ...spec, agentSessionIds: [sessionId] } };
}

/**
 * 更新 payload 时保留原投递目标：没带 agentSessionIds 就用当前任务的目标。
 * @param next - 新 payload。
 * @param current - 当前任务视图。
 * @returns 补齐目标的 payload；没有 payload 时 undefined。
 */
function preserveTargets(
  next: Readonly<Record<string, unknown>> | undefined,
  current: { readonly payload: Readonly<Record<string, unknown>>; readonly sessionId?: string } | undefined,
): Readonly<Record<string, unknown>> | undefined {
  if (next === undefined) return undefined;
  const spec = recordOf(next['spec']);
  if (spec === undefined || spec['agentSessionIds'] !== undefined) return next;
  const currentSpec = current === undefined ? undefined : eventAlertPayloadSchema.safeParse(current.payload);
  const targets = currentSpec?.success === true
    ? eventTargetsOf(currentSpec.data.spec, current?.sessionId)
    : [];
  return { ...next, spec: { ...spec, agentSessionIds: targets } };
}

/** 事件订阅没有单独的 timing：节奏就在 spec.everyMs 里。 */
function eventTimingOf(payload: Readonly<Record<string, unknown>>, now = new Date()): ScheduleRuleInput | undefined {
  const parsed = eventAlertPayloadSchema.safeParse(payload);
  return parsed.success
    ? { kind: 'every', everyMs: parsed.data.spec.every, anchor: now.toISOString() }
    : undefined;
}

/**
 * 注册 `me.schedule.event-alert.*`。
 * @param registry - 核心的 `investActions` 注册表。
 * @param service - 自动化任务服务。
 * @returns 撤销器。
 */

/** 旧核心没有 describe 时跳过工具描述说明。 */
function describeGroup(registry: ActionRegistry, id: string, text: string): (() => void) | undefined {
  const face = registry as { describe?: (id: string, text: string) => () => void };
  return typeof face.describe === 'function' ? face.describe(id, text) : undefined;
}

export function registerScheduleActions(registry: ActionRegistry, service: ScheduleService): () => void {
  const disposers: Array<() => void> = [];
  const hint = describeGroup(registry, 'me.schedule.event-alert', '事件提醒:me.schedule.event-alert.*;新建只需 title + payload.spec(节奏在 spec.everyMs);run 只跑一次。');
  if (hint !== undefined) disposers.push(hint);
  const add = (action: InvestAction): void => {
    disposers.push(registry.register(action));
  };

  add({
    ...actionMeta('me.schedule.event-alert.list', 'List event reminders', 'pure'),
    args: {
      type: 'object',
      properties: {
        status: { type: 'string', enum: ['active', 'paused', 'ended', 'all'] },
        query: { type: 'string' },
      },
      required: [],
    },
    async run(args: unknown): Promise<unknown> {
      const source = typeof args === 'object' && args !== null && !Array.isArray(args)
        ? args as Record<string, unknown>
        : {};
      const status = source['status'];
      const filter: ScheduleFilter = status === 'active' || status === 'paused' || status === 'ended'
        ? status
        : 'all';
      const search = typeof source['query'] === 'string' ? source['query'] : '';
      return {
        tasks: service.list({ status: filter, search })
          .filter((task) => task.handler === EVENT_ALERT_HANDLER).map(taskResult),
      };
    },
  });

  add({
    ...actionMeta('me.schedule.event-alert.create', 'Create an event reminder', 'mutable'),
    args: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Task title (1..120 chars)' },
        workspace: { type: 'string', description: 'Absolute workspace path' },
        payload: payloadSchema,
        timing: timingSchema,
      },
      required: ['title', 'payload'],
    },
    async run(args: unknown, context?: ActionRunContext): Promise<unknown> {
      if (typeof args !== 'object' || args === null || Array.isArray(args)) {
        throw new ScheduleActionError('bad-args', 'args must be an object');
      }
      const source = args as Record<string, unknown>;
      const title = typeof source['title'] === 'string' ? source['title'] : '';
      const workspace = typeof source['workspace'] === 'string' && source['workspace'].trim() !== ''
        ? source['workspace']
        : undefined;
      const rawPayload = eventPayload(source.payload);
      const payload = withDefaultTargets(rawPayload, context?.sessionId);
      // 事件提醒的节奏以 spec.everyMs 为准；外部给的 timing 不能与它打架。
      const timing = eventTimingOf(payload) ?? ruleInputOf(source['timing']);
      if (title.trim() === '' || timing === undefined) {
        throw new ScheduleActionError('bad-args', 'title 与 payload.spec 都必填（timing 可由 payload.spec.everyMs 推出）');
      }
      return taskResult(settled(await service.create({
        title,
        handler: EVENT_ALERT_HANDLER,
        ...(workspace === undefined ? {} : { workspace }),
        ...(context?.sessionId === undefined ? {} : { sessionId: context.sessionId }),
        timing,
        payload,
      })));
    },
  });

  add({
    ...actionMeta('me.schedule.event-alert.update', 'Update an event reminder', 'mutable'),
    args: {
      type: 'object',
      properties: {
        taskId: { type: 'string', description: 'Task id' },
        expectedUpdatedAt: { type: 'string', description: 'Last observed updatedAt for optimistic concurrency' },
        title: { type: 'string' },
        payload: payloadSchema,
        timing: timingSchema,
        workspace: { type: ['string', 'null'], description: 'Absolute path; null clears to global' },
      },
      required: ['taskId'],
    },
    async run(args: unknown): Promise<unknown> {
      if (typeof args !== 'object' || args === null || Array.isArray(args)) {
        throw new ScheduleActionError('bad-args', 'args must be an object');
      }
      const source = args as Record<string, unknown>;
      const id = idOf(args);
      const current = service.view(id);
      const rawPayload = source.payload === undefined ? undefined : eventPayload(source.payload);
      const nextPayload = preserveTargets(rawPayload, current) ?? current?.payload;
      const timing = nextPayload !== undefined
        ? eventTimingOf(nextPayload) ?? ruleInputOf(source['timing'])
        : ruleInputOf(source['timing']);
      const patch: UpdateSchedulePatch = {
        ...(typeof source['title'] === 'string' ? { title: source['title'] } : {}),
        ...(rawPayload !== undefined ? { payload: preserveTargets(rawPayload, current) ?? rawPayload } : {}),
        ...(timing === undefined ? {} : { timing }),
        ...(source['workspace'] === null ? { workspace: null } : typeof source['workspace'] === 'string' ? { workspace: source['workspace'] } : {}),
      };
      return taskResult(settled(await service.update(id, patch, expectedOf(args))));
    },
  });

  add({
    ...actionMeta('me.schedule.event-alert.pause', 'Pause an event reminder', 'mutable'),
    args: EDIT_ARGS,
    async run(args: unknown): Promise<unknown> {
      return taskResult(settled(await service.pause(idOf(args), expectedOf(args))));
    },
  });

  add({
    ...actionMeta('me.schedule.event-alert.resume', 'Resume an event reminder', 'mutable'),
    args: EDIT_ARGS,
    async run(args: unknown): Promise<unknown> {
      return taskResult(settled(await service.resume(idOf(args), expectedOf(args))));
    },
  });

  add({
    ...actionMeta('me.schedule.event-alert.run', 'Run an event reminder now', 'mutable'),
    timeoutMs: 70_000,
    args: ID_ARGS,
    async run(args: unknown): Promise<unknown> {
      return runResult(settled(await service.runNow(idOf(args))));
    },
  });

  add({
    ...actionMeta('me.schedule.event-alert.lastResult', 'Read the latest run of an event reminder', 'pure'),
    args: ID_ARGS,
    async run(args: unknown): Promise<unknown> {
      const id = idOf(args);
      const found = service.runsOf(id, 1);
      if (found === undefined) throw new ScheduleActionError('bad-args', `没有任务 ${id}。`);
      return { task: taskResult(found.task), runs: found.runs.map(runResult) };
    },
  });

  return () => {
    for (const dispose of disposers.splice(0).reverse()) {
      try {
        dispose();
      } catch {
        /* 已清理 */
      }
    }
  };
}
