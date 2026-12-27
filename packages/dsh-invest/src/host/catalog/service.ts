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
  CatalogSlotSummary,
  CatalogScreenResult,
  CatalogSnapshot,
} from '../../shared/invest/catalog.ts';
import type { FetchJson } from '../feed/index.ts';
import { createCatalogArbiter } from './arbiter.ts';
import { createCatalogCoordinator, type CatalogCoordinator, type CatalogCoordinatorStatus } from './coordinator.ts';
import { createCatalogEventHub, type CatalogEvent } from './events.ts';
import { createCatalogSourceRegistry, type CatalogLakeIndex, type CatalogVenueRegistration } from './sources.ts';
import { createCatalogStore, type CatalogStore } from './store.ts';
import { orderSymbolSearchRows } from './symbols.ts';

/** 目录行描述里的 question:最后一个 ` · ` 之前的部分。 */
function questionOf(text: string): string {
  const at = text.lastIndexOf(' · ');
  return at <= 0 ? '' : text.slice(0, at).trim();
}

/** 构造参数。 */
export interface CatalogServiceOptions {
  readonly file: string;
  readonly archiveFile: string;
  readonly fetchJsonFor: (hints: { readonly workspace?: string }) => Promise<FetchJson>;
  readonly lakeIndex?: CatalogLakeIndex;
  readonly now?: () => number;
  readonly warn?: (message: string) => void;
  readonly concurrency?: number;
  /** 启动/挂载时检查一个 venue 现在有没有可用凭据；只用于恢复 unconfigured 的 slot。 */
  readonly credentialsReady?: (venue: string) => boolean | Promise<boolean>;
}

/** 跨源分组后的整表最多留多少行在内存里给翻页复用；再大就每次重算。 */
const SYMBOL_ORDER_CACHE_MAX_ROWS = 50_000;

/** 服务面。 */
export interface CatalogService {
  available(): boolean;
  start(): void;
  close(): void;
  search(query: CatalogSearchQuery): CatalogPage;
  /**
   * 按跨源标的聚合并排序后的搜索：一组同一只标的的所有场所行相邻、同组。
   *
   * 排序在分页之前完成，所以第一页就能看到同一只标的在各个源上的行；
   * `limit` / `offset` 仍按行计。
   */
  searchSymbols(query: CatalogSearchQuery): CatalogPage;
  get(key: CatalogLookup): CatalogHit | undefined;
  /**
   * 与某个标的同属一个事件（或同一 question）的目录行。
   *
   * 预测市场的图表要用它列出同事件的其它 outcome。按事件查一次，不用把整个
   * venue 的目录读进浏览器。
   */
  eventRows(venue: string, ticker: string, market?: string): readonly CatalogRow[] | undefined;
  snapshot(slot: string): CatalogSnapshot | undefined;
  snapshotFor(venue: string, market?: string): CatalogSnapshot | undefined;
  /** text2sql：只读 `screen_instrument`。 */
  screen(sql: string, limit: number): CatalogScreenResult;
  /** 一个 venue 的全部目录行（跨市场）；给按 venue 展示符号表的消费方用。 */
  catalogRowsForVenue(venue: string): Promise<{ readonly rows: readonly CatalogRow[]; readonly asOf: number } | undefined>;
  ensureFresh(slot: string, options: { maxAgeMs: number; workspace?: string; signal?: AbortSignal }): Promise<CatalogSnapshot>;
  refresh(slots: readonly string[], options?: { force?: boolean; workspace?: string }): CatalogRefreshAccepted;
  /** 全部已注册的 slot 声明（与持久状态无关，provider 注册后立刻可见）。 */
  slotDecls(): readonly CatalogSlotDecl[];
  /** 全部 slot 的持久状态；给内置任务声明读，不扫 source 账本。 */
  slots(): readonly CatalogSlotState[];
  /** 全部 slot 的声明 + 状态摘要；消费方挑数据源用。 */
  slotSummaries(): readonly CatalogSlotSummary[];
  /** 当前提交版本；客户端只靠它判断内容变没变。 */
  revision(): number;
  /** 协调器的队列/在途/下次到期。 */
  scheduler(): CatalogCoordinatorStatus;
  report(): CatalogReport;
  subscribe(listener: (event: CatalogEvent) => void): () => void;
  registerVenue(registration: CatalogVenueRegistration): () => void;
  slotForVenue(venue: string, market?: string): string | undefined;
  /** 配置变化后恢复某个 venue 被暂停的 slot；返回恢复的数量。 */
  resume(venue: string): number;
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
  /**
   * 上一份跨源分组结果的整表：同一查询的 `loadNextPage` 只改 offset，
   * 不该每次把几十万行重新聚一遍、排一遍。超出预算的结果不常驻。
   */
  let symbolOrderCache: { readonly key: string; readonly page: CatalogPage } | undefined;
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

