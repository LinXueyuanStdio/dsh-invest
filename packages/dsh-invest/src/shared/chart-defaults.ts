/**
 * 按引导里的市场偏好选新图的默认标的。
 *
 * 标的必须来自 provider 声明的 `defaultInstrument`。建图时先按常用市场匹配，
 * 没有匹配才按声明的顺序兜底。
 *
 * @module dsh-invest/shared/chart-defaults
 */

import { DEFAULT_CHART_DOCUMENT, type ChartInstrument } from './document.ts';
import type { OnboardingMarket } from './onboarding.ts';
import type { PluginSourceInfo } from './sources.ts';

/** 源是否真的能画图（有历史行情，而不是只有目录或详情）。 */
function servesHistoryOf(source: PluginSourceInfo): boolean {
  const venue = source.venue;
  if (venue === undefined || venue.timeframes.length === 0) return false;
  return venue.caps === undefined || venue.caps.history !== undefined;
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

/** 没有匹配偏好时，按 provider 声明的 order 取第一个可画的默认标的。 */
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

function withoutCredentials(source: PluginSourceInfo): boolean {
  return source.venue?.requiresApiKey !== true;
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
  if (markets.length === 0) return undefined;
  const available = options.available ?? withoutCredentials;
  const ordered = orderedSources(sources);
  for (const market of markets) {
    for (const assetClass of MARKET_ASSET_CLASSES[market] ?? [undefined]) {
      for (const source of ordered) {
        if (source.assetClass !== assetClass || !available(source)) continue;
        const instrument = declaredInstrument(source);
        if (instrument !== undefined && matchesMarket(source, instrument, market)) return instrument;
      }
    }
  }
  return undefined;
}

/** 一次选择的结果。pending 表示尚未匹配用户偏好。 */
export interface ChartDefaults {
  readonly instrument: ChartInstrument;
  readonly timeframe: string;
  readonly pending: boolean;
}

/** 新图优先匹配常用市场；无匹配才用提供方声明的默认标的。 */
export function chartDefaultsOf(
  sources: readonly PluginSourceInfo[],
  markets: readonly OnboardingMarket[],
  options: PreferredDefaultInstrumentOptions = {},
): ChartDefaults | undefined {
  const preferred = preferredDefaultInstrument(sources, markets, options);
  const instrument = preferred ?? defaultInstrumentOf(sources.filter(options.available ?? withoutCredentials));
  if (instrument === undefined) return undefined;
  const frames = sources.find((source) => source.id === instrument.venue)?.venue?.timeframes ?? [];
  const timeframe = frames.includes(DEFAULT_CHART_DOCUMENT.timeframe) ? DEFAULT_CHART_DOCUMENT.timeframe : frames[0];
  if (timeframe === undefined) return undefined;
  return { instrument, timeframe, pending: preferred === undefined };
}
