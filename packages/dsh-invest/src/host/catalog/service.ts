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
      const slots = registry.slots().filter((slot) =>
        slot.venue === venue && (market === undefined || slot.market === market));
      if (slots.length !== 1) return undefined;
      return store.snapshot(slots[0]!.id);
    },
    async catalogRowsForVenue(venue) {
      const slots = registry.slots().filter((slot) => slot.venue === venue);
      if (slots.length === 0) return undefined;
      const rows: CatalogRow[] = [];
      let asOf = 0;
      for (const slot of slots) {
        const snapshot = store.snapshot(slot.id);
        if (snapshot === undefined) continue;
        asOf = Math.max(asOf, snapshot.asOf);
        for await (const page of snapshot.iterate()) rows.push(...page);
      }
      return rows.length === 0 ? undefined : { rows, asOf };
    },
    ensureFresh: (slot, opts) => coordinator.ensureFresh(slot, opts),
    refresh: (slots, opts) => coordinator.refresh(slots, opts),
    slots: () => store.slots(),
    report: () => store.report(),
    subscribe: (listener) => events.subscribe(listener),
    registerVenue: (registration) => registry.register(registration),
    slotForVenue: (venue, market) => registry.slotFor(venue, market)?.id,
  };
}