  /**
   * 只恢复 `unconfigured` 的 slot：启动时凭据已经在了（例如改了 .env 后重启）。
   * `unauthorized` / `forbidden` 需要配置写入的通知或手动刷新，不能靠“还在不在”判断。
   */
  const rearm = (ids: readonly string[]): void => {
    if (options.credentialsReady === undefined) return;
    for (const id of ids) {
      const state = store.slot(id);
      if (state?.blocked !== true || state.lastError?.code !== 'unconfigured') continue;
      void Promise.resolve(options.credentialsReady(state.venue))
        .then((ready) => {
          if (ready) coordinator.refresh([id], { force: true });
        })
        .catch(() => { /* 配置读不出来就等下一次写入通知 */ });
    }
  };

  return {
    available: () => store.available(),
    start() {
      coordinator.start();
      rearm(registry.slots().map((slot) => slot.id));
    },
    close() {
      void coordinator.stop();
      registry.dispose();
      events.close();
      store.close();
    },
    search: (query) => store.search(query),
    searchSymbols(query) {
      const limit = Math.min(2_000, Math.max(1, Math.trunc(query.limit ?? 500)));
      const offset = Math.min(1_000_000, Math.max(0, Math.trunc(query.offset ?? 0)));
      const revision = store.revision();
      const cacheKey = JSON.stringify([
        revision, query.q.trim(), query.venues ?? null, query.classes ?? null, query.market ?? null,
        query.alternatives ?? null, query.tickers ?? null, query.industryCode ?? null,
      ]);
      let page = symbolOrderCache?.key === cacheKey ? symbolOrderCache.page : undefined;
      const sourceOf = (venue: string) => registry.symbolSource(venue);
      const end = offset + limit;
      // 全市场浏览只读市值领先的候选和它们的全部同组行。并列、ST、加密等
      // 可能使可确定的前缀变短，不足一页时回到完整排序，绝不以行级排名代替组排名。
      if (page === undefined && end <= 2_000 && query.q.trim() === ''
        && query.venues === undefined && query.classes === undefined && query.market === undefined
        && query.alternatives === undefined && query.tickers === undefined && query.industryCode === undefined) {
        const candidates = store.browseCandidates(end + 64);
        if (candidates !== undefined) {
          const rows = orderSymbolSearchRows(candidates.page.rows, '', sourceOf, candidates.floor);
          if (rows.length >= end) page = { ...candidates.page, rows };
        }
      }
      if (page === undefined) {
        const all = store.searchAll(query);
        const ordered = orderSymbolSearchRows(all.rows, all.q, sourceOf);
        page = { ...all, rows: ordered, limit: ordered.length };
        symbolOrderCache = ordered.length <= SYMBOL_ORDER_CACHE_MAX_ROWS
          ? { key: cacheKey, page }
          : undefined;
      }
      return {
        q: page.q,
        rows: page.rows.slice(offset, offset + limit),
        total: page.total,
        limit,
        revision: page.revision,
        staleSlots: page.staleSlots,
        ...(page.asOf === undefined ? {} : { asOf: page.asOf }),
      };
    },
    get: (key) => store.get(key),
    eventRows(venue, ticker, market) {
      const hit = store.get({ venue, ticker, ...(market === undefined ? {} : { market }) });
      if (hit === undefined) return undefined;
      const row = hit.row;
      if (row.eventId !== undefined && row.eventId !== '') {
        const rows = store.rowsByEvent(venue, row.eventId);
        if (rows.length > 0) return rows;
      }
      /*
       * 事件字段缺席(升级前的旧目录、个别未被事件覆盖的市场):同一 question 的
       * 行共享 `question · outcome` 前缀,退到这条也能把 Yes/No 拼回来。
       */
      const question = questionOf(row.description ?? row.name ?? '');
      if (question !== '') {
        const rows = store.rowsByQuestion(venue, question);
        if (rows.length > 0) return rows;
      }
      return [row];
    },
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
        const snapshot = store.snapshot(slot.id);
        if (snapshot === undefined) continue;
        asOf = Math.max(asOf, snapshot.asOf);
        for await (const page of snapshot.iterate()) rows.push(...page);
      }
      return rows.length === 0 ? undefined : { rows, asOf };
    },
    screen: (sql, limit) => store.screen(sql, limit),
    ensureFresh: (slot, opts) => coordinator.ensureFresh(slot, opts),
    refresh: (slots, opts) => coordinator.refresh(slots, opts),
    slotDecls: () => registry.slots(),
    slots: () => store.slots().map((state) => {
      const decl = registry.slot(state.id);
      return decl?.assetClass === undefined ? state : { ...state, assetClass: decl.assetClass };
    }),
    slotSummaries: () => {
      const states = new Map(store.slots().map((state) => [state.id, state]));
      return registry.slots().map((decl): CatalogSlotSummary => {
        const state = states.get(decl.id);
        return {
          id: decl.id,
          venue: decl.venue,
          market: decl.market,
          title: decl.title,
          ...(decl.assetClass === undefined ? {} : { assetClass: decl.assetClass }),
          rows: state?.rows ?? 0,
          state: state?.state ?? 'idle',
          stale: state?.stale ?? false,
        };
      });
    },
    revision: () => store.revision(),
    scheduler: () => coordinator.status(),
    report: () => store.report(),
    subscribe: (listener) => events.subscribe(listener),
    registerVenue(registration) {
      const dispose = registry.register(registration);
      /*
       * 协调器只在 `start()` 时看了一眼当时的 slot；provider 晚注册时那次已经过去。
       * 这里按持久状态补排：从没拉过的进 warm 车道，旧行没有排期的排一次。
       */
      const slots = registry.slots()
        .filter((slot) => slot.venue === registration.manifest.id)
        .map((slot) => slot.id);
      /*
       * provider 每次挂载都会走这里；页面加载时几十个源同时注册，不能因此把
       * 每个目录都上游刷一遍。已有状态且没到期的 slot 什么都不做；只有从未拉过
       * 的进 warm 车道，旧行没有排期的排一次。
       *
       * 静态种子也要落一次库：cadence 的 static 只表示「不参与排期」，不表示
       * 「不进索引」—— 搜索读的是库，没落过的源在搜索里等于不存在。
       */
      const fresh: string[] = [];
      const due: string[] = [];
      const blocked: string[] = [];
      for (const slot of slots) {
        const decl = registry.slot(slot);
        if (decl === undefined) continue;
        if (decl.cadence.kind === 'demand') continue;
        const state = store.slot(slot);
        if (state === undefined) {
          fresh.push(slot);
          continue;
        }
        if (decl.cadence.kind === 'static') {
          // 静态源没有下次排期，只有换了种子才需要重建。失败时保留旧目录供查询。
          if (decl.staticRevision && decl.staticRevision !== state.staticRevision) {
            coordinator.refresh([slot], { force: true });
          }
          continue;
        }
        if (state.blocked === true) {
          blocked.push(slot);
          continue;
        }
        if (state.nextRefreshAt === undefined || state.nextRefreshAt <= now()) due.push(slot);
      }
      if (fresh.length > 0) coordinator.warm(fresh);
      if (due.length > 0) coordinator.refresh(due);
      if (blocked.length > 0) rearm(blocked);
      return dispose;
    },
    slotForVenue: (venue, market) => registry.slotFor(venue, market)?.id,
    resume(venue) {
      const wanted = venue.trim();
      if (wanted === '') return 0;
      const ids = registry.slots()
        .filter((slot) => slot.venue === wanted || slot.venue.startsWith(`${wanted}.`))
        .map((slot) => slot.id)
        .filter((id) => store.slot(id)?.blocked === true);
      if (ids.length === 0) return 0;
      coordinator.refresh(ids, { force: true });
      return ids.length;
    },
  };
}
