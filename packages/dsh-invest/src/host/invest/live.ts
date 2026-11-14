/**
 * 把 Hub 的 `stream` 切面接成服务端盯盘用的 `LiveBars`。
 *
 * 浏览器已经走 `/stream`，但盯盘循环还在用旧的 `VENUE_STREAMS`；迁移到 manifest 的
 * provider 在旧表里没有流，于是盯盘静默降级成轮询。这里让盯盘优先用 Hub。
 *
 * @module dsh-invest/host/invest/live
 */

import type { FeedBar } from '../feed/index.ts';
import type { LiveBarEvent, LiveBars, LiveTransport } from '../feed/live.ts';
import type { StreamRequest, StreamSpec } from '../../shared/invest/stream.ts';
import type { MarketFamily } from '../../shared/invest/identity.ts';
import type { HubSubscription, InvestHub } from './hub/index.ts';

/** 一个 venue 的市场身份；Hub spec 需要 family/contract。 */
export interface VenueFamily {
  readonly family: MarketFamily;
  readonly contract?: { readonly margin: 'linear' | 'inverse'; readonly settle: string };
}

/** 构造参数。 */
export interface ManifestLiveOptions {
  readonly hub: InvestHub;
  /** venue 是否已经有 manifest 流切面。 */
  readonly hasStream: (venue: string) => boolean;
  /** 取一个 venue 的市场身份（取第一个声明市场）。 */
  readonly familyOf: (venue: string) => VenueFamily | undefined;
  /** 订阅所属工作区；Hub 用它选代理。 */
  readonly workspace?: string;
  readonly warn?: (message: string) => void;
}

/**
 * 判断一个帧是不是 Hub 的行情信封。
 *
 * Hub 在 `pump` 里已经把驱动的 `StreamFrame` 剥成 `{ payload, closed? }`（`kind`
 * 属于驱动层，不属于 topic 层）；这里不能再要求 `kind === 'frame'` —— 那会让服务端
 * 盯盘把每一帧都当成坏帧丢掉，而浏览器侧因为直接透传 `payload` 看不出问题。
 * 兼容旧信封 `{ kind:'frame', payload }` 只是给已缓存的测试/驱动留一条退路。
 */
function frameOf(payload: unknown): { bar?: FeedBar; closed?: boolean } | undefined {
  if (typeof payload !== 'object' || payload === null) return undefined;
  const value = payload as { kind?: unknown; payload?: unknown; closed?: unknown };
  if (typeof value.payload !== 'object' || value.payload === null) return undefined;
  return { bar: value.payload as FeedBar, ...(value.closed === true ? { closed: true } : {}) };
}

/**
 * 造一个走 Hub 的 `LiveBars`。
 * @param options - Hub、能力探测与市场身份。
 * @returns 只处理有流切面的 venue；其余 venue 由调用方回退旧实现。
 */
export function createManifestLive(options: ManifestLiveOptions): LiveBars {
  const { hub, familyOf, warn } = options;
  const subs = new Map<string, { query: { venue: string; ticker: string; timeframe: string }; transport: () => LiveTransport; stop: () => void }>();

  return {
    subscribe(query, onBar) {
      const key = `${query.venue}|${query.ticker}|${query.timeframe}`;
      const family = familyOf(query.venue);
      let transport: LiveTransport = 'connecting';
      let stopped = false;
      let subscription: HubSubscription | undefined;
      const request: StreamRequest = {
        ...(options.workspace === undefined ? {} : { workspace: options.workspace }),
        series: {
          venue: query.venue,
          family: family?.family ?? 'spot',
          ...(family?.contract === undefined ? {} : { contract: family.contract }),
          symbol: query.ticker,
          timeframe: query.timeframe as StreamSpec['series']['timeframe'],
        },
        channel: 'bars',
      };
      void hub.subscribe(query.venue, request, {
        push: (payload) => {
          const frame = frameOf(payload);
          if (frame?.bar === undefined) return;
          const event: LiveBarEvent = {
            bar: frame.bar,
            closed: frame.closed === true,
            transport,
          };
          onBar(event);
        },
        status: (state) => {
          // retrying 不是「已连上」：报 websocket 会让盯盘以为自己有推送而不再回退。
          transport = state === 'live' ? 'websocket' : state === 'down' ? 'polling' : 'connecting';
        },
      }).then((created) => {
        if (stopped) { void created.stop(); return; }
        subscription = created;
        transport = 'websocket';
      }).catch((error: unknown) => {
        transport = 'polling';
        warn?.(`${query.venue}/${query.ticker} 的 Hub 流不可用(${String(error)}),盯盘继续走轮询`);
      });
      const handle = {
        query,
        transport: () => transport,
        stop: () => {
          if (stopped) return;
          stopped = true;
          subs.delete(key);
          void subscription?.stop();
        },
      };
      subs.set(key, { query: { venue: query.venue, ticker: query.ticker, timeframe: query.timeframe }, transport: () => transport, stop: handle.stop });
      return handle;
    },
    transports() {
      return [...subs.values()].map((one) => ({ ...one.query, transport: one.transport() }));
    },
    stopAll() {
      for (const one of [...subs.values()]) one.stop();
    },
  };
}
