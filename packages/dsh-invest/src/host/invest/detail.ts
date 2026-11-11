/**
 * manifest 的 `detail` 切面 → 旧 `DetailProvider` 的投影。
 *
 * 切面只拿 `EgressPort`；旧 provider 还带 `now` / `warn` / `connect`。这里只桥接
 * 出站面，涉及时间与诊断的实现仍留在 provider（切面签名不承诺它们）。
 *
 * @module dsh-invest/host/invest/detail
 */

import type { DetailFacet, VenueManifest } from '../../shared/invest/manifest.ts';
import type { DetailPorts, DetailProvider } from '../../shared/detail.ts';

/**
 * 把一个 detail 切面折成旧注册表能收的 provider。
 * @param manifest - 已校验的 manifest。
 * @param facet - 它的 detail 切面。
 * @returns `id = <venue>:detail` 的 provider。
 */
export function projectDetail(manifest: VenueManifest, facet: DetailFacet): DetailProvider {
  const portsOf = (ports: DetailPorts): { fetchJson: DetailPorts['fetchJson'] } => ({
    fetchJson: ports.fetchJson,
  });
  return {
    id: `${manifest.id}:detail`,
    label: manifest.display,
    priority: facet.priority ?? 100,
    accepts: (ref) => {
      const [market] = manifest.markets;
      if (market === undefined) return false;
      try {
        return facet.accepts({
          venue: manifest.id,
          family: market.family,
          ...(market.contract === undefined ? {} : { contract: market.contract }),
          symbol: ref.ticker,
        });
      } catch {
        return false;
      }
    },
    ...(facet.news === undefined
      ? {}
      : { news: (query, ports) => facet.news!(query, portsOf(ports)) }),
    ...(facet.profile === undefined
      ? {}
      : { profile: (query, ports) => facet.profile!(query, portsOf(ports)) }),
    ...(facet.depth === undefined
      ? {}
      : { depth: (query, ports) => facet.depth!(query, portsOf(ports)) }),
  };
}
