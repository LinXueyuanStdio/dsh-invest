/**
 * host 半入口:自动化任务的权威存储、调度器、HTTP 面与 `me.schedule.*` 动作。
 *
 * 三件事全部动态注入,缺任何一条都只少一个能力,不让插件 pending:
 *
 *  · `storageDomain` —— 打开 `dsh_invest_schedule`;没有它时路由回 503,
 *    界面说“存储还没就绪”,不假装任务存在;
 *  · `webServer`      —— `/dsh-invest-schedule/*`(任务读写 + SSE 变更);
 *  · `investActions`  —— agent 的 `me.schedule.*`。
 *
 * 另外把任务面提供为 `ctx.investScheduleTasks`,给功能包注册处理器;调度与内置投影
 * 由 core 的 `ctx.investSchedule` 提供。它**不**提供对话投递:那件事归宿主 `ctx.schedule`。
 *
 * @module dsh-invest-schedule
 */

import type { Domain } from '@deepseek-ai/dsh-storage-domain';
import type { ActionRegistry, InvestScheduleService } from 'dsh-invest';
import { scheduleDomain, type ScheduleDomain } from './host/domain.ts';
import { registerScheduleActions } from './host/actions.ts';
import {
  handleScheduleRoute,
  writeScheduleNotFound,
  SCHEDULE_ROUTE_PREFIX,
  type ScheduleRouteRequest,
  type ScheduleRouteResponse,
} from './host/routes.ts';
import {
  ScheduleService,
  type ScheduleHandler,
  type ScheduleResult,
  type ScheduleRunList,
} from './host/service.ts';
import type {
  CreateScheduleInput,
  ScheduleFilter,
  ScheduleRun,
  ScheduleTaskView,
  UpdateSchedulePatch,
} from './shared/schedule.ts';
import { BUILTIN_HANDLERS, SCHEDULE_DOMAIN_NAME } from './shared/schedule.ts';

/** 插件名(loader 诊断、路由前缀与动作归因)。 */
export const name = 'dsh-invest-schedule';

/** 注入回调拿到的窄面。 */
interface InjectedCtx {
  get(name: string): unknown;
}

/** host 半的 ctx 最小切面(所有宿主服务都可缺席)。 */
export interface HostCtx {
  effect?(fn: () => (() => void) | void, label?: string): unknown;
  logger?: unknown;
  get?(name: string): unknown;
  inject?(
    deps: readonly string[],
    fn: (injected: InjectedCtx) => (() => void) | void,
  ): { dispose?: () => void } | void;
  on?(event: string, listener: (payload: unknown) => void): unknown;
  emit?(event: string, payload?: unknown): unknown;
  provide?(name: string, value: unknown): unknown;
}

/** `ctx.investScheduleTasks` 的消费面。 */
export interface InvestScheduleTasksSeam {
  /** 存储是否已就绪。 */
  readonly ready: boolean;
  /** 注册处理器;同名后注册的覆盖先注册的。`options.title` 是界面展示名。 */
  registerHandler(id: string, handler: ScheduleHandler, options?: { readonly title?: string }): () => void;
  /** 当前可选处理器。 */
  handlers(): readonly { readonly id: string; readonly label: string }[];
  list(query?: { readonly status?: ScheduleFilter; readonly search?: string }): readonly ScheduleTaskView[];
  view(id: string): ScheduleTaskView | undefined;
  create(input: CreateScheduleInput): Promise<ScheduleResult<ScheduleTaskView>>;
  update(id: string, patch: UpdateSchedulePatch, expectedUpdatedAt?: string): Promise<ScheduleResult<ScheduleTaskView>>;
  runNow(id: string): Promise<ScheduleResult<ScheduleRun>>;
  pause(id: string, expectedUpdatedAt?: string): Promise<ScheduleResult<ScheduleTaskView>>;
  resume(id: string, expectedUpdatedAt?: string): Promise<ScheduleResult<ScheduleTaskView>>;
  remove(id: string): Promise<ScheduleResult<{ readonly deleted: boolean }>>;
  /** 一个任务的运行记录（新到旧）；任务不存在时 undefined。 */
  runs(id: string, limit?: number): ScheduleRunList | undefined;
  /** 任务发生变化时通知；返回退订函数。 */
  subscribe(listener: () => void): () => void;
}

/**
 * 宿主侧消费者的 ctx 切面。功能包用它注册任务处理器。
 */
