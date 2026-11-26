/**
 * Infoway盘口的行情切面：把 detail depth 的轮询包成 `orderbook` 通道。
 *
 * Infoway没有盘口推送，只能按 3s 轮询；连接/宽限/重连仍归 Hub。
 *
 * @module dsh-invest-provider-infoway/host/orderbook-stream
 */

import type {
  ConnectionDriver,
  ConnectionInit,
  DepthSnapshot,
  DetailFacet,
  DetailPorts,
  StreamFacet,
  StreamFrame,
} from 'dsh-invest';

const INTERVAL_MS = 3_000;

export interface InfowayOrderBookOptions {
  readonly detail: Pick<DetailFacet, 'accepts' | 'depth'>;
  readonly intervalMs?: number;
  readonly warn?: (message: string) => void;
}

function portOf(init: ConnectionInit, warn: (message: string) => void): DetailPorts {
  return {
    fetchJson: init.port.fetchJson as DetailPorts['fetchJson'],
    now: Date.now,
    warn,
  };
}

/**
 * 造Infoway的 `orderbook` 切面。
 * @param options - detail 切面、轮询间隔与诊断出口。
 * @returns `stream` 切面。
 */
export function createInfowayOrderBookStream(options: InfowayOrderBookOptions): StreamFacet {
  const intervalMs = options.intervalMs ?? INTERVAL_MS;
  const warn = options.warn ?? (() => {});
  return {
    caps: {
      channels: ['orderbook'],
      unwatch: true,
      connKey: (spec) => `${spec.series.venue}#orderbook#${spec.series.symbol}`,
    },
    async connect(init) {
      const spec = init.specs.find((one) => one.channel === 'orderbook');
      if (spec === undefined) throw Object.assign(new Error('infoway: 没有 orderbook spec'), { code: 'bad-args' });
      if (!options.detail.accepts({ venue: spec.series.venue, symbol: spec.series.symbol })) {
        throw Object.assign(new Error(`infoway: 不提供 ${spec.series.symbol} 的盘口`), { code: 'not-covered' });
      }
      const ports = portOf(init, warn);
      const queue: StreamFrame[] = [];
      let wake: (() => void) | undefined;
      let ended = false;
      let timer: ReturnType<typeof setInterval> | undefined;
      const notify = (): void => { wake?.(); wake = undefined; };

      const read = async (): Promise<void> => {
        if (ended) return;
        try {
          const result = await options.detail.depth!(
            { venue: spec.series.venue, ticker: spec.series.symbol, locale: 'zh' },
            ports,
          );
          if (ended) return;
          if (result.ok) {
            const payload: DepthSnapshot = result.data;
            queue.push({ kind: 'frame', key: spec.key, payload });
            notify();
            return;
          }
          if (result.code === 'not-covered' || result.code === 'bad-args') {
            ended = true;
            queue.push({ kind: 'status', state: 'retrying' });
            notify();
            return;
          }
          queue.push({ kind: 'status', state: 'retrying' });
          notify();
        } catch (error) {
          if (ended) return;
          warn(`infoway orderbook 读取失败:${error instanceof Error ? error.message : String(error)}`);
          queue.push({ kind: 'status', state: 'retrying' });
          notify();
        }
      };

      await read();
      const first = queue[0];
      if (first === undefined || first.kind !== 'frame') {
        throw Object.assign(new Error(`infoway: ${spec.series.symbol} 盘口不可用`), { code: 'not-covered' });
      }
      timer = setInterval(() => { void read(); }, intervalMs);
      (timer as { unref?: () => void }).unref?.();

      return {
        ready: Promise.resolve(),
        subscribe() { /* connKey 已经是单标的 */ },
        unsubscribe() { /* 关闭连接即停 */ },
        frames: {
          async *[Symbol.asyncIterator]() {
            for (;;) {
              if (queue.length === 0) {
                if (ended) return;
                await new Promise<void>((resolve) => { wake = resolve; });
              }
              const frame = queue.shift();
              if (frame !== undefined) yield frame;
              else if (ended) return;
            }
          },
        },
        async close() {
          ended = true;
          if (timer !== undefined) clearInterval(timer);
          timer = undefined;
          notify();
        },
      } satisfies ConnectionDriver;
    },
  };
}
