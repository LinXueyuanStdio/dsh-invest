/**
 * manifest 的 `execution` 切面 → 旧 `ExecutorFactory` 的投影。
 *
 * 一个 mode 一个工厂：旧注册表的 id 是 `<mode>:<venue>:<marketType>`。工厂只
 * 转发 scope，不捕获工作区。
 *
 * @module dsh-invest/host/invest/execution
 */

import type { ExecutionFacet, VenueManifest } from '../../shared/invest/manifest.ts';
import { marketKey } from '../../shared/invest/identity.ts';
import type { ExecutorFactory } from '../trading/executors.ts';

/**
 * 把执行切面折成旧执行器工厂。
 * @param manifest - 已校验的 manifest。
 * @param facet - 它的 execution 切面。
 * @returns 每个声明的 mode 一个工厂。
 */
export function projectExecution(
  manifest: VenueManifest,
  facet: ExecutionFacet,
): readonly ExecutorFactory[] {
  const market = manifest.markets[0];
  if (market === undefined) return [];
  const suffix = marketKey(market.family, market.contract);
  if (facet.perMarket === true) {
    if (facet.createIn === undefined) return [];
    return facet.caps.markets.flatMap((market) => (facet.modesFor?.(market) ?? facet.caps.modes).map((mode) => ({
      id: facet.executorId?.(mode, market) ?? `${mode}:${manifest.id}:${market}`,
      venue: manifest.id,
      mode,
      create: (scope) => facet.createIn!(mode, market, scope),
    })));
  }
  return (facet.modesFor?.(suffix) ?? facet.caps.modes).map((mode) => ({
    id: facet.executorId?.(mode, suffix) ?? `${mode}:${manifest.id}:${suffix}`,
    venue: manifest.id,
    mode,
    create: (scope) => facet.create!(mode, scope),
  }));
}
