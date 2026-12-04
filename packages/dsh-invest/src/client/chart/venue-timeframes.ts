/**
 * venue 支持的周期表(Vela 写法),供详情页的周期条按源过滤。
 *
 * `/sources` 的 venue 投影声明了 `timeframes`,但这份表只有**主图表页**读过;
 * 用户从自选直接点进详情时,模块级的 `HOST_VENUES_META` 可能还是空的。所以这里
 * 按需读一次并缓存:拿到就按它过滤,拿不到(没有 shell / 请求失败 / 旧宿主)
 * 返回 undefined —— 调用方保留全部档位,这是 fail open,不是把周期条藏起来。
 *
 * 注册回 `registerHostVenue` 是顺手:同一份响应本来就要解析,详情图的 provider
 * 也需要这份元数据(能力/展示名)。
 *
 * @module dsh-invest/client/chart/venue-timeframes
 */

import type { PluginSourceInfo, ProviderVenueInfo } from '../../shared/sources.ts';
import type { StreamChannel } from '../../shared/invest/stream.ts';
import type { VenueClock } from '../../shared/venue-clock.ts';
import { getShell } from '../shell.ts';
import { hostVenueTimeframes, registerHostVenue } from './host-provider.ts';

/** 页面内只读一次 `/sources`;失败时清掉,下一次还能重试。 */
let rows: Promise<readonly PluginSourceInfo[]> | undefined;

/** 读 `/sources`(失败折成空表,不抛给详情页)。 */
function loadSources(locale: 'zh' | 'en'): Promise<readonly PluginSourceInfo[]> {
  if (rows !== undefined) return rows;
  const shell = getShell();
  if (shell === undefined) return Promise.resolve([]);
  const pending = shell.settings.listSources()
    .then((list) => {
      for (const row of list) {
        if (row.venue !== undefined) registerHostVenue(row.venue, locale);
      }
      return list;
    })
    .catch((): readonly PluginSourceInfo[] => {
      // 失败不缓存:代理/宿主刚起来时失败一次,不该让详情页这一辈子都只有全档位。
      if (rows === pending) rows = undefined;
      return [];
    });
  rows = pending;
  return pending;
}

/** `/sources` 的行 → 该 venue 的投影。 */
function venueIn(list: readonly PluginSourceInfo[], venue: string): ProviderVenueInfo | undefined {
  const key = venue.trim().toLowerCase();
  if (key === '') return undefined;
  return list.find((row) => (row.venue?.id ?? row.id).trim().toLowerCase() === key)?.venue;
}

/** `/sources` 的行 → 该 venue 的周期表。 */
function timeframesIn(list: readonly PluginSourceInfo[], venue: string): readonly string[] | undefined {
  const timeframes = venueIn(list, venue)?.timeframes;
  return timeframes !== undefined && timeframes.length > 0 ? timeframes : undefined;
}

/**
 * 取一个 venue 支持的周期。
 * @param venue - provider/venue id(大小写不敏感)。
 * @param locale - 展示名用哪种语言登记(与页面一致)。
 * @returns Vela 写法的周期表;未知时 undefined。
 */
export async function venueTimeframesOf(
  venue: string,
  locale: 'zh' | 'en',
): Promise<readonly string[] | undefined> {
  const known = hostVenueTimeframes(venue);
  if (known !== undefined && known.length > 0) return known;
  return timeframesIn(await loadSources(locale), venue);
}

/**
 * 取一个 venue 的完整投影（时钟/通道/周期都在里面）。
 * @param venue - venue id。
 * @param locale - 登记展示名用的语言。
 * @returns 投影；没有/旧宿主/失败时 undefined。
 */
export async function venueInfoOf(
  venue: string,
  locale: 'zh' | 'en',
): Promise<ProviderVenueInfo | undefined> {
  return venueIn(await loadSources(locale), venue);
}

/**
 * 取一个 venue 的时钟（分时的会话窗口/缓存键用）。
 * @param venue - venue id。
 * @param locale - 登记展示名用的语言。
 * @returns 时钟；没有时 undefined（分时不适用）。
 */
export async function venueClockOf(
  venue: string,
  locale: 'zh' | 'en',
): Promise<VenueClock | undefined> {
  return (await venueInfoOf(venue, locale))?.clock;
}

/**
 * 取一个 venue 声明了哪些实时通道（分时选 bars/ticker 用）。
 * @param venue - venue id。
 * @param locale - 登记展示名用的语言。
 * @returns 通道表；没有投影时 undefined（旧宿主：调用方按 capabilities 粗判）。
 */
export async function venueStreamChannelsOf(
  venue: string,
  locale: 'zh' | 'en',
): Promise<readonly StreamChannel[] | undefined> {
  return (await venueInfoOf(venue, locale))?.caps?.stream?.channels;
}
