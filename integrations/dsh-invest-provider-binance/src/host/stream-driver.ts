/**
 * Binance 频道素材 → `ConnectionDriver` 的适配器。
 *
 * 旧路径把「建连/重连/扇出」交给核心的 `live.ts`/`pool.ts`；M3 的 Hub 只接受
 * `connect(init) → ConnectionDriver`。这里把已有的 `url/subscribe/parse` 折成
 * 一个驱动：**建连一次、按频道增订/退订、把帧按频道映射回 spec.key**，重连仍归 Hub。
 *
 * 合并身份后现货与 USDⓈ-M 是两个 origin，所以多一层「按市场挑上游」：
 * Hub 用 `stream.caps.connKey` 把同一市场的 spec 分到一条连接，`connect` 只认那一个。
 *
 * @module dsh-invest-provider-binance/host/stream-driver
 */

import type {
  ConnectionDriver,
  ConnectionInit,
  MarketKey,
  StreamFrame,
  StreamSpec,
} from 'dsh-invest';
import { marketOfSeries, upstreamSymbolOf } from '../shared/market.ts';
import type { BinanceStream } from './stream.ts';
import { connectBinanceMarketStream } from './market-stream.ts';

/** 契约层周期 → Vela 写法；没有映射时返回 undefined。 */
export type VelaTimeframeOf = (timeframe: string) => string | undefined;

/**
 * 单条连接允许积压的帧数上限。
 *
 * 背压是 Hub 的职责，provider 侧不是：消费者（Hub）一旦慢下来，这里没有上限就是
 * 无界内存，而且每条连接各涨一份。所以满了丢**最旧**的帧 —— 推送是「最新状态
 * 覆盖旧状态」，留旧帧反而更没用；丢数据也比进程被拖垮好。
 */
export const MAX_QUEUED_FRAMES = 1024;

/** 造驱动的可注入面。 */
export interface BinanceStreamOptions {
  /** 积压到上限开始丢帧时报一次（缺省 `console.warn`，注册面不必再传）。 */
  readonly warn?: (message: string) => void;
  /** 积压上限；缺省 {@link MAX_QUEUED_FRAMES}。 */
  readonly maxQueued?: number;
}

/**
 * 把一条 Binance 推送描述折成驱动工厂。
 * @param stream - `binanceStream()` 造出的描述。
 * @param velaOf - 契约周期 → Vela 周期。
 * @param symbolOf - 行情面 ticker → 上游 symbol；合并后线性永续要在这里摘掉市场键前缀。
 * @param options - 诊断出口与积压上限。
 * @returns `connect(init)`。
 */
export function connectBinanceStream(
  stream: BinanceStream,
  velaOf: VelaTimeframeOf,
  symbolOf: (ticker: string) => string = (ticker) => ticker,
  options: BinanceStreamOptions = {},
): (init: ConnectionInit) => Promise<ConnectionDriver> {
  const maxQueued = options.maxQueued ?? MAX_QUEUED_FRAMES;
  const warn = options.warn ?? ((message: string) => console.warn(message));
  /** 驱动的查询形状（channel/url/subscribe 只认这两个字段）。 */
  const queryOf = (spec: StreamSpec): { ticker: string; timeframe: string } | undefined => {
    const timeframe = velaOf(spec.series.timeframe);
    if (timeframe === undefined) return undefined;
    return { ticker: symbolOf(spec.series.symbol), timeframe };
  };

  return async (init) => {
    if (init.openSocket === undefined) {
      throw new Error('binance: 宿主没有提供 WebSocket 端口（ConnectionInit.openSocket）');
    }

    /** spec.key → 频道；以及反向表。 */
    const byKey = new Map<string, { spec: StreamSpec; channel: string }>();
    const channelToKey = new Map<string, string>();

    const channelOf = (spec: StreamSpec): string | undefined => {
      const query = queryOf(spec);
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
      : (init.specs[0] === undefined ? undefined : stream.url(queryOf(init.specs[0]) ?? { ticker: '', timeframe: '' }));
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
    /** 持续积压期间只报一次；队列排空（消费者追上）之后才允许再报。 */
    let overflowWarned = false;
    /**
     * 入队一帧；满了丢最旧的。
     *
     * 不抛错：抛进 socket 的 onMessage 只会让这条连接被上层重连，积压问题一点没
     * 解决。不阻塞：回调里 await 会把 socket 的读循环卡住，背压要回给上游，而不是
     * 停在这里。
     * @param frame - 待投递的帧。
     * @returns 这次入队是否丢掉了更旧的一帧。
     */
    const enqueue = (frame: StreamFrame): boolean => {
      let evicted = false;
      if (queue.length >= maxQueued) {
        queue.shift();
        evicted = true;
        if (!overflowWarned) {
          overflowWarned = true;
          warn(`binance: ${stream.id} 的推送积压超过 ${maxQueued} 帧，开始丢弃最旧的帧（消费者跟不上时会持续丢）`);
        }
      }
      queue.push(frame);
      notify();
      return evicted;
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
        enqueue({
          kind: 'frame',
          key,
          payload: item.bar,
          ...(item.closed === true ? { closed: true } : {}),
        });
      }
    });

    async function* frames(): AsyncGenerator<StreamFrame> {
      for (;;) {
        const next = queue.shift();
        if (next !== undefined) {
          // 队列排空 = 消费者追上了，下一次积压值得再报一次。
          if (queue.length === 0) overflowWarned = false;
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

/**
 * 合并身份的驱动：一条连接只装一个市场的 spec，建连前按市场挑现货 / USDⓈ-M 上游。
 *
 * `connKey` 已经按市场分组，所以这里拿到混合市场就是接线错误 —— 明确抛错，
 * 而不是把 USDⓈ-M 的频道拼到现货 origin 上（那会静默订到不存在的流）。
 * @param streams - 市场 → 上游推送描述。
 * @param velaOf - 契约周期 → Vela 周期。
 * @returns `connect(init)`。
 */
export function connectBinanceMarkets(
  streams: Readonly<Record<MarketKey, BinanceStream>>,
  velaOf: VelaTimeframeOf,
  options: BinanceStreamOptions = {},
): (init: ConnectionInit) => Promise<ConnectionDriver> {
  return async (init) => {
    const markets = new Set(init.specs.map((spec) => marketOfSeries(spec.series)));
    if (markets.size !== 1) {
      throw new Error(`binance: 一条连接只能装一个市场的频道（收到 ${[...markets].join(' / ') || '空'}）`);
    }
    const market = [...markets][0]!;
    const stream = streams[market];
    if (stream === undefined) {
      throw new Error(`binance: 市场 ${market} 没有推送上游`);
    }
    return connectBinanceMarketStream(stream, velaOf, options)(init);
  };
}
