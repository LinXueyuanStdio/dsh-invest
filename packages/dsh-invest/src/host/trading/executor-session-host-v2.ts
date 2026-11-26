import type {
  ComposeExecutorV2, ExecutorV2, PumpAuthorize, SubscriptionPortV2,
} from 'dsh-invest-executor';
import type { ClockSchedule, ClockTimers } from 'dsh-invest-executor-clock';
import type {
  ApprovalGateV2, InboundBar, MarketObservationPort, MarketSeries, RiskGateV2,
} from 'dsh-invest-executor-loop';
import {
  reduceExecutorSessionStateV2,
  type ExecutorSessionHandleV2,
  type ExecutorSessionStateV2,
} from 'dsh-invest-executor-session';
import type { ExecutorEventV2, ExecutorSessionHeaderV2 } from 'dsh-invest-executor-session-format';
import type { ExecutorSessionPersistenceV2 } from 'dsh-invest-executor-session-persistence';
import { describeError } from '../../shared/errors.ts';
import { createSessionComposeV2 } from './executor-session-compose-v2.ts';
import { createExecutorSessionServiceV2 } from './executor-session-service-v2.ts';
import { createExecutorSessionRuntimeV2 } from './executor-session-runtime-v2.ts';

/**
 * 一个根（一份持久化根）上的 v2 会话编排：把 service（日志与锁）、compose（执行器与动作）
 * 与 runtime（clock + loop）合成宿主真正需要的那几个动作。
 *
 * 三层的边界不能互相借：
 *
 * - **service 是唯一写入口**。宿主的 created/started 由它盖 seq/at；loop 的事件经
 *   compose.append 转给它，宿主绝不自己算号。
 * - **compose 只在 attach 时构建**。`buildExecutors` 会真的去连账户/开订阅，为一条已经
 *   stopped 的日志建执行器等于凭空制造没人 stop 的资源。句柄换过（close 之后重新 open）
 *   就重建：旧 compose 的 append 闭包绑在已关闭的旧句柄上，复用只会写失败。
 * - **调度由宿主提供**。v2 header 不存 `clock.schedule`，`scheduleOf` 返回 undefined 的
 *   实现在 attach 时硬失败（runtime 不猜默认周期）。
 * - **读侧只读日志**。`read`/`list`/`inspect` 直接走 persistence：不打开句柄、不占写者，
 *   所以另一个进程持锁时列表照样能读；代价是每次都要把日志读一遍（折叠状态本来就需要）。
 */
export interface ExecutorSessionHostV2Options {
  readonly persistence: ExecutorSessionPersistenceV2;
  /** 每个会话的执行器由宿主装配；header 是唯一输入（账户/模式/标的都在里面）。 */
  readonly buildExecutors: (header: ExecutorSessionHeaderV2) => readonly ExecutorV2[];
  /** 缺席 = 没有订阅能力（fail closed），不是「用默认端口」。 */
  readonly subscriptions?: SubscriptionPortV2;
  /** 一个会话的时钟周期；返回 undefined 时 attach 会以硬错误拒绝。 */
  readonly scheduleOf: (header: ExecutorSessionHeaderV2) => ClockSchedule | undefined;
  readonly market?: MarketObservationPort;
  readonly series?: (handle: ExecutorSessionHandleV2) => readonly MarketSeries[];
  readonly authorize?: PumpAuthorize;
  readonly risk?: RiskGateV2;
  readonly approval?: ApprovalGateV2;
  /** order 状态未知时的对账；按会话分派（同一宿主可能同时驱动多条会话）。 */
  readonly onUnknown?: (executorSessionId: string) => Promise<void> | void;
  /** loop 起来之后通知外部（行情订阅用它拿 header/持仓）。 */
  readonly onAttach?: (handle: ExecutorSessionHandleV2) => void;
  /** loop 停掉之后回收外部订阅。 */
  readonly onDetach?: (executorSessionId: string) => void;
  readonly timers?: ClockTimers;
  /** service 的 `at` 与 clock 的 `now` 共用同一个时钟，测试靠它钉住时间戳。 */
  readonly now?: () => number;
  /**
   * 列表里遇到读不出来的会话时的诊断口。传 `ctx.logger.warn` 即可；缺席时静默跳过
   * （列表是展示面，坏一条不能把整页压空）。
   */
  readonly warn?: (message: string) => void;
}

