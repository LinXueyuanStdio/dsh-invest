import { actionCallOf, nextInboxItem, type ApprovalRequest, type ApprovalStamp, type AuthorizeDecision, type ComposeExecutor, type ExecutorReceipt, type InboxItem, type PendingExecutorEvent, type PumpAuthorize } from 'dsh-invest-executor';
import type { Clock, ClockHandlers, ClockSchedule, ExecutorClockCoalesced, ExecutorClockTick } from 'dsh-invest-executor-clock';
import { createBarInbox, type BarAggregate, type BarInbox, type InboundBar } from './bars.ts';
import { mergeObservation, observationKey, type MarketObservationPort, type MarketQuote, type MarketSeries } from './market.ts';

export type LoopStatus = 'idle' | 'running' | 'stopped';
export type TurnReason = 'completed' | 'heartbeat' | 'denied' | 'error' | 'pending' | 'interrupted';
export type StepStatus = 'ok' | 'denied' | 'error' | 'pending';

export class LoopError extends Error {
  readonly code: 'stopped';

  constructor(code: 'stopped', detail: string) {
    super(`${code}: ${detail}`);
    this.name = 'LoopError';
    this.code = code;
  }
}

export interface LoopStartOptions {
  readonly catchUp?: boolean;
  readonly lastTickAt?: number;
  readonly tickSeq?: number;
}

export type RiskDecision = { readonly verdict: 'allow' } | { readonly verdict: 'deny'; readonly reason: string } | { readonly verdict: 'ask'; readonly request: ApprovalRequest };
export type RiskGate = (item: InboxItem) => Promise<RiskDecision> | RiskDecision;
export type ApprovalGate = (request: ApprovalRequest, item: InboxItem, signal: AbortSignal) => Promise<ApprovalStamp>;

export interface LoopDeps {
  readonly compose: ComposeExecutor;
  readonly clock: Clock;
  readonly now?: () => number;
  readonly observation?: MarketObservationPort;
  readonly series?: () => readonly MarketSeries[];
  readonly authorize?: PumpAuthorize;
  readonly risk?: RiskGate;
  readonly approval?: ApprovalGate;
  /** order 状态未知时触发一次对账；失败不影响 turn。 */
  readonly onUnknown?: () => Promise<void> | void;
}

export interface ExecutorLoop {
  readonly status: LoopStatus;
  start(schedule: ClockSchedule, options?: LoopStartOptions): void;
  onBar(bar: InboundBar): boolean;
  /**
   * 请求一次 `manual` tick。人在等结果时不该等下一次定时 tick；turn 仍只由
   * clock 的 onTick 开，日志括号与回放语义不变。未运行/已停时返回 false。
   */
  wake(): boolean;
  stop(reason?: string): Promise<void>;
  inbox(): readonly BarAggregate[];
}

function deniedOf(receipt: ExecutorReceipt): boolean {
  return receipt.status === 'rejected' && typeof receipt.data === 'object' && receipt.data !== null
    && (receipt.data as { code?: unknown }).code === 'authorize-denied';
}

interface TurnOutcome {
  error: boolean;
  denied: boolean;
  pending: boolean;
  claimed: number;
}

class ExecutorLoopImpl implements ExecutorLoop {
  private statusValue: LoopStatus = 'idle';
  private started: Promise<void> | undefined;
  private tickSeq = 0;
  private turn = 0;
  private writeChain: Promise<void> = Promise.resolve();
  private turnChain: Promise<void> = Promise.resolve();
  private stopping = false;
  private stopPromise: Promise<void> | undefined;
  private readonly handlers: ClockHandlers;
  private readonly bars: BarInbox = createBarInbox();
  private ownNextTurn: readonly InboxItem[] = [];
  private abort: AbortController | undefined;
  private readonly authorize: PumpAuthorize;

  constructor(private readonly deps: LoopDeps) {
    this.authorize = deps.authorize ?? ((item) => this.riskAuthorize(item));
    this.handlers = {
      onTick: (tick) => this.runTick(tick),
      onCoalesced: (event) => this.onCoalesced(event),
    };
  }

  get status(): LoopStatus {
    return this.statusValue;
  }

