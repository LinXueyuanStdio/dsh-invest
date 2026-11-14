/**
 * manifest 的 `detail` 切面 → 旧 `DetailProvider` 的投影。
 *
 * 切面只拿 `EgressPort`；旧 provider 还带 `now` / `warn` / `connect`。这里只桥接
 * 出站面，涉及时间与诊断的实现仍留在 provider（切面签名不承诺它们）。
 *
 * @module dsh-invest/host/invest/detail
 */

import type { DetailFacet, VenueManifest } from '../../shared/invest/manifest.ts';
import type { DetailProvider } from '../../shared/detail.ts';

/**
 * 把一个 detail 切面折成旧注册表能收的 provider。
 * @param manifest - 已校验的 manifest。
 * @param facet - 它的 detail 切面。
 * @returns `id = <venue>:detail` 的 provider。
 */
export function projectDetail(manifest: VenueManifest, facet: DetailFacet): DetailProvider {
  return {
    id: `${manifest.id}:detail`,
    label: manifest.display,
    priority: facet.priority ?? 100,
    accepts: (ref) => {
      try {
        // 详情切面认领的是「目标标的」，不是「manifest 自己的市场」：资讯源可以
        // 同时服务多个 venue（空 markets 的 manifest 正是这么用的）。
        return facet.accepts({ venue: ref.venue, symbol: ref.ticker });
      } catch {
        return false;
      }
    },
    ...(facet.news === undefined ? {} : { news: (query, ports) => facet.news!(query, ports) }),
    ...(facet.profile === undefined ? {} : { profile: (query, ports) => facet.profile!(query, ports) }),
    ...(facet.depth === undefined ? {} : { depth: (query, ports) => facet.depth!(query, ports) }),
    ...(facet.live === undefined ? {} : { live: (section, query, ports, onResult) => facet.live!(section, query, ports, onResult) }),
  };
}