export interface InvestScheduleTasksHostCtx {
  readonly investScheduleTasks: InvestScheduleTasksSeam;
}

interface ScheduleLogger {
  warn(message: string): void;
  info(message: string): void;
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** 结构探测宿主 logger;没有就退回 console。 */
function loggerOf(ctx: HostCtx): ScheduleLogger {
  let named: { warn?(message: string): void; info?(message: string): void } | undefined;
  if (typeof ctx.logger === 'function') {
    try {
      named = (ctx.logger as (context?: string) => { warn?(message: string): void; info?(message: string): void })(name);
    } catch {
      named = undefined;
    }
  } else if (typeof ctx.logger === 'object' && ctx.logger !== null) {
    named = ctx.logger as { warn?(message: string): void; info?(message: string): void };
  }
  return {
    warn: (message) => {
      if (typeof named?.warn === 'function') named.warn(message);
      else console.warn(`[${name}] ${message}`);
    },
    info: (message: string) => {
      if (typeof named?.info === 'function') named.info(message);
      else console.info(`[${name}] ${message}`);
    },
  };
}

/** `storageDomain` 的最小面。 */
interface StorageDomainFace {
  open(spec: typeof scheduleDomain): Promise<unknown>;
}

function storageFaceOf(value: unknown): StorageDomainFace | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const open: unknown = (value as { open?: unknown }).open;
  return typeof open === 'function' ? value as StorageDomainFace : undefined;
}

/** 再证一次 `open()` 的返回值。 */
function domainOf(value: unknown): Domain<ScheduleDomain> | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const candidate = value as { table?: unknown; close?: unknown };
  if (typeof candidate.table !== 'function' || typeof candidate.close !== 'function') return undefined;
  return value as Domain<ScheduleDomain>;
}

/** 宿主的 webServer 面。 */
interface WebServerLike {
  register(route: {
    kind: 'prefix';
    path: string;
    handler: (req: ScheduleRouteRequest, res: ScheduleRouteResponse) => Promise<boolean>;
  }): (() => void) | void;
}

/** 工作区注册表里本插件用到的只读面。 */
interface WorkspaceRegistryLike {
  list?(): readonly { readonly id?: string; readonly path?: string }[];
}

/**
 * 插件入口。
 * @param ctx - 宿主上下文。
 */
