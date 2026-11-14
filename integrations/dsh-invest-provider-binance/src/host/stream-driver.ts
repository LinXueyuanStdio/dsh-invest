/**
 * Binance 频道素材 → `ConnectionDriver` 的适配器。
 *
 * 旧路径把「建连/重连/扇出」交给核心的 `live.ts`/`pool.ts`；M3 的 Hub 只接受
 * `connect(init) → ConnectionDriver`。这里把已有的 `url/subscribe/parse` 折成
 * 一个驱动：**建连一次、按频道增订/退订、把帧按频道映射回 spec.key**，重连仍归 Hub。
 *
 * @module dsh-invest-provider-binance/host/stream-driver
 */

import type {
  ConnectionDriver,
  ConnectionInit,
  StreamFrame,
  StreamSpec,
} from 'dsh-invest';
import type { BinanceStream } from './stream.ts';

/** 契约层周期 → Vela 写法；没有映射时返回 undefined。 */
export type VelaTimeframeOf = (timeframe: string) => string | undefined;

/** 驱动的查询形状（`VenueStream` 的 channel/url/subscribe 只认这两个字段）。 */
function queryOf(spec: StreamSpec, velaOf: VelaTimeframeOf): { ticker: string; timeframe: string } | undefined {
  const timeframe = velaOf(spec.series.timeframe);
  if (timeframe === undefined) return undefined;
  return { ticker: spec.series.symbol, timeframe };
}

/**
 * 把一条 Binance 推送描述折成驱动工厂。
 * @param stream - `binanceStream()` 造出的描述。
 * @param velaOf - 契约周期 → Vela 周期。
 * @returns `connect(init)`。
 */
export function connectBinanceStream(
  stream: BinanceStream,
  velaOf: VelaTimeframeOf,
): (init: ConnectionInit) => Promise<ConnectionDriver> {
  return async (init) => {
    if (init.openSocket === undefined) {
      throw new Error('binance: 宿主没有提供 WebSocket 端口（ConnectionInit.openSocket）');
    }

    /** spec.key → 频道；以及反向表。 */
    const byKey = new Map<string, { spec: StreamSpec; channel: string }>();
    const channelToKey = new Map<string, string>();

    const channelOf = (spec: StreamSpec): string | undefined => {
      const query = queryOf(spec, velaOf);
      if (query === undefined) return undefined;
      return stream.batch?.channel(query) ?? stream.url(query)?.split('/').pop();
    };

    const initialChannels: string[] = [];
    for (const spec of init.specs) {
      const channel = channelOf(spec);
      if (channel === undefined) continue;
      byKey.set(spec.key, { spec, channel });
      channelToKey.set(channel, spec.key);
      initialChannels.push(channel);
    }

    const url = stream.batch !== undefined
      ? stream.batch.url(initialChannels)
      : (init.specs[0] === undefined ? undefined : stream.url(queryOf(init.specs[0], velaOf) ?? { ticker: '', timeframe: '' }));
    if (url === undefined) {
      throw new Error(`binance: venue ${stream.id} 的推送频道拼不出来`);
    }

    const socket = await init.openSocket(url);
    const queue: StreamFrame[] = [];
    let wake: (() => void) | undefined;
    let ended = false;
    let failure: unknown;
    const notify = (): void => {
      wake?.();
      wake = undefined;
    };

    let opened = false;
    let rejectReady: ((error: unknown) => void) | undefined;
    const ready = new Promise<void>((resolve, reject) => {
      rejectReady = reject;
      socket.onOpen(() => {
        opened = true;
        resolve();
      });
    });
    socket.onError((error) => {
      failure = error;
      ended = true;
      if (!opened) rejectReady?.(error);
      notify();
    });
    socket.onClose(() => {
      ended = true;
      if (!opened) rejectReady?.(new Error('binance: 连接在 ready 之前关闭'));
      notify();
    });
    socket.onMessage((data) => {
      let payload: unknown;
      try {
        payload = JSON.parse(data) as unknown;
      } catch {
        return;
      }
      const channel = stream.batch?.channelOf(payload);
      const key = channel === undefined
        ? init.specs[0]?.key
        : channelToKey.get(channel);
      if (key === undefined) return;
      for (const item of stream.parse(payload)) {
        queue.push({
          kind: 'frame',
          key,
          payload: item.bar,
          ...(item.closed === true ? { closed: true } : {}),
        });
      }
      notify();
    });

    async function* frames(): AsyncGenerator<StreamFrame> {
      for (;;) {
        const next = queue.shift();
        if (next !== undefined) {
          yield next;
          continue;
        }
        if (ended) {
          if (failure !== undefined) throw failure;
          return;
        }
        await new Promise<void>((resolve) => {
          wake = resolve;
        });
      }
    }

    return {
      ready,
      subscribe(spec) {
        const channel = channelOf(spec);
        if (channel === undefined) return;
        byKey.set(spec.key, { spec, channel });
        channelToKey.set(channel, spec.key);
        if (stream.batch?.subscribe !== undefined) {
          socket.send(JSON.stringify(stream.batch.subscribe([channel])));
        }
      },
      unsubscribe(spec) {
        const entry = byKey.get(spec.key);
        if (entry === undefined) return;
        byKey.delete(spec.key);
        channelToKey.delete(entry.channel);
        if (stream.batch?.unsubscribe !== undefined) {
          socket.send(JSON.stringify(stream.batch.unsubscribe([entry.channel])));
        }
      },
      frames: frames(),
      async close() {
        ended = true;
        notify();
        socket.close();
      },
    };
  };
}
