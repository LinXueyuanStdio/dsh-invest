/**
 * 反投影：manifest → 今天 `investSources` 认识的 `SourceRegistration`。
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
import type { SourceRegistration } from '../sources/registry.ts';
import { InvestError } from '../../shared/invest/errors.ts';
import { marketKey, type Adjust } from '../../shared/invest/identity.ts';
import type { MarketDecl, SymbolRow, VenueManifest } from '../../shared/invest/manifest.ts';
import { timeframeOfVela, velaTimeframe } from '../../shared/invest/timeframe.ts';

/** 本版本能反投影的切面。 */
const SUPPORTED_FACETS: readonly string[] = ['catalog', 'history', 'stream'];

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
    ...(row.description === undefined ? {} : { description: row.description }),
    ...(row.type === undefined ? {} : { type: row.type }),
    ...(row.mintick === undefined ? {} : { mintick: row.mintick }),
    ...(market.clock === undefined ? {} : { clock: market.clock }),
  };
}

/**
 * 把一份 manifest 折成旧的注册项。
 * @param manifest - 已通过校验的 manifest（本函数只额外拦 M1 形状限制）。
 * @returns 可以直接交给 `investSources.register` 的一条。
 * @throws {InvestError} 声明了本版本不支持的切面，或声明了多个市场。
 */
export function projectSource(manifest: VenueManifest): SourceRegistration {
  for (const name of Object.keys(manifest.facets)) {
    if (!SUPPORTED_FACETS.includes(name)) {
      throw new InvestError(
        `unsupported facet '${name}'（M1 只支持 catalog / history）`,
        'unsupported-feature',
      );
    }
  }
  const only = manifest.markets[0];
  if (manifest.markets.length !== 1 || only === undefined) {
    throw new InvestError(
      `unsupported manifest: M1 只能投影单市场（收到 ${manifest.markets.length} 个）`,
      'unsupported-feature',
    );
  }
  const market = only;
  const marketId = marketKey(market.family, market.contract);
  const history = manifest.facets.history;
  const catalog = manifest.facets.catalog;

  /*
   * `caps.markets` 是「这个切面覆盖哪些市场」。M1 只投影单市场，所以当 caps 明确
   * 不含它时，这个切面就不该出现在旧 `Venue` 上 —— 否则 `venues()` 说「不支持」，
   * 而 `bars`/`symbols` 照样能取数。
   */
  const historyEnabled = history !== undefined
    && (history.caps.markets === undefined || history.caps.markets.includes(marketId));
  const catalogEnabled = catalog !== undefined
    && (catalog.caps.markets === undefined || catalog.caps.markets.includes(marketId));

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
    id: manifest.id,
    provider: manifest.id,
    timeframes,
    maxLimit: history?.caps.pageSize ?? 5000,
    notCoveredStatus: history?.caps.notCoveredStatus ?? [],
    ...(market.clock === undefined ? {} : { clock: market.clock }),
    accepts: matcherOf(market),
    ...(history === undefined || !historyEnabled
      ? {}
      : {
        bars: async (query: { ticker: string; timeframe: string; from?: number; to?: number; limit?: number }, ports: LegacyPorts) => {
          const timeframe = timeframeOfVela(query.timeframe);
          if (timeframe === undefined) {
            throw new FeedError('bad-args', `不支持的周期 ${String(query.timeframe)}`);
          }
          const page = await history.fetch({
            series: {
              venue: manifest.id,
              family: market.family,
              ...(market.contract === undefined ? {} : { contract: market.contract }),
              symbol: query.ticker,
              timeframe,
              adjust,
            },
            ...(query.from === undefined ? {} : { from: query.from }),
            ...(query.to === undefined ? {} : { to: query.to }),
            ...(query.limit === undefined ? {} : { limit: query.limit }),
          }, { fetchJson: ports.fetchJson });
          return page.bars.map(feedBarOf);
        },
      }),
    ...(catalog === undefined || !catalogEnabled
      ? {}
      : {
        symbols: async (ports: LegacyPorts) => {
          const rows = await catalog.list(marketId, { fetchJson: ports.fetchJson });
          return rows.map((row) => venueSymbolOf(row, market));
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
