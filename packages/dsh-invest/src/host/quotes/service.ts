/**
 * 通用批量报价服务：按 venue 选 QuoteFacet，缺批量的 id 交给 ticker 聚合。
 *
 * 这里不依赖 watchlist 文档/scope；`quotes` kind、HTTP 路由、其他消费者都只是调用它。
 *
 * @module dsh-invest/host/quotes/service
 */

import type { EgressPort, QuoteFacet } from '../../shared/invest/manifest.ts';
import {
  BASE_QUOTE_FIELDS,
  ROW_CONTRACT_FIELDS,
  isQuoteFieldId,
  quoteRowOf,
  type QuoteBatch,
  type QuoteReadRow,
  type QuoteRowInput,
  type QuoteRow,
  type QuoteTarget,
} from '../../shared/invest/quote.ts';
import type { WatchlistQuote, WatchlistQuoteResult } from '../../shared/watchlist.ts';
import type { TickerAggregator, TickerTarget } from './ticker-aggregator.ts';

/** 构造参数。 */
export interface QuoteServiceOptions {
  /** 按 venue 取批量报价切面。 */
  readonly facetOf: (venue: string) => QuoteFacet | undefined;
  readonly aggregator: TickerAggregator;
  /** 按工作区取 provider 出站端口；批量 facet 需要。 */
  readonly portFor: (workspace?: string) => Promise<EgressPort>;
  /** 按 venue/ticker 解析规范 marketKey；批量缓存按 venue+market 分组。 */
  readonly marketOf?: (venue: string, ticker: string) => string | undefined;
  /**
   * 报价行该带上的显示身份(名称/代码/市场)。
   *
   * 报价面本身只给行情字段，名字属于目录，由调用方补。返回 `undefined` 表示这一行
   * 没有可补的身份，消费方按自己的 labels/条目兜底。
   */
  readonly identityOf?: (row: QuoteReadRow) => QuoteIdentity | undefined;
  readonly now?: () => number;
  /** 批量快照缓存上限；缺省 5s，实际取 max(它, refreshSec)。 */
  readonly cacheTtlMs?: number;
  /** 缓存的字段集条目上限；缺省 256，超过淘汰最旧的。 */
  readonly cacheMaxEntries?: number;
}

/** 报价行上补的显示身份。 */
export interface QuoteIdentity {
  readonly name?: string;
  readonly code?: string;
  readonly market?: string;
}

/** 一次读取的选项。 */
export interface QuoteServiceReadOptions {
  readonly workspace?: string;
  readonly refreshSec?: number;
  /** 只返回这些字段；行契约四字段总会并进来。 */
  readonly fields?: readonly string[];
}

/** 报价面。 */
export interface QuoteService {
  read(ids: readonly string[], options?: QuoteServiceReadOptions): Promise<WatchlistQuoteResult>;
  readRows(rows: readonly QuoteRowInput[], options?: QuoteServiceReadOptions): Promise<WatchlistQuoteResult>;
}

interface Cached {
  readonly rows: readonly QuoteRow[];
  readonly at: number;
}

interface RowGroup {
  readonly venue: string;
  readonly market?: string;
  readonly ids: string[];
  /** 给 facet 的结构化目标；ticker 优先取行上的显式值。 */
  readonly targets: QuoteTarget[];
  /** 只收**显式**的 market 提示；缺省让 provider 自己解析。 */
  markets?: Record<string, string>;
}

/**
 * 批量 facet 的失败是不是「上游暂时不可用」。
 *
 * 只看 provider 自己标的码(`upstream-error` / `rate-limited`);没有码的异常
 * 仍按老路子回退 —— 那可能是这个切面本身不支持批量,换个源还真能出价。
 * @param error - facet 抛出的异常。
 * @returns 暂时性失败时为 true。
 */
function isTransientFailure(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const code = (error as { code?: unknown }).code;
  return code === 'upstream-error' || code === 'rate-limited';
}

