/**
 * 插件源的只读读面。
 *
 * M5 之后所有源都是 manifest；旧的 `investSources` 服务只是给 watchlist/设置页
 * 等尚未切到 `ctx.invest` 的消费者看的一份只读投影，不再有 register/attach。
 *
 * @module dsh-invest/host/sources/contracts
 */

import type { PluginSourceInfo } from '../../shared/sources.ts';
import type { Venue } from '../feed/venues.ts';
import type { VenueStream } from '../feed/streams.ts';

/** 一条 manifest 反投影出的旧形状。 */
export interface SourceRegistration {
  readonly descriptor: Omit<PluginSourceInfo, 'venue'>;
  readonly venue?: Venue;
  readonly stream?: VenueStream;
  readonly streamCapable?: boolean;
}

/** 只读源表。 */
export interface InvestSourcesRegistry {
  /** 当前源的元数据（wire 可直接发）。 */
  list(): readonly PluginSourceInfo[];
  /** 当前源的 host venue（取数用）。 */
  venues(): readonly Venue[];
  /** 旧推送描述；新代码应读 manifest stream facet。 */
  streams(): readonly VenueStream[];
  /** 版本号；HostFeed 的缓存签名读它。 */
  signature(): string;
}
