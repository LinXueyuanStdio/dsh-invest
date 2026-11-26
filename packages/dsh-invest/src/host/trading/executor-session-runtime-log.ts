import type { ComposeExecutorLog, PumpAuthorize } from 'dsh-invest-executor';
import { createClock, type Clock, type ClockSchedule, type ClockTimers } from 'dsh-invest-executor-clock';
import {
  createExecutorLoopLog,
  type ApprovalGateLog,
  type ExecutorLoopLog,
  type InboundBar,
  type LoopDepsLog,
  type LoopStartOptionsLog,
  type MarketObservationPort,
  type MarketSeries,
  type RiskGateLog,
} from 'dsh-invest-executor-loop';
import {
  isTerminalSessionStateLog,
  reduceExecutorSessionStateLog,
  type ExecutorSessionHandleLog,
  type ExecutorSessionStateLog,
} from 'dsh-invest-executor-session';
import type { ExecutorEventLog } from 'dsh-invest-executor-session-format';
import { PersistenceError } from 'dsh-invest-executor-session-persistence';

/**
 * v2 的每会话运行时：像 v1 一样持有 clock + loop 的配对，差别只有状态来源与调度来源。
 *
 * - 状态从日志折叠（`handle.events()` + `reduceExecutorSessionStateLog`），不看句柄上的
 *   可变字段：attach 的判据是「这份日志现在是什么」，而不是某个调用方以为的什么。
 * - v2 header 不存 `clock.schedule`（调度不是出生事实），所以调度必须由宿主经
 *   `scheduleOf` 给出；缺席就是接线缺陷，直接拒绝 attach，不猜默认周期。
 */
export interface ExecutorSessionRuntimeLogOptions {
  readonly composeOf: (
    handle: ExecutorSessionHandleLog,
  ) => ComposeExecutorLog | Promise<ComposeExecutorLog>;
  /** 缺席 = 这个会话没有可驱动的调度；attach 直接失败。 */
  readonly scheduleOf: (handle: ExecutorSessionHandleLog) => ClockSchedule | undefined;
  readonly market?: MarketObservationPort;
  readonly series?: (handle: ExecutorSessionHandleLog) => readonly MarketSeries[];
  readonly authorize?: PumpAuthorize;
  readonly risk?: RiskGateLog;
  readonly approval?: ApprovalGateLog;
  /**
   * order 状态未知时触发一次对账；失败不影响 cycle。
   * 带 session id：一个宿主可能同时驱动多条会话，回调必须知道该对账哪一条。
   */
  readonly onUnknown?: (executorSessionId: string) => Promise<void> | void;
  readonly now?: () => number;
  readonly timers?: ClockTimers;
  readonly createLoop?: (deps: LoopDepsLog) => ExecutorLoopLog;
  /** loop 起来之后通知外部（行情订阅用它拿 header/持仓）。 */
  readonly onAttach?: (handle: ExecutorSessionHandleLog) => void;
  /** loop 停掉之后回收外部订阅。 */
  readonly onDetach?: (executorSessionId: string) => void;
}

export interface ExecutorSessionRuntimeLog {
  /** 新建会话：即使日志里还是 `created` 也要立刻武装（live create）。 */
  created(handle: ExecutorSessionHandleLog): Promise<void>;
  /** 恢复路径：只接管日志里仍然是 `running` 的会话。 */
  opened(handle: ExecutorSessionHandleLog): Promise<void>;
  onBar(executorSessionId: string, bar: InboundBar): boolean;
  /** 请求一次 manual tick；未 attach 或已停止时返回 false。 */
  wake(executorSessionId: string): boolean;
  release(executorSessionId: string): Promise<void>;
  readonly size: number;
  clockOf(executorSessionId: string): Clock | undefined;
  loopOf(executorSessionId: string): ExecutorLoopLog | undefined;
}

interface SessionFold {
  readonly state: ExecutorSessionStateLog;
  /** 最后一次 tick 的时刻：clock 的 catch-up 锚点。 */
  readonly lastTickAt?: number;
  /** 已经用掉的 tick 号：loop 的 cycle id 从下一个号开始。 */
  readonly tickSeq?: number;
}

function plainOf(value: unknown): Record<string, unknown> | undefined {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined;
  return value as Record<string, unknown>;
}

/**
 * 恢复水位只从日志取两种事实：最后一次 `scheduler/tick.at` 与已经用掉的 tick 号。
 * 没有 `cycle/start`（空 tick 不开 cycle）时用 `scheduler/tick` 的条数兜底 —— loop 每 tick
 * 都把 tickSeq 加一且恰好写一条 `scheduler/tick`，两者在正常日志里相等。
 */
function watermarkOf(events: readonly ExecutorEventLog[]): Pick<SessionFold, 'lastTickAt' | 'tickSeq'> {
  let lastTickAt: number | undefined;
  let tickSeq: number | undefined;
  let ticks = 0;
  for (const event of events) {
    const data = plainOf(event.data);
    if (event.type === 'scheduler/tick') {
      ticks += 1;
      const at = data?.['at'];
      if (typeof at === 'number' && Number.isSafeInteger(at) && at >= 0) lastTickAt = at;
      continue;
    }
    if (event.type !== 'cycle/start') continue;
    const value = plainOf(data?.['stimulus'])?.['tickSeq'];
    if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) {
      tickSeq = Math.max(tickSeq ?? value, value);
    }
  }
  const sequence = tickSeq ?? (ticks === 0 ? undefined : ticks);
  return {
    ...(lastTickAt === undefined ? {} : { lastTickAt }),
    ...(sequence === undefined ? {} : { tickSeq: sequence }),
  };
}

