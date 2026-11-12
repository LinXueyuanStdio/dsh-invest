/**
 * `ctx.invest` → 旧读面（`list/venues/streams/signature`）的只读适配器。
 *
 * M5 之后没有「直接注册的数据源」了：所有源都是 manifest。核心还保留这层适配器，
 * 是因为 `/data`、HostFeed、settings 仍按旧接口读；它不再持有任何表。
 *
 * @module dsh-invest/host/sources/runtime
 */

import type { StreamFacet, VenueManifest } from '../../shared/invest/manifest.ts';
import type { InvestRuntime } from '../invest/runtime.ts';
import type { InvestSourcesRegistry, SourceRegistration } from './registry.ts';

/**
 * 包一层 runtime，只暴露旧读面。
 * @param runtime - manifest 注册运行时。
 * @returns 只读的 `InvestSourcesRegistry`。
 */
export function createRuntimeSources(runtime: InvestRuntime): InvestSourcesRegistry {
  return {
    register(): () => void {
      throw new Error('investSources 已退役：请用 ctx.invest.provideVenue/provideVenues 注册 manifest');
    },
    list: () => runtime.legacySources().map((source) => source.descriptor),
    venues: () => runtime.legacySources().flatMap((source) => source.venue === undefined ? [] : [source.venue]),
    streams: () => runtime.legacySources().flatMap((source) => source.stream === undefined ? [] : [source.stream]),
    signature: () => String(runtime.revision()),
    attach(): void {
      throw new Error('investSources 已退役：不再接受投影 attach');
    },
    directEntries: () => [],
  };
}