/** `list()` 的一行；摘要来自 persistence.list，state 从日志折叠。 */
export interface ExecutorSessionListEntryV2 {
  readonly sessionId: string;
  readonly createdAt: number;
  readonly lastSeq: number;
  readonly state: ExecutorSessionStateV2;
}

/** `inspect()` 的单会话投影；`updatedAt` 是最后一条事件的 `at`，空日志没有。 */
export interface ExecutorSessionInspectionV2 {
  readonly header: ExecutorSessionHeaderV2;
  readonly state: ExecutorSessionStateV2;
  readonly lastSeq: number;
  readonly updatedAt?: number;
}

export interface ExecutorSessionHostV2 {
  /** 新建即运行：日志先写 created/started，再武装循环。 */
  create(header: ExecutorSessionHeaderV2, by: string): Promise<ExecutorSessionHandleV2>;
  /** 打开已有会话；缺席返回 undefined，日志里仍是 running 才会接管。 */
  open(executorSessionId: string): Promise<ExecutorSessionHandleV2 | undefined>;
  /** 先停循环再写终态，让 scheduler/stopped 排在 session/stopped 之前。 */
  stop(executorSessionId: string): Promise<boolean>;
  link(executorSessionId: string, agentSessionId: string): Promise<boolean>;
  unlink(executorSessionId: string, agentSessionId?: string): Promise<boolean>;
  listAgents(executorSessionId: string): Promise<readonly string[]>;
  /** 读整份 v2 日志（只读，不占写者）；会话不存在时把 not-found 原样抛给调用方。 */
  read(executorSessionId: string): Promise<readonly ExecutorEventV2[]>;
  /** 列表页投影：最新的在前；读不出来的会话跳过并 warn，不拖垮整张列表。 */
  list(): Promise<readonly ExecutorSessionListEntryV2[]>;
  /** 单会话投影；没有 header（不存在或只剩目录）就是 undefined，不是空投影。 */
  inspect(executorSessionId: string): Promise<ExecutorSessionInspectionV2 | undefined>;
  /**
   * 请求一次 `manual` tick。没 attach（未知 id、终态、已 stop）时返回 false ——
   * 调用方不需要先问 `size`，这个返回值就是「这次唤醒有没有落到循环上」的答案。
   */
  wake(executorSessionId: string): boolean;
  /** 投一根 live bar 进会话的 loop；同 wake，没 attach 时 false。 */
  onBar(executorSessionId: string, bar: InboundBar): boolean;
  /** 当前持有 clock+loop 的会话数（测试与诊断用，不是「打开过多少条」）。 */
  readonly size: number;
  /** 释放循环、compose 与句柄/锁；不写 session 终态（那是 stop 的事）。 */
  close(executorSessionId: string): Promise<void>;
  /** 插件卸载/重挂：停掉全部循环、关掉全部 compose，再释放 service 的句柄与锁。 */
  dispose(): Promise<void>;
  /** 当前缓存的 compose；没 attach 过的会话是 undefined。 */
  composeOf(executorSessionId: string): ComposeExecutorV2 | undefined;
}

interface CachedComposeV2 {
  /** compose 的 append 闭包绑在这个句柄上，所以句柄身份就是缓存的有效期。 */
  readonly handle: ExecutorSessionHandleV2;
  readonly compose: ComposeExecutorV2;
}

