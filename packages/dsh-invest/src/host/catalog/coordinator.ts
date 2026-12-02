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
  CatalogRow,
  CatalogSnapshot,
} from '../../shared/invest/catalog.ts';
import type { FetchJson } from '../feed/index.ts';
import { createWebSocketOpener } from '../feed/ws.ts';
import type { CatalogArbiter } from './arbiter.ts';
import { retryDelayMs } from './backoff.ts';
import { nextDailyAt } from './daily.ts';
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
/** 来源不在本部署里时的重排间隔（provider 被卸掉，或长尾还没被发现）。 */
const UNREGISTERED_RETRY_MS = 5 * 60_000;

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
  /** 最近一次 demand 的工作区；定时到期时沿用，避免后台刷新丢代理/凭据。 */
  const lastWorkspace = new Map<string, string>();
  const inflight = new Map<string, Promise<CatalogSnapshot>>();
  const waiters = new Map<string, Set<(snapshot: CatalogSnapshot | undefined) => void>>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let started = false;
  let stopped = false;
  let active = 0;
  let lastError: string | undefined;

  const publish = (event: Parameters<CatalogEventHub['publish']>[0]): void => options.events.publish(event);

  /** 落一次失败：连续次数、最后一次错误、按错误类别的退避。 */
  const recordFailure = (slot: string, code: string, message: string): number => {
    const failures = (options.store.slot(slot)?.failures ?? 0) + 1;
    const retryAt = now() + retryDelayMs({ failures, code });
    options.store.schedule(slot, {
      state: 'failed',
      nextRefreshAt: retryAt,
      error: { code, message, at: now() },
      failures,
    });
    return retryAt;
  };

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

  const nextAt = (slot: string, from: number): number | undefined => {
    const state = options.registry.slot(slot);
    if (state === undefined) return undefined;
    const cadence = state.cadence;
    if (cadence.kind === 'static' || cadence.kind === 'demand') return undefined;
    if (cadence.kind === 'daily') return nextDailyAt(cadence, from);
    const jitter = Math.round(cadence.softTtlMs * 0.1 * (Math.random() * 2 - 1));
    return from + cadence.softTtlMs + jitter;
  };

  const readOne = async (source: CatalogSource, slot: string, workspace?: string): Promise<CatalogContribution> => {
    const decl = options.registry.slot(slot);
    if (decl === undefined) throw new Error(`没有 slot ${slot}`);
    const port = {
      fetchJson: await options.fetchJsonFor(workspace === undefined ? {} : { workspace }),
      openWebSocket: createWebSocketOpener(),
    };
    /*
     * 超时按 slot 声明取值:全量目录一次要走几十上百页,用缺省的 2 分钟会在
     * 走完之前被 abort。其它源仍用协调器的缺省。
     */
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), Math.max(1_000, decl.timeoutMs ?? timeoutMs));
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
      /*
       * 这个 slot 的来源不在本部署里（provider 被卸掉，或长尾还没被发现）。
       * 必须把它推后：留在 due 集合里的话，它每秒都排在最前面被重新选中，
       * 既不推进也不让后面的 slot 出头。
       */
      const state = options.store.slot(slot);
      if (state !== undefined) {
        try {
          options.store.schedule(slot, {
            nextRefreshAt: now() + UNREGISTERED_RETRY_MS,
            state: state.state,
          });
        } catch {
          // 排期写不进去也不影响本次读取；下一次到期会再试。
        }
      }
      settle(slot, undefined);
      return undefined;
    }
    const lease = options.store.claim(slot, owner, LEASE_MS, now());
    if (!lease) {
      // 另一个进程在跑：等待者不能永远挂着。
      settle(slot, undefined);
      return undefined;
    }
    /*
     * 长读取期间续租:租约只有 5 分钟,而一次全量目录可能跑十几分钟。commit 会
     * 校验「还是我的租约」,不续租就在最后一步 lease-lost,前面几分钟全白跑。
     */
    const renewal = setInterval(() => {
      try {
        options.store.claim(slot, owner, LEASE_MS, now());
      } catch {
        // 下一拍再试;真正丢了租约由 commit 报出来。
      }
    }, Math.max(10_000, Math.floor(LEASE_MS / 3)));
    renewal.unref?.();
    active += 1;
    publish({ type: 'slot', slot, state: 'refreshing', progress: 0 });
    try {
      const current = options.store.slot(slot);
      /*
       * 只跳过「租到之后发现别人已经排好了下一次」这一种竞态。判据必须是
       * `nextRefreshAt` 还在未来，不能看 `asOf` 是否落在 retention 里：cadence
       * 比 retention 短时，slot 会一直到期、一直被跳过，却永远不会离开 due
       * 集合 —— 每秒重新选中的还是同一批队头，后面的 slot 全被饿死。
       */
      if (!force && current !== undefined && current.nextRefreshAt !== undefined && current.nextRefreshAt > now()) {
        const snapshot = options.store.snapshot(slot);
        settle(slot, snapshot);
        return snapshot;
      }
      const sources = await options.arbiter.order(decl, options.registry.sources(slot), decl.needs, now());
      const overlayIds = new Set<string>();
      if (decl.merge.mode === 'overlay') {
        for (const order of Object.values(decl.merge.fieldOrder)) {
          for (const source of order ?? []) overlayIds.add(source);
        }
      }
      const contributions: CatalogContribution[] = [];
      const attempted = new Set<string>();
      const overlayFields = new Map<string, CatalogField[]>();
      if (decl.merge.mode === 'overlay') {
        for (const [field, order] of Object.entries(decl.merge.fieldOrder)) {
          for (const source of order ?? []) {
            const list = overlayFields.get(source) ?? [];
            list.push(field as CatalogField);
            overlayFields.set(source, list);
          }
        }
      }
      const hasField = (row: CatalogRow, field: CatalogField): boolean => {
        if (field === 'mintick') return typeof row.mintick === 'number' && Number.isFinite(row.mintick);
        if (field === 'status') return row.status !== undefined && row.status !== 'unknown';
        if (field === 'event') return row.eventId !== undefined && row.eventId.trim() !== '';
        const value = row[field];
        return value !== undefined && value !== null && String(value).trim() !== '';
      };
      const needsOverlay = (source: string): boolean => {
        const primaryRows = contributions[0]?.rows;
        const fields = overlayFields.get(source);
        if (primaryRows === undefined || fields === undefined || fields.length === 0) return true;
        return primaryRows.some((row) => fields.some((field) => !hasField(row, field)));
      };
      let hasPrimary = false;
      let failures = 0;
      let lastFailure: { code: string; message: string } | undefined;
      for (const source of sources.slice(0, 3)) {
        if (attempted.has(source.id)) continue;
        if (hasPrimary && !overlayIds.has(source.id)) continue;
        attempted.add(source.id);
        if (hasPrimary && !needsOverlay(source.id)) continue;
        try {
          contributions.push(await readOne(source, slot, workspace));
          hasPrimary = true;
          options.store.record(slot, source.id, { at: now(), ms: 0, outcome: 'ok' });
          if (overlayIds.size === 0) break;
          if ([...overlayIds].every((id) => attempted.has(id))) break;
        } catch (error) {
          failures += 1;
          const code = source.classifyError?.(error) ?? 'upstream-error';
          lastFailure = { code, message: error instanceof Error ? error.message : String(error) };
          options.store.record(slot, source.id, {
            at: now(), ms: 0, outcome: 'error', code,
          });
          warn(`[catalog] ${slot} 读 ${source.id} 失败:${String(error)}`);
        }
      }
      if (contributions.length === 0) {
        const message = `${slot}: ${lastFailure?.message ?? `所有源失败（${String(failures)} 个）`}`;
        lastError = message;
        const retryAt = recordFailure(slot, lastFailure?.code ?? 'upstream-error', message);
        publish({
          type: 'slot', slot, state: 'failed', retryAt,
          error: { code: lastFailure?.code ?? 'upstream-error', message, at: now() },
          ...(current?.stale === true ? { stale: true } : {}),
        });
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
        nextRefreshAt: nextAt(slot, now()) ?? null,
        failures: 0,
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
      const retryAt = recordFailure(slot, 'upstream-error', lastError);
      publish({ type: 'slot', slot, state: 'failed', retryAt, error: { code: 'upstream-error', message: lastError, at: now() } });
      settle(slot, undefined);
      return undefined;
    } finally {
      clearInterval(renewal);
      active -= 1;
      options.store.release(slot, owner);
      options.store.gc(now());
    }
  };

  /** 已经排上但还没开工的 slot。 */
  const queue: { slot: string; workspace?: string; force: boolean }[] = [];

  /**
   * 把空闲通道填满。
   *
   * 一个慢 slot(全量目录要跑几十分钟)只占一条通道,不会有「整批等最慢那个」
   * —— 首次安装时几十个目录正是靠这条才不会被一个长任务拖住。
   */
  const pump = (): void => {
    if (stopped) return;
    while (active < concurrency && queue.length > 0) {
      const job = queue.shift()!;
      void refreshOne(job.slot, job.workspace, job.force)
        .catch(() => { /* refreshOne 自己记失败,这里只防未处理的 rejection */ })
        .finally(() => { pump(); });
    }
  };

  const run = (): void => {
    if (stopped) return;
    if (queue.length === 0) {
      const due = new Set(options.store.due(now()).map((state) => state.id));
      const jobs = [
        ...[...demand.entries()]
          .filter(([slot]) => !due.has(slot))
          .map(([slot, hint]) => ({ slot, workspace: hint.workspace, force: true })),
        ...[...due].map((slot) => ({ slot, workspace: lastWorkspace.get(slot), force: false })),
      ].slice(0, budget);
      /*
       * 只清掉这一拍真跑了的 demand。之前整表 clear，超出 budget 的 slot 既没跑过、
       * 也没有持久行（首次刷新失败后才写），于是永远不再进队列 —— 页面上就是
       * 「等待首次刷新 / 当前没有排期」。
       */
      for (const job of jobs) demand.delete(job.slot);
      queue.push(...jobs);
    }
    pump();
    schedule();
  };

  const schedule = (): void => {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
    if (stopped) return;
    const dueAt = options.store.nextDueAt();
    const delay = queue.length > 0
      ? 1_000
      : demand.size > 0
        ? 0
        : dueAt === undefined ? 60_000 : Math.max(0, dueAt - now());
    timer = setTimeout(() => { run(); }, delay);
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
      queue.length = 0;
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
        if (opts.workspace !== undefined) lastWorkspace.set(slot, opts.workspace);
        accepted.push(slot);
      }
      if (accepted.length > 0 && started) {
        if (timer !== undefined) clearTimeout(timer);
        timer = setTimeout(() => { run(); }, 0);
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
        if (opts.workspace !== undefined) lastWorkspace.set(slot, opts.workspace);
        if (timer !== undefined) clearTimeout(timer);
        timer = setTimeout(() => { run(); }, 0);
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
