/**
 * 宿主动作 `me.schedule.*` —— 列任务、暂停/恢复、立即触发、看上次结果。
 *
 * 执行体在 invest 的 schedule 服务上,不碰对话、不碰 Session。动作失败用封闭集合里的码
 * 抛给核心,由代理翻成 `ActionResult`;本包不 import 核心的运行期。
 *
 * @module dsh-invest-schedule/host/actions
 */

import type { ActionRegistry, ActionRunContext, InvestAction } from 'dsh-invest';
import type { ScheduleService, ScheduleErrorCode } from './service.ts';
import { ruleInputOf } from './rule-input.ts';
import type { ScheduleFilter, ScheduleRuleInput, UpdateSchedulePatch } from '../shared/schedule.ts';
import { EVENT_ALERT_HANDLER, eventAlertPayloadSchema } from '../shared/event-alert.ts';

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

/** 从动作参数里读 id。 */
function idOf(args: unknown): string {
  if (typeof args !== 'object' || args === null || Array.isArray(args)) {
    throw new ScheduleActionError('bad-args', 'args must be an object');
  }
  const id = (args as { id?: unknown }).id;
  if (typeof id !== 'string' || id.trim() === '') {
    throw new ScheduleActionError('bad-args', 'id must be a non-empty string');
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

const ID_ARGS = {
  type: 'object',
  properties: { id: { type: 'string', description: 'Task id' } },
  required: ['id'],
} as const;

const EDIT_ARGS = {
  type: 'object',
  properties: {
    id: { type: 'string', description: 'Task id' },
    expectedUpdatedAt: { type: 'string', description: 'Last observed updatedAt for optimistic concurrency' },
  },
  required: ['id'],
} as const;

/** 读可选的 expectedUpdatedAt。 */
function expectedOf(args: unknown): string | undefined {
  if (typeof args !== 'object' || args === null || Array.isArray(args)) return undefined;
  const value = (args as { expectedUpdatedAt?: unknown }).expectedUpdatedAt;
  return typeof value === 'string' && value !== '' ? value : undefined;
}

/** 事件订阅没有单独的 timing：节奏就在 spec.every 里。 */
function eventTimingOf(payload: Readonly<Record<string, unknown>>, now = new Date()): ScheduleRuleInput | undefined {
  const parsed = eventAlertPayloadSchema.safeParse(payload);
  return parsed.success
    ? { kind: 'every', everyMs: parsed.data.spec.every, anchor: now.toISOString() }
    : undefined;
}

/**
 * 注册 `me.schedule.*`。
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
  const hint = describeGroup(registry, 'me.schedule', '自动化任务:me.schedule.*;事件提醒(event-alert, payload = { spec }) 与下游注册的处理器;run 只跑一次。');
  if (hint !== undefined) disposers.push(hint);
  const add = (action: InvestAction): void => {
    disposers.push(registry.register(action));
  };

  add({
    ...actionMeta('me.schedule.list', 'List scheduled invest handlers', 'pure'),
    args: {
      type: 'object',
      properties: {
        status: { type: 'string', enum: ['active', 'paused', 'ended', 'all'] },
        search: { type: 'string' },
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
      const search = typeof source['search'] === 'string' ? source['search'] : '';
      return { tasks: service.list({ status: filter, search }) };
    },
  });

  add({
    ...actionMeta('me.schedule.create', 'Create a scheduled invest handler', 'mutable'),
    args: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Task title (1..120 chars)' },
        handler: { type: 'string', description: 'Registered handler id' },
        workspace: { type: 'string', description: 'Absolute workspace path' },
        payload: { type: 'object', description: 'Handler-specific JSON; event-alert uses { spec: { title, query, every, lookbackMs, delivery, subjects?, sources?, judge? } }' },
        timing: {
          type: 'object',
          description: 'cron | rrule | once | every | daily | weekly',
        },
      },
      required: ['title', 'handler'],
    },
    async run(args: unknown, context?: ActionRunContext): Promise<unknown> {
      if (typeof args !== 'object' || args === null || Array.isArray(args)) {
        throw new ScheduleActionError('bad-args', 'args must be an object');
      }
      const source = args as Record<string, unknown>;
      const title = typeof source['title'] === 'string' ? source['title'] : '';
      const handler = typeof source['handler'] === 'string' ? source['handler'] : '';
      const workspace = typeof source['workspace'] === 'string' && source['workspace'].trim() !== ''
        ? source['workspace']
        : undefined;
      const payload = typeof source['payload'] === 'object' && source['payload'] !== null && !Array.isArray(source['payload'])
        ? source['payload'] as Record<string, unknown>
        : {};
      // event-alert 的节奏以 spec.every 为准；外部给的 timing 不能与它打架。
      const timing = handler === EVENT_ALERT_HANDLER
        ? eventTimingOf(payload) ?? ruleInputOf(source['timing'])
        : ruleInputOf(source['timing']);
      if (title.trim() === '' || handler.trim() === '' || timing === undefined) {
        throw new ScheduleActionError('bad-args', 'title / handler / timing 都必填（event-alert 可由 payload.spec.every 推出 timing）');
      }
      return settled(await service.create({
        title,
        handler,
        ...(workspace === undefined ? {} : { workspace }),
        ...(context?.sessionId === undefined ? {} : { sessionId: context.sessionId }),
        timing,
        payload,
      }));
    },
  });

  add({
    ...actionMeta('me.schedule.update', 'Update a scheduled invest handler', 'mutable'),
    args: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Task id' },
        expectedUpdatedAt: { type: 'string', description: 'Last observed updatedAt for optimistic concurrency' },
        title: { type: 'string' },
        handler: { type: 'string' },
        payload: { type: 'object', description: 'New handler payload; event-alert uses { spec } and may omit timing' },
        timing: { type: 'object' },
        workspace: { type: ['string', 'null'], description: 'Absolute path; null clears to global' },
      },
      required: ['id'],
    },
    async run(args: unknown): Promise<unknown> {
      if (typeof args !== 'object' || args === null || Array.isArray(args)) {
        throw new ScheduleActionError('bad-args', 'args must be an object');
      }
      const source = args as Record<string, unknown>;
      const id = idOf(args);
      const current = service.view(id);
      const handlerChanged = typeof source['handler'] === 'string' && source['handler'] !== current?.handler;
      const nextHandler = typeof source['handler'] === 'string' ? source['handler'] : current?.handler;
      const rawPayload = typeof source['payload'] === 'object' && source['payload'] !== null && !Array.isArray(source['payload'])
        ? source['payload'] as Record<string, unknown>
        : undefined;
      const nextPayload = rawPayload ?? (handlerChanged ? undefined : current?.payload);
      const timing = nextHandler === EVENT_ALERT_HANDLER && nextPayload !== undefined
        ? eventTimingOf(nextPayload) ?? ruleInputOf(source['timing'])
        : ruleInputOf(source['timing']);
      const patch: UpdateSchedulePatch = {
        ...(typeof source['title'] === 'string' ? { title: source['title'] } : {}),
        ...(typeof source['handler'] === 'string' ? { handler: source['handler'] } : {}),
        ...(rawPayload !== undefined ? { payload: rawPayload } : handlerChanged ? { payload: {} } : {}),
        ...(timing === undefined ? {} : { timing }),
        ...(source['workspace'] === null ? { workspace: null } : typeof source['workspace'] === 'string' ? { workspace: source['workspace'] } : {}),
      };
      return settled(await service.update(id, patch, expectedOf(args)));
    },
  });

  add({
    ...actionMeta('me.schedule.pause', 'Pause a scheduled invest handler', 'mutable'),
    args: EDIT_ARGS,
    async run(args: unknown): Promise<unknown> {
      return settled(await service.pause(idOf(args), expectedOf(args)));
    },
  });

  add({
    ...actionMeta('me.schedule.resume', 'Resume a scheduled invest handler', 'mutable'),
    args: EDIT_ARGS,
    async run(args: unknown): Promise<unknown> {
      return settled(await service.resume(idOf(args), expectedOf(args)));
    },
  });

  add({
    ...actionMeta('me.schedule.run', 'Run a scheduled invest handler now', 'mutable'),
    timeoutMs: 70_000,
    args: ID_ARGS,
    async run(args: unknown): Promise<unknown> {
      return settled(await service.runNow(idOf(args)));
    },
  });

  add({
    ...actionMeta('me.schedule.lastResult', 'Read the latest run of a scheduled invest handler', 'pure'),
    args: ID_ARGS,
    async run(args: unknown): Promise<unknown> {
      const id = idOf(args);
      const found = service.runsOf(id, 1);
      if (found === undefined) throw new ScheduleActionError('bad-args', `没有任务 ${id}。`);
      return found;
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
