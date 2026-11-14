/**
 * 非合并 Hyperliquid 频道素材 → `ConnectionDriver` 的适配器。
 *
 * CCXT 的 Hyperliquid 推送是**一条订阅一条 socket**（URL 固定、建连后发 subscribe
 * 帧）。所以 `connKey` 是 per-series 的：同一 symbol+timeframe 复用一条连接，不同
 * 组合各开一条。重连仍归 Hub。
 *
 * @module dsh-invest-provider-ccxt/host/stream-driver
 */

import type {
  ConnectionDriver,
  ConnectionInit,
  StreamFrame,
  StreamSpec,
} from 'dsh-invest';
import type { HyperliquidStream } from './stream.ts';

/** 契约层周期 → Vela。 */
export type VelaTimeframeOf = (timeframe: string) => string | undefined;

/** 一条 spec 的查询；周期翻不出来时 undefined。 */
function queryOf(spec: StreamSpec, velaOf: VelaTimeframeOf): { ticker: string; timeframe: string } | undefined {
  const timeframe = velaOf(spec.series.timeframe);
  if (timeframe === undefined) return undefined;
  return { ticker: spec.series.symbol, timeframe };
}

/**
 * 把一条非合并频道折成驱动。
 * @param stream - `hyperliquidStream()` 这类描述。
 * @param velaOf - 契约周期 → Vela。
 * @returns `connect(init)`。
 */
export function connectCcxtStream(
  stream: HyperliquidStream,
  velaOf: VelaTimeframeOf,
): (init: ConnectionInit) => Promise<ConnectionDriver> {
  return async (init) => {
    if (init.openSocket === undefined) {
      throw new Error('ccxt: 宿主没有提供 WebSocket 端口（ConnectionInit.openSocket）');
    }
    const first = init.specs[0];
    const query = first === undefined ? undefined : queryOf(first, velaOf);
    if (first === undefined || query === undefined) {
      throw new Error('ccxt: 这条连接没有可用的 spec');
    }
    const url = stream.url(query);
    if (url === undefined) throw new Error(`ccxt: venue ${stream.id} 的推送 URL 拼不出来`);

    const socket = await init.openSocket(url);
    const queue: StreamFrame[] = [];
    let wake: (() => void) | undefined;
    let ended = false;
    let failure: unknown;
    const subscribed = new Set<string>();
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
      if (!opened) rejectReady?.(new Error('ccxt: 连接在 ready 之前关闭'));
      notify();
    });
    socket.onMessage((data) => {
      let payload: unknown;
      try {
        payload = JSON.parse(data) as unknown;
      } catch {
        return;
      }
      for (const item of stream.parse(payload)) {
        queue.push({
          kind: 'frame',
          key: first.key,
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
        if (subscribed.has(spec.key)) return;
        const next = queryOf(spec, velaOf);
        if (next === undefined) return;
        const frame = stream.subscribe?.(next);
        if (frame !== undefined) socket.send(JSON.stringify(frame));
        subscribed.add(spec.key);
      },
      unsubscribe(spec) {
        // Hyperliquid 的 WS 没有退订帧；关连接由 Hub 的 slot 生命周期负责。
        subscribed.delete(spec.key);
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
