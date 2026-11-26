import type {
  ComposeExecutorLog, ExecutorLog, PendingExecutorEventLog, PumpAuthorize, SubscriptionPortLog,
} from 'dsh-invest-executor';
import type { ClockSchedule, ClockTimers } from 'dsh-invest-executor-clock';
import type {
  ApprovalGateLog, InboundBar, MarketObservationPort, MarketSeries, RiskGateLog,
} from 'dsh-invest-executor-loop';
import {
  reduceExecutorSessionStateLog,
  type ExecutorSessionHandleLog,
  type ExecutorSessionStateLog,
} from 'dsh-invest-executor-session';
import type {
  ExecutorEventLog,
  ExecutorSessionHeader,
  ExecutorSessionHeaderLog,
} from 'dsh-invest-executor-session-format';
import type { ExecutorSessionPersistenceLog } from 'dsh-invest-executor-session-persistence';
import { describeError } from '../../shared/errors.ts';
import { createSessionComposeLog } from './executor-session-compose-log.ts';
import { buildExecutorSessionHeaderLog } from './executor-session-header-log.ts';
import { createExecutorSessionServiceLog } from './executor-session-service-log.ts';
import { createExecutorSessionRuntimeLog } from './executor-session-runtime-log.ts';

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
 * - **装配是异步的**。执行器可能要先去交易所读账户，所以 `buildExecutors` 返回 promise；
 *   create/open 会 await 它，而 `composeOf(id)` 只是缓存的同步读，不会触发构建。
 * - **调度由宿主提供**。v2 header 不存 `clock.schedule`，`scheduleOf` 返回 undefined 的
 *   实现在 attach 时硬失败（runtime 不猜默认周期）。
 * - **读侧只读日志**。`read`/`list`/`inspect` 直接走 persistence：不打开句柄、不占写者，
 *   所以另一个进程持锁时列表照样能读；代价是每次都要把日志读一遍（折叠状态本来就需要）。
 */
