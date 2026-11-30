/**
 * 目录服务面：把 Store / Registry / Arbiter / Coordinator 收成一个读面。
 *
 * @module dsh-invest/host/catalog/service
 */

import type {
  CatalogHit,
  CatalogLookup,
  CatalogPage,
  CatalogRefreshAccepted,
  CatalogReport,
  CatalogRow,
  CatalogSearchQuery,
  CatalogSlotDecl,
  CatalogSlotState,
  CatalogSnapshot,
} from '../../shared/invest/catalog.ts';
import type { FetchJson } from '../feed/index.ts';
import { createCatalogArbiter } from './arbiter.ts';
import { createCatalogCoordinator, type CatalogCoordinator } from './coordinator.ts';
import { createCatalogEventHub, type CatalogEvent } from './events.ts';
import { createCatalogSourceRegistry, type CatalogLakeIndex, type CatalogVenueRegistration } from './sources.ts';
import { createCatalogStore, type CatalogStore } from './store.ts';

/** 构造参数。 */
/** 同一目录两次自动刷新之间的最小间隔。 */
const CATALOG_REFRESH_COOLDOWN_MS = 24 * 60 * 60_000;

export interface CatalogServiceOptions {
  readonly file: string;
  readonly archiveFile: string;
  readonly fetchJsonFor: (hints: { readonly workspace?: string }) => Promise<FetchJson>;
  readonly lakeIndex?: CatalogLakeIndex;
  readonly now?: () => number;
  readonly warn?: (message: string) => void;
  readonly concurrency?: number;
}

/** 服务面。 */
export interface CatalogService {
  available(): boolean;
  start(): void;
  close(): void;
  search(query: CatalogSearchQuery): CatalogPage;
  get(key: CatalogLookup): CatalogHit | undefined;
  snapshot(slot: string): CatalogSnapshot | undefined;
  snapshotFor(venue: string, market?: string): CatalogSnapshot | undefined;
  catalogRowsForVenue(venue: string): Promise<{ readonly rows: readonly CatalogRow[]; readonly asOf: number } | undefined>;
  ensureFresh(slot: string, options: { maxAgeMs: number; workspace?: string; signal?: AbortSignal }): Promise<CatalogSnapshot>;
  refresh(slots: readonly string[], options?: { force?: boolean; workspace?: string }): CatalogRefreshAccepted;
  /** 全部已注册的 slot 声明（与持久状态无关，provider 注册后立刻可见）。 */
  slotDecls(): readonly CatalogSlotDecl[];
  /** 全部 slot 的持久状态；给内置任务声明读，不扫 source 账本。 */
  slots(): readonly CatalogSlotState[];
  report(): CatalogReport;
  subscribe(listener: (event: CatalogEvent) => void): () => void;
  registerVenue(registration: CatalogVenueRegistration): () => void;
  slotForVenue(venue: string, market?: string): string | undefined;
}

/**
 * 造一个目录服务。
 * @param options - 路径、出站面与湖名录。
 * @returns 服务面。
 */
