/**
 * 合并读模型：`ctx.invest` 的投影 + 迁移期直接注册的源，在 Router 眼里是同一张表。
 *
 * 这一层只做**选源**，不做取数、不碰网络:
 *  - `list()/venues()` 直接读 manifest 投影；
 *  - `resolveHistory(instrument, velaTimeframe)` 按 `VENUE:` 前缀、`accepts`
 *    与 `timeframes` 选出唯一一个 venue；
 *  - `resolveCatalog(venueId?)` 只留能枚举标的的 venue。
 *
 * 它不缓存:注册/替换/撤销会让注册表 revision 变化，下一次读就能看到新投影。
 * 缓存（湖、单飞、热窗口）属于 Router/数据面，不在这里。
 *
 * @module dsh-invest/host/invest/directory
 */

import type { PluginSourceInfo } from '../../shared/sources.ts';
import type { Venue } from '../feed/venues.ts';
import type { InvestSourcesRegistry } from '../sources/contracts.ts';
import { parseInstrument, type MarketKey } from '../../shared/invest/identity.ts';
import { timeframeOfVela } from '../../shared/invest/timeframe.ts';

/** `resolveHistory` 的结果:显式区分「没有源」与「源不支持这个周期」。 */
export type HistoryResolution =
  | { readonly kind: 'ok'; readonly venue: Venue }
  | { readonly kind: 'no-venue' }
  | { readonly kind: 'no-timeframe'; readonly venue: Venue };

/** `resolveQuote` 的结果。 */
export type QuoteResolution =
  | { readonly kind: 'ok'; readonly venue: Venue }
  | { readonly kind: 'no-venue' };

/** Router 读的合并目录。 */
export interface InvestDirectory {
  /**
   * 把 `VENUE:TICKER` 归一成当前身份（旧 venue id → 当前 venue + 市场后缀）。
   * @param instrument - 用户/文档里的写法。
   */
  resolveInstrument?(instrument: string): {
    readonly venue: Venue;
    readonly ticker: string;
    readonly market?: MarketKey;
  } | undefined;
  /** 合并后的元数据（直接注册 + `ctx.invest` 投影）。 */
  list(): readonly PluginSourceInfo[];
  /** 合并后的 venue（带函数，host-only）。 */
  venues(): readonly Venue[];
  /** 合并后的推送描述（M2 还没有 stream 切面，通常为空）。 */
  /** 注册表签名；投影/直接注册变化都会让字符串变化。 */
  revision(): string;
  /**
   * 为一个 `instrument + Vela 周期` 选 venue。
   * @param instrument - `VENUE:TICKER` 或裸 ticker。
   * @param vela - Vela 周期（`'D'` / `'W'` / `'M'` / `'60'` …），已由调用方翻译。
   */
  resolveHistory(instrument: string, vela: string): HistoryResolution;
  /**
   * 能枚举标的的 venue；`venueId` 给了就只留那一个（不存在时返回空）。
   * @param venueId - 可选的 venue id。
   */
  resolveCatalog(venueId?: string, market?: MarketKey): readonly Venue[];
  /**
   * 为一个 `instrument` 选报价源（没有周期轴）。
   * @param instrument - `VENUE:TICKER` 或裸 ticker。
   */
  resolveQuote(instrument: string): QuoteResolution;
}

/** 这个 venue 能不能枚举标的。 */
function enumerates(venue: Venue): boolean {
  return venue.symbols !== undefined
    || (venue.symbolsRequest !== undefined && venue.parseSymbols !== undefined);
}

/**
 * 造一个合并目录。
 * @param sources - 注册表（内部已经是直接注册 + `ctx.invest` 投影的合并视图）。
 * @returns 只读目录。
 */
export function createInvestDirectory(
  sources: InvestSourcesRegistry,
  options: {
    readonly revision?: () => number;
    /** 旧 venue id → 当前身份；迁移期读旧文档用。 */
    readonly aliases?: () => Readonly<Record<string, {
      readonly venue: string;
      readonly market: MarketKey;
      readonly symbolSuffix?: string;
    }>>;
  } = {},
): InvestDirectory {
  const allVenues = (): readonly Venue[] => sources.venues();
  const resolve = (instrument: string) => {
    const parsed = parseInstrument(instrument);
    if (parsed === undefined) {
      const ticker = instrument.trim();
      return ticker === '' ? undefined : { venue: undefined, ticker, market: undefined };
    }
    const alias = options.aliases?.()[parsed.venue];
    const ticker = alias?.symbolSuffix !== undefined && !parsed.symbol.endsWith(alias.symbolSuffix)
      ? `${parsed.symbol}${alias.symbolSuffix}`
      : parsed.symbol;
    return {
      venue: alias?.venue ?? parsed.venue,
      ticker,
      ...(alias === undefined ? {} : { market: alias.market }),
    };
  };
  return {
    list: () => sources.list(),
    venues: allVenues,
    revision: () => String(options.revision?.() ?? 0),

    resolveInstrument(instrument) {
      const resolved = resolve(instrument);
      if (resolved === undefined) return undefined;
      const candidates = resolved.venue === undefined
        ? allVenues()
        : allVenues().filter((venue) => venue.id === resolved.venue);
      const venue = candidates.find((one) => one.accepts?.(resolved.ticker) ?? true);
      return venue === undefined
        ? undefined
        : { venue, ticker: resolved.ticker, ...(resolved.market === undefined ? {} : { market: resolved.market }) };
    },

    resolveHistory(instrument, vela) {
      const resolved = resolve(instrument);
      const ticker = resolved?.ticker ?? instrument.trim();
      const candidates = resolved?.venue === undefined
        ? allVenues()
        : allVenues().filter((venue) => venue.id === resolved!.venue);
      const accepting = candidates.filter((venue) => venue.accepts?.(ticker) ?? true);
      if (accepting.length === 0) return { kind: 'no-venue' };
      const resolution = timeframeOfVela(vela);
      const exact = accepting.find((venue) => {
        const caps = venue.caps?.history?.timeframes;
        if (caps === undefined) return venue.timeframes.includes(vela);
        return resolution !== undefined && caps.includes(resolution);
      });
      if (exact !== undefined) return { kind: 'ok', venue: exact };
      return { kind: 'no-timeframe', venue: accepting[0]! };
    },

    resolveQuote(instrument) {
      const resolved = resolve(instrument);
      const ticker = resolved?.ticker ?? instrument.trim();
      const candidates = resolved?.venue === undefined
        ? allVenues()
        : allVenues().filter((venue) => venue.id === resolved!.venue);
      const match = candidates.find((venue) => venue.accepts?.(ticker) ?? true);
      return match === undefined ? { kind: 'no-venue' } : { kind: 'ok', venue: match };
    },

    resolveCatalog(venueId, market) {
      const requested = venueId === undefined ? undefined : resolve(venueId)?.venue ?? venueId;
      return allVenues().filter((venue) => {
        if (requested !== undefined && venue.id !== requested) return false;
        if (!enumerates(venue)) return false;
        // manifest 投影带 caps 时先按市场筛，避免为不覆盖的市场白打一次目录。
        const covered = venue.caps?.catalog?.markets;
        return market === undefined || covered === undefined || covered.includes(market);
      });
    },
  };
}
