/**
 * 目录采集协调器：due 队列 + demand + 租约 + 退避。
 *
 * 没有 per-source 定时器；一个 setTimeout 指向最近的到期时刻。
 *
 * @module dsh-invest/host/catalog/coordinator
 */

import type {
  CatalogField,
  CatalogRefreshAccepted,
  CatalogSnapshot,
} from '../../shared/invest/catalog.ts';
import { CATALOG_BREAKER_BASE_MS, CATALOG_BREAKER_MAX_MS } from '../../shared/invest/catalog.ts';
import type { FetchJson } from '../feed/index.ts';
import type { CatalogArbiter } from './arbiter.ts';
import type { CatalogEventHub } from './events.ts';
import { prepareCatalog, type CatalogContribution } from './merge.ts';
import type { CatalogSourceRegistry } from './sources.ts';
import type { CatalogStore } from './store.ts';
import type { CatalogSource } from '../../shared/invest/catalog.ts';

/** 构造参数。 */
export interface CatalogCoordinatorOptions {
  readonly store: CatalogStore;
  readonly registry: CatalogSourceRegistry;
  readonly arbiter: CatalogArbiter;
  readonly events: CatalogEventHub;
  readonly fetchJsonFor: (hints: { readonly workspace?: string }) => Promise<FetchJson>;
  readonly now?: () => number;
  readonly warn?: (message: string) => void;
  readonly concurrency?: number;
  readonly budgetPerTick?: number;
  readonly sourceTimeoutMs?: number;
}

/** 协调器状态。 */
export interface CatalogCoordinatorStatus {
  readonly running: boolean;
  readonly pending: number;
  readonly active: number;
  readonly lastError?: string;
}

/** 协调器面。 */
export interface CatalogCoordinator {
  start(): void;
  stop(): Promise<void>;
  refresh(slots: readonly string[], options?: { force?: boolean; workspace?: string }): CatalogRefreshAccepted;
  ensureFresh(slot: string, options: { maxAgeMs: number; workspace?: string; signal?: AbortSignal }): Promise<CatalogSnapshot>;
  status(): CatalogCoordinatorStatus;
}

const LEASE_MS = 5 * 60_000;
const DEFAULT_TIMEOUT = 120_000;

/** 退避。 */
function backoffMs(failures: number): number {
  const base = CATALOG_BREAKER_BASE_MS * 2 ** Math.max(0, failures - 1);
  return Math.min(CATALOG_BREAKER_MAX_MS, base);
}

/**
 * 造一个协调器。
 * @param options - Store/registry/arbiter/events/出站面。
 * @returns 协调器。
 */
