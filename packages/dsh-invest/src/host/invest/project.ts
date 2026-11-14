/**
 * 反投影：manifest → 今天 `ctx.invest` 认识的 `SourceRegistration`。
 *
 * 这是 M1 的全部分量所在：核心内部仍然维护旧的 `Venue` / `SourceRegistration`，
 * 但它们不再由 provider 手写，而是由一份 manifest 生成。消费者（`/data/*`、
 * 图表、设置页）一行不改，注册面却已经只剩 `ctx.invest`。
 *
 * 两条 M1 限制，都是旧 `Venue` 形状决定的，不是偷懒:
 *  - 只能单市场（旧 `Venue` 没有 market 轴）；
 *  - 只能 `catalog` / `history`（`stream` 需要 Hub、`lake` / `execution` /
 *    `detail` 各自的生命周期尚未接入）。
 *
 * @module dsh-invest/host/invest/project
 */

import { FeedError, type FeedBar, type FetchJson, type Venue, type VenueSymbol } from '../feed/index.ts';
import type { SourceRegistration } from '../sources/contracts.ts';
import { InvestError } from '../../shared/invest/errors.ts';
import { marketKey, type Adjust } from '../../shared/invest/identity.ts';
import { projectVenueInfo } from '../../shared/invest/projection.ts';
import type { MarketDecl, SymbolRow, VenueManifest } from '../../shared/invest/manifest.ts';
import { timeframeOfVela, velaTimeframe } from '../../shared/invest/timeframe.ts';

/** 本版本能反投影的切面。 */
const SUPPORTED_FACETS: readonly string[] = ['catalog', 'history', 'snapshot', 'stream', 'detail', 'lake', 'execution'];

/** 旧 `Venue` 的 `bars` 需要的端口形状。 */
type LegacyPorts = { readonly fetchJson: FetchJson };

/** 一个市场的标的判定（`Venue.accepts` 的来源）。 */
function matcherOf(market: MarketDecl): (ticker: string) => boolean {
  const grammar = market.symbols;
  if ('matches' in grammar) return (ticker) => grammar.matches(ticker);
  const allowed = new Set(grammar);
  return (ticker) => allowed.has(ticker);
}

/** `Bar` → 旧 `FeedBar`（`eventTime` → `time`）。 */
function feedBarOf(bar: {
  readonly eventTime: number;
  readonly open: number;
  readonly high: number;
  readonly low: number;
  readonly close: number;
  readonly volume?: number;
  readonly amount?: number;
}): FeedBar {
  return {
    time: bar.eventTime,
    open: bar.open,
    high: bar.high,
    low: bar.low,
    close: bar.close,
    ...(bar.volume === undefined ? {} : { volume: bar.volume }),
    ...(bar.amount === undefined ? {} : { quoteVolume: bar.amount }),
  };
}

/** `SymbolRow` → 旧 `VenueSymbol`（时钟随市场带上）。 */
function venueSymbolOf(row: SymbolRow, market: MarketDecl): VenueSymbol {
  return {
    ticker: row.ticker,
    market: marketKey(market.family, market.contract),
    ...(row.description === undefined ? {} : { description: row.description }),
    ...(row.type === undefined ? {} : { type: row.type }),
    ...(row.mintick === undefined ? {} : { mintick: row.mintick }),
    ...(market.clock === undefined ? {} : { clock: market.clock }),
  };
}

/**
 * 把一份 manifest 折成旧的注册项。
 * @param manifest - 已通过校验的 manifest（本函数只额外拦 M1 形状限制）。
 * @returns 可以直接交给核心读面的注册项。
 * @throws {InvestError} 声明了本版本不支持的切面，或声明了多个市场。
 */