/** 请求字段：行契约 ∪ 请求（缺省基础六字段），去重排序。 */
function requestedFields(fields: readonly string[] | undefined): string[] {
  return [...new Set([...ROW_CONTRACT_FIELDS, ...(fields ?? BASE_QUOTE_FIELDS)])]
    .filter(isQuoteFieldId)
    .sort();
}

/** 一个切面真正支持请求里的哪些字段。 */
function supportedFields(requested: readonly string[], declared: readonly string[] | undefined): string[] {
  const allowed = new Set<string>([...BASE_QUOTE_FIELDS, ...(declared ?? [])]);
  return requested.filter((field) => allowed.has(field));
}

/** 只保留声明过的非基础字段；坏值丢弃，不补 0。 */
function sanitizeCells(
  cells: Readonly<Record<string, number | string>> | undefined,
  supported: readonly string[],
): Readonly<Record<string, number | string>> | undefined {
  if (cells === undefined) return undefined;
  const allowed = new Set(supported.filter((field) => !(BASE_QUOTE_FIELDS as readonly string[]).includes(field)));
  const out: Record<string, number | string> = {};
  for (const [key, value] of Object.entries(cells)) {
    if (!allowed.has(key)) continue;
    if (typeof value === 'string') out[key] = value;
    else if (typeof value === 'number' && Number.isFinite(value)) out[key] = value;
  }
  return Object.keys(out).length === 0 ? undefined : out;
}