export function createExecutorSessionHostV2(
  options: ExecutorSessionHostV2Options,
): ExecutorSessionHostV2 {
  const composes = new Map<string, CachedComposeV2>();
  /** 已开始的 stop：并发调用只允许一条去写终态，其余等它结算后返回 false。 */
  const stopping = new Map<string, Promise<boolean>>();
  const warn = options.warn ?? (() => undefined);
  const service = createExecutorSessionServiceV2({
    persistence: options.persistence,
    ...(options.now === undefined ? {} : { now: options.now }),
  });

  /**
   * 关掉并删除一个缓存。收尾不允许盖掉调用方正在处理的那个错误（stop 的结果、create 的
   * 接线错误），所以 executor.close 的失败只能吞掉。
   */
  async function dropCompose(executorSessionId: string): Promise<void> {
    const cached = composes.get(executorSessionId);
    if (cached === undefined) return;
    composes.delete(executorSessionId);
    await cached.compose.close().catch(() => undefined);
  }

  /**
   * 按需构建并缓存 compose。缓存命中要求**同一个句柄**：close 之后重新 open 会拿到新句柄，
   * 旧 compose 不能再复用。构建是同步的，所以并发 open 由 service 的 opening 去重兜住。
   */
  function composeOf(handle: ExecutorSessionHandleV2): ComposeExecutorV2 {
    const cached = composes.get(handle.id);
    if (cached !== undefined) {
      if (cached.handle === handle) return cached.compose;
      composes.delete(handle.id);
      void cached.compose.close().catch(() => undefined);
    }
    const compose = createSessionComposeV2({
      executors: options.buildExecutors(handle.header),
      ...(options.subscriptions === undefined ? {} : { subscriptions: options.subscriptions }),
      append: (event) => service.append(handle, event),
    });
    composes.set(handle.id, { handle, compose });
    return compose;
  }

  const runtime = createExecutorSessionRuntimeV2({
    composeOf,
    // v2 的调度不是出生事实：宿主按 header 决定，runtime 只负责「没有就拒绝」。
    scheduleOf: (handle) => options.scheduleOf(handle.header),
    ...(options.market === undefined ? {} : { market: options.market }),
    ...(options.series === undefined ? {} : { series: options.series }),
    ...(options.authorize === undefined ? {} : { authorize: options.authorize }),
    ...(options.risk === undefined ? {} : { risk: options.risk }),
    ...(options.approval === undefined ? {} : { approval: options.approval }),
    ...(options.onUnknown === undefined ? {} : { onUnknown: options.onUnknown }),
    ...(options.onAttach === undefined ? {} : { onAttach: options.onAttach }),
    ...(options.onDetach === undefined ? {} : { onDetach: options.onDetach }),
    ...(options.timers === undefined ? {} : { timers: options.timers }),
    ...(options.now === undefined ? {} : { now: options.now }),
  });

  return {
    async create(header, by) {
      const handle = await service.create(header);
      try {
        // 先写两条生命周期事件，再建 compose 与循环。反过来会让 attach 抢在 created/started
        // 之前落盘，也让「建不起来」的会话被误以为已经跑起来了。
        await service.append(handle, { v: 2, type: 'session/created', data: { by } });
        await service.append(handle, { v: 2, type: 'session/started', data: { by } });
        composeOf(handle);
        await runtime.created(handle);
        return handle;
      } catch (error) {
        // 已经落盘的 started 是日志事实，不补写 stopped（那会伪造一次用户停止）；把本进程
        // 握着的循环/compose/句柄放掉，失败原样抛给调用方，日志仍可被下一次 open 接管。
        await runtime.release(handle.id).catch(() => undefined);
        await dropCompose(handle.id);
        await service.close(handle.id).catch(() => undefined);
        throw error;
      }
    },

    async open(executorSessionId) {
      const handle = await service.open(executorSessionId);
      if (handle === undefined) return undefined;
      try {
        // runtime 只在日志仍是 running 时 attach；stopped/failed 的会话不建 compose。
        await runtime.opened(handle);
        return handle;
      } catch (error) {
        await runtime.release(handle.id).catch(() => undefined);
        await dropCompose(handle.id);
        await service.close(handle.id).catch(() => undefined);
        throw error;
      }
    },

    async stop(executorSessionId) {
      // 第二次并发 stop 不排队写第二条终态：等第一条结算后直接告诉调用方「没停到东西」。
      const inFlight = stopping.get(executorSessionId);
      if (inFlight !== undefined) {
        await inFlight.catch(() => undefined);
        return false;
      }
      const run = (async (): Promise<boolean> => {
        // release 会补 scheduler/stopped（经 compose 落盘），必须排在 session/stopped 之前。
        try {
          await runtime.release(executorSessionId);
          return await service.stop(executorSessionId, 'user');
        } finally {
          // release/stop 谁先失败都要关执行器，否则 compose 与它的连接会一直留着。
          await dropCompose(executorSessionId);
        }
      })();
      stopping.set(executorSessionId, run);
      try {
        return await run;
      } finally {
        if (stopping.get(executorSessionId) === run) stopping.delete(executorSessionId);
      }
    },

    // 唤醒与 bar 都直接问 runtime：只有它知道这条会话此刻还有没有活着的 loop。
    // 宿主这一层不缓存「正在跑」的判断，否则 stop 之后它会先看到过期答案。
    wake: (executorSessionId) => runtime.wake(executorSessionId),
    onBar: (executorSessionId, bar) => runtime.onBar(executorSessionId, bar),
    get size() { return runtime.size; },

    link: (executorSessionId, agentSessionId) => service.link(executorSessionId, agentSessionId),
    unlink: (executorSessionId, agentSessionId) => service.unlink(executorSessionId, agentSessionId),
    listAgents: (executorSessionId) => service.listAgents(executorSessionId),

    read: (executorSessionId) => options.persistence.read(executorSessionId),

    async list() {
      const summaries = await options.persistence.list();
      const entries: ExecutorSessionListEntryV2[] = [];
      for (const summary of summaries) {
        try {
          // header 是「这条会话还能被描述」的判据（inspect 也以它为准），createdAt 也取它的；
          // 后端没实现 readHeader 时退回摘要自己的字段，列表不该因此整张空掉。
          const readHeader = options.persistence.readHeader;
          const header = readHeader === undefined
            ? undefined
            : await readHeader.call(options.persistence, summary.sessionId);
          if (readHeader !== undefined && header === undefined) {
            warn(`[dsh-invest] 跳过没有 header 的执行会话 ${summary.sessionId}`);
            continue;
          }
          const events = await options.persistence.read(summary.sessionId);
          entries.push({
            sessionId: summary.sessionId,
            createdAt: header?.createdAt ?? summary.createdAt,
            lastSeq: summary.lastSeq,
            state: reduceExecutorSessionStateV2(events),
          });
        } catch (error) {
          // 一条坏日志不该让整张列表消失：跳过它，把原因交给调用方注入的 warn。
          warn(`[dsh-invest] 跳过不可读的执行会话 ${summary.sessionId}:${describeError(error)}`);
        }
      }
      // 列表页要「最近的在上」；同刻按 id 定序，避免两次调用顺序漂移。
      return entries.sort((left, right) => right.createdAt - left.createdAt
        || left.sessionId.localeCompare(right.sessionId));
    },

    async inspect(executorSessionId) {
      const header = await options.persistence.readHeader?.(executorSessionId);
      if (header === undefined) return undefined;
      const events = await options.persistence.read(executorSessionId);
      const last = events.at(-1);
      return {
        header,
        state: reduceExecutorSessionStateV2(events),
        lastSeq: last?.seq ?? 0,
        ...(last === undefined ? {} : { updatedAt: last.at }),
      };
    },

    async close(executorSessionId) {
      // 在途 stop 会自己写终态并关 compose；先等它，免得重复收尾。
      await (stopping.get(executorSessionId) ?? Promise.resolve()).catch(() => undefined);
      // 与 v1 同一顺序：先停循环、再关执行器、最后才释放句柄与锁。
      try {
        await runtime.release(executorSessionId);
      } finally {
        await dropCompose(executorSessionId);
        await service.close(executorSessionId);
      }
    },

    async dispose() {
      // 每条会话独立收尾：一条失败不该让其余会话继续握着 clock 与锁。
      await Promise.allSettled([...stopping.values()]);
      await Promise.allSettled([...composes.keys()].map(async (executorSessionId) => {
        await runtime.release(executorSessionId);
        await dropCompose(executorSessionId);
      }));
      await service.dispose();
    },

    composeOf: (executorSessionId) => composes.get(executorSessionId)?.compose,
  };
}