export function projectSource(manifest: VenueManifest): SourceRegistration {
  for (const name of Object.keys(manifest.facets)) {
    if (!SUPPORTED_FACETS.includes(name)) {
      throw new InvestError(
        `unsupported facet '${name}'（M1 支持 catalog / history / snapshot / stream / detail / lake / execution）`,
        'unsupported-feature',
      );
    }
  }
  if (manifest.markets.length === 0) {
    throw new InvestError('unsupported manifest: 没有声明任何市场', 'invalid-manifest');
  }
  /** 每个市场的键与筛子；投影期只算一次。 */
  const entries = manifest.markets.map((market) => ({
    market,
    id: marketKey(market.family, market.contract),
    matcher: matcherOf(market),
  }));
  const marketIds = entries.map((entry) => entry.id);
  const history = manifest.facets.history;
  const catalog = manifest.facets.catalog;
  const snapshot = manifest.facets.snapshot;

  /*
   * 旧 `Venue` 只有一个 `clock`。只有所有市场声明了**完全相同**的时钟才保留；
   * 一个缺失或不同就省略 —— 猜一个会让别的市场在错误的时段里开市。
   */
  const clock = (() => {
    const first = entries[0]?.market.clock;
    if (first === undefined) return undefined;
    const key = JSON.stringify(first);
    return entries.every((entry) => JSON.stringify(entry.market.clock) === key) ? first : undefined;
  })();

  /*
   * `caps.markets` 是「这个切面覆盖哪些市场」。M1 只投影单市场，所以当 caps 明确
   * 不含它时，这个切面就不该出现在旧 `Venue` 上 —— 否则 `venues()` 说「不支持」，
   * 而 `bars`/`symbols` 照样能取数。
   */
  const historyIds = history === undefined ? [] : (history.caps.markets ?? marketIds);
  const historyEnabled = history !== undefined && historyIds.some((id) => marketIds.includes(id));
  const catalogIds = catalog === undefined ? [] : (catalog.caps.markets ?? marketIds);
  const catalogEnabled = catalog !== undefined && catalogIds.some((id) => marketIds.includes(id));
  const snapshotIds = snapshot === undefined ? [] : (snapshot.caps.markets ?? marketIds);
  const snapshotEnabled = snapshot !== undefined && snapshotIds.some((id) => marketIds.includes(id));

  const timeframes = !historyEnabled || history === undefined
    ? []
    : history.caps.timeframes.flatMap((timeframe) => {
      const vela = velaTimeframe(timeframe);
      return vela === undefined ? [] : [vela];
    });
  /*
   * 旧 `Venue` 没有 adjust 轴：它拿到什么就画什么。所以投影挑 manifest 的默认值 ——
   * 有 `'none'` 就用它（未复权是旧行为），否则用声明的第一档（东财这类只有 qfq 的
   * 源）。真正的「按查询选复权」由 Router 的 `SeriesKey.adjust` 承担，等 M2 接上。
   */
  const adjust: Adjust = historyEnabled && history !== undefined
    ? (history.caps.adjust.includes('none') ? 'none' : (history.caps.adjust[0] ?? 'none'))
    : 'none';

  const classify = history?.classifyError;
  const venue: Venue = {
    caps: projectVenueInfo(manifest).caps,
    id: manifest.id,
    provider: manifest.id,
    timeframes,
    maxLimit: history?.caps.pageSize ?? 5000,
    notCoveredStatus: history?.caps.notCoveredStatus ?? [],
    ...(clock === undefined ? {} : { clock }),
    accepts: (ticker) => entries.some((entry) => entry.matcher(ticker)),
    ...(history === undefined || !historyEnabled
      ? {}
      : {
        bars: async (query: { ticker: string; timeframe: string; from?: number; to?: number; limit?: number; session?: 'regular' | 'extended'; credentials?: Readonly<Record<string, string>> }, ports: LegacyPorts) => {
          const timeframe = timeframeOfVela(query.timeframe);
          if (timeframe === undefined) {
            throw new FeedError('bad-args', `不支持的周期 ${String(query.timeframe)}`);
          }
          /*
           * 旧 `Venue.bars` 只有 ticker，没有市场轴。多市场时必须能唯一确定市场：
           * 0 个 → not-covered；>1 个 → bad-args（绝不猜第一个）。
           */
          const matches = entries.filter((entry) => entry.matcher(query.ticker));
          if (matches.length === 0) {
            throw new FeedError('not-covered', `${query.ticker} 不在 ${manifest.id} 的任何市场里`);
          }
          if (matches.length > 1) {
            throw new FeedError('bad-args', `${query.ticker} 同时匹配 ${matches.length} 个市场，无法从旧接口确定`);
          }
          const chosen = matches[0]!;
          const page = await history.fetch({
            series: {
              venue: manifest.id,
              family: chosen.market.family,
              ...(chosen.market.contract === undefined ? {} : { contract: chosen.market.contract }),
              symbol: query.ticker,
              timeframe,
              adjust,
            },
            ...(query.from === undefined ? {} : { from: query.from }),
            ...(query.to === undefined ? {} : { to: query.to }),
            ...(query.limit === undefined ? {} : { limit: query.limit }),
            ...(query.session === undefined ? {} : { session: query.session }),
            ...(query.credentials === undefined ? {} : { credentials: query.credentials }),
          }, { fetchJson: ports.fetchJson });
          return page.bars.map(feedBarOf);
        },
      }),
    ...(catalog === undefined || !catalogEnabled
      ? {}
      : {
        symbols: async (ports: LegacyPorts) => {
          const covered = entries.filter((entry) => catalogIds.includes(entry.id));
          const seen = new Set<string>();
          const out: VenueSymbol[] = [];
          for (const entry of covered) {
            const rows = await catalog.list(entry.id, { fetchJson: ports.fetchJson });
            for (const row of rows) {
              // 旧 `VenueSymbol` 只有 ticker，没有市场轴；重复时保留先声明的那一行。
              if (seen.has(row.ticker)) continue;
              seen.add(row.ticker);
              out.push(venueSymbolOf(row, entry.market));
            }
          }
          return out;
        },
      }),
    ...(snapshot === undefined || !snapshotEnabled
      ? {}
      : {
        tickersRead: async (ports: LegacyPorts) => {
          const page = await snapshot.read({ fetchJson: ports.fetchJson });
          return {
            tickers: page.tickers.map((ticker) => ({ ...ticker })),
            asOf: page.asOf,
          };
        },
      }),
    ...(classify === undefined
      ? {}
      : { classifyError: (error: unknown) => classify(error) }),
  };

  return {
    descriptor: {
      id: manifest.id,
      label: manifest.display,
      ...(manifest.description === undefined ? {} : { description: manifest.description }),
      ...(manifest.icon === undefined ? {} : { icon: manifest.icon }),
      ...(manifest.links === undefined ? {} : { links: manifest.links }),
      ...(manifest.assetClass === undefined ? {} : { assetClass: manifest.assetClass }),
      ...(manifest.marketType === undefined ? {} : { marketType: manifest.marketType }),
      ...(manifest.order === undefined ? {} : { order: manifest.order }),
      ...(manifest.dynamicScreen === true ? { dynamicScreen: true } : {}),
      ...(manifest.defaultInstrument === undefined ? {} : { defaultInstrument: manifest.defaultInstrument }),
      ...(manifest.aliases === undefined ? {} : { aliases: manifest.aliases }),
    },
    venue,
  };
}
