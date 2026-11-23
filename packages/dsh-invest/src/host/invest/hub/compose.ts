/**
 * 把 provider 的 `stream` 切面与宿主的退化切面（盘口）合成一个。
 *
 * Hub 只认 `streamOf(venue)` 一个切面；一个 venue 的实现可能一半来自 provider
 * （bars 的 WS），一半来自宿主（detail depth 的轮询/推送）。合成的判据只有
 * `caps.channels` 与 `connKey`：每个通道必须落到**唯一**一个实现上，否则一条
 * slot 会把两种帧混在一起。
 *
 * @module dsh-invest/host/invest/hub/compose
 */

import { FeedError } from '../../feed/index.ts';
import type { StreamFacet } from '../../../shared/invest/manifest.ts';
import type { StreamSpec } from '../../../shared/invest/stream.ts';

/**
 * 合成两个切面。
 *
 * `primary` 优先：它声明了的通道一律走它；只有它没声明的通道才落到 `fallback`。
 * 两者都不支持的 spec 由 `connect` 拒绝（Hub 的订阅入口已经按 caps 挡过一次，
 * 这里只是防御）。
 * @param primary - provider 的切面。
 * @param fallback - 宿主的退化切面。
 * @returns 合成切面。
 */
export function composeStreamFacets(primary: StreamFacet, fallback: StreamFacet): StreamFacet {
  const channels = [...primary.caps.channels];
  for (const channel of fallback.caps.channels) {
    if (!channels.includes(channel)) channels.push(channel);
  }

  return {
    caps: {
      channels,
      ...(primary.caps.markets === undefined ? {} : { markets: primary.caps.markets }),
      ...(primary.caps.timeframes === undefined ? {} : { timeframes: primary.caps.timeframes }),
      ...(primary.caps.maxSymbolsPerConn === undefined ? {} : { maxSymbolsPerConn: primary.caps.maxSymbolsPerConn }),
      // 任一侧不能真的退订，Hub 就只能靠重连退订；保守地取与。
      unwatch: primary.caps.unwatch && fallback.caps.unwatch,
      connKey: (spec: StreamSpec) =>
        primary.caps.channels.includes(spec.channel)
          ? primary.caps.connKey(spec)
          : fallback.caps.connKey(spec),
    },

    async connect(init) {
      const owner = (spec: StreamSpec): StreamFacet | undefined => {
        if (primary.caps.channels.includes(spec.channel)) return primary;
        if (fallback.caps.channels.includes(spec.channel)) return fallback;
        return undefined;
      };
      if (init.specs.length === 0) return primary.connect(init);
      const owners = new Set<StreamFacet>();
      for (const spec of init.specs) {
        const found = owner(spec);
        if (found === undefined) {
          throw new FeedError('not-covered', `${spec.series.venue} 没有 ${spec.channel} 通道`);
        }
        owners.add(found);
      }
      if (owners.size === 1 && owners.has(primary)) return primary.connect(init);
      if (owners.size === 1 && owners.has(fallback)) return fallback.connect(init);
      // 走到这里说明 connKey 把两个实现放进了同一条 slot —— 那是 connKey 的 bug，
      // 不是上游的。拒绝比把两种帧混进一个账本更容易诊断。
      throw new FeedError('bad-args', `${init.venue ?? ''} 的一条连接混用了多个 stream 实现`);
    },
  };
}