  start(schedule: ClockSchedule, options: LoopStartOptions = {}): void {
    if (this.statusValue === 'stopped') throw new LoopError('stopped', 'loop is stopped');
    if (this.statusValue === 'running') return;
    this.tickSeq = options.tickSeq ?? 0;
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
      throw new LoopError('stopped', 'clock has no next occurrence');
    }
    this.started = this.write({
      type: 'clock/started',
      data: { schedule: this.deps.clock.schedule ?? schedule, nextAt },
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
        await this.write({ type: 'clock/stopped', data: { reason } });
      }
      this.statusValue = 'stopped';
    })();
    return this.stopPromise;
  }

  private write(event: PendingExecutorEvent): Promise<void> {
    const next = this.writeChain.then(() => this.deps.compose.append(event));
    this.writeChain = next.catch(() => undefined);
    return next;
  }

  private onCoalesced(event: ExecutorClockCoalesced): Promise<void> {
    return this.write({
      type: 'clock/coalesced',
      data: { at: event.at, scheduledAt: event.scheduledAt, cause: event.cause, pendingCount: event.pendingCount },
    });
  }

  private runTick(tick: ExecutorClockTick): Promise<void> {
    if (this.statusValue === 'stopped') return Promise.resolve();
    const run = this.turnChain.then(() => this.openTurn(tick));
    this.turnChain = run.catch(() => undefined);
    return run;
  }

  private async openTurn(tick: ExecutorClockTick): Promise<void> {
    const turn = ++this.turn;
    const tickSeq = ++this.tickSeq;
    const abort = new AbortController();
    this.abort = abort;
    const outcome: TurnOutcome = { error: false, denied: false, pending: false, claimed: 0 };
    const steps = { next: 1 };
    if (this.started !== undefined) await this.started;
    await this.write({
      type: 'clock/tick',
      data: {
        at: tick.at, scheduledAt: tick.scheduledAt, cause: tick.cause,
        coalescedCount: tick.coalescedCount, barCount: tick.barCount,
      },
    });
    await this.write({ type: 'turn/start', data: { turn, trigger: { kind: 'clock', tickSeq } } });
    try {
      await this.observeStep(turn, steps.next++, tick, outcome);
      await this.claimNextTurn();
      await this.runOwnSteps(turn, steps, outcome);
      await this.pumpExecutors(turn, steps, outcome);
    } finally {
      if (this.abort === abort) this.abort = undefined;
      await this.write({ type: 'turn/end', data: { turn, reason: this.reasonOf(outcome) } });
    }
  }

  private async observeStep(
    turn: number,
    step: number,
    tick: ExecutorClockTick,
    outcome: TurnOutcome,
  ): Promise<void> {
    await this.write({ type: 'step/start', data: { turn, step } });
    const aggregates = this.bars.drain();
    const series = this.deps.series?.() ?? [];
    const requested = new Map(series.map((one) => [observationKey(one), one]));
    const quotes = new Map<string, MarketQuote>();
    let status: StepStatus = 'ok';
    if (this.deps.observation !== undefined) {
      try {
        for (const quote of await this.deps.observation.observe(series)) {
          if (!requested.has(observationKey(quote)) || !Number.isFinite(quote.last)) continue;
          quotes.set(observationKey(quote), quote);
        }
      } catch {
        outcome.error = true;
        status = 'error';
        await this.write({ type: 'error/error', data: { code: 'market-observe-error', retryable: true } });
      }
    }
    const aggregatesByKey = new Map(aggregates.map((one) => [one.key, one]));
    for (const key of new Set([...aggregatesByKey.keys(), ...requested.keys()])) {
      const observation = mergeObservation(tick.at, aggregatesByKey.get(key), quotes.get(key));
      if (observation !== undefined) await this.write({ type: 'market/observation', data: observation });
    }
    await this.write({ type: 'step/end', data: { turn, step, status } });
  }

  private async riskAuthorize(item: InboxItem): Promise<AuthorizeDecision> {
    if (this.deps.risk === undefined) return { outcome: 'allow' };
    const decision = await this.deps.risk(item);
    if (decision.verdict === 'allow') {
      await this.write({ type: 'risk/assess', data: { actionId: item.actionId, verdict: 'allow' } });
      return { outcome: 'allow' };
    }
    if (decision.verdict === 'deny') {
      await this.write({ type: 'risk/assess', data: { actionId: item.actionId, verdict: 'deny', reason: decision.reason } });
      return { outcome: 'deny', reason: decision.reason };
    }
    await this.write({ type: 'risk/assess', data: {
      actionId: item.actionId, verdict: 'ask', policy: decision.request.policy, deadline: decision.request.deadline,
    } });
    const approval = await this.approve(decision.request, item);
    return approval.outcome === 'approved'
      ? { outcome: 'allow', approval }
      : { outcome: 'deny', reason: `approval-${approval.outcome}`, approval };
  }

  private async approve(request: ApprovalRequest, item: InboxItem): Promise<ApprovalStamp> {
    const signal = this.abort?.signal;
    if (this.deps.approval === undefined || signal === undefined || signal.aborted) return this.timeoutStamp(request);
    try {
      return await this.deps.approval(request, item, signal);
    } catch {
      return this.timeoutStamp(request);
    }
  }

  private timeoutStamp(request: ApprovalRequest): ApprovalStamp {
    return {
      outcome: 'timeout', decidedBy: 'policy', decidedAt: (this.deps.now ?? Date.now)(),
      decisionSource: 'timeout', policy: request.policy, deadline: request.deadline,
    };
  }

  private reasonOf(outcome: TurnOutcome): TurnReason {
    if (outcome.error) return 'error';
    if (outcome.denied) return 'denied';
    if (outcome.pending) return 'pending';
    if (this.stopping) return 'interrupted';
    if (outcome.claimed === 0) return 'heartbeat';
    return 'completed';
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

  private async runOwnSteps(turn: number, steps: { next: number }, outcome: TurnOutcome): Promise<void> {
    const items = [
      ...this.ownNextTurn,
      ...this.deps.compose.claim('immediate'),
      ...this.deps.compose.claim('next-step'),
    ];
    this.ownNextTurn = [];
    for (const item of items) {
      const step = steps.next++;
      outcome.claimed += 1;
      await this.write({ type: 'step/start', data: { turn, step } });
      let status: StepStatus = 'ok';
      try {
        await this.deps.compose.runOwn(actionCallOf(item));
      } catch {
        status = 'error';
        outcome.error = true;
        await this.write({ type: 'error/error', data: { code: 'own-action-error', retryable: false } });
      }
      await this.write({ type: 'step/end', data: { turn, step, status } });
    }
  }

  private async pumpExecutors(turn: number, steps: { next: number }, outcome: TurnOutcome): Promise<void> {
    for (const summary of this.deps.compose.executors()) {
      const executor = this.deps.compose.executorOf({
        kind: 'executor', executorId: summary.executorId, accountId: summary.accountId,
      });
      if (executor === undefined) continue;
      for (;;) {
        const item = nextInboxItem(executor.inbox());
        if (item === undefined) break;
        const step = steps.next++;
        outcome.claimed += 1;
        await this.write({ type: 'step/start', data: { turn, step } });
        let receipt: ExecutorReceipt | undefined;
        try {
          receipt = await executor.pumpOne(this.authorize);
        } catch {
          outcome.error = true;
          await this.write({ type: 'error/error', data: { code: 'executor-pump-error', retryable: true } });
          await this.write({ type: 'step/end', data: { turn, step, status: 'error' } });
          break;
        }
        if (receipt === undefined) {
          await this.write({ type: 'step/end', data: { turn, step, status: 'ok' } });
          break;
        }
        const status = await this.handleReceipt(item, receipt, outcome);
        await this.write({ type: 'step/end', data: { turn, step, status } });
        if (status === 'pending') break;
      }
    }
  }

  private async handleReceipt(item: InboxItem, receipt: ExecutorReceipt, outcome: TurnOutcome): Promise<StepStatus> {
    if (receipt.status === 'queued') {
      outcome.error = true;
      await this.write({ type: 'error/error', data: { code: 'executor-not-pumped', retryable: false } });
      return 'error';
    }
    if (receipt.status === 'pending') {
      outcome.pending = true;
      return 'pending';
    }
    if (receipt.status === 'unknown') {
      try { await this.deps.onUnknown?.(); } catch { /* 对账失败只留事件，不打断 turn */ }
    }
    if (receipt.failure !== undefined) {
      outcome.error = true;
      await this.write({ type: 'error/error', data: { code: receipt.failure.code, retryable: receipt.failure.retryable } });
      await this.recordResult(item.actionId, receipt, receipt.approval);
      return 'error';
    }
    const denied = deniedOf(receipt);
    if (denied) outcome.denied = true;
    await this.recordResult(item.actionId, receipt, receipt.approval);
    return denied ? 'denied' : 'ok';
  }

  private recordResult(actionId: string, receipt: ExecutorReceipt, approval?: ApprovalStamp): Promise<void> {
    const next = this.writeChain.then(() => this.deps.compose.recordResult(actionId, receipt, approval));
    this.writeChain = next.then(() => undefined, () => undefined);
    return next;
  }
}

export function createExecutorLoop(deps: LoopDeps): ExecutorLoop {
  return new ExecutorLoopImpl(deps);
}