export function createCatalogCoordinator(options: CatalogCoordinatorOptions): CatalogCoordinator {
  const now = options.now ?? (() => Date.now());
  const warn = options.warn ?? (() => { /* 静默 */ });
  const concurrency = Math.max(1, options.concurrency ?? 4);
  const budget = Math.max(1, options.budgetPerTick ?? 8);
  const timeoutMs = Math.max(1_000, options.sourceTimeoutMs ?? DEFAULT_TIMEOUT);
  const owner = `catalog-${process.pid}-${Math.random().toString(36).slice(2)}`;
  const demand = new Map<string, { workspace?: string }>();
  const inflight = new Map<string, Promise<CatalogSnapshot>>();
  const waiters = new Map<string, Set<(snapshot: CatalogSnapshot | undefined) => void>>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let started = false;
  let stopped = false;
  let active = 0;
  let lastError: string | undefined;

  const publish = (event: Parameters<CatalogEventHub['publish']>[0]): void => options.events.publish(event);

  const waitFor = (slot: string): Promise<CatalogSnapshot | undefined> => new Promise((resolve) => {
    const set = waiters.get(slot) ?? new Set();
    set.add(resolve);
    waiters.set(slot, set);
  });

  const settle = (slot: string, snapshot: CatalogSnapshot | undefined): void => {
    const set = waiters.get(slot);
    if (set === undefined) return;
    waiters.delete(slot);
    for (const resolve of set) resolve(snapshot);
  };

  const nextAt = (slot: string, asOf: number): number | undefined => {
    const decl = options.store.slot(slot);
    if (decl === undefined) return undefined;
    const state = options.registry.slot(slot);
    if (state === undefined) return undefined;
    if (state.cadence.kind === 'static' || state.cadence.kind === 'demand') return undefined;
    const delay = state.cadence.kind === 'daily'
      ? 24 * 60 * 60_000
      : state.cadence.softTtlMs;
    const jitter = Math.round(delay * 0.1 * (Math.random() * 2 - 1));
    return asOf + delay + jitter;
  };

  const readOne = async (source: CatalogSource, slot: string, workspace?: string): Promise<CatalogContribution> => {
    const decl = options.registry.slot(slot);
    if (decl === undefined) throw new Error(`没有 slot ${slot}`);
    const port = { fetchJson: await options.fetchJsonFor(workspace === undefined ? {} : { workspace }) };
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const feed = await source.read({ slot: decl, port, signal: controller.signal, now: now(), ...(workspace === undefined ? {} : { workspace }) });
      const rows = [];
      for await (const page of feed.rows) rows.push(...page);
      return { source: source.id, rows, asOf: feed.asOf };
    } finally {
      clearTimeout(timer);
    }
  };

  const refreshOne = async (slot: string, workspace?: string, force = false): Promise<CatalogSnapshot | undefined> => {
    const decl = options.registry.slot(slot);
    if (decl === undefined) {
      settle(slot, undefined);
      return undefined;
    }
    const lease = options.store.claim(slot, owner, LEASE_MS, now());
    if (!lease) {
      // 另一个进程在跑：等待者不能永远挂着。
      settle(slot, undefined);
      return undefined;
    }
    active += 1;
    publish({ type: 'slot', slot, state: 'refreshing', progress: 0 });
    try {
      const current = options.store.slot(slot);
      if (!force && current !== undefined && now() - current.asOf < decl.retention.softTtlMs) {
        const snapshot = options.store.snapshot(slot);
        settle(slot, snapshot);
        return snapshot;
      }
      const sources = await options.arbiter.order(decl, options.registry.sources(slot), decl.needs, now());
      const contributions: CatalogContribution[] = [];
      let failures = 0;
      for (const source of sources.slice(0, 3)) {
        try {
          contributions.push(await readOne(source, slot, workspace));
          options.store.record(slot, source.id, { at: now(), ms: 0, outcome: 'ok' });
          break;
        } catch (error) {
          failures += 1;
          const code = source.classifyError?.(error) ?? 'upstream-error';
          options.store.record(slot, source.id, {
            at: now(), ms: 0, outcome: 'error', code,
          });
          warn(`[catalog] ${slot} 读 ${source.id} 失败:${String(error)}`);
        }
      }
      if (contributions.length === 0) {
        lastError = `${slot}: 所有源失败`;
        const retryAt = now() + backoffMs(Math.max(1, failures));
        options.store.schedule(slot, {
          state: 'failed',
          nextRefreshAt: retryAt,
          error: { code: 'upstream-error', message: lastError, at: now() },
        });
        publish({ type: 'slot', slot, state: 'failed', retryAt, stale: current?.stale === true });
        settle(slot, undefined);
        return undefined;
      }
      const prepared = prepareCatalog(decl, contributions);
      const primary = contributions[0]!;
      const result = options.store.commit({
        slot: decl,
        owner,
        source: primary.source,
        contributors: prepared.contributors,
        asOf: primary.asOf,
        rows: prepared.rows,
        missing: prepared.missing,
      });
      options.store.schedule(slot, {
        state: prepared.missing.length > 0 ? 'degraded' : 'active',
        nextRefreshAt: nextAt(slot, primary.asOf),
      });
      const snapshot = options.store.snapshot(slot);
      publish({
        type: 'slot', slot, state: prepared.missing.length > 0 ? 'degraded' : 'active',
        generation: result.generation, asOf: primary.asOf, rows: result.rows,
      });
      publish({ type: 'revision', revision: options.store.report().revision });
      settle(slot, snapshot);
      return snapshot;
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
      publish({ type: 'slot', slot, state: 'failed', retryAt: now() + CATALOG_BREAKER_BASE_MS, error: { code: 'upstream-error', message: lastError, at: now() } });
      settle(slot, undefined);
      return undefined;
    } finally {
      active -= 1;
      options.store.release(slot, owner);
      options.store.gc(now());
    }
  };

  const run = async (): Promise<void> => {
    if (stopped) return;
    const due = new Set(options.store.due(now()).map((state) => state.id));
    const jobs = [
      ...[...demand.entries()]
        .filter(([slot]) => !due.has(slot))
        .map(([slot, hint]) => ({ slot, workspace: hint.workspace, force: true })),
      ...[...due].map((slot) => ({ slot, workspace: undefined, force: false })),
    ].slice(0, budget);
    demand.clear();
    for (let at = 0; at < jobs.length; at += concurrency) {
      await Promise.all(jobs.slice(at, at + concurrency).map((job) =>
        refreshOne(job.slot, job.workspace, job.force)));
    }
    schedule();
  };

  const schedule = (): void => {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
    if (stopped) return;
    const dueAt = options.store.nextDueAt();
    const delay = demand.size > 0
      ? 0
      : dueAt === undefined ? 60_000 : Math.max(0, dueAt - now());
    timer = setTimeout(() => { void run(); }, delay);
    timer.unref?.();
  };

  return {
    start() {
      if (started || stopped) return;
      started = true;
      // 首跑：没有 active generation 的 slot 先排一轮，不能等用户打开自选弹窗。
      for (const slot of options.registry.slots()) {
        if (options.store.slot(slot.id) === undefined) demand.set(slot.id, {});
      }
      schedule();
    },
    async stop() {
      stopped = true;
      if (timer !== undefined) clearTimeout(timer);
      timer = undefined;
      await Promise.all([...inflight.values()].map((promise) => promise.catch(() => undefined)));
    },
    refresh(slots, opts = {}) {
      const accepted: string[] = [];
      const skipped: { slot: string; reason: string }[] = [];
      for (const slot of new Set(slots)) {
        if (options.registry.slot(slot) === undefined) {
          skipped.push({ slot, reason: 'unknown-slot' });
          continue;
        }
        demand.set(slot, { ...(opts.workspace === undefined ? {} : { workspace: opts.workspace }) });
        accepted.push(slot);
      }
      if (accepted.length > 0 && started) {
        if (timer !== undefined) clearTimeout(timer);
        timer = setTimeout(() => { void run(); }, 0);
        timer.unref?.();
      }
      return { accepted, skipped };
    },
    async ensureFresh(slot, opts) {
      const current = options.store.snapshot(slot);
      if (current !== undefined && now() - current.asOf <= opts.maxAgeMs && current.stale !== true) return current;
      const pending = inflight.get(slot);
      if (pending !== undefined) return pending;
      const promise = (async (): Promise<CatalogSnapshot> => {
        const waiter = waitFor(slot);
        demand.set(slot, { ...(opts.workspace === undefined ? {} : { workspace: opts.workspace }) });
        if (timer !== undefined) clearTimeout(timer);
        timer = setTimeout(() => { void run(); }, 0);
        timer.unref?.();
        if (opts.signal !== undefined) {
          opts.signal.addEventListener('abort', () => settle(slot, undefined), { once: true });
        }
        const timeout = new Promise<undefined>((resolve) => {
          const timer = setTimeout(() => resolve(undefined), 120_000);
          timer.unref?.();
        });
        const snapshot = await Promise.race([waiter, timeout]);
        if (snapshot === undefined) throw new Error(`catalog-stale: ${slot}`);
        return snapshot;
      })().finally(() => { inflight.delete(slot); });
      inflight.set(slot, promise);
      return promise;
    },
    status() {
      return {
        running: started && !stopped,
        pending: demand.size,
        active,
        ...(lastError === undefined ? {} : { lastError }),
      };
    },
  };
}
