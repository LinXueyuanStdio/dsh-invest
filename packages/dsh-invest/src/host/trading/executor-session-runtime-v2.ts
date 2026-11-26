import type { ComposeExecutorV2, PumpAuthorize } from 'dsh-invest-executor';
import { createClock, type Clock, type ClockSchedule, type ClockTimers } from 'dsh-invest-executor-clock';
import {
  createExecutorLoopV2,
  type ApprovalGateV2,
  type ExecutorLoopV2,
  type InboundBar,
  type LoopDepsV2,
  type MarketObservationPort,
  type MarketSeries,
  type RiskGateV2,
} from 'dsh-invest-executor-loop';
import {
  isTerminalSessionStateV2,
  reduceExecutorSessionStateV2,
  type ExecutorSessionHandleV2,
  type ExecutorSessionStateV2,
} from 'dsh-invest-executor-session';
import type { ExecutorEventV2 } from 'dsh-invest-executor-session-format';
import { PersistenceError } from 'dsh-invest-executor-session-persistence';

/**
 * v2 的每会话运行时：像 v1 一样持有 clock + loop 的配对，差别只有状态来源与调度来源。
 *
 * - 状态从日志折叠（`handle.events()` + `reduceExecutorSessionStateV2`），不看句柄上的
 *   可变字段：attach 的判据是「这份日志现在是什么」，而不是某个调用方以为的什么。
 * - v2 header 不存 `clock.schedule`（调度不是出生事实），所以调度必须由宿主经
 *   `scheduleOf` 给出；缺席就是接线缺陷，直接拒绝 attach，不猜默认周期。
 */
export interface ExecutorSessionRuntimeV2Options {
  readonly composeOf: (
    handle: ExecutorSessionHandleV2,
  ) => ComposeExecutorV2 | Promise<ComposeExecutorV2>;
  /** 缺席 = 这个会话没有可驱动的调度；attach 直接失败。 */
  readonly scheduleOf: (handle: ExecutorSessionHandleV2) => ClockSchedule | undefined;
  readonly market?: MarketObservationPort;
  readonly series?: (handle: ExecutorSessionHandleV2) => readonly MarketSeries[];
  readonly authorize?: PumpAuthorize;
  readonly risk?: RiskGateV2;
  readonly approval?: ApprovalGateV2;
  readonly now?: () => number;
  readonly timers?: ClockTimers;
  readonly createLoop?: (deps: LoopDepsV2) => ExecutorLoopV2;
  /** loop 起来之后通知外部（行情订阅用它拿 header/持仓）。 */
  readonly onAttach?: (handle: ExecutorSessionHandleV2) => void;
  /** loop 停掉之后回收外部订阅。 */
  readonly onDetach?: (executorSessionId: string) => void;
}

export interface ExecutorSessionRuntimeV2 {
  /** 新建会话：即使日志里还是 `created` 也要立刻武装（live create）。 */
  created(handle: ExecutorSessionHandleV2): Promise<void>;
  /** 恢复路径：只接管日志里仍然是 `running` 的会话。 */
  opened(handle: ExecutorSessionHandleV2): Promise<void>;
  onBar(executorSessionId: string, bar: InboundBar): boolean;
  /** 请求一次 manual tick；未 attach 或已停止时返回 false。 */
  wake(executorSessionId: string): boolean;
  release(executorSessionId: string): Promise<void>;
  readonly size: number;
  clockOf(executorSessionId: string): Clock | undefined;
  loopOf(executorSessionId: string): ExecutorLoopV2 | undefined;
}

export function createExecutorSessionRuntimeV2(
  options: ExecutorSessionRuntimeV2Options,
): ExecutorSessionRuntimeV2 {
  const entries = new Map<string, { clock: Clock; loop: ExecutorLoopV2 }>();
  const attaching = new Map<string, Promise<void>>();

  /**
   * 刚 `create` 的会话一条事件都还没物化，`events()` 会以 `not-found` 失败；空日志就是
   * `created`。把它当读失败会让 live create 永远 attach 不上。
   */
  async function stateOf(handle: ExecutorSessionHandleV2): Promise<ExecutorSessionStateV2> {
    const events: ExecutorEventV2[] = [];
    try {
      for await (const event of handle.events()) events.push(event);
    } catch (error) {
      if (error instanceof PersistenceError && error.code === 'not-found') return 'created';
      throw error;
    }
    return reduceExecutorSessionStateV2(events);
  }

  async function attach(handle: ExecutorSessionHandleV2, mode: 'created' | 'opened'): Promise<void> {
    if (entries.has(handle.id)) return;
    const inFlight = attaching.get(handle.id);
    if (inFlight !== undefined) return inFlight;
    const run = (async () => {
      try {
        const state = await stateOf(handle);
        // 终态没有可驱动的循环；opened 只接管日志里仍然是 running 的会话（created 留给 created()）。
        if (isTerminalSessionStateV2(state)) return;
        if (mode === 'opened' && state !== 'running') return;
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
        const loop = (options.createLoop ?? createExecutorLoopV2)({
          compose,
          clock,
          ...(options.market === undefined ? {} : { observation: options.market }),
          series: () => options.series?.(handle) ?? [],
          ...(options.now === undefined ? {} : { now: options.now }),
          ...(options.authorize === undefined ? {} : { authorize: options.authorize }),
          ...(options.risk === undefined ? {} : { risk: options.risk }),
          ...(options.approval === undefined ? {} : { approval: options.approval }),
        });
        entries.set(handle.id, { clock, loop });
        // 恢复的 running 要补一次错过的 tick；created 是首次武装，不补。
        loop.start(schedule, { catchUp: state === 'running' });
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