export function apply(ctx: HostCtx): void {
  const log = loggerOf(ctx);
  let service: ScheduleService | undefined;
  let opening = false;
  let disposed = false;
  let actionsRegistry: ActionRegistry | undefined;
  let coreScheduler: InvestScheduleService | undefined;
  let disposeActions: (() => void) | undefined;
  const pendingHandlers = new Map<string, { readonly handler: ScheduleHandler; readonly title?: string }>();
  const changeListeners = new Set<() => void>();

  const warn = (message: string): void => log.warn(message);

  /*
   * 所有变更汇成一次通知：宿主 `domain/changed`、声明增删、以及经 seam 写入后的
   * 主动通知都可能在同一拍到达；合并后 SSE 只写一条，消费方重读一次。
   */
  let changeScheduled = false;
  const notifyChange = (): void => {
    if (changeScheduled) return;
    changeScheduled = true;
    queueMicrotask(() => {
      changeScheduled = false;
      for (const listener of [...changeListeners]) {
        try {
          listener();
        } catch (error) {
          warn(`变更订阅者抛错,已隔离: ${describeError(error)}`);
        }
      }
    });
  };

  /** 工作区探测:没有 registry 的部署 fail open。 */
  const workspaceAvailable = (workspace: string): boolean | undefined => {
    const registry = ctx.get?.('workspaceRegistry') as WorkspaceRegistryLike | undefined;
    if (registry === undefined || typeof registry.list !== 'function') return undefined;
    try {
      const list = registry.list();
      if (!Array.isArray(list)) return undefined;
      return list.some((entry) => entry.path === workspace || entry.id === workspace);
    } catch {
      return undefined;
    }
  };

  /** 注册 `me.schedule.*`;服务晚到时由 openService 再调。 */
  const registerActions = (): void => {
    const registry = actionsRegistry;
    const live = service;
    if (registry === undefined || live === undefined || disposeActions !== undefined) return;
    try {
      disposeActions = registerScheduleActions(registry, live);
      log.info('已注册 me.schedule.* 宿主动作');
    } catch (error) {
      warn(`me.schedule.* 动作注册失败(可能已被注册): ${describeError(error)}`);
    }
  };

  /** 打开 domain 并启动服务;重复调用共享同一次打开。 */
  const openService = async (): Promise<void> => {
    if (service !== undefined || opening || disposed) return;
    const face = storageFaceOf(ctx.get?.('storageDomain'));
    if (face === undefined) {
      warn('storageDomain 未就绪,自动化任务暂不可用(界面会显示存储未就绪)。');
      return;
    }
    opening = true;
    try {
      const opened = domainOf(await face.open(scheduleDomain));
      if (opened === undefined) {
        warn('storageDomain.open 返回的形状不符,自动化任务暂不可用。');
        return;
      }
      if (disposed) {
        await opened.close();
        return;
      }
      const created = new ScheduleService({
        domain: opened,
        isWorkspaceAvailable: workspaceAvailable,
        emit: typeof ctx.emit === 'function' ? (event, payload) => { ctx.emit?.(event, payload); } : undefined,
        warn,
      });
      for (const [id, pending] of pendingHandlers) created.registerHandler(id, pending.handler, pending.title);
      pendingHandlers.clear();
      service = created;
      if (coreScheduler !== undefined) created.attachScheduler(coreScheduler);
      created.start();
      if (typeof ctx.effect === 'function') {
        ctx.effect(() => () => {
          disposed = true;
          void created.dispose().finally(() => opened.close().catch((error: unknown) => {
            warn(`关闭自动化任务 domain 失败: ${describeError(error)}`);
          }));
        }, 'dsh-invest-schedule: runtime');
      }
      if (actionsRegistry !== undefined) registerActions();
      log.info(`自动化任务存储已打开(${SCHEDULE_DOMAIN_NAME})`);
    } catch (error) {
      const code = typeof error === 'object' && error !== null
        ? (error as { code?: unknown }).code
        : undefined;
      warn(typeof code === 'string'
        ? `打开自动化任务 domain 失败(${code}): ${describeError(error)}`
        : `打开自动化任务 domain 失败: ${describeError(error)}`);
      service = undefined;
    } finally {
      opening = false;
    }
  };

  // 服务面:处理器可以先注册,存储打开后再交给服务。
  try {
    ctx.provide?.('investScheduleTasks', {
      get ready() { return service !== undefined; },
      registerHandler(id: string, handler: ScheduleHandler, options?: { readonly title?: string }) {
        if (service !== undefined) return service.registerHandler(id, handler, options?.title);
        pendingHandlers.set(id, options?.title === undefined ? { handler } : { handler, title: options.title });
        return () => { pendingHandlers.delete(id); };
      },
      handlers: () => service?.handlersList() ?? BUILTIN_HANDLERS,
      list: (query) => service?.list(query) ?? [],
      view: (id) => service?.view(id),
      create: async (input: CreateScheduleInput) => {
        if (service === undefined) {
          return { ok: false as const, code: 'storage-unavailable' as const, message: 'schedule storage is not ready' };
        }
        const result = await service.create(input);
        if (result.ok) notifyChange();
        return result;
      },
      update: async (id: string, patch: UpdateSchedulePatch, expected?: string) => {
        if (service === undefined) {
          return { ok: false as const, code: 'storage-unavailable' as const, message: 'schedule storage is not ready' };
        }
        const result = await service.update(id, patch, expected);
        if (result.ok) notifyChange();
        return result;
      },
      runNow: async (id: string) => {
        if (service === undefined) {
          return { ok: false as const, code: 'storage-unavailable' as const, message: 'schedule storage is not ready' };
        }
        const result = await service.runNow(id);
        if (result.ok) notifyChange();
        return result;
      },
      pause: async (id: string, expected?: string) => {
        if (service === undefined) {
          return { ok: false as const, code: 'storage-unavailable' as const, message: 'schedule storage is not ready' };
        }
        const result = await service.pause(id, expected);
        if (result.ok) notifyChange();
        return result;
      },
      resume: async (id: string, expected?: string) => {
        if (service === undefined) {
          return { ok: false as const, code: 'storage-unavailable' as const, message: 'schedule storage is not ready' };
        }
        const result = await service.resume(id, expected);
        if (result.ok) notifyChange();
        return result;
      },
      remove: async (id: string) => {
        if (service === undefined) {
          return { ok: false as const, code: 'storage-unavailable' as const, message: 'schedule storage is not ready' };
        }
        const result = await service.remove(id);
        if (result.ok) notifyChange();
        return result;
      },
      runs: (id: string, limit?: number) => service?.runsOf(id, limit),
      subscribe(listener: () => void) {
        changeListeners.add(listener);
        return () => { changeListeners.delete(listener); };
      },
    } satisfies InvestScheduleTasksSeam);
  } catch (error) {
    warn(`investScheduleTasks 未提供(可能已被提供): ${describeError(error)}`);
  }

  if (typeof ctx.inject !== 'function') {
    warn('ctx.inject 不可用:自动化任务的存储、路由与动作都未注册。');
    return;
  }

  ctx.inject(['investSchedule'], (injected) => {
    coreScheduler = injected.get('investSchedule') as InvestScheduleService | undefined;
    if (service !== undefined && coreScheduler !== undefined) service.attachScheduler(coreScheduler);
    // 内置声明的增删只活在 core 的注册表里，不经过本包 domain；没有这条订阅，
    // 页面要等下一分钟轮询才看到新声明。
    const stopDeclared = coreScheduler?.subscribe(() => { notifyChange(); });
    return () => {
      stopDeclared?.();
      coreScheduler = undefined;
      service?.attachScheduler(undefined);
    };
  });

  ctx.inject(['storageDomain'], (injected) => {
    if (storageFaceOf(injected.get('storageDomain')) === undefined) {
      warn('storageDomain 形状不符,自动化任务暂不可用。');
      return;
    }
    void openService();
    return () => {
      disposed = true;
    };
  });

  // 宿主 domain 变更:重算 timer,并把变更推给 SSE 订阅者。
  try {
    ctx.on?.('domain/changed', (payload) => {
      const change = typeof payload === 'object' && payload !== null
        ? payload as { domain?: unknown }
        : undefined;
      if (change?.domain !== SCHEDULE_DOMAIN_NAME) return;
      service?.requestDrive();
      notifyChange();
    });
  } catch (error) {
    warn(`domain/changed 订阅失败(界面不会实时刷新): ${describeError(error)}`);
  }

  ctx.inject(['webServer'], (injected) => {
    const webServer = injected.get('webServer') as WebServerLike | undefined;
    if (webServer === undefined || typeof webServer.register !== 'function') {
      warn('webServer 未就绪,自动化任务页面只能读不到数据。');
      return;
    }
    try {
      const dispose = webServer.register({
        kind: 'prefix',
        path: SCHEDULE_ROUTE_PREFIX,
        handler: async (req, res) => {
          const handled = await handleScheduleRoute(req, res, {
            service: () => service,
            declared: () => coreScheduler?.list() ?? [],
            declaredDetail: (id) => coreScheduler?.detail(id),
            subscribeChanged: (listener) => {
              changeListeners.add(listener);
              return () => { changeListeners.delete(listener); };
            },
            warn,
          });
          if (!handled) writeScheduleNotFound(req, res);
          return handled;
        },
      });
      log.info(`已注册 ${SCHEDULE_ROUTE_PREFIX}/*`);
      return typeof dispose === 'function' ? dispose : undefined;
    } catch (error) {
      warn(`自动化任务路由未注册(可能已被注册): ${describeError(error)}`);
      return;
    }
  });

  ctx.inject(['investActions'], (injected) => {
    const registry = injected.get('investActions') as ActionRegistry | undefined;
    if (registry === undefined || typeof registry.register !== 'function') {
      warn('investActions 未就绪,me.schedule.* 动作未注册(界面不受影响)。');
      return;
    }
    actionsRegistry = registry;
    registerActions();
    return () => {
      disposeActions?.();
      disposeActions = undefined;
      actionsRegistry = undefined;
    };
  });
}

export type { ScheduleHandler, ScheduleHandlerInput } from './host/service.ts';
export type {
  BilingualText,
  DeclaredScheduleChild,
  DeclaredScheduleDetail,
  DeclaredScheduleRun,
  DeclaredScheduleStatus,
  DeclaredScheduleSummary,
} from './shared/declared.ts';
export type {
  CreateScheduleInput,
  ScheduleFilter,
  ScheduleLastResult,
  ScheduleRuleInput,
  ScheduleRun,
  ScheduleRunTrigger,
  ScheduleStatus,
  ScheduleTask,
  ScheduleTaskView,
  ScheduleTiming,
  UpdateSchedulePatch,
} from './shared/schedule.ts';
