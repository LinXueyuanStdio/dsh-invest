/**
 * manifest 的 `detail` 切面 → 旧 `DetailProvider` 的投影。
 *
 * 切面只拿 `EgressPort`；旧 provider 还带 `now` / `warn` / `connect`。这里只桥接
 * 出站面，涉及时间与诊断的实现仍留在 provider（切面签名不承诺它们）。
 *
 * @module dsh-invest/host/invest/detail
 */

import type { DetailFacet, VenueManifest } from '../../shared/invest/manifest.ts';
import type { DetailProvider, DetailResult } from '../../shared/detail.ts';
import type { VenueReadHooks } from './venue-health.ts';

/**
 * manifest 投影出的 provider。
 *
 * 比共享契约多一个**宿主私有**的 `requiresApiKey`：它来自 manifest 顶层声明
 * （detail-only 源没有市场可声明），只在 core 的凭据编排里读，不扩张 wire 契约。
 */
export type ProjectedDetailProvider = DetailProvider & {
  readonly requiresApiKey?: boolean;
};

/**
 * 把一个 detail 切面折成旧注册表能收的 provider。
 * @param manifest - 已校验的 manifest。
 * @param facet - 它的 detail 切面。
 * @param hooks - 可选：每次读成功/可重试失败记一笔。
 * @returns `id = <venue>:detail` 的 provider。
 */
export function projectDetail(
  manifest: VenueManifest,
  facet: DetailFacet,
  hooks?: VenueReadHooks,
): ProjectedDetailProvider {
  /**
   * 详情读取的落点：成功、可重试的失败各记一笔。`not-covered` / `bad-args`
   * （`retryable === false`）是调用方给错了标的，不记成 provider 的失败。
   */
  const tracked = <T>(work: () => Promise<DetailResult<T>>) =>
    work().then(
      (result) => {
        if (result.ok) hooks?.success?.(manifest.id);
        else if (result.code !== 'not-covered' && result.code !== 'bad-args' && result.retryable !== false) {
          hooks?.failure?.(manifest.id, new Error(result.message));
        }
        return result;
      },
      (error: unknown) => {
        hooks?.failure?.(manifest.id, error);
        throw error;
      },
    );
  return {
    id: `${manifest.id}:detail`,
    label: manifest.display,
    priority: facet.priority ?? 100,
    // 顶层 `requiresApiKey` 是详情源唯一的声明处（detail-only 源没有市场）。
    ...(manifest.requiresApiKey === true ? { requiresApiKey: true } : {}),
    accepts: (ref) => {
      try {
        // 详情切面认领的是「目标标的」，不是「manifest 自己的市场」：资讯源可以
        // 同时服务多个 venue（空 markets 的 manifest 正是这么用的）。
        return facet.accepts({ venue: ref.venue, symbol: ref.ticker });
      } catch {
        return false;
      }
    },
    ...(facet.news === undefined ? {} : { news: (query, ports) => tracked(() => facet.news!(query, ports)) }),
    ...(facet.announcements === undefined
      ? {}
      : { announcements: (query, ports) => tracked(() => facet.announcements!(query, ports)) }),
    ...(facet.profile === undefined ? {} : { profile: (query, ports) => tracked(() => facet.profile!(query, ports)) }),
    ...(facet.live === undefined ? {} : { live: (section, query, ports, onResult) => facet.live!(section as 'news' | 'announcements' | 'profile', query, ports, onResult) }),
  };
}
