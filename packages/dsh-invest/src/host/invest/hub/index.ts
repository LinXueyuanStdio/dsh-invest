/**
 * Hub 的门面：把 venue 的 `stream` 切面接到 topic 账本与 slot 表上。
 *
 * 调用方（HTTP/WS/Remote，后续计划）只面对 `subscribe(venue, spec, sink)`；
 * 连接复用、宽限、帧泵都在这里组合，provider 只提供 `connect()` 驱动。
 *
 * @module dsh-invest/host/invest/hub
 */

import { FeedError } from '../../feed/index.ts';
import type { EgressPort, StreamFacet } from '../../../shared/invest/manifest.ts';
import type { StreamSpec } from '../../../shared/invest/stream.ts';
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
}

/** 一个订阅句柄。 */
export interface HubSubscription {
  stop(): void;
}

/** Hub 面。 */
export interface InvestHub {
  subscribe(
    venue: string,
    spec: StreamSpec,
    sink: TopicSink<unknown>,
    topic?: Partial<Pick<TopicSpec, 'delivery' | 'maxQueue' | 'overflow' | 'coalesceMs'>>,
  ): Promise<HubSubscription>;
  peek(spec: Pick<StreamSpec, 'key'>): unknown;
  stats(): { readonly topics: readonly TopicStats[]; readonly slots: readonly SlotStats[] };
  dispose(): Promise<void>;
}

/**
 * 造一个 Hub。
 * @param options - 切面解析、出站端口、定时器与宽限。
 * @returns Hub 面。
 */
export function createInvestHub(options: InvestHubOptions): InvestHub {
  const pool: BroadcastPool = createBroadcastPool();
  /** connKey → facet；slot 的 connect 只拿到 init，需要从这里反查。 */
  const facets = new Map<string, StreamFacet>();

  const slots = createSlotTable({
    port: options.port,
    schedule: options.schedule,
    ...(options.graceMs === undefined ? {} : { graceMs: options.graceMs }),
    connect: async (init) => {
      const facet = facets.get(init.connKey);
      if (facet === undefined) {
        throw new FeedError('not-covered', `没有为 connKey '${init.connKey}' 注册 stream 切面`);
      }
      return facet.connect(init);
    },
    onDriver: (_connKey, driver) => {
      // 帧泵的生命周期跟着连接走；迭代结束/抛错都只影响状态，不在这里重连。
      void pumpDriver(driver, pool).catch(() => pool.status('down'));
    },
  });

  return {
    async subscribe(venue, spec, sink, topic = {}) {
      const facet = options.streamOf(venue);
      if (facet === undefined) {
        throw new FeedError('not-covered', `venue ${venue} 没有 stream 切面`);
      }
      const connKey = facet.caps.connKey(spec);
      if (connKey.trim() === '') {
        throw new FeedError('not-covered', `venue ${venue} 没有为 ${spec.channel} 提供 connKey`);
      }
      facets.set(connKey, facet);
      const topicSub = pool.subscribe({ key: spec.key, delivery: 'latest', ...topic }, sink);
      try {
        const slotSub = await slots.subscribe(connKey, [spec]);
        let active = true;
        return {
          stop() {
            if (!active) return;
            active = false;
            topicSub.stop();
            slotSub.stop();
          },
        };
      } catch (error) {
        topicSub.stop();
        throw error;
      }
    },

    peek(spec) {
      return pool.peek(spec);
    },

    stats() {
      return { topics: pool.stats(), slots: slots.stats() };
    },

    dispose() {
      return slots.closeAll();
    },
  };
}
