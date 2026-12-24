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

/** 源声明的默认标的是否属于这个引导市场。 */
function matchesMarket(
  source: PluginSourceInfo,
  defaultInstrument: NonNullable<PluginSourceInfo['defaultInstrument']>,
  market: OnboardingMarket,
): boolean {
  if (defaultInstrument.region === market) return true;
  if (market === 'crypto') return source.assetClass === 'crypto';
  if (market === 'prediction') return source.assetClass === 'prediction';
  return false;
}

/**
 * 依偏好顺序找第一个有可用默认标的的市场。
 * @param sources - `/sources` 的当前投影（源自身顺序决定同市场的优先级）。
 * @param markets - 用户的常用市场偏好，靠前者优先。
 * @returns 可直接写进 `ChartDocument.instrument` 的结构化标的；没有匹配时 undefined。
 */
export function preferredDefaultInstrument(
  sources: readonly PluginSourceInfo[],
  markets: readonly OnboardingMarket[],
): ChartInstrument | undefined {
  for (const market of markets) {
    for (const source of sources) {
      if (!servesHistoryOf(source)) continue;
      const declared = source.defaultInstrument;
      if (declared === undefined || declared.ticker.trim() === '') continue;
      if (!matchesMarket(source, declared, market)) continue;
      return {
        venue: source.id,
        ticker: declared.ticker,
        ...(declared.market === undefined ? {} : { market: declared.market }),
        ...(declared.region === undefined ? {} : { region: declared.region }),
        ...(source.assetClass === undefined ? {} : { assetClass: source.assetClass }),
      };
    }
  }
  return undefined;
}
