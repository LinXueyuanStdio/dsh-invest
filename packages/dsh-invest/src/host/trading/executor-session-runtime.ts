import type { ActionCall, ComposeExecutor, PumpAuthorize } from 'dsh-invest-executor';
import { createClock, type Clock, type ClockTimers } from 'dsh-invest-executor-clock';
import {
  createExecutorLoop, type ApprovalGate, type ExecutorLoop, type InboundBar, type LoopDeps,
  type MarketObservationPort, type MarketSeries, type RiskGate,
} from 'dsh-invest-executor-loop';
import type { ExecutorSessionHandle } from 'dsh-invest-executor-session';
import { sessionSeedOf, type SessionSeed } from './executor-session-compose.ts';

export interface ExecutorSessionRuntimeOptions {
  readonly composeOf: (handle: ExecutorSessionHandle, seed: SessionSeed) => ComposeExecutor | Promise<ComposeExecutor>;
  readonly market: MarketObservationPort;
  readonly series?: (handle: ExecutorSessionHandle) => readonly MarketSeries[];
  readonly authorize?: PumpAuthorize;
  readonly risk?: RiskGate;
  readonly approval?: ApprovalGate;
  /** 按会话给 risk gate（例如只有 human-approval 会话才 ask）。 */
  readonly riskFor?: (handle: ExecutorSessionHandle) => RiskGate | undefined;
  /** 按会话给 approval gate（人工审批中转）。 */
  readonly approvalFor?: (handle: ExecutorSessionHandle) => ApprovalGate | undefined;
  readonly now?: () => number;
  readonly timers?: ClockTimers;
  readonly onError?: (executorSessionId: string, error: unknown) => void;
  /** loop 起来之后通知外部（行情订阅用它拿 header/持仓）。 */
  readonly onAttach?: (handle: ExecutorSessionHandle) => void;
  /** loop 停掉之后回收外部订阅。 */
  readonly onDetach?: (executorSessionId: string) => void;
  /** order/unknown 时触发对账；缺省不做。 */
  readonly onUnknownOrder?: (executorSessionId: string) => void;
  readonly createLoop?: (deps: LoopDeps) => ExecutorLoop;
}

export interface ExecutorSessionRuntime {
  created(handle: ExecutorSessionHandle): Promise<void>;
  opened(handle: ExecutorSessionHandle): Promise<void>;
  onBar(executorSessionId: string, bar: InboundBar): boolean;
  /** 请求一次 manual tick；未 attach 或已 paused/stopped 时返回 false。 */
  wake(executorSessionId: string): boolean;
  release(executorSessionId: string): Promise<void>;
  readonly size: number;
  clockOf(executorSessionId: string): Clock | undefined;
  loopOf(executorSessionId: string): ExecutorLoop | undefined;
}

/** 提交成功后是否请求一次 manual tick：`inject` 的定义就是不唤醒 loop。 */
export function shouldWakeOnSubmit(admission: ActionCall['admission']): boolean {
  return admission !== 'inject';
}

export function createExecutorSessionRuntime(options: ExecutorSessionRuntimeOptions): ExecutorSessionRuntime {
  const entries = new Map<string, { clock: Clock; loop: ExecutorLoop; attached: boolean }>();
  const attaching = new Map<string, Promise<void>>();

  async function attach(handle: ExecutorSessionHandle, catchUp: boolean): Promise<void> {
    if (entries.has(handle.id)) return;
    const inFlight = attaching.get(handle.id);
    if (inFlight !== undefined) return inFlight;
    const run = (async () => {
      try {
        const seed = await sessionSeedOf(handle);
        // 终态记录（回测）没有可 attach 的执行器；open 只返回只读 handle。
        if (seed.terminal) return;
        const compose = await options.composeOf(handle, seed);
        const clock = createClock({
          ...(options.now === undefined ? {} : { now: options.now }),
          ...(options.timers === undefined ? {} : { timers: options.timers }),
        });
        const loop = (options.createLoop ?? createExecutorLoop)({
          compose, clock,
          observation: options.market,
          series: () => options.series?.(handle) ?? [],
          ...(options.now === undefined ? {} : { now: options.now }),
          ...(options.authorize === undefined ? {} : { authorize: options.authorize }),
          ...((options.riskFor?.(handle) ?? options.risk) === undefined ? {} : { risk: options.riskFor?.(handle) ?? options.risk }),
          ...((options.approvalFor?.(handle) ?? options.approval) === undefined ? {} : { approval: options.approvalFor?.(handle) ?? options.approval }),
          ...(options.onUnknownOrder === undefined ? {} : { onUnknown: () => options.onUnknownOrder!(handle.id) }),
        });
        const attached = !seed.terminal && !seed.paused;
        entries.set(handle.id, { clock, loop, attached });
        if (attached) {
          loop.start(handle.header.clock.schedule, { catchUp, lastTickAt: seed.lastTickAt, tickSeq: seed.tickSeq });
          options.onAttach?.(handle);
        }
      } catch (error) {
        entries.delete(handle.id);
        options.onError?.(handle.id, error);
        throw error;
      }
    })();
    attaching.set(handle.id, run);
    try { await run; } finally { attaching.delete(handle.id); }
  }

  return {
    created: (handle) => attach(handle, false),
    opened: (handle) => attach(handle, true),
    onBar(executorSessionId, bar) {
      return entries.get(executorSessionId)?.loop.onBar(bar) ?? false;
    },
    wake(executorSessionId) {
      return entries.get(executorSessionId)?.loop.wake() ?? false;
    },
    async release(executorSessionId) {
      const inFlight = attaching.get(executorSessionId);
      if (inFlight !== undefined) await inFlight.catch(() => undefined);
      const entry = entries.get(executorSessionId);
      if (entry === undefined) return;
      entries.delete(executorSessionId);
      await entry.loop.stop('session-closed');
      if (entry.attached) options.onDetach?.(executorSessionId);
    },
    get size() { return entries.size; },
    clockOf: (id) => entries.get(id)?.clock,
    loopOf: (id) => entries.get(id)?.loop,
  };
}
