import {
  actionCallOfLog, nextInboxItemLog,
  type ApprovalRequest, type ApprovalStamp, type AuthorizeDecision,
  type ComposeExecutorLog, type ExecutorReceipt, type InboxItem, type PendingExecutorEventLog, type PumpAuthorize,
} from 'dsh-invest-executor';
import type { Clock, ClockHandlers, ClockSchedule, ExecutorClockCoalesced, ExecutorClockTick } from 'dsh-invest-executor-clock';
import { createBarInbox, type BarAggregate, type BarInbox, type InboundBar } from '../bars.ts';
import { observationKey, type MarketObservationPort, type MarketSeries } from '../market.ts';

/**
 * v2 循环：scheduler/* 记调度，cycle/start..end 是一次 tick 的括号，step/* 不再落日志。
 *
 * 与 v1 相同的部分：clock 驱动、BarInbox、MarketObservationPort、claim/pump 顺序、
 * stop 的三步顺序。三处形状差异必须记住：
 *
 * 1. 一次 tick 先求值（bars + 行情快照 + inbox），写自己的 `scheduler/tick`；空 tick
 *    只有这一行，不开 cycle（spec 表 9「空 tick 不开 cycle」）。
 * 2. 打开 cycle 时不再重复求值：observe 步用求值结果计数，`scheduler/tick.fired` 是求值时
 *    刻 inbox 里的可 claim 数。cycle 运行期间新提交的 item 仍会被 claim/执行，但不计入
 *    本次 tick 的 fired —— 它们属于下一次 tick 的求值。
 * 3. v2 的 `market/observation` 是 watch 作用域的 `{watchId, at}`；逐 tick 的行情序列
 *    属于派生数据（spec §1.2「不存行情序列」），这里不再写，端口结果只用于 evaluated。
 *
 * 任何要进 event payload 的文本都先过 `eventText`：v2 guard 对 text 的上限是 200 字符且
 * 禁控制字符，超长的 Error.message / failure.code 会让整条 append 被拒、把 tick 中断。
 */

/** policy 版本由 core 的 policy stamp 携带；v2 先固定在 1。 */
const POLICY_VERSION = 1;
const MAX_TEXT = 200;
const CONTROL = /[\u0000-\u001f\u007f]+/g;

