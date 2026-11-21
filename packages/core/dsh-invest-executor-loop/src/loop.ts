import type { ComposeExecutor, PendingExecutorEvent } from 'dsh-invest-executor';
import type { Clock, ClockHandlers, ClockSchedule, ExecutorClockCoalesced, ExecutorClockTick } from 'dsh-invest-executor-clock';
import { createBarInbox, type BarAggregate, type BarInbox, type InboundBar } from './bars.ts';
import { mergeObservation, observationKey, type MarketObservationPort, type MarketQuote, type MarketSeries } from './market.ts';

export type LoopStatus = 'idle' | 'running' | 'stopped';
export type TurnReason = 'completed' | 'heartbeat' | 'denied' | 'error' | 'interrupted';
export type StepStatus = 'ok' | 'denied' | 'error';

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

interface TurnOutcome {
  error: boolean;
  denied: boolean;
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
    const outcome: TurnOutcome = { error: false, denied: false, claimed: 0 };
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
      await this.observeStep(turn, 1, tick, outcome);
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
    if (this.stopping) return 'interrupted';
    if (outcome.claimed === 0) return 'heartbeat';
    return 'completed';
  }
}

export function createExecutorLoop(deps: LoopDeps): ExecutorLoop {
  return new ExecutorLoopImpl(deps);
}
