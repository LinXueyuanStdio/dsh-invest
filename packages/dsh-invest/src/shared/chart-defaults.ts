/**
 * 按引导里的市场偏好选新图的默认标的。
 *
 * 标的必须来自数据源自己声明的 `defaultInstrument`；这里只回答「哪条源的默认
 * 标的匹配这个市场」，不猜交易所、代码或市场轴。
 *
 * @module dsh-invest/shared/chart-defaults
 */

import type { ChartInstrument } from './document.ts';
import type { OnboardingMarket } from './onboarding.ts';
import type { PluginSourceInfo } from './sources.ts';

/** 源是否真的能画图（有历史行情，而不是只有目录或详情）。 */
function servesHistoryOf(source: PluginSourceInfo): boolean {
  const venue = source.venue;
  if (venue === undefined) return false;
  return venue.caps === undefined ? venue.timeframes.length > 0 : venue.caps.history !== undefined;
}

/**
 * 每个引导市场可用的源类别，按优先级排列。
 *
 * A 股优先股票源、其次场内基金；指数与期货不能替用户选成默认。没有资产类别
 * 声明的旧源只能在最后兜底。
 */
const MARKET_ASSET_CLASSES: Readonly<Partial<Record<OnboardingMarket, readonly (string | undefined)[]>>> = {
  cn: ['equity', 'etf', undefined],
  us: ['equity', undefined],
  hk: ['equity', undefined],
  crypto: ['crypto', undefined],
  prediction: ['prediction', undefined],
};

function orderedSources(sources: readonly PluginSourceInfo[]): PluginSourceInfo[] {
  return [...sources].sort((left, right) => {
    const leftOrder = left.order ?? Number.POSITIVE_INFINITY;
    const rightOrder = right.order ?? Number.POSITIVE_INFINITY;
    return leftOrder === rightOrder ? 0 : leftOrder - rightOrder;
  });
}

function declaredInstrument(source: PluginSourceInfo): ChartInstrument | undefined {
  const instrument = source.defaultInstrument;
  if (instrument === undefined || instrument.ticker.trim() === '' || !servesHistoryOf(source)) return undefined;
  return {
    venue: source.id,
    ticker: instrument.ticker,
    ...(instrument.market === undefined ? {} : { market: instrument.market }),
    ...(instrument.region === undefined ? {} : { region: instrument.region }),
    ...(source.assetClass === undefined ? {} : { assetClass: source.assetClass }),
  };
}

/** 从调用方可用的源中，按声明顺序选第一个能画图的默认标的。 */
export function defaultInstrumentOf(sources: readonly PluginSourceInfo[]): ChartInstrument | undefined {
  for (const source of orderedSources(sources)) {
    const instrument = declaredInstrument(source);
    if (instrument !== undefined) return instrument;
  }
  return undefined;
}

/** 默认标的的候选过滤条件。 */
export interface PreferredDefaultInstrumentOptions {
  /** 当前这个源是否真的可用；缺省只认无需凭据的源。 */
  readonly available?: (source: PluginSourceInfo) => boolean;
}

/** 源声明的默认标的是否属于这个引导市场（资产类别已由外层按优先级筛选）。 */
function matchesMarket(
  source: PluginSourceInfo,
  defaultInstrument: ChartInstrument,
  market: OnboardingMarket,
): boolean {
  if (market === 'crypto') return source.assetClass === 'crypto' || defaultInstrument.region === 'crypto';
  if (market === 'prediction') return source.assetClass === 'prediction' || defaultInstrument.region === 'prediction';
  return defaultInstrument.region === market;
}

/**
 * 依偏好顺序找第一个有可用默认标的的市场。
 * @param sources - `/sources` 的当前投影；同市场按源声明的 `order` 排列。
 * @param markets - 用户的常用市场偏好，靠前者优先。
 * @param options - 可选的可用性过滤。
 * @returns 可直接写进 `ChartDocument.instrument` 的结构化标的；没有匹配时 undefined。
 */
export function preferredDefaultInstrument(
  sources: readonly PluginSourceInfo[],
  markets: readonly OnboardingMarket[],
  options: PreferredDefaultInstrumentOptions = {},
): ChartInstrument | undefined {
  const ordered = orderedSources(sources);
  for (const market of markets) {
    for (const assetClass of MARKET_ASSET_CLASSES[market] ?? [undefined]) {
      for (const source of ordered) {
        if (source.assetClass !== assetClass) continue;
        const available = options.available === undefined
          ? source.venue?.requiresApiKey !== true
          : options.available(source);
        if (!available) continue;
        const instrument = declaredInstrument(source);
        if (instrument !== undefined && matchesMarket(source, instrument, market)) return instrument;
      }
    }
  }
  return undefined;
}
