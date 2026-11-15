/**
 * manifest 投影 → 可过 wire 的元数据。
 *
 * M5 之后没有第二份注册形状：`/sources`、feed、设置页都从 manifest 直接投影。
 * 展示字段只在这里读一次，取数 venue 由 `host/invest/project.ts` 单独生成。
 *
 * @module dsh-invest/host/sources/project
 */

import {
  sanitizePluginIcon,
  type PluginSourceInfo,
  type ProviderVenueCaps,
  type ProviderVenueInfo,
} from '../../shared/sources.ts';
import { normalizeVenueClock } from '../../shared/venue-clock.ts';
import type { Venue } from '../feed/venues.ts';
import type { VenueManifest } from '../../shared/invest/manifest.ts';
import { projectVenueInfo, type VenueCaps } from '../../shared/invest/projection.ts';
import { marketKey } from '../../shared/invest/identity.ts';

/**
 * 去掉 caps 里不能过 wire 的函数。
 *
 * 只剥 `stream.connKey`（host 半的连接账本）；其余字段都是纯数据，逐层复制一份
 * 让 wire 投影与注册快照不共享数组。
 * @param caps - 能力投影。
 * @returns wire 安全的能力投影。
 */
function wireCapsOf(caps: VenueCaps): ProviderVenueCaps {
  const { stream, ...rest } = caps;
  return {
    ...rest,
    ...(stream === undefined
      ? {}
      : {
        stream: {
          channels: [...stream.channels],
          ...(stream.markets === undefined ? {} : { markets: [...stream.markets] }),
          ...(stream.timeframes === undefined ? {} : { timeframes: [...stream.timeframes] }),
          ...(stream.maxSymbolsPerConn === undefined ? {} : { maxSymbolsPerConn: stream.maxSymbolsPerConn }),
          unwatch: stream.unwatch,
        },
      }),
  };
}

/** manifest 的 `markets[].tick` → 每市场 wire 投影。 */
function ticksOf(manifest: VenueManifest): Record<string, { readonly price: number; readonly amount: number }> {
  const ticks: Record<string, { readonly price: number; readonly amount: number }> = {};
  for (const decl of manifest.markets) {
    if (decl.tick === undefined) continue;
    ticks[marketKey(decl.family, decl.contract)] = { ...decl.tick };
  }
  return ticks;
}

/**
 * `Venue` → 可过 wire 的元数据。
 * @param venue - manifest 投影出的取数 venue。
 * @param manifest - 同一份 manifest（展示名与能力来自它）。
 * @param caps - 已补全 `caps.markets` 的能力投影。
 * @param hasStream - 是否声明了 stream 切面。
 * @returns 只含标量与数组的投影。
 */
function venueInfoOf(
  venue: Venue,
  manifest: VenueManifest,
  caps: ProviderVenueCaps,
  hasStream: boolean,
): ProviderVenueInfo {
  const clock = normalizeVenueClock(venue.clock);
  const ticks = ticksOf(manifest);
  const enumerate = venue.symbols !== undefined
    || (venue.symbolsRequest !== undefined && venue.parseSymbols !== undefined);
  return {
    id: venue.id,
    timeframes: [...venue.timeframes],
    maxLimit: venue.maxLimit,
    displayName: { ...manifest.display },
    ...(manifest.marketType === undefined ? {} : { marketType: manifest.marketType }),
    ...(venue.markets === undefined ? {} : { markets: [...venue.markets] }),
    ...(Object.keys(ticks).length === 0 ? {} : { ticks }),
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
    caps,
  };
}

/**
 * manifest → 可过 wire 的源元数据。
 * @param manifest - 已注册（或待注册）的 manifest。
 * @param venue - 取数 venue；detail-only 源为 undefined。
 * @param hasStream - 是否声明了 stream 切面。
 * @returns 只含标量与数组的投影。
 */
export function sourceInfoOf(
  manifest: VenueManifest,
  venue: Venue | undefined,
  hasStream: boolean,
): PluginSourceInfo {
  const icon = sanitizePluginIcon(manifest.icon);
  const caps = venue === undefined ? undefined : wireCapsOf(projectVenueInfo(manifest).caps);
  return {
    id: manifest.id,
    label: { ...manifest.display },
    ...(manifest.description === undefined ? {} : { description: { ...manifest.description } }),
    ...(icon === undefined ? {} : { icon }),
    ...(manifest.links === undefined ? {} : { links: manifest.links.map((link) => ({ ...link })) }),
    ...(manifest.assetClass === undefined ? {} : { assetClass: manifest.assetClass }),
    ...(manifest.marketType === undefined ? {} : { marketType: manifest.marketType }),
    ...(manifest.order === undefined ? {} : { order: manifest.order }),
    ...(manifest.dynamicScreen === true ? { dynamicScreen: true } : {}),
    ...(manifest.defaultInstrument === undefined ? {} : { defaultInstrument: manifest.defaultInstrument }),
    ...(manifest.aliases === undefined ? {} : { aliases: [...manifest.aliases] }),
    ...(venue === undefined || caps === undefined ? {} : { venue: venueInfoOf(venue, manifest, caps, hasStream) }),
  };
}
