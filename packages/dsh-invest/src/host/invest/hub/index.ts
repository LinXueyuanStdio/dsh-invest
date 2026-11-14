/**
 * Hub 的门面：把 venue 的 `stream` 切面接到 topic 账本与 slot 表上。
 *
 * 调用方（HTTP/WS/Remote，后续计划）只面对 `subscribe(venue, spec, sink)`；
 * 连接复用、宽限、帧泵都在这里组合，provider 只提供 `connect()` 驱动。
 *
 * @module dsh-invest/host/invest/hub
 */

import { FeedError } from '../../feed/index.ts';
import { marketKey, marketOfKey } from '../../../shared/invest/identity.ts';
import type { EgressPort, StreamFacet } from '../../../shared/invest/manifest.ts';
import { streamTopicKey } from '../../../shared/invest/stream.ts';
import type { ConnectionSocket, StreamRequest, StreamSpec } from '../../../shared/invest/stream.ts';
import { createBroadcastPool, type BroadcastPool, type TopicSink, type TopicSpec, type TopicStats } from './topics.ts';
import { createSlotTable, type SlotStats } from './slots.ts';
import { pumpDriver } from './pump.ts';

/** 构造参数。 */
export interface InvestHubOptions {
  /** 按 venue 取 stream 切面；没有切面返回 undefined。 */
  streamOf(venue: string): StreamFacet | undefined;
  port: EgressPort;
  schedule(fn: () => void, ms: number): () => void;
  readonly graceMs?: number;
  /** `driver.ready` 的上限；缺省 10 秒。 */
  readonly readyTimeoutMs?: number;
  /** 核心的 WebSocket 工厂；缺席时 provider 的 connect 只能回 not-covered。 */
  readonly openSocket?: (url: string, opts?: { readonly workspace?: string }) => Promise<ConnectionSocket> | ConnectionSocket;
}

/** 一个订阅句柄。 */
export interface HubSubscription {
  /** Hub 分配的 topic 键（== `streamTopicKey(request)`）。 */
  readonly key: string;
  stop(): void;
}

/** Hub 面。 */
export interface InvestHub {
  subscribe(
    venue: string,
    request: StreamRequest,
    sink: TopicSink<unknown>,
    topic?: Partial<Pick<TopicSpec, 'delivery' | 'maxQueue' | 'overflow' | 'coalesceMs'>>,
  ): Promise<HubSubscription>;
  /** 按身份取 last；不需要（也不接受）调用方造 key。 */
  peek(request: StreamRequest): unknown;
  stats(): {
    readonly topics: readonly TopicStats[];
    readonly slots: readonly SlotStats[];
    /** 逻辑订阅（还有 sink 的 slot）与物理连接数分开报。 */
    readonly upstreams: number;
    readonly retrying: number;
    readonly reconnects: number;
    readonly coalesced: number;
    readonly dropped: number;
  };
  /** venue 卸载：关它的 slot、停帧泵，并把状态告诉它的订阅者。 */
  releaseVenue(venue: string): Promise<void>;
  dispose(): Promise<void>;
}

/**
 * 造一个 Hub。
 * @param options - 切面解析、出站端口、定时器与宽限。
 * @returns Hub 面。
 */