export interface ExecutorSessionHostLogOptions {
  readonly persistence: ExecutorSessionPersistenceLog;
  /**
   * 每个会话的执行器由宿主装配；header 是唯一输入（账户/模式/标的都在里面）。
   *
   * 第二个参数是该会话的写入口（`(event) => service.append(handle, event)`）：真实执行器
   * 要自己写 order/fill/book，而宿主不能替它们编 seq，所以把 append 交给装配方而不是
   * 让它在外面另开一条写链。装配可以是异步的 —— live/testnet 账户要去交易所读一次。
   */
  readonly buildExecutors: (
    header: ExecutorSessionHeaderLog,
    append: (event: PendingExecutorEventLog) => Promise<void>,
  ) => readonly ExecutorLog[] | Promise<readonly ExecutorLog[]>;
  /** 缺席 = 没有订阅能力（fail closed），不是「用默认端口」。 */
  readonly subscriptions?: SubscriptionPortLog;
  /** 一个会话的时钟周期；返回 undefined 时 attach 会以硬错误拒绝。 */
  readonly scheduleOf: (header: ExecutorSessionHeaderLog) => ClockSchedule | undefined;
  readonly market?: MarketObservationPort;
  readonly series?: (handle: ExecutorSessionHandleLog) => readonly MarketSeries[];
  readonly authorize?: PumpAuthorize;
  readonly risk?: RiskGateLog;
  readonly approval?: ApprovalGateLog;
  /** order 状态未知时的对账；按会话分派（同一宿主可能同时驱动多条会话）。 */
  readonly onUnknown?: (executorSessionId: string) => Promise<void> | void;
  /** loop 起来之后通知外部（行情订阅用它拿 header/持仓）。 */
  readonly onAttach?: (handle: ExecutorSessionHandleLog) => void;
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
export interface ExecutorSessionListEntryLog {
  readonly sessionId: string;
  readonly createdAt: number;
  readonly lastSeq: number;
  readonly state: ExecutorSessionStateLog;
}

/** `inspect()` 的单会话投影；`updatedAt` 是最后一条事件的 `at`，空日志没有。 */
export interface ExecutorSessionInspectionLog {
  readonly header: ExecutorSessionHeaderLog;
  readonly state: ExecutorSessionStateLog;
  readonly lastSeq: number;
  readonly updatedAt?: number;
}

/** `createFromV1` 的入口选项；与 v1 `service.create` 的同名选项同义。 */
export interface ExecutorSessionHostLogCreateFromV1Options {
  readonly agentSessionId?: string;
  readonly strategyId?: string;
}

/** `listV1()` 的一行；字段名沿用 v1 的 summary，旧 reader 不必改字段。 */
export interface ExecutorSessionListEntryV1 {
  readonly executorSessionId: string;
  readonly createdAt: number;
  readonly lastSeq: number;
}

/**
 * `inspectV1()` 的投影。`status` 是 v2 的四个状态（v1 六个状态的子集），
 * 仍能被按 v1 `ExecutorSessionState` 声明的消费方接受。
 */
export interface ExecutorSessionInspectionV1 {
  readonly title?: string;
  readonly status: ExecutorSessionStateLog;
  readonly strategyId?: string;
}

/** v1 runtime 里宿主真正用到的两个动作；clockOf/loopOf/release 不属于入口接线面。 */
export interface ExecutorSessionRuntimeV1Facade {
  wake(executorSessionId: string): boolean;
  onBar(executorSessionId: string, bar: InboundBar): boolean;
}

/** v1 header 的时区只在 cron 周期里；其余周期没有时区事实，只能用 UTC。 */
function timezoneOfV1(header: ExecutorSessionHeader): string {
  const schedule = header.clock.schedule;
  return schedule.kind === 'cron' ? schedule.timeZone : 'UTC';
}

const LEGACY_STRATEGY_DIGEST = 'legacy';

/**
 * 把 v1 header 折成 v2 header —— v1 入口唯一的转换点。
 *
 * 四处不是逐字搬运，每一处都因为 v2 没有对应的出生事实：
 *
 * - v2 的 header 不存 `clock`，调度落进 `policies.scheduler`；不搬过去 attach 就读不到
 *   周期，宿主会硬拒绝这条会话。
 * - account 的 `initialCash`/`leverage` 是 paper 的出生事实，v1 记在 executor 上，v2 记在
 *   account 上；不搬过去 paper 账户会退回 10_000 的缺省起始现金。live/testnet 上这两个键
 *   只是原样保留的历史值，执行仍读交易所账户。
 * - strategy 的 revision/digest 在 v1 里不存在，用 `1/legacy` 标明来源，不伪造摘要。
 * - v1 的 `origin` 不成为 v2 的 `by`：入口固定记 `human`，agent 归属走 agents 链接。
 */
export function executorSessionHeaderLogFromV1(
  header: ExecutorSessionHeader,
  options: ExecutorSessionHostLogCreateFromV1Options = {},
): ExecutorSessionHeaderLog {
  const agentSessionId = options.agentSessionId;
  const strategyId = options.strategyId;
  return buildExecutorSessionHeaderLog({
    sessionId: header.executorSessionId,
    by: 'human',
    createdAt: header.createdAt,
    timezone: timezoneOfV1(header),
    agents: agentSessionId === undefined || agentSessionId === '' ? [] : [agentSessionId],
    accounts: header.compose.executors.map((executor) => ({
      executorId: executor.executorId,
      pluginId: executor.pluginId,
      kind: executor.kind,
      mode: executor.mode,
      venue: executor.venue,
      accountId: executor.accountId,
      accountRef: executor.accountRef,
      instruments: [],
      ...(executor.initialCash === undefined ? {} : { initialCash: executor.initialCash }),
      ...(executor.leverage === undefined ? {} : { leverage: executor.leverage }),
    })),
    ...(strategyId === undefined || strategyId === ''
      ? {}
      : { strategy: { strategyId, revision: 1, digest: LEGACY_STRATEGY_DIGEST } }),
    policies: {
      risk: { version: 1, value: { mode: header.risk.mode } },
      scheduler: { version: 1, value: header.clock.schedule },
    },
    generation: 1,
  });
}

/** `title/title` 只要最后一条；v2 的标题载荷是 `{title}`，不是 v1 的 `{text,source}`。 */
function latestTitleOfLog(events: readonly ExecutorEventLog[]): string | undefined {
  let title: string | undefined;
  for (const event of events) {
    if (event.type !== 'title/title') continue;
    const data = event.data;
    if (data === null || typeof data !== 'object' || Array.isArray(data)) continue;
    const value = (data as Record<string, unknown>)['title'];
    if (typeof value === 'string' && value !== '') title = value;
  }
  return title;
}

export interface ExecutorSessionHostLog {
  /** 新建即运行：日志先写 created/started，再武装循环。 */
  create(header: ExecutorSessionHeaderLog, by: string): Promise<ExecutorSessionHandleLog>;
  /** 打开已有会话；缺席返回 undefined，日志里仍是 running 才会接管。 */
  open(executorSessionId: string): Promise<ExecutorSessionHandleLog | undefined>;
  /** 先停循环再写终态，让 scheduler/stopped 排在 session/stopped 之前。 */
  stop(executorSessionId: string, reason?: string): Promise<boolean>;
  link(executorSessionId: string, agentSessionId: string): Promise<boolean>;
  unlink(executorSessionId: string, agentSessionId?: string): Promise<boolean>;
  listAgents(executorSessionId: string): Promise<readonly string[]>;
  /** 读整份 v2 日志（只读，不占写者）；会话不存在时把 not-found 原样抛给调用方。 */
  read(executorSessionId: string): Promise<readonly ExecutorEventLog[]>;
  /** 列表页投影：最新的在前；读不出来的会话跳过并 warn，不拖垮整张列表。 */
  list(): Promise<readonly ExecutorSessionListEntryLog[]>;
  /** 单会话投影；没有 header（不存在或只剩目录）就是 undefined，不是空投影。 */
  inspect(executorSessionId: string): Promise<ExecutorSessionInspectionLog | undefined>;
  /**
   * v1 入口：接受旧 `ExecutorSessionHeader`，转换后按 `human` 创建。
   * 转换规则只在 `executorSessionHeaderLogFromV1` 里，这里只负责接线。
   */
  createFromV1(
    header: ExecutorSessionHeader,
    options?: ExecutorSessionHostLogCreateFromV1Options,
  ): Promise<ExecutorSessionHandleLog>;
  /** `list()` 的 v1 字段视图；排序与 `list()` 一致（新会话在前）。 */
  listV1(): Promise<readonly ExecutorSessionListEntryV1[]>;
  /**
   * `inspect()` 的 v1 字段视图：标题取最后一条 `title/title`，策略归属取 `header.strategy`，
   * `status` 是日志折叠结果。`lastSeq` 只用于命中缓存（列表每 5 秒扫一遍），
   * 与 v1 一样：会话不存在时把 `read` 的 not-found 原样抛给调用方。
   */
  inspectV1(executorSessionId: string, lastSeq?: number): Promise<ExecutorSessionInspectionV1>;
  /** 当前仍挂着 clock+loop 的会话 id；runtime 没接住的会话不在里面。 */
  activeIds(): readonly string[];
  /** v1 入口用到的 runtime 面：只是 wake/onBar 的转发，不额外缓存活性。 */
  readonly runtime: ExecutorSessionRuntimeV1Facade;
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
  /** 当前缓存的 compose；没 attach 过（或装配还没结算）的会话是 undefined。 */
  composeOf(executorSessionId: string): ComposeExecutorLog | undefined;
}

interface CachedComposeLog {
  /** compose 的 append 闭包绑在这个句柄上，所以句柄身份就是缓存的有效期。 */
  readonly handle: ExecutorSessionHandleLog;
  readonly compose: ComposeExecutorLog;
}

/** 在途装配：并发的 attach 必须共用同一个 promise，否则会建出两份执行器与两条写链。 */
interface PendingComposeLog {
  readonly handle: ExecutorSessionHandleLog;
  readonly promise: Promise<ComposeExecutorLog>;
}

export function createExecutorSessionHostLog(
  options: ExecutorSessionHostLogOptions,
): ExecutorSessionHostLog {
  const composes = new Map<string, CachedComposeLog>();
  const building = new Map<string, PendingComposeLog>();
  /** 已开始的 stop：并发调用只允许一条去写终态，其余等它结算后返回 false。 */
  const stopping = new Map<string, Promise<boolean>>();
  /**
   * 已 attach 且 log 为 running 的会话。只能由宿主维护：service 不暴露句柄表，
   * 而 runtime 的 entries 也不对外列 id。create/open 加了之后 stop/close 必须摘掉，
   * 否则对账定时器会一直扫到一条已经停掉的会话。
   */
  const active = new Set<string>();
  /** `inspectV1` 的缓存：只在调用方给了 lastSeq 时命中，与 v1 的列表节流同一个前提。 */
  const inspectedV1 = new Map<string, {
    readonly lastSeq: number;
    readonly result: ExecutorSessionInspectionV1;
  }>();
  const warn = options.warn ?? (() => undefined);
  const service = createExecutorSessionServiceLog({
    persistence: options.persistence,
    ...(options.now === undefined ? {} : { now: options.now }),
  });

  /**
   * 关掉并删除一个缓存。收尾不允许盖掉调用方正在处理的那个错误（stop 的结果、create 的
   * 接线错误），所以 executor.close 的失败只能吞掉。
   *
   * 在途装配要先结算：否则它会在缓存被删之后再把 compose 放回来，那台执行器就再没人关。
   */
  async function dropCompose(executorSessionId: string): Promise<void> {
    const pending = building.get(executorSessionId);
    if (pending !== undefined) await pending.promise.catch(() => undefined);
    const cached = composes.get(executorSessionId);
    if (cached === undefined) return;
    composes.delete(executorSessionId);
    await cached.compose.close().catch(() => undefined);
  }

  /**
   * 按需构建并缓存 compose。缓存命中要求**同一个句柄**：close 之后重新 open 会拿到新句柄，
   * 旧 compose 不能再复用。
   *
   * 装配可以是异步的（`buildExecutors` 可能要去交易所读账户），所以这里返回 promise：
   * create/open 都会 await 它，再接 runtime。并发 attach 共用同一个在途 promise。
   */
  function buildCompose(handle: ExecutorSessionHandleLog): Promise<ComposeExecutorLog> {
    const cached = composes.get(handle.id);
    if (cached !== undefined) {
      if (cached.handle === handle) return Promise.resolve(cached.compose);
      composes.delete(handle.id);
      void cached.compose.close().catch(() => undefined);
    }
    const pending = building.get(handle.id);
    if (pending !== undefined && pending.handle === handle) return pending.promise;
    const append = (event: PendingExecutorEventLog): Promise<void> => service.append(handle, event);
    const promise = (async (): Promise<ComposeExecutorLog> => {
      const executors = await options.buildExecutors(handle.header, append);
      const compose = createSessionComposeLog({
        executors,
        ...(options.subscriptions === undefined ? {} : { subscriptions: options.subscriptions }),
        append,
      });
      composes.set(handle.id, { handle, compose });
      return compose;
    })();
    const entry: PendingComposeLog = { handle, promise };
    building.set(handle.id, entry);
    return promise.finally(() => {
      if (building.get(handle.id) === entry) building.delete(handle.id);
    });
  }

  const runtime = createExecutorSessionRuntimeLog({
    composeOf: buildCompose,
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

  /** `create` 的唯一实现：v2 入口与 `createFromV1` 都走这里，active 只在这里加入。 */
  async function createSession(
    header: ExecutorSessionHeaderLog,
    by: string,
  ): Promise<ExecutorSessionHandleLog> {
    const handle = await service.create(header);
    try {
      // 先写两条生命周期事件，再建 compose 与循环。反过来会让 attach 抢在 created/started
      // 之前落盘，也让「建不起来」的会话被误以为已经跑起来了。
      await service.append(handle, { v: 2, type: 'session/created', data: { by } });
      await service.append(handle, { v: 2, type: 'session/started', data: { by } });
      // 装配可能要去交易所读一次账户；await 之后 runtime.created 才一定拿到现成的 compose，
      // 失败也就落在「已 started 但没跑起来」这条可被下一次 open 接管的日志状态上。
      await buildCompose(handle);
      await runtime.created(handle);
      active.add(handle.id);
      return handle;
    } catch (error) {
      // 已经落盘的 started 是日志事实，不补写 stopped（那会伪造一次用户停止）；把本进程
      // 握着的循环/compose/句柄放掉，失败原样抛给调用方，日志仍可被下一次 open 接管。
      active.delete(handle.id);
      await runtime.release(handle.id).catch(() => undefined);
      await dropCompose(handle.id);
      await service.close(handle.id).catch(() => undefined);
      throw error;
    }
  }

  /** `list()` 的唯一实现；`listV1` 只换字段名，不另读一遍后端。 */
  async function listEntries(): Promise<readonly ExecutorSessionListEntryLog[]> {
    const summaries = await options.persistence.list();
    const entries: ExecutorSessionListEntryLog[] = [];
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
          state: reduceExecutorSessionStateLog(events),
        });
      } catch (error) {
        // 一条坏日志不该让整张列表消失：跳过它，把原因交给调用方注入的 warn。
        warn(`[dsh-invest] 跳过不可读的执行会话 ${summary.sessionId}:${describeError(error)}`);
      }
    }
    // 列表页要「最近的在上」；同刻按 id 定序，避免两次调用顺序漂移。
    return entries.sort((left, right) => right.createdAt - left.createdAt
      || left.sessionId.localeCompare(right.sessionId));
  }

  const runtimeFacade: ExecutorSessionRuntimeV1Facade = {
    wake: (executorSessionId) => runtime.wake(executorSessionId),
    onBar: (executorSessionId, bar) => runtime.onBar(executorSessionId, bar),
  };

  const host: ExecutorSessionHostLog = {
    create: createSession,

    createFromV1(header, createOptions = {}) {
      return createSession(executorSessionHeaderLogFromV1(header, createOptions), 'human');
    },

    async open(executorSessionId) {
      const handle = await service.open(executorSessionId);
      if (handle === undefined) return undefined;
      try {
        // runtime 只在日志仍是 running 时 attach；stopped/failed 的会话不建 compose。
        await runtime.opened(handle);
        // opened 对 created/终态是 no-op，只有 running 的句柄才是真正接住了循环。
        if (handle.state === 'running') active.add(handle.id);
        return handle;
      } catch (error) {
        active.delete(handle.id);
        await runtime.release(handle.id).catch(() => undefined);
        await dropCompose(handle.id);
        await service.close(handle.id).catch(() => undefined);
        throw error;
      }
    },

    async stop(executorSessionId, reason = 'user') {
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
          // release 之后循环已经不在；即使后面的 service.stop 失败，对账也不该再扫它。
          active.delete(executorSessionId);
          return await service.stop(executorSessionId, reason);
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
    runtime: runtimeFacade,
    activeIds: () => [...active],

    link: (executorSessionId, agentSessionId) => service.link(executorSessionId, agentSessionId),
    unlink: (executorSessionId, agentSessionId) => service.unlink(executorSessionId, agentSessionId),
    listAgents: (executorSessionId) => service.listAgents(executorSessionId),

    read: (executorSessionId) => options.persistence.read(executorSessionId),

    list: listEntries,

    async listV1() {
      // v1 的列表只认这三个字段；排序直接沿用 v2 列表，不另立一套顺序。
      const entries = await listEntries();
      return entries.map((entry) => ({
        executorSessionId: entry.sessionId,
        createdAt: entry.createdAt,
        lastSeq: entry.lastSeq,
      }));
    },

    async inspect(executorSessionId) {
      const header = await options.persistence.readHeader?.(executorSessionId);
      if (header === undefined) return undefined;
      const events = await options.persistence.read(executorSessionId);
      const last = events.at(-1);
      return {
        header,
        state: reduceExecutorSessionStateLog(events),
        lastSeq: last?.seq ?? 0,
        ...(last === undefined ? {} : { updatedAt: last.at }),
      };
    },

    async inspectV1(executorSessionId, lastSeq) {
      // 列表每 5 秒扫一遍；给了 lastSeq 且没变就不必重读 events/header。
      if (lastSeq !== undefined) {
        const cached = inspectedV1.get(executorSessionId);
        if (cached !== undefined && cached.lastSeq === lastSeq) return cached.result;
      }
      // 与 v1 一致：`read` 的 not-found 原样冒泡，调用方才能区分「没有这条」与「读不出来」。
      const events = await options.persistence.read(executorSessionId);
      const readHeader = options.persistence.readHeader;
      // header 读不到只影响 strategyId；标题与状态都从日志来，不该因此整个投影消失。
      const header = readHeader === undefined
        ? undefined
        : await readHeader.call(options.persistence, executorSessionId).catch(() => undefined);
      const title = latestTitleOfLog(events);
      const result: ExecutorSessionInspectionV1 = {
        ...(title === undefined ? {} : { title }),
        ...(header?.strategy === undefined ? {} : { strategyId: header.strategy.strategyId }),
        status: reduceExecutorSessionStateLog(events),
      };
      if (lastSeq !== undefined) {
        inspectedV1.set(executorSessionId, { lastSeq, result });
        while (inspectedV1.size > 256) {
          const oldest = inspectedV1.keys().next().value;
          if (oldest === undefined) break;
          inspectedV1.delete(oldest);
        }
      }
      return result;
    },

    async close(executorSessionId) {
      // 在途 stop 会自己写终态并关 compose；先等它，免得重复收尾。
      await (stopping.get(executorSessionId) ?? Promise.resolve()).catch(() => undefined);
      // 与 v1 同一顺序：先停循环、再关执行器、最后才释放句柄与锁。
      try {
        await runtime.release(executorSessionId);
        // release 成功即循环已停；留一条已分离的 id 只会让 activeIds 说谎。
        active.delete(executorSessionId);
      } finally {
        await dropCompose(executorSessionId);
        await service.close(executorSessionId);
      }
    },

    async dispose() {
      // 每条会话独立收尾：一条失败不该让其余会话继续握着 clock 与锁。
      await Promise.allSettled([...stopping.values()]);
      // 在途装配也算一条要收尾的会话：它结算后会往缓存里放 compose，漏掉就没人关那台执行器。
      await Promise.allSettled([...new Set([...composes.keys(), ...building.keys()])].map(async (executorSessionId) => {
        await runtime.release(executorSessionId);
        await dropCompose(executorSessionId);
      }));
      active.clear();
      await service.dispose();
    },

    composeOf: (executorSessionId) => composes.get(executorSessionId)?.compose,
  };
  return host;
}
