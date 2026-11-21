import { actionCallOf, nextInboxItem, type ApprovalStamp, type ComposeExecutor, type ExecutorReceipt, type InboxItem, type PendingExecutorEvent } from 'dsh-invest-executor';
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

export interface LoopDeps {
  readonly compose: ComposeExecutor;
  readonly clock: Clock;
  readonly now?: () => number;
  readonly observation?: MarketObservationPort;
  readonly series?: () => readonly MarketSeries[];
}

export interface ExecutorLoop {
  readonly status: LoopStatus;
  start(schedule: ClockSchedule, options?: LoopStartOptions): void;
  onBar(bar: InboundBar): boolean;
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

  constructor(private readonly deps: LoopDeps) {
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

  stop(reason = 'stopped'): Promise<void> {
    if (this.stopPromise !== undefined) return this.stopPromise;
    this.stopping = true;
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
          receipt = await executor.pumpOne();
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