/** 取一个有限的数字字段。 */
function numberCell(
  cells: Readonly<Record<string, number | string>> | undefined,
  key: string,
): number | undefined {
  const value = cells?.[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function quoteOf(
  row: QuoteRow,
  now: number,
  venue: string | undefined,
  known: QuoteReadRow | undefined,
  identity: QuoteIdentity | undefined,
): WatchlistQuote {
  const prevClose = row.prevClose
    ?? (row.pct !== undefined && row.pct !== -100 ? row.price / (1 + row.pct / 100) : row.price);
  const pct = row.pct ?? (prevClose === 0 ? 0 : ((row.price - prevClose) / prevClose) * 100);
  const chg = row.chg ?? row.price - prevClose;
  const turnover = numberCell(row.cells, 'turnover');
  const vr = numberCell(row.cells, 'vr');
  const funding = numberCell(row.cells, 'funding');
  const fieldAsOf: Record<string, number> = {
    price: row.timestamp,
    'prev-close': row.timestamp,
    pct: row.timestamp,
    chg: row.timestamp,
    ...(row.amount === undefined ? {} : { amount: row.timestamp }),
    ...(row.volume === undefined ? {} : { volume: row.timestamp }),
  };
  for (const key of Object.keys(row.cells ?? {})) fieldAsOf[key] = row.timestamp;
  return {
    instrumentId: row.instrumentId as WatchlistQuote['instrumentId'],
    ...(venue === undefined ? {} : { venue }),
    ...(known === undefined ? {} : { ticker: known.ticker }),
    ...(identity?.name === undefined || identity.name === '' ? {} : { name: identity.name }),
    ...(identity?.code === undefined || identity.code === '' ? {} : { code: identity.code }),
    ...(identity?.market === undefined || identity.market === '' ? {} : { market: identity.market }),
    price: row.price,
    prevClose,
    pct,
    chg,
    ...(row.amount === undefined ? {} : { amount: row.amount }),
    ...(row.volume === undefined ? {} : { volume: row.volume }),
    ...(row.cells === undefined ? {} : { cells: row.cells }),
    fieldAsOf,
    ...(turnover === undefined ? {} : { turnover }),
    ...(vr === undefined ? {} : { vr }),
    ...(funding === undefined ? {} : { funding }),
    providerId: venue ?? '',
    asOf: row.timestamp,
    fetchedAt: now,
    stale: false,
  } as WatchlistQuote;
}

/** 按 id 去重（第一条胜出），与 wire 的身份规则一致。 */
function uniqueRows(rows: readonly QuoteReadRow[]): QuoteReadRow[] {
  const seen = new Set<string>();
  const out: QuoteReadRow[] = [];
  for (const row of rows) {
    if (row.id === '' || seen.has(row.id)) continue;
    seen.add(row.id);
    out.push(row);
  }
  return out;
}

function groupRows(
  rows: readonly QuoteReadRow[],
  marketOf?: (venue: string, ticker: string) => string | undefined,
): RowGroup[] {
  const groups = new Map<string, RowGroup>();
  for (const row of rows) {
    // 行在 wire 入口就已经结构化（见 `quoteRowOf`），这里不再拆 id。
    const venue = row.venue.trim();
    if (venue === '') continue;
    const market = row.market ?? marketOf?.(venue, row.ticker);
    const key = `${venue}\u0000${market ?? ''}`;
    let group = groups.get(key);
    if (group === undefined) {
      group = { venue, ...(market === undefined ? {} : { market }), ids: [], targets: [] };
      groups.set(key, group);
    }
    group.ids.push(row.id);
    group.targets.push({
      instrumentId: row.id,
      venue,
      ticker: row.ticker,
      ...(market === undefined ? {} : { market }),
    });
    if (row.market !== undefined) {
      group.markets ??= {};
      group.markets[row.id] = row.market;
    }
  }
  return [...groups.values()];
}

/**
 * 造批量报价服务。
 * @param options - facet 查找、ticker 聚合、端口与时钟。
 * @returns 报价面。
 */
export function createQuoteService(options: QuoteServiceOptions): QuoteService {
  const now = options.now ?? Date.now;
  const cache = new Map<string, Cached>();
  const cacheTtlMs = options.cacheTtlMs ?? 5_000;
  const cacheMaxEntries = options.cacheMaxEntries ?? 256;

  const readRows = async (
    input: readonly QuoteRowInput[],
    readOptions: QuoteServiceReadOptions = {},
  ): Promise<WatchlistQuoteResult> => {
    if (input.length === 0) return { ok: true, quotes: [] };
    /*
     * 唯一的拆串点：结构化字段优先，缺的从 `id` 拆一次。之后的分组、切面请求与
     * 回填只读 `venue`/`ticker`。
     */
    const structured = input.flatMap((row) => {
      const next = quoteRowOf(row);
      return next === undefined ? [] : [next];
    });
    const workspace = readOptions.workspace;
    const ttl = Math.max(cacheTtlMs, (readOptions.refreshSec ?? 5) * 1_000);
    const requested = requestedFields(readOptions.fields);
    const rows: QuoteRow[] = [];
    const unique = uniqueRows(structured);
    const pending = new Set(unique.map((row) => row.id));
    /** 本轮 facet 已证明上游不可用的 id:后面不再逐只票读 bar。 */
    const noFallback = new Set<string>();
    /** 显式 venue 的裸 id:回填 `providerId` 时用,不靠 id 前缀。 */
    const venueById = new Map<string, string>();
    /*
     * 分组之间没有共享状态，上游也彼此独立。串行等待会把首帧拖成
     * 「最慢一家 × 组数」；并发之后首帧只由最慢的一家决定。
     */
    let portPromise: Promise<EgressPort> | undefined;
    const portOf = (): Promise<EgressPort> => (portPromise ??= options.portFor(workspace));

    interface GroupRead {
      readonly group: RowGroup;
      readonly rows: readonly QuoteRow[];
      readonly missing: readonly string[];
      readonly transient: boolean;
    }

    const outcomes = await Promise.all(groupRows(unique, options.marketOf).map(async (group): Promise<GroupRead> => {
      const { venue, market, ids: venueIds, targets } = group;
      const facet = options.facetOf(venue);
      if (facet === undefined) return { group, rows: [], missing: [], transient: false };
      const supported = supportedFields(requested, facet.caps.fields);
      const cacheKey = [workspace ?? '', venue, market ?? '', supported.join(',')].join('\u0000');
      const cached = cache.get(cacheKey);
      if (cached !== undefined && now() - cached.at <= ttl) {
        return { group, rows: pickRows(cached.rows, venueIds), missing: [], transient: false };
      }
      try {
        const port = await portOf();
        const batch = await facet.quote(targets, port, {
          fields: supported,
          ...(group.markets === undefined ? {} : { markets: group.markets }),
        });
        const clean = batch.rows.map((row) => {
          const cells = sanitizeCells(row.cells, supported);
          return cells === undefined ? row : { ...row, cells };
        });
        cache.set(cacheKey, { rows: clean, at: now() });
        return { group, rows: pickRows(clean, venueIds), missing: batch.missing ?? [], transient: false };
      } catch (error) {
        /*
         * 上游不可用时**不再逐只票兜底**:兜底是 N 次 bar 读(日线 + 分钟线),
         * 而 facet 刚挂在同一批上游上,回退链只会把 1 个请求放大成 2N 个。
         * `missing`(结构上没覆盖)仍然兜底 —— 那是「这个源本来就没有」,
         * 与「这个源现在连不上」不是一回事。
         */
        return { group, rows: [], missing: [], transient: isTransientFailure(error) };
      }
    }));

    for (const outcome of outcomes) {
      const { venue, ids: venueIds } = outcome.group;
      for (const id of venueIds) venueById.set(id, venue);
      for (const row of outcome.rows) {
        rows.push(row);
        pending.delete(row.instrumentId);
      }
      for (const id of outcome.missing) pending.add(id);
      if (outcome.transient) {
        for (const id of venueIds) noFallback.add(id);
      }
    }
    while (cache.size > cacheMaxEntries) {
      const oldest = cache.keys().next().value;
      if (oldest === undefined) break;
      cache.delete(oldest);
    }

    if (pending.size > 0) {
      try {
        /*
         * 结构化目标已经在 `unique` 里拆好；兜底只挑还没拿到价的那些，
         * 不再把 id 传下去让聚合器从串里重拆市场段。
         */
        const targets = unique
          .filter((row) => pending.has(row.id))
          .map((row) => ({
            instrumentId: row.id,
            venue: row.venue,
            ticker: row.ticker,
            ...(row.market === undefined ? {} : { market: row.market }),
          }));
        const fallback = await options.aggregator.read(targets, {
          ...(workspace === undefined ? {} : { workspace }),
          ...(noFallback.size === 0 ? {} : { barsFallback: (id: string) => !noFallback.has(id) }),
        });
        for (const row of fallback.rows) {
          if (!pending.has(row.instrumentId)) continue;
          const cells = sanitizeCells(row.cells, requested);
          rows.push(cells === undefined ? { ...row, cells: undefined } : { ...row, cells });
          pending.delete(row.instrumentId);
        }
      } catch {
        // 聚合失败：剩下的 id 留空。
      }
    }

    if (rows.length === 0) {
      return { ok: false, code: 'quote-failed', message: '所有报价源都没有返回这批标的' };
    }
    const at = now();
    const byId = new Map(unique.map((row) => [row.id, row]));
    return {
      ok: true,
      quotes: rows.map((row) => {
        const known = byId.get(row.instrumentId);
        return quoteOf(
          row,
          at,
          venueById.get(row.instrumentId),
          known,
          known === undefined ? undefined : options.identityOf?.(known),
        );
      }),
    };
  };

  return {
    readRows,
    read(ids, readOptions = {}) {
      return readRows(ids.map((id) => ({ id })), {
        ...readOptions,
        fields: [...BASE_QUOTE_FIELDS],
      });
    },
  };
}

/** 按请求顺序挑出这批 id 的行；回包多出来的行不进来。 */
function pickRows(rows: readonly QuoteRow[], wanted: readonly string[]): QuoteRow[] {
  const byId = new Map(rows.map((row) => [row.instrumentId, row]));
  const out: QuoteRow[] = [];
  for (const id of wanted) {
    const row = byId.get(id);
    if (row !== undefined) out.push(row);
  }
  return out;
}

export type { QuoteBatch, QuoteFacet, QuoteRow, TickerAggregator, TickerTarget };
