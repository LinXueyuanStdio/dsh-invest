import {
  actionCallOfV2, nextInboxItemV2,
  type ApprovalRequest, type ApprovalStamp, type AuthorizeDecision,
  type ComposeExecutorV2, type ExecutorReceipt, type InboxItem, type PendingExecutorEventV2, type PumpAuthorize,
} from 'dsh-invest-executor';
import type { Clock, ClockHandlers, ClockSchedule, ExecutorClockCoalesced, ExecutorClockTick } from 'dsh-invest-executor-clock';
import { createBarInbox, type BarAggregate, type BarInbox, type InboundBar } from '../bars.ts';
import { observationKey, type MarketObservationPort, type MarketSeries } from '../market.ts';

/**
 * v2 循环：scheduler/* 记调度，cycle/start..end 是一次 tick 的括号，step/* 不再落日志。
 *
 * 与 v1 相同的部分：clock 驱动、BarInbox、MarketObservationPort、claim/pump 顺序、
 * stop 的三步顺序。两处形状差异必须记住：
 *
 * 1. v2 的 `scheduler/tick` 带的是本次 tick 的结果计数（evaluated/fired），只有跑完
 *    observe 与 claim 才知道，所以它在 `cycle/end` 之后落盘，而不是 v1 那样先写 tick。
 * 2. v2 的 `market/observation` 是 watch 作用域的 `{watchId, at}`；逐 tick 的行情序列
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

export type LoopStatusV2 = 'idle' | 'running' | 'stopped';
export type CycleReason = 'completed' | 'heartbeat' | 'denied' | 'error' | 'pending' | 'interrupted';
type CycleStepStatus = 'ok' | 'denied' | 'error' | 'pending';
type SchedulerCauseV2 = 'schedule' | 'push' | 'manual' | 'restore';

export class LoopErrorV2 extends Error {
  readonly code: 'stopped';

  constructor(code: 'stopped', detail: string) {
    super(`${code}: ${detail}`);
    this.name = 'LoopErrorV2';
    this.code = code;
  }
}

export interface LoopStartOptionsV2 {
  readonly catchUp?: boolean;
  readonly lastTickAt?: number;
  readonly tickSeq?: number;
}

export type RiskDecisionV2 =
  | { readonly verdict: 'allow' }
  | { readonly verdict: 'deny'; readonly reason: string }
  | { readonly verdict: 'ask'; readonly request: ApprovalRequest };
export type RiskGateV2 = (item: InboxItem) => Promise<RiskDecisionV2> | RiskDecisionV2;
export type ApprovalGateV2 = (request: ApprovalRequest, item: InboxItem, signal: AbortSignal) => Promise<ApprovalStamp>;

export interface LoopDepsV2 {
  readonly compose: ComposeExecutorV2;
  readonly clock: Clock;
  readonly now?: () => number;
  /** 只用于 evaluated 计数；v2 不再逐 tick 写行情序列。 */
  readonly observation?: MarketObservationPort;
  readonly series?: () => readonly MarketSeries[];
  readonly authorize?: PumpAuthorize;
  readonly risk?: RiskGateV2;
  readonly approval?: ApprovalGateV2;
  /** order 状态未知时触发一次对账；失败不影响 cycle。 */
  readonly onUnknown?: () => Promise<void> | void;
}

export interface ExecutorLoopV2 {
  readonly status: LoopStatusV2;
  start(schedule: ClockSchedule, options?: LoopStartOptionsV2): void;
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

function deniedOf(receipt: ExecutorReceipt): boolean {
  return receipt.status === 'rejected' && typeof receipt.data === 'object' && receipt.data !== null
    && (receipt.data as { code?: unknown }).code === 'authorize-denied';
}

/** v1 clock 的 tick/coalesced cause → v2 scheduler 的四种 cause。 */
function schedulerCauseOf(cause: ExecutorClockTick['cause']): SchedulerCauseV2 {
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

class ExecutorLoopV2Impl implements ExecutorLoopV2 {
  private statusValue: LoopStatusV2 = 'idle';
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

  constructor(private readonly deps: LoopDepsV2) {
    this.authorize = deps.authorize ?? ((item) => this.riskAuthorize(item));
    this.handlers = {
      onTick: (tick) => this.runTick(tick),
      onCoalesced: (event) => this.onCoalesced(event),
    };
  }

  get status(): LoopStatusV2 {
    return this.statusValue;
  }

  start(schedule: ClockSchedule, options: LoopStartOptionsV2 = {}): void {
    if (this.statusValue === 'stopped') throw new LoopErrorV2('stopped', 'loop is stopped');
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
      throw new LoopErrorV2('stopped', 'clock has no next occurrence');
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

  private write(event: PendingExecutorEventV2): Promise<void> {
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
    const run = this.cycleChain.then(() => this.openCycle(tick));
    this.cycleChain = run.catch(() => undefined);
    return run;
  }

  private async openCycle(tick: ExecutorClockTick): Promise<void> {
    const tickSeq = ++this.tickSeq;
    const cycleId = `cy_${tickSeq}`;
    const abort = new AbortController();
    this.abort = abort;
    this.cycleId = cycleId;
    this.lastTickAt = tick.at;
    const outcome: CycleOutcome = { steps: 0, evaluated: 0, fired: 0, error: false, denied: false, pending: false };
    try {
      if (this.started !== undefined) await this.started;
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
        await this.observeStep(outcome);
        await this.claimNextTurn();
        await this.runOwnSteps(outcome);
        await this.pumpExecutors(outcome);
      } finally {
        if (this.abort === abort) this.abort = undefined;
        this.cycleId = undefined;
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
      await this.write({
        v: 2,
        type: 'scheduler/tick',
        data: {
          at: tick.at, scheduledAt: tick.scheduledAt, cause: schedulerCauseOf(tick.cause),
          evaluated: outcome.evaluated, fired: outcome.fired,
        },
      });
    }
  }

  private reasonOf(outcome: CycleOutcome): CycleReason {
    if (outcome.error) return 'error';
    if (outcome.denied) return 'denied';
    if (outcome.pending) return 'pending';
    if (this.stopping) return 'interrupted';
    if (outcome.fired === 0) return 'heartbeat';
    return 'completed';
  }

  private async observeStep(outcome: CycleOutcome): Promise<void> {
    outcome.steps += 1;
    const aggregates = this.bars.drain();
    const series = this.deps.series?.() ?? [];
    const requested = new Set(series.map((one) => observationKey(one)));
    let quotes = 0;
    if (this.deps.observation !== undefined) {
      try {
        for (const quote of await this.deps.observation.observe(series)) {
          if (!requested.has(observationKey(quote)) || !Number.isFinite(quote.last)) continue;
          quotes += 1;
        }
      } catch (error) {
        outcome.error = true;
        await this.raise('market-observe-error', 'market', true, messageOf(error));
      }
    }
    outcome.evaluated += aggregates.length + quotes;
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
    if (this.deps.approval === undefined || signal === undefined || signal.aborted) {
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
        await this.deps.compose.runOwn(actionCallOfV2(item));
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
        const item = nextInboxItemV2(executor.inbox());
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

export function createExecutorLoopV2(deps: LoopDepsV2): ExecutorLoopV2 {
  return new ExecutorLoopV2Impl(deps);
}
