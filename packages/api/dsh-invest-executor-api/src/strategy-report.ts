import type { ExecutorEvent } from 'dsh-invest-executor-session-format';
import { ExecutorApiError } from './view.ts';
import type { StrategyLink } from './account-reads.ts';

/** Strategy observations are display data, never order state or proof of connectivity. */
export interface StrategyReport {
  readonly kind: 'status' | 'decision' | 'signal' | 'metric' | 'log';
  readonly summary: string;
  readonly level?: 'info' | 'warning' | 'error';
  /** Strategy clock, in Unix milliseconds. The executor stamps its own receipt time. */
  readonly observedAt?: number;
  readonly cycleId?: string;
  readonly metrics?: readonly { readonly name: string; readonly value: number; readonly unit?: string }[];
}

export interface StrategyReportView extends StrategyReport {
  readonly strategySessionId: string;
  readonly seq: number;
  readonly receivedAt: number;
}

function invalid(): never {
  throw new ExecutorApiError('bad-body', 'invalid strategy report');
}

function fields(value: unknown, allowed: string[]) {
  if (!value || typeof value !== 'object' || Array.isArray(value)
    || Object.keys(value).some(key => !allowed.includes(key))) invalid();
  return value as Record<string, unknown>;
}

function text(value: unknown, limit: number) {
  if (typeof value !== 'string' || !value.trim() || value.length > limit || /[\u0000-\u001f\u007f]/.test(value)) invalid();
  return value.trim();
}

export function strategyReport(value: unknown): StrategyReport {
  const { kind, summary, level, observedAt, cycleId, metrics } =
    fields(value, ['kind', 'summary', 'level', 'observedAt', 'cycleId', 'metrics']);
  if (kind !== 'status' && kind !== 'decision' && kind !== 'signal' && kind !== 'metric' && kind !== 'log') invalid();
  if (level !== undefined && level !== 'info' && level !== 'warning' && level !== 'error') invalid();
  if (observedAt !== undefined && (typeof observedAt !== 'number' || !Number.isSafeInteger(observedAt)
    || observedAt < 0 || observedAt > 8640000000000000)) invalid();
  if (metrics !== undefined && (!Array.isArray(metrics) || !metrics.length || metrics.length > 8)) invalid();
  if (kind === 'metric' && !metrics) invalid();
  return {
    kind, summary: text(summary, 400),
    ...(level === undefined ? {} : { level }),
    ...(observedAt === undefined ? {} : { observedAt }),
    ...(cycleId === undefined ? {} : { cycleId: text(cycleId, 96) }),
    ...(metrics === undefined ? {} : { metrics: metrics.map(entry => {
      const metric = fields(entry, ['name', 'value', 'unit']);
      if (typeof metric['value'] !== 'number' || !Number.isFinite(metric['value'])) invalid();
      return { name: text(metric['name'], 48), value: metric['value'],
        ...(metric['unit'] === undefined ? {} : { unit: text(metric['unit'], 16) }) };
    }) }),
  };
}

/** The journal is authoritative. Bound the hot view per instance even when a peer is noisy. */
export function foldReports(previous: readonly StrategyReportView[], events: readonly ExecutorEvent[],
  strategies: readonly StrategyLink[]): StrategyReportView[] {
  const linked = new Set(strategies.map(strategy => strategy.strategySessionId));
  const counts = new Map<string, number>();
  const reports: StrategyReportView[] = [];
  function keep(instance: unknown): instance is string {
    if (typeof instance !== 'string' || !linked.has(instance)) return false;
    const count = counts.get(instance) ?? 0;
    if (count >= 24) return false;
    counts.set(instance, count + 1);
    return true;
  }
  for (let index = events.length - 1; index >= 0; index--) {
    const event = events[index]!;
    if (event.type !== 'plugin:strategy-report') continue;
    const data = event.data as { strategySessionId?: unknown; report?: unknown } | undefined;
    const instance = data?.strategySessionId;
    if (!keep(instance)) continue;
    try {
      reports.push({ ...strategyReport(data?.report), strategySessionId: instance, seq: event.seq, receivedAt: event.at });
    } catch {
      // Ignore malformed third-party plugin records on replay.
      counts.set(instance, counts.get(instance)! - 1);
    }
  }
  for (const row of previous) if (keep(row.strategySessionId)) reports.push(row);
  return reports;
}
