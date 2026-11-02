/**
 * 通用同步循环：订阅 → 计划 → 取数 → 落盘。
 *
 * 交易所细节全在 driver 里；这里只做调度、weight 令牌桶、状态与退避。
 * 429 之后整轮停止（`rateLimitedUntil`），恢复后从覆盖断点续拉。
 *
 * @module dsh-invest/host/lake/sync
 */

import { readFile } from 'node:fs/promises';
import { mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { SeriesCoverage } from './coverage.ts';
import { parseSeriesId, seriesIdOf } from './paths.ts';
import { TF_MS } from './types.ts';
import { planBackfill, expandScope, type PlannedSeries, type Universe } from './planner.ts';
import { readScope, sinceToMs, type ScopeFile } from './scope.ts';
import { readIndex, writeIndex, writeInstrument } from './instrument.ts';
import { recordBars } from './record.ts';
import type { Bar, LakeCache, SeriesKey } from './types.ts';
import type { VenueRegistry } from './venues/registry.ts';
import type { VenueDriver } from './venues/types.ts';

/** 一个 venue 的状态。 */
export interface SyncStatus {
  state: 'idle' | 'backfilling' | 'live' | 'paused' | 'error';
  readOnly: boolean;
  lastClosedBar?: number;
  lagMs?: number;
  pendingJobs: number;
  rateLimitedUntil?: number;
  lastError?: string;
}

interface VenueState extends SyncStatus {
  readonly key: string;
  /** 这个状态对应的市场类型;名录按它过滤(一个驱动可以服务多类市场)。 */
  readonly marketType: string;
  diskFullUntil?: number;
}

interface QueueItem {
  readonly id: number;
  readonly seriesId: string;
  readonly to: number;
  nextFrom: number;
}

const DAY = 86_400_000;
const INSTRUMENT_TTL = DAY;

/** 同步器依赖。 */
export interface SyncerOptions {
  readonly root: string;
  readonly cache: LakeCache | (() => LakeCache);
  readonly registry: VenueRegistry;
  readonly warn: (message: string) => void;
  readonly now?: () => number;
  readonly record?: typeof recordBars;
  readonly perTick?: number;
  readonly readOnly?: boolean;
  readonly scopeReader?: () => Promise<ScopeFile>;
  readonly queueFile?: string;
}

/** 同步器。 */
export function createSyncer(options: SyncerOptions): {
  tick(): Promise<void>;
  status(venue?: string, marketType?: string): SyncStatus;
  pause(venue?: string): void;
  resume(venue?: string): void;
  enqueue(request: { seriesIds: readonly string[]; from: number; to: number }): number;
  cancel(id: number): boolean;
  setReadOnly(readOnly: boolean): void;
} {
  const cacheOf = (): LakeCache => (typeof options.cache === 'function' ? options.cache() : options.cache);
  const now = options.now ?? Date.now;
  const record = options.record ?? recordBars;
  const perTick = options.perTick ?? 3;
  const states = new Map<string, VenueState>();
  const buckets = new Map<string, { tokens: number; last: number }>();
  const instruments = new Map<string, { at: number; files: readonly import('./instrument.ts').InstrumentFile[] }>();
  const warned = new Set<string>();
  const pausedVenues = new Set<string>();
  let pausedAll = false;
  let readOnly = options.readOnly ?? false;
  const queue: QueueItem[] = [];
  const queueFile = options.queueFile ?? join(options.root, '_meta', 'backfill.queue.json');
  let queueLoaded = false;

  async function loadQueue(): Promise<void> {
    if (queueLoaded) return;
    queueLoaded = true;
    const raw = await readFile(queueFile, 'utf8').catch(() => undefined);
    if (raw === undefined) return;
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (!Array.isArray(parsed)) return;
      for (const item of parsed) {
        if (typeof item !== 'object' || item === null) continue;
        const record = item as Record<string, unknown>;
        if (typeof record['id'] !== 'number' || typeof record['seriesId'] !== 'string'
          || typeof record['to'] !== 'number' || typeof record['nextFrom'] !== 'number') continue;
        queue.push({ id: record['id'], seriesId: record['seriesId'], to: record['to'], nextFrom: record['nextFrom'] });
        nextQueueId = Math.max(nextQueueId, record['id'] + 1);
      }
    } catch {
      // 坏文件当空队列；下一次写入会覆盖它
    }
  }

  function persistQueue(): void {
    try {
      mkdirSync(dirname(queueFile), { recursive: true });
      const tmp = `${queueFile}.tmp`;
      writeFileSync(tmp, `${JSON.stringify(queue, null, 2)}\n`, 'utf8');
      renameSync(tmp, queueFile);
    } catch (error) {
      options.warn(`[lake] 回填队列落盘失败: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  const cancelled = new Set<number>();
  let nextQueueId = 1;

  const stateOf = (venue: string, marketType: string): VenueState => {
    const key = `${venue}:${marketType}`;
    let state = states.get(key);
    if (state === undefined) {
      state = { key, marketType, state: 'idle', readOnly, pendingJobs: 0 };
      states.set(key, state);
    }
    return state;
  };

  function universeOf(instrumentsByMarket: Map<string, string[]>) {
    return (venue: string, marketType: string): Universe | undefined => {
      const driver = options.registry.get(venue, marketType);
      if (driver === undefined) return undefined;
      const symbols = instrumentsByMarket.get(`${venue}:${marketType}`) ?? [];
      return { venue, marketType, symbols };
    };
  }

  // 名录与令牌桶都按 (venue, marketType) 键，不能按 driver.id：同一家交易所的
  // usdm 与 spot 是两个驱动、两个上游配额，只共享一个 id。
  async function loadInstruments(
    key: string,
    driver: VenueDriver,
    at: number,
  ): Promise<readonly import('./instrument.ts').InstrumentFile[]> {
    const cached = instruments.get(key);
    if (cached !== undefined && at - cached.at < INSTRUMENT_TTL) return cached.files;
    const files = await driver.bars.listInstruments();
    instruments.set(key, { at, files });
    for (const file of files) await writeInstrument(options.root, file);
    // 同一 venue 的 spot/usdm 是两个驱动，各自刷新一次；索引必须按 instrumentId 合并，
    // 否则后刷新的那类市场会把另一类的名录整个覆盖掉。
    const existing = await readIndex(options.root);
    const merged = new Map((existing?.instruments ?? []).map((file) => [file.instrumentId, file]));
    for (const file of files) merged.set(file.instrumentId, file);
    await writeIndex(options.root, { fetchedAt: at, instruments: [...merged.values()] });
    return files;
  }

  async function runPlan(state: VenueState, driver: VenueDriver, plan: PlannedSeries): Promise<boolean> {
    const bucket = buckets.get(state.key) ?? { tokens: driver.bars.limits.weightPerMinute, last: now() };
    const at = now();
    bucket.tokens = Math.min(driver.bars.limits.weightPerMinute, bucket.tokens + ((at - bucket.last) / 60_000) * driver.bars.limits.weightPerMinute);
    bucket.last = at;
    buckets.set(state.key, bucket);

    const limit = Math.min(1500, Math.max(1, Math.ceil((plan.to - plan.from) / 60_000)));
    const request = {
      venue: plan.key.venue,
      marketType: plan.key.marketType,
      symbol: plan.key.symbol,
      kind: plan.key.kind,
      tf: plan.key.tf,
      from: plan.from,
      to: plan.to,
      limit,
    };
    const cost = driver.bars.limits.cost(request);
    if (bucket.tokens < cost) return false;
    bucket.tokens -= cost;

    try {
      const page = await driver.bars.fetchBars(request);
      if (page.records.length > 0) {
        const latest = page.records[page.records.length - 1]!.eventTime;
        state.lastClosedBar = Math.max(state.lastClosedBar ?? 0, latest);
        state.lagMs = now() - state.lastClosedBar;
      }
      await record({ root: options.root, cache: cacheOf(), warn: options.warn, now }, plan.key, page.records);
      state.state = 'live';
      state.lastError = undefined;
      return false;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code === 'ENOSPC') {
        state.state = 'error';
        state.lastError = '磁盘已满，采集暂停 60 秒';
        state.diskFullUntil = now() + 60_000;
        return true;
      }
      const classified = driver.bars.classifyError(error);
      state.state = 'error';
      state.lastError = error instanceof Error ? error.message : String(error);
      if (classified.kind === 'rate-limit') {
        state.rateLimitedUntil = now() + (classified.retryAfterMs ?? 60_000);
      }
      return classified.kind === 'rate-limit';
    }
  }

  return {
    async tick(): Promise<void> {
      if (readOnly || pausedAll) return;
      await loadQueue();
      const at = now();
      for (const state of states.values()) {
        if (state.rateLimitedUntil !== undefined && at >= state.rateLimitedUntil) delete state.rateLimitedUntil;
        if (state.diskFullUntil !== undefined && at >= state.diskFullUntil) delete state.diskFullUntil;
      }
      for (const state of states.values()) state.readOnly = readOnly;

      let processed = 0;
      while (queue.length > 0 && processed < perTick) {
        const item = queue[0]!;
        if (cancelled.has(item.id)) { queue.shift(); continue; }
        let key: SeriesKey;
        try {
          key = parseSeriesId(item.seriesId);
        } catch {
          queue.shift();
          continue;
        }
        const driver = options.registry.get(key.venue, key.marketType);
        if (driver === undefined) { queue.shift(); continue; }
        const state = stateOf(key.venue, key.marketType);
        if (pausedAll || pausedVenues.has(key.venue) || pausedVenues.has(state.key)) break;
        if (state.rateLimitedUntil !== undefined && at < state.rateLimitedUntil) break;
        if (state.diskFullUntil !== undefined && at < state.diskFullUntil) break;
        const from = item.nextFrom;
        const stopped = await runPlan(state, driver, { key, from, to: item.to, direction: 'backward' });
        if (stopped) break;
        processed += 1;
        const tfMs = TF_MS[key.tf];
        const step = Math.min(1500, Math.max(1, Math.ceil((item.to - from) / tfMs)));
        const next = from + step * tfMs;
        if (next >= item.to) queue.shift();
        else item.nextFrom = next;
        persistQueue();
      }

      const scope = await (options.scopeReader ?? (() => readScope(options.root)))();
      const instrumentsByMarket = new Map<string, string[]>();
      for (const entry of scope.subscriptions) {
        const driver = options.registry.get(entry.venue, entry.marketType);
        const state = stateOf(entry.venue, entry.marketType);
        if (pausedVenues.has(state.key) || pausedVenues.has(entry.venue)) { state.state = 'paused'; continue; }
        if (driver === undefined) {
          if (!warned.has(state.key)) {
            warned.add(state.key);
            options.warn(`[lake] ${entry.venue}/${entry.marketType}: 没有注册 driver，已跳过`);
          }
          continue;
        }
        if (state.rateLimitedUntil !== undefined) {
          if (at < state.rateLimitedUntil) continue;
          delete state.rateLimitedUntil;
        }
        if (state.diskFullUntil !== undefined) {
          if (at < state.diskFullUntil) continue;
          delete state.diskFullUntil;
        }

        let files: readonly import('./instrument.ts').InstrumentFile[];
        try {
          files = await loadInstruments(state.key, driver, at);
        } catch (error) {
          state.state = 'error';
          state.lastError = error instanceof Error ? error.message : String(error);
          continue;
        }
        // 一个驱动可以同时服务 spot/perp;名录按 marketType 过滤,不能整份塞进每个键。
        instrumentsByMarket.set(
          state.key,
          files.filter((file) => file.marketType === state.marketType).map((file) => file.symbol),
        );
        const entryUniverse = universeOf(instrumentsByMarket);
        const expanded = expandScope({ version: 1, revision: scope.revision, subscriptions: [entry] }, entryUniverse);
        for (const warning of expanded.warnings) options.warn(`[lake] ${warning}`);
        const keys = expanded.series.filter((key) => driver.kinds.includes(key.kind));
        if (keys.length === 0) continue;

        const sinceMs = sinceToMs(entry.since, at) ?? at - 90 * DAY;
        const plans = await planBackfill({
          keys,
          coverage: async (key: SeriesKey): Promise<SeriesCoverage | undefined> => {
            const stored = cacheOf().seriesState(seriesIdOf(key));
            if (stored === undefined) return undefined;
            return {
              firstTs: stored.firstTs, lastTs: stored.lastTs, parts: stored.parts,
              tailRows: stored.tailRows, bytes: stored.bytes,
            };
          },
          sinceMs,
          now: at,
        });
        const actionable = plans;
        state.pendingJobs = actionable.length;
        state.state = actionable.length > 0 ? 'backfilling' : state.state;
        for (const plan of actionable.slice(0, perTick)) {
          const stopped = await runPlan(state, driver, plan);
          if (stopped) break;
          state.pendingJobs -= 1;
        }
      }
    },
    status(venue?: string, marketType?: string): SyncStatus {
      if (venue !== undefined && marketType !== undefined) {
        const state = stateOf(venue, marketType);
        const paused = pausedAll || pausedVenues.has(venue) || pausedVenues.has(state.key);
        return { ...state, readOnly, ...(paused ? { state: 'paused' as const } : {}) };
      }
      if (pausedAll) {
        return { state: 'paused', readOnly, pendingJobs: queue.length };
      }
      const all = [...states.values()];
      const latest = all.reduce<number | undefined>((max, state) => (state.lastClosedBar === undefined
        ? max : Math.max(max ?? 0, state.lastClosedBar)), undefined);
      return {
        state: all.some((state) => state.state === 'error') ? 'error'
          : all.every((state) => state.state === 'idle') ? 'idle'
            : all.some((state) => state.state === 'backfilling') ? 'backfilling' : 'live',
        readOnly,
        ...(latest === undefined ? {} : { lastClosedBar: latest, lagMs: now() - latest }),
        pendingJobs: all.reduce((sum, state) => sum + state.pendingJobs, 0) + queue.length,
        ...(all.find((state) => state.rateLimitedUntil !== undefined)?.rateLimitedUntil === undefined
          ? {} : { rateLimitedUntil: all.find((state) => state.rateLimitedUntil !== undefined)!.rateLimitedUntil }),
        ...(all.find((state) => state.lastError !== undefined)?.lastError === undefined
          ? {} : { lastError: all.find((state) => state.lastError !== undefined)!.lastError }),
      };
    },
    pause(venue?: string): void {
      if (venue === undefined) { pausedAll = true; return; }
      pausedVenues.add(venue);
    },
    resume(venue?: string): void {
      if (venue === undefined) { pausedAll = false; pausedVenues.clear(); return; }
      pausedVenues.delete(venue);
    },
    enqueue(request): number {
      const id = nextQueueId;
      nextQueueId += 1;
      queueLoaded = true;
      for (const seriesId of request.seriesIds) {
        queue.push({ id, seriesId, to: request.to, nextFrom: request.from });
      }
      persistQueue();
      return id;
    },
    cancel(id: number): boolean {
      const index = queue.findIndex((item) => item.id === id);
      if (index < 0) return false;
      queue.splice(index, 1);
      cancelled.add(id);
      persistQueue();
      return true;
    },
    setReadOnly(value: boolean): void {
      readOnly = value;
    },
  };
}