export function createCatalogService(options: CatalogServiceOptions): CatalogService {
  const now = options.now ?? (() => Date.now());
  const store: CatalogStore = createCatalogStore({
    file: options.file,
    archiveFile: options.archiveFile,
    ...(options.now === undefined ? {} : { now: options.now }),
    ...(options.warn === undefined ? {} : { warn: options.warn }),
  });
  const registry = createCatalogSourceRegistry({
    ...(options.lakeIndex === undefined ? {} : { lakeIndex: options.lakeIndex }),
    ...(options.warn === undefined ? {} : { warn: options.warn }),
  });
  const events = createCatalogEventHub(options.warn === undefined ? {} : { warn: options.warn });
  const arbiter = createCatalogArbiter({
    ledger: {
      samples: (slot, source) => store.samples(slot, source),
      state: (slot, source) => store.stateOf(slot, source),
      lastRows: (slot, source) => store.lastRows(slot, source),
    },
  });
  const coordinator: CatalogCoordinator = createCatalogCoordinator({
    store,
    registry,
    arbiter,
    events,
    fetchJsonFor: options.fetchJsonFor,
    ...(options.now === undefined ? {} : { now: options.now }),
    ...(options.warn === undefined ? {} : { warn: options.warn }),
    ...(options.concurrency === undefined ? {} : { concurrency: options.concurrency }),
  });

  return {
    available: () => store.available(),
    start: () => coordinator.start(),
    close() {
      void coordinator.stop();
      registry.dispose();
      events.close();
      store.close();
    },
    search: (query) => store.search(query),
    get: (key) => store.get(key),
    snapshot: (slot) => store.snapshot(slot),
    snapshotFor(venue, market) {
      const matches = (candidate: string): readonly CatalogSlotDecl[] =>
        registry.slots().filter((slot) =>
          slot.venue === candidate && (market === undefined || slot.market === market));
      let slots = matches(venue);
      if (slots.length === 0) {
        // 湖驱动 id 是上游名（okx），venue id 是命名空间（ccxt.okx）。
        slots = registry.slots().filter((slot) =>
          slot.venue.endsWith(`.${venue}`)
          && (market === undefined || slot.market === market));
      }
      if (slots.length !== 1) return undefined;
      return store.snapshot(slots[0]!.id);
    },
    async catalogRowsForVenue(venue) {
      const slots = registry.slots().filter((slot) => slot.venue === venue);
      if (slots.length === 0) return undefined;
      const rows: CatalogRow[] = [];
      let asOf = 0;
      for (const slot of slots) {
        let snapshot = store.snapshot(slot.id);
        if (snapshot === undefined) {
          /*
           * 页面读取不直接打上游：没有快照时让 coordinator 按自己的预算/并发
           * 预热，读完再回答。这样一次页面加载不会变成几十个并行上游请求。
           */
          try {
            snapshot = await coordinator.ensureFresh(slot.id, { maxAgeMs: CATALOG_REFRESH_COOLDOWN_MS });
          } catch {
            continue;
          }
        }
        asOf = Math.max(asOf, snapshot.asOf);
        for await (const page of snapshot.iterate()) rows.push(...page);
      }
      return rows.length === 0 ? undefined : { rows, asOf };
    },
    ensureFresh: (slot, opts) => coordinator.ensureFresh(slot, opts),
    refresh: (slots, opts) => coordinator.refresh(slots, opts),
    slotDecls: () => registry.slots(),
    slots: () => store.slots(),
    report: () => store.report(),
    subscribe: (listener) => events.subscribe(listener),
    registerVenue(registration) {
      const dispose = registry.register(registration);
      /*
       * 协调器只在 `start()` 时把「已有 slot」排进首轮 demand；provider 晚注册时那次
       * 已经过去了。这里把新注册的 slot 追加进 demand，否则首轮永远是空队列，
       * 页面看到 0 个 slot、`catalog.sqlite` 也一直没有行。
       */
      const slots = registry.slots()
        .filter((slot) => slot.venue === registration.manifest.id)
        .map((slot) => slot.id);
      /*
       * provider 每次挂载都会走这里；页面加载时几十个源同时注册，不能因此把
       * 每个目录都上游刷一遍。一天内已经有快照的 slot 直接复用数据库里的行，
       * 只把从未拉过或超过一天的排进刷新队列。
       */
      const stale = slots.filter((slot) => {
        const state = store.slot(slot);
        if (state === undefined) return true;
        /*
         * 用数据库里的最近一次**写入**时间，不用上游数据的 asOf：静态目录可以带着
         * 昨天的 asOf 在今天重新索引，反过来也可能刚刷新却拿到更早的数据时间。
         */
        if (now() - state.indexedAt < CATALOG_REFRESH_COOLDOWN_MS) return false;
        // 已经在退避/排期里的 slot 不再因为 provider 重新挂载而插队。
        return state.nextRefreshAt === undefined || state.nextRefreshAt <= now();
      });
      if (stale.length > 0) coordinator.refresh(stale);
      return dispose;
    },
    slotForVenue: (venue, market) => registry.slotFor(venue, market)?.id,
  };
}