export function createInvestHub(options: InvestHubOptions): InvestHub {
  const pool: BroadcastPool = createBroadcastPool({ schedule: options.schedule });
  let disposed = false;
  /** slotKey → 退避状态；一条物理连接只允许一条待重连链。 */
  const retries = new Map<string, { cancel?: () => void; attempt: number }>();
  let reconnects = 0;
  /** `venue\0connKey` → facet；slot 的 connect 只拿到 init，需要从这里反查。 */
  const facets = new Map<string, StreamFacet>();
  const facetKeyOf = (venue: string, connKey: string): string => `${venue}\u0000${connKey}`;

  const slots = createSlotTable({
    port: options.port,
    schedule: options.schedule,
    ...(options.graceMs === undefined ? {} : { graceMs: options.graceMs }),
    ...(options.readyTimeoutMs === undefined ? {} : { readyTimeoutMs: options.readyTimeoutMs }),
    ...(options.openSocket === undefined ? {} : { openSocket: options.openSocket }),
    connect: async (init) => {
      const facet = facets.get(facetKeyOf(init.venue ?? '', init.connKey));
      if (facet === undefined) {
        throw new FeedError('not-covered', `没有为 connKey '${init.connKey}' 注册 stream 切面`);
      }
      return facet.connect(init);
    },
    onDriver: (slotKey, driver) => {
      // 帧泵结束时进入该 slot 的退避链；不在这里直接重连，保证一条连接一条链。
      void pumpDriver(driver, pool, () => new Set(slots.topicKeys(slotKey)))
        .then(() => retryLater(slotKey))
        .catch(() => retryLater(slotKey));
    },
  });

  /** 帧泵结束后的退避；同一 slotKey 已有待执行的链就直接返回。 */
  const retryLater = (slotKey: string): void => {
    if (disposed || slots.refs(slotKey) <= 0) return;
    pool.status('retrying', new Set(slots.topicKeys(slotKey)));
    const state = retries.get(slotKey) ?? { attempt: 0 };
    if (state.cancel !== undefined) return;
    const delay = Math.min(30_000, 1_000 * 2 ** state.attempt);
    state.cancel = options.schedule(() => {
      state.cancel = undefined;
      if (disposed || slots.refs(slotKey) <= 0) return;
      void slots.reconnect(slotKey).then((driver) => {
        if (driver !== undefined) reconnects += 1;
        state.attempt = 0;
        pool.status('live', new Set(slots.topicKeys(slotKey)));
      }).catch(() => {
        state.attempt += 1;
        retryLater(slotKey);
      });
    }, delay);
    retries.set(slotKey, state);
  };

  return {
    async subscribe(venue, request, sink, topic = {}) {
      const facet = options.streamOf(venue);
      if (facet === undefined) {
        throw new FeedError('not-covered', `venue ${venue} 没有 stream 切面`);
      }
      /*
       * 多市场 venue 把市场键写在 ticker 前缀里（`linear-usdt:BTCUSDT`）。这里
       * 按 caps 声明的市场键把它翻回 family/contract —— 是通用规则，不认识任何
       * 交易所；客户端订阅只带 venue 级 family 时也能落到正确市场。
       */
      const prefix = (facet.caps.markets ?? []).find((market) =>
        request.series.symbol.toLowerCase().startsWith(`${market.toLowerCase()}:`));
      const prefixIdentity = prefix === undefined ? undefined : marketOfKey(prefix);
      const normalized: StreamRequest = prefixIdentity === undefined
        ? request
        : {
          ...request,
          series: {
            ...request.series,
            family: prefixIdentity.family,
            ...(prefixIdentity.contract === undefined ? {} : { contract: prefixIdentity.contract }),
          },
        };
      const key = streamTopicKey(normalized);
      const spec: StreamSpec = { ...normalized, key };
      /*
       * 能力是注册期数据（I-03）：订阅前先按 caps 判一次。少了这一步，一个只声明
       * `bars` 的源也能收到 `orderbook` 订阅，错误会推迟到「上游不认这条订阅」才出现，
       * 而且降级变成了失败驱动而不是能力驱动。
       */
      if (!facet.caps.channels.includes(spec.channel)) {
        throw new FeedError('not-covered', `venue ${venue} 没有 ${spec.channel} 通道`);
      }
      const market = marketKey(spec.series.family, spec.series.contract);
      if (facet.caps.markets !== undefined && !facet.caps.markets.includes(market)) {
        throw new FeedError('not-covered', `venue ${venue} 的 stream 不覆盖市场 ${market}`);
      }
      if (spec.channel === 'bars' && facet.caps.timeframes !== undefined && !facet.caps.timeframes.includes(spec.series.timeframe)) {
        throw new FeedError('not-covered', `venue ${venue} 的 stream 不覆盖周期 ${spec.series.timeframe}`);
      }
      const connKey = facet.caps.connKey(spec);
      if (connKey.trim() === '') {
        throw new FeedError('not-covered', `venue ${venue} 没有为 ${spec.channel} 提供 connKey`);
      }
      facets.set(facetKeyOf(venue, connKey), facet);
      // 不同工作区的代理不同、不同 venue 的 connKey 可能同字，物理连接都不能复用。
      const slotKey = `${spec.workspace ?? ''}\u0000${venue}\u0000${connKey}`;
      const slotSub = await slots.subscribe(connKey, [spec], slotKey, venue);
      let topicSub: { stop(): void };
      try {
        // 先挂 slot 再挂 topic：两步之间到达的帧会以 `last` 留在账本里，
        // `subscribe` 立刻回放，不会出现「订阅已 ack 却等下一拍」的空窗。
        topicSub = pool.subscribe({ key, delivery: 'latest', ...topic }, sink);
      } catch (error) {
        slotSub.stop();
        throw error;
      }
      let active = true;
      return {
        key,
        stop() {
          if (!active) return;
          active = false;
          topicSub.stop();
          slotSub.stop();
        },
      };
    },

    peek(request) {
      return pool.peek({ key: streamTopicKey(request) });
    },

    stats() {
      const topics = pool.stats();
      const list = slots.stats();
      return {
        topics,
        slots: list,
        upstreams: list.filter((slot) => slot.refs > 0).length,
        retrying: retries.size,
        reconnects,
        coalesced: pool.counters().coalesced,
        dropped: topics.reduce((sum, topic) => sum + topic.dropped, 0),
      };
    },

    async releaseVenue(venue) {
      const keys = await slots.closeVenue(venue);
      if (keys.length > 0) pool.status('down', new Set(keys));
      const prefix = `${venue}\u0000`;
      for (const key of [...facets.keys()]) {
        if (key.startsWith(prefix)) facets.delete(key);
      }
    },

    dispose() {
      disposed = true;
      pool.dispose();
      for (const state of retries.values()) state.cancel?.();
      retries.clear();
      return slots.closeAll();
    },
  };
}