function eventText(value: unknown, fallback: string): string {
  if (typeof value !== 'string') return fallback;
  const collapsed = value.replace(CONTROL, ' ').replace(/\s+/g, ' ').trim();
  if (collapsed === '') return fallback;
  return collapsed.length <= MAX_TEXT ? collapsed : collapsed.slice(0, MAX_TEXT).trimEnd() || fallback;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** guard 只认非负 safe integer；上游给的 deadline 不合规时退回当前时刻，别让 append 抛。 */
function timeOf(value: number, fallback: number): number {
  return Number.isSafeInteger(value) && value >= 0 ? value : fallback;
}

export type LoopStatusLog = 'idle' | 'running' | 'stopped';
/** v2 里审批中的 cycle 以 `blocked` 收尾（next.html §07），不叫 pending。 */
export type CycleReason = 'completed' | 'heartbeat' | 'denied' | 'error' | 'blocked' | 'interrupted';
type CycleStepStatus = 'ok' | 'denied' | 'error' | 'pending';
type SchedulerCauseLog = 'schedule' | 'push' | 'manual' | 'restore';

export class LoopErrorLog extends Error {
  readonly code: 'stopped';

  constructor(code: 'stopped', detail: string) {
    super(`${code}: ${detail}`);
    this.name = 'LoopErrorLog';
    this.code = code;
  }
}

export interface LoopStartOptionsLog {
  readonly catchUp?: boolean;
  readonly lastTickAt?: number;
  readonly tickSeq?: number;
}

export type RiskDecisionLog =
  | { readonly verdict: 'allow' }
  | { readonly verdict: 'deny'; readonly reason: string }
  | { readonly verdict: 'ask'; readonly request: ApprovalRequest };
export type RiskGateLog = (item: InboxItem) => Promise<RiskDecisionLog> | RiskDecisionLog;
export type ApprovalGateLog = (request: ApprovalRequest, item: InboxItem, signal: AbortSignal) => Promise<ApprovalStamp>;

export interface LoopDepsLog {
  readonly compose: ComposeExecutorLog;
  readonly clock: Clock;
  readonly now?: () => number;
  /** 只用于 evaluated 计数；v2 不再逐 tick 写行情序列。 */
  readonly observation?: MarketObservationPort;
  readonly series?: () => readonly MarketSeries[];
  readonly authorize?: PumpAuthorize;
  readonly risk?: RiskGateLog;
  readonly approval?: ApprovalGateLog;
  /** order 状态未知时触发一次对账；失败不影响 cycle。 */
  readonly onUnknown?: () => Promise<void> | void;
}

export interface ExecutorLoopLog {
  readonly status: LoopStatusLog;
  start(schedule: ClockSchedule, options?: LoopStartOptionsLog): void;
  onBar(bar: InboundBar): boolean;
  /** 请求一次 `manual` tick；cycle 仍只由 clock 的 onTick 打开。未运行/已停时返回 false。 */
  wake(): boolean;
  stop(reason?: string): Promise<void>;
  inbox(): readonly BarAggregate[];
}

interface CycleOutcome {
  steps: number;
  evaluated: number;
  fired: number;
  error: boolean;
  denied: boolean;
  pending: boolean;
}

interface PreparedTick {
  readonly evaluated: number;
  readonly claimable: number;
  readonly error: boolean;
}

function deniedOf(receipt: ExecutorReceipt): boolean {
  return receipt.status === 'rejected' && typeof receipt.data === 'object' && receipt.data !== null
    && (receipt.data as { code?: unknown }).code === 'authorize-denied';
}

/** v1 clock 的 tick/coalesced cause → v2 scheduler 的四种 cause。 */
function schedulerCauseOf(cause: ExecutorClockTick['cause']): SchedulerCauseLog {
  switch (cause) {
    case 'bar': return 'push';
    case 'restart': return 'restore';
    default: return cause;
  }
}

/**
 * v2 只有 policy/human/timeout 三种裁决者；agent 与 policy 都按策略裁决记，
 * 超时事件本身由 outcome 决定（`outcome:'timeout'` 一定记 timeout）。
 */
function decidedByOf(stamp: ApprovalStamp): 'human' | 'policy' | 'timeout' {
  if (stamp.outcome === 'timeout' || stamp.decisionSource === 'timeout') return 'timeout';
  return stamp.decisionSource === 'policy' ? 'policy' : 'human';
}

class ExecutorLoopLogImpl implements ExecutorLoopLog {
  private statusValue: LoopStatusLog = 'idle';
  private started: Promise<void> | undefined;
  private tickSeq = 0;
  private lastTickAt = 0;
  private writeChain: Promise<void> = Promise.resolve();
  private cycleChain: Promise<void> = Promise.resolve();
  private stopping = false;
  private stopPromise: Promise<void> | undefined;
  private readonly handlers: ClockHandlers;
  private readonly bars: BarInbox = createBarInbox();
  private ownNextTurn: readonly InboxItem[] = [];
  private abort: AbortController | undefined;
  private cycleId: string | undefined;
  private readonly authorize: PumpAuthorize;

  constructor(private readonly deps: LoopDepsLog) {
    this.authorize = deps.authorize ?? ((item) => this.riskAuthorize(item));
    this.handlers = {
      onTick: (tick) => this.runTick(tick),
      onCoalesced: (event) => this.onCoalesced(event),
    };
  }

  get status(): LoopStatusLog {
    return this.statusValue;
  }

  start(schedule: ClockSchedule, options: LoopStartOptionsLog = {}): void {
    if (this.statusValue === 'stopped') throw new LoopErrorLog('stopped', 'loop is stopped');
    if (this.statusValue === 'running') return;
    this.tickSeq = options.tickSeq ?? 0;
    this.lastTickAt = options.lastTickAt ?? 0;
    this.statusValue = 'running';
    try {
      this.deps.clock.start(schedule, this.handlers, { catchUp: options.catchUp, lastTickAt: options.lastTickAt });
    } catch (error) {
      this.statusValue = 'idle';
      throw error;
    }
    const nextAt = this.deps.clock.nextAt;
    if (nextAt === undefined) {
      this.statusValue = 'idle';
      throw new LoopErrorLog('stopped', 'clock has no next occurrence');
    }
    this.started = this.write({
      v: 2,
      type: 'scheduler/armed',
      data: { schedule: this.deps.clock.schedule ?? schedule, committedAt: this.now(), nextAt },
    });
  }

  onBar(bar: InboundBar): boolean {
    if (this.statusValue !== 'running' || this.stopping) return false;
    if (!this.bars.add(bar)) return false;
    try {
      this.deps.clock.requestTick('bar');
      return true;
    } catch {
      return false;
    }
  }

  inbox(): readonly BarAggregate[] {
    return this.bars.peek();
  }

  wake(): boolean {
    if (this.statusValue !== 'running' || this.stopping) return false;
    try {
      this.deps.clock.requestTick('manual');
      return true;
    } catch {
      return false;
    }
  }

  stop(reason = 'stopped'): Promise<void> {
    if (this.stopPromise !== undefined) return this.stopPromise;
    this.stopping = true;
    this.abort?.abort();
    this.stopPromise = (async () => {
      await this.deps.clock.stop();
      if (this.started !== undefined) {
        await this.started;
        await this.write({
          v: 2,
          type: 'scheduler/stopped',
          data: { reason: eventText(reason, 'stopped'), lastTickAt: this.lastTickAt },
        });
      }
      this.statusValue = 'stopped';
    })();
    return this.stopPromise;
  }

  private now(): number {
    return this.deps.now?.() ?? Date.now();
  }

  private write(event: PendingExecutorEventLog): Promise<void> {
    const next = this.writeChain.then(() => this.deps.compose.append(event));
    this.writeChain = next.catch(() => undefined);
    return next;
  }

  private raise(code: string, scope: string, retryable: boolean, message: string): Promise<void> {
    return this.write({
      v: 2,
      type: 'error/raised',
      data: {
        code: eventText(code, 'executor-error'),
        scope: eventText(scope, 'executor'),
        retryable,
        message: eventText(message, 'executor-error'),
      },
    });
  }

  /** 把当前 cycle/action 挂到信封 refs 上，便于投影按因果链归组。 */
  private refsOf(actionId?: string): Record<string, string> | undefined {
    const refs: Record<string, string> = {};
    if (this.cycleId !== undefined) refs['cycle'] = this.cycleId;
    if (actionId !== undefined) refs['action'] = actionId;
    return Object.keys(refs).length === 0 ? undefined : refs;
  }

  private onCoalesced(event: ExecutorClockCoalesced): Promise<void> {
    return this.write({
      v: 2,
      type: 'scheduler/coalesced',
      data: { pendingCount: event.pendingCount, causes: [schedulerCauseOf(event.cause)], at: event.at },
    });
  }

  private runTick(tick: ExecutorClockTick): Promise<void> {
    if (this.statusValue === 'stopped') return Promise.resolve();
    const run = this.cycleChain.then(() => this.openTick(tick));
    this.cycleChain = run.catch(() => undefined);
    return run;
  }

  /**
   * 一次 tick：先求值、先生成 tick 行，再决定要不要开 cycle。
   * 求值失败也只会落一行 error/raised；没有 bar/快照且没有可 claim 的 item 时到此为止。
   */
  private async openTick(tick: ExecutorClockTick): Promise<void> {
    if (this.started !== undefined) await this.started;
    this.lastTickAt = tick.at;
    // tickSeq 是 tick 的序号（空 tick 也消耗一个），cycleId 沿用同一个数，restore 时才不会重号。
    const tickSeq = ++this.tickSeq;
    const prepared = await this.evaluate();
    await this.write({
      v: 2,
      type: 'scheduler/tick',
      data: {
        at: tick.at, scheduledAt: tick.scheduledAt, cause: schedulerCauseOf(tick.cause),
        evaluated: prepared.evaluated, fired: prepared.claimable,
      },
    });
    if (prepared.evaluated === 0 && prepared.claimable === 0) return;
    await this.openCycle(tick, tickSeq, prepared);
  }

  private async evaluate(): Promise<PreparedTick> {
    const aggregates = this.bars.drain();
    const series = this.deps.series?.() ?? [];
    const requested = new Set(series.map((one) => observationKey(one)));
    let quotes = 0;
    let error = false;
    if (this.deps.observation !== undefined) {
      try {
        for (const quote of await this.deps.observation.observe(series)) {
          if (!requested.has(observationKey(quote)) || !Number.isFinite(quote.last)) continue;
          quotes += 1;
        }
      } catch (cause) {
        error = true;
        await this.raise('market-observe-error', 'market', true, messageOf(cause));
      }
    }
    return {
      evaluated: aggregates.length + quotes,
      claimable: this.deps.compose.inbox().length,
      error,
    };
  }

  private async openCycle(tick: ExecutorClockTick, tickSeq: number, prepared: PreparedTick): Promise<void> {
    const cycleId = `cy_${tickSeq}`;
    const abort = new AbortController();
    this.abort = abort;
    this.cycleId = cycleId;
    // stop 可能落在开 cycle 之前（求值窗口）：新 controller 要立刻作废，
    // 否则 approve 的 signal 检查看不到这次 stop。
    if (this.stopping) abort.abort();
    // 求值（bar 聚合 + 行情快照）在开 cycle 前已经做过，这里只是 cycle 的第 1 个 step。
    const outcome: CycleOutcome = {
      steps: 1, evaluated: prepared.evaluated, fired: 0,
      error: prepared.error, denied: false, pending: false,
    };
    try {
      await this.write({
        v: 2,
        type: 'cycle/start',
        refs: { cycle: cycleId },
        data: {
          cycleId,
          stimulus: {
            kind: 'clock', cause: schedulerCauseOf(tick.cause),
            at: tick.at, scheduledAt: tick.scheduledAt, tickSeq,
          },
        },
      });
      try {
        await this.claimNextTurn();
        await this.runOwnSteps(outcome);
        await this.pumpExecutors(outcome);
      } finally {
        await this.write({
          v: 2,
          type: 'cycle/end',
          refs: { cycle: cycleId },
          data: {
            cycleId,
            reason: this.reasonOf(outcome),
            counts: { steps: outcome.steps, evaluated: outcome.evaluated, fired: outcome.fired },
          },
        });
      }
    } finally {
      if (this.abort === abort) this.abort = undefined;
      this.cycleId = undefined;
    }
  }

  private reasonOf(outcome: CycleOutcome): CycleReason {
    // stop 的优先级最高：被 stop 打断的 cycle 记 interrupted，即使中途有 deny/error。
    if (this.stopping) return 'interrupted';
    if (outcome.error) return 'error';
    if (outcome.denied) return 'denied';
    if (outcome.pending) return 'blocked';
    if (outcome.fired === 0) return 'heartbeat';
    return 'completed';
  }

  private async riskAuthorize(item: InboxItem): Promise<AuthorizeDecision> {
    if (this.deps.risk === undefined) return { outcome: 'allow' };
    const decision = await this.deps.risk(item);
    const refs = this.refsOf(item.actionId);
    if (decision.verdict === 'allow') {
      await this.write({
        v: 2,
        type: 'risk/assess',
        ...(refs === undefined ? {} : { refs }),
        data: { verdict: 'allow', scope: 'action', policyVersion: POLICY_VERSION, actionId: item.actionId },
      });
      return { outcome: 'allow' };
    }
    if (decision.verdict === 'deny') {
      const reason = eventText(decision.reason, 'risk-denied');
      await this.write({
        v: 2,
        type: 'risk/assess',
        ...(refs === undefined ? {} : { refs }),
        data: {
          verdict: 'deny', scope: 'action', policyVersion: POLICY_VERSION,
          actionId: item.actionId, reason,
        },
      });
      return { outcome: 'deny', reason };
    }
    await this.write({
      v: 2,
      type: 'risk/assess',
      ...(refs === undefined ? {} : { refs }),
      data: { verdict: 'ask', scope: 'action', policyVersion: POLICY_VERSION, actionId: item.actionId },
    });
    const approval = await this.approve(decision.request, item);
    if (approval.stamp.outcome === 'approved') return { outcome: 'allow', approval: approval.stamp };
    return {
      outcome: 'deny',
      reason: approval.withdrawn ? 'approval-withdrawn' : `approval-${approval.stamp.outcome}`,
      approval: approval.stamp,
    };
  }

  private async approve(
    request: ApprovalRequest,
    item: InboxItem,
  ): Promise<{ stamp: ApprovalStamp; withdrawn: boolean }> {
    const refs = this.refsOf(item.actionId);
    const approvalId = item.actionId;
    await this.write({
      v: 2,
      type: 'approval/request',
      ...(refs === undefined ? {} : { refs }),
      data: {
        approvalId,
        actionId: item.actionId,
        policyId: eventText(request.policy, 'policy'),
        dueAt: timeOf(request.deadline, this.now()),
      },
    });
    const signal = this.abort?.signal;
    let stamp: ApprovalStamp;
    // stop 可能落在求值窗口里：那时本 cycle 的 abort 是新建的、还没被 abort 过。
    // 先看 stopping，别再调人类审批（那会把 stop 一直挂住）。
    if (this.stopping || this.deps.approval === undefined || signal === undefined || signal.aborted) {
      stamp = this.timeoutStamp(request);
    } else {
      try {
        stamp = await this.deps.approval(request, item, signal);
      } catch {
        stamp = this.timeoutStamp(request);
      }
    }
    // stop 撤回未决审批：没拿到批准的请求不落 decided，也不派单（v1 在这里会按 timeout 拒绝）。
    if (this.stopping && stamp.outcome !== 'approved') {
      await this.write({
        v: 2,
        type: 'approval/withdrawn',
        ...(refs === undefined ? {} : { refs }),
        data: { approvalId, by: 'policy', reason: 'stopped' },
      });
      return { stamp, withdrawn: true };
    }
    await this.write({
      v: 2,
      type: 'approval/decided',
      ...(refs === undefined ? {} : { refs }),
      data: {
        approvalId,
        outcome: stamp.outcome === 'approved' ? 'approved' : 'rejected',
        by: decidedByOf(stamp),
        policyVersion: POLICY_VERSION,
      },
    });
    return { stamp, withdrawn: false };
  }

  private timeoutStamp(request: ApprovalRequest): ApprovalStamp {
    return {
      outcome: 'timeout', decidedBy: 'policy', decidedAt: this.now(),
      decisionSource: 'timeout', policy: request.policy, deadline: request.deadline,
    };
  }

  private async claimNextTurn(): Promise<void> {
    this.ownNextTurn = this.deps.compose.claim('next-turn');
    for (const summary of this.deps.compose.executors()) {
      const executor = this.deps.compose.executorOf({
        kind: 'executor', executorId: summary.executorId, accountId: summary.accountId,
      });
      executor?.claim('next-turn');
    }
  }

  private async runOwnSteps(outcome: CycleOutcome): Promise<void> {
    const items = [
      ...this.ownNextTurn,
      ...this.deps.compose.claim('immediate'),
      ...this.deps.compose.claim('next-step'),
    ];
    this.ownNextTurn = [];
    for (const item of items) {
      outcome.steps += 1;
      outcome.fired += 1;
      try {
        await this.deps.compose.runOwn(actionCallOfLog(item));
      } catch (error) {
        outcome.error = true;
        await this.raise('own-action-error', 'action', false, messageOf(error));
      }
    }
  }

  private async pumpExecutors(outcome: CycleOutcome): Promise<void> {
    for (const summary of this.deps.compose.executors()) {
      const executor = this.deps.compose.executorOf({
        kind: 'executor', executorId: summary.executorId, accountId: summary.accountId,
      });
      if (executor === undefined) continue;
      for (;;) {
        const item = nextInboxItemLog(executor.inbox());
        if (item === undefined) break;
        outcome.steps += 1;
        outcome.fired += 1;
        let receipt: ExecutorReceipt | undefined;
        try {
          receipt = await executor.pumpOne(this.authorize);
        } catch (error) {
          outcome.error = true;
          await this.raise('executor-pump-error', 'executor', true, messageOf(error));
          break;
        }
        if (receipt === undefined) break;
        const status = await this.handleReceipt(item, receipt, outcome);
        if (status === 'pending') break;
      }
    }
  }

  private async handleReceipt(
    item: InboxItem,
    receipt: ExecutorReceipt,
    outcome: CycleOutcome,
  ): Promise<CycleStepStatus> {
    if (receipt.status === 'queued') {
      outcome.error = true;
      await this.raise('executor-not-pumped', 'executor', false, 'executor returned a queued receipt');
      return 'error';
    }
    if (receipt.status === 'pending') {
      outcome.pending = true;
      return 'pending';
    }
    if (receipt.status === 'unknown') {
      try { await this.deps.onUnknown?.(); } catch { /* 对账失败只留事件，不打断 cycle */ }
    }
    if (receipt.failure !== undefined) {
      outcome.error = true;
      await this.raise(
        receipt.failure.code, 'executor', receipt.failure.retryable,
        receipt.failure.message,
      );
      await this.recordResult(item.actionId, receipt);
      return 'error';
    }
    const denied = deniedOf(receipt);
    if (denied) outcome.denied = true;
    await this.recordResult(item.actionId, receipt);
    return denied ? 'denied' : 'ok';
  }

  private recordResult(actionId: string, receipt: ExecutorReceipt): Promise<void> {
    const next = this.writeChain.then(() => this.deps.compose.recordResult(actionId, receipt));
    this.writeChain = next.then(() => undefined, () => undefined);
    return next;
  }
}

export function createExecutorLoopLog(deps: LoopDepsLog): ExecutorLoopLog {
  return new ExecutorLoopLogImpl(deps);
}