function startOptionsOf(fold: SessionFold): LoopStartOptionsLog {
  // 只有恢复的 running 需要补一次错过的 tick；created 是首次武装，不补也不带水位。
  if (fold.state !== 'running') return { catchUp: false };
  return {
    catchUp: true,
    ...(fold.lastTickAt === undefined ? {} : { lastTickAt: fold.lastTickAt }),
    ...(fold.tickSeq === undefined ? {} : { tickSeq: fold.tickSeq }),
  };
}

export function createExecutorSessionRuntimeLog(
  options: ExecutorSessionRuntimeLogOptions,
): ExecutorSessionRuntimeLog {
  const entries = new Map<string, { clock: Clock; loop: ExecutorLoopLog }>();
  const attaching = new Map<string, Promise<void>>();

  /**
   * 刚 `create` 的会话一条事件都还没物化，`events()` 会以 `not-found` 失败；空日志就是
   * `created`。把它当读失败会让 live create 永远 attach 不上。
   */
  async function foldOf(handle: ExecutorSessionHandleLog): Promise<SessionFold> {
    let events: readonly ExecutorEventLog[] = [];
    try {
      const read: ExecutorEventLog[] = [];
      for await (const event of handle.events()) read.push(event);
      events = read;
    } catch (error) {
      if (!(error instanceof PersistenceError && error.code === 'not-found')) throw error;
    }
    return { state: reduceExecutorSessionStateLog(events), ...watermarkOf(events) };
  }

  async function attach(handle: ExecutorSessionHandleLog, mode: 'created' | 'opened'): Promise<void> {
    if (entries.has(handle.id)) return;
    const inFlight = attaching.get(handle.id);
    if (inFlight !== undefined) return inFlight;
    const run = (async () => {
      try {
        const fold = await foldOf(handle);
        // 终态没有可驱动的循环；opened 只接管日志里仍然是 running 的会话（created 留给 created()）。
        if (isTerminalSessionStateLog(fold.state)) return;
        if (mode === 'opened' && fold.state !== 'running') return;
        const schedule = options.scheduleOf(handle);
        // 先验调度再建 compose/loop：没有调度时不应该在宿主侧留下没人 stop 的订阅与 executor。
        if (schedule === undefined) {
          throw new Error(`executor session ${handle.id} has no clock schedule`);
        }
        const compose = await options.composeOf(handle);
        const clock = createClock({
          ...(options.now === undefined ? {} : { now: options.now }),
          ...(options.timers === undefined ? {} : { timers: options.timers }),
        });
        // loop 的端口是零参的（它只管本条会话）；宿主侧的回调按会话分派，所以在这里把
        // handle.id 包进去，而不是让每条会话各自再记一遍。
        const onUnknown = options.onUnknown;
        const loop = (options.createLoop ?? createExecutorLoopLog)({
          compose,
          clock,
          ...(options.market === undefined ? {} : { observation: options.market }),
          series: () => options.series?.(handle) ?? [],
          ...(options.now === undefined ? {} : { now: options.now }),
          ...(options.authorize === undefined ? {} : { authorize: options.authorize }),
          ...(options.risk === undefined ? {} : { risk: options.risk }),
          ...(options.approval === undefined ? {} : { approval: options.approval }),
          ...(onUnknown === undefined ? {} : { onUnknown: () => onUnknown(handle.id) }),
        });
        entries.set(handle.id, { clock, loop });
        loop.start(schedule, startOptionsOf(fold));
        options.onAttach?.(handle);
      } catch (error) {
        entries.delete(handle.id);
        throw error;
      }
    })();
    attaching.set(handle.id, run);
    try {
      await run;
    } finally {
      attaching.delete(handle.id);
    }
  }

  return {
    created: (handle) => attach(handle, 'created'),
    opened: (handle) => attach(handle, 'opened'),
    onBar(executorSessionId, bar) {
      return entries.get(executorSessionId)?.loop.onBar(bar) ?? false;
    },
    wake(executorSessionId) {
      return entries.get(executorSessionId)?.loop.wake() ?? false;
    },
    async release(executorSessionId) {
      // 在途 attach 结算后再停：否则 release 找不到 entry，loop 会带着 clock 一直跑。
      const inFlight = attaching.get(executorSessionId);
      if (inFlight !== undefined) await inFlight.catch(() => undefined);
      const entry = entries.get(executorSessionId);
      if (entry === undefined) return;
      entries.delete(executorSessionId);
      await entry.loop.stop('session-closed');
      options.onDetach?.(executorSessionId);
    },
    get size() { return entries.size; },
    clockOf: (executorSessionId) => entries.get(executorSessionId)?.clock,
    loopOf: (executorSessionId) => entries.get(executorSessionId)?.loop,
  };
}
