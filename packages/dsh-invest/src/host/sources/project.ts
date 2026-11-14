/**
 * manifest 投影 → 可过 wire 的元数据。
 *
 * 这是 M5 后唯一还认识「旧 SourceRegistration 形状」的地方；注册表类已经删除，
 * `/sources`、feed、设置页拿到的都是这份纯数据投影。
 *
 * @module dsh-invest/host/sources/project
 */

import { sanitizePluginIcon, type PluginSourceInfo, type ProviderVenueInfo } from '../../shared/sources.ts';
import { normalizeVenueClock } from '../../shared/venue-clock.ts';
import type { Venue } from '../feed/venues.ts';
import type { SourceRegistration } from './contracts.ts';

/**
 * `Venue` → 可过 wire 的元数据。
 * @param venue - 插件 venue。
 * @param descriptor - 源描述符（展示名等）。
 * @returns 只含标量与数组的投影。
 */
function venueInfoOf(
  venue: Venue,
  descriptor: Omit<PluginSourceInfo, 'venue'>,
  hasStream: boolean,
): ProviderVenueInfo {
  const clock = normalizeVenueClock(venue.clock);
  const enumerate = venue.symbols !== undefined
    || (venue.symbolsRequest !== undefined && venue.parseSymbols !== undefined);
  return {
    id: venue.id,
    timeframes: [...venue.timeframes],
    maxLimit: venue.maxLimit,
    displayName: descriptor.label,
    ...(descriptor.marketType === undefined ? {} : { marketType: descriptor.marketType }),
    ...(venue.markets === undefined ? {} : { markets: [...venue.markets] }),
    ...(venue.defaultMarket === undefined ? {} : { defaultMarket: venue.defaultMarket }),
    ...(venue.requiresApiKey === true ? { requiresApiKey: true } : {}),
    ...(clock === undefined ? {} : { clock }),
    ...(venue.symbolIcon === undefined || venue.symbolIcon.trim() === ''
      ? {}
      : { symbolIcon: venue.symbolIcon }),
    /*
     * `symbolInfo` 不能只看目录:长桥没有目录,但 `clockOf` 能回答「这个标的的
     * 时区/时段」,而 Vela 的 session 功能只认 `getSymbolInfo()` 的返回值。
     */
    capabilities: {
      enumerate,
      stream: hasStream,
      symbolInfo: enumerate || clock !== undefined || venue.clockOf !== undefined,
    },
  };
}

/**
 * 注册项 → 可过 wire 的元数据。
 * @param source - 描述符 + 可选 venue。
 * @returns 只含标量与数组的投影。
 */
export function sourceInfoOf(source: SourceRegistration, hasStream = false): PluginSourceInfo {
  const { descriptor, venue } = source;
  const { icon: rawIcon, ...rest } = descriptor;
  const icon = sanitizePluginIcon(rawIcon);
  return {
    ...rest,
    id: descriptor.id.trim(),
    ...(icon === undefined ? {} : { icon }),
    ...(venue === undefined
      ? {}
      : { venue: venueInfoOf(venue, descriptor, hasStream) }),
  };
}

/** 造一个注册表。 */
