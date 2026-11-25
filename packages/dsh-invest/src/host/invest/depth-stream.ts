/**
 * 盘口的 Hub 适配器：把 detail 切面的 `depth` 读/推变成 `orderbook` 通道。
 *
 * 为什么不在每个 provider 里再造一个 `stream` 切面：
 *  - REST 盘口没有「连接」可描述，按 I-04 数据切面里不能有定时器；轮询只能由宿主
 *    持有（与 `feed/live.ts` 的退化轮询同一条纪律）。
 *  - 已经实现 `detail.live('depth')` 的 provider（Binance 的 depth WS、CCXT Pro 的
 *    `watchOrderBook`）应该直接复用它，而不是把上游协议知识复制第二份。
 *
 * 所以这里只做两件事：把一个 `(venue, ticker)` 的 depth 快照映射成 topic 帧，
 * 以及在没有原生推送时按固定间隔重读。订阅账、slot、宽限、背压仍然全在 Hub。
 *
 * @module dsh-invest/host/invest/depth-stream
 */

import { FeedError } from '../feed/index.ts';
import type { DepthSnapshot, DetailLive, DetailResult } from '../../shared/detail.ts';
import type { StreamFacet } from '../../shared/invest/manifest.ts';
import type { StreamFrame, StreamSpec } from '../../shared/invest/stream.ts';

/** 一个盘口源；detail 的读/推由装配侧注入，这一层不认识 provider。 */
export interface DepthStreamOptions {
  /** 这个 `(venue, ticker)` 有没有 provider 认领 depth。 */
  accepts(query: { readonly venue: string; readonly ticker: string }): boolean;
  /** 原生推送；返回 undefined 表示这条源只能轮询。 */
  live(
    spec: StreamSpec,
    onResult: (result: DetailResult<DepthSnapshot>) => void,
  ): Promise<DetailLive | undefined>;
  /** 读一次快照；`undefined` 表示这次没拿到（保持 retrying），抛错按失败处理。 */
  read(spec: StreamSpec): Promise<DepthSnapshot | undefined>;
  /** 轮询间隔；缺省 3 秒（与旧 `/detail/ws` 的 depth 一致）。 */
  readonly intervalMs?: number;
  /** 休市后的轮询间隔；缺省 5 分钟。 */
  readonly closedIntervalMs?: number;
  /** 定时器注入；Hub 用同一个 `setTimeout` 包装，测试用假时钟。 */
  readonly schedule?: (fn: () => void, ms: number) => () => void;
  readonly warn?: (message: string) => void;
}

/** 一条订阅的轮询/推送状态。 */
interface Control {
  readonly spec: StreamSpec;
  stopped: boolean;
  state?: 'live' | 'retrying';
  cancel?: () => void;
  live?: DetailLive;
  warned: boolean;
  /** 最近一帧明确说休市；下一拍用更长的间隔。 */
  closed?: boolean;
}

/**
 * 造一个覆盖所有 detail depth 源的 `orderbook` 切面。
 *
 * 用 `connKey = <venue>#depth` 把所有标的收进一条「逻辑连接」：它没有 socket，
 * 每条 spec 各有一个轮询/推送控制块；Hub 的 slot 负责引用计数与宽限，关闭时
 * 这里会把所有控制块停掉。
 * @param options - 源、间隔与定时器。
 * @returns `stream` 切面。
 */
export function createDepthStreamFacet(options: DepthStreamOptions): StreamFacet {
  const intervalMs = options.intervalMs ?? 3_000;
  const closedIntervalMs = options.closedIntervalMs ?? 5 * 60_000;
  const schedule = options.schedule ?? ((fn, ms) => {
    const timer = setTimeout(fn, ms);
    return () => { clearTimeout(timer); };
  });
  const warn = options.warn ?? (() => {});

  return {
    caps: {
      channels: ['orderbook'],
      unwatch: true,
      connKey: (spec) => `${spec.series.venue}#depth`,
    },

    async connect(init) {
      const orderbook = init.specs.filter((spec) => spec.channel === 'orderbook');
      if (orderbook.length !== init.specs.length) {
        throw new FeedError('bad-args', 'depth 适配器只接受 orderbook 通道');
      }
      for (const spec of orderbook) {
        if (!options.accepts({ venue: spec.series.venue, ticker: spec.series.symbol })) {
          throw new FeedError('not-covered', `${spec.series.venue}/${spec.series.symbol} 没有盘口源`);
        }
      }

      const queue: StreamFrame[] = [];
      const controls = new Map<string, Control>();
      let ended = false;
      let wake: (() => void) | undefined;

      const push = (frame: StreamFrame): void => {
        if (ended) return;
        queue.push(frame);
        wake?.();
        wake = undefined;
      };

      const setState = (control: Control, state: 'live' | 'retrying'): void => {
        if (control.stopped || control.state === state) return;
        control.state = state;
        push({ kind: 'status', state });
      };

      /** 永久失败（没有这个源/标的写错）不再重试，否则会变成每 3 秒打一次空转。 */
      const stopPermanently = (control: Control): void => {
        control.state = 'retrying';
        push({ kind: 'status', state: 'retrying' });
        control.stopped = true;
        control.cancel?.();
        control.cancel = undefined;
        controls.delete(control.spec.key);
      };

      const fail = (control: Control, error: unknown): void => {
        if (error instanceof FeedError && (error.code === 'not-covered' || error.code === 'bad-args')) {
          stopPermanently(control);
          return;
        }
        setState(control, 'retrying');
        if (control.warned) return;
        control.warned = true;
        warn(`[depth] ${control.spec.series.venue}/${control.spec.series.symbol} 盘口读取失败:${String(error)}`);
      };

      const poll = (control: Control): void => {
        if (control.stopped || ended) return;
        void options.read(control.spec).then((snapshot) => {
          if (control.stopped || ended) return;
          if (snapshot === undefined) {
            setState(control, 'retrying');
          } else {
            control.warned = false;
            control.closed = snapshot.marketClosed === true;
            push({ kind: 'frame', key: control.spec.key, payload: snapshot });
            setState(control, 'live');
          }
        }).catch((error: unknown) => {
          if (control.stopped || ended) return;
          fail(control, error);
        }).finally(() => {
          if (control.stopped || ended || control.cancel !== undefined) return;
          control.cancel = schedule(() => {
            control.cancel = undefined;
            poll(control);
          }, control.closed === true ? closedIntervalMs : intervalMs);
        });
      };

      const start = (spec: StreamSpec): void => {
        if (controls.has(spec.key) || ended) return;
        const control: Control = { spec, stopped: false, warned: false };
        controls.set(spec.key, control);
        void options.live(spec, (result) => {
          if (control.stopped || ended) return;
          if (result.ok === true) {
            control.warned = false;
            push({ kind: 'frame', key: spec.key, payload: result.data });
            setState(control, 'live');
          } else {
            fail(control, `${result.code}: ${result.message}`);
          }
        }).then((live) => {
          if (control.stopped || ended) {
            live?.close();
            return;
          }
          if (live === undefined) {
            poll(control);
            return;
          }
          control.live = live;
        }).catch((error: unknown) => {
          if (control.stopped || ended) return;
          // 原生推送建立失败不改变订阅：退化成轮询，消费者仍能拿到快照。
          control.warned = false;
          warn(`[depth] ${spec.series.venue}/${spec.series.symbol} 原生推送不可用，回退轮询:${String(error)}`);
          poll(control);
        });
      };

      const stop = (spec: StreamSpec): void => {
        const control = controls.get(spec.key);
        if (control === undefined) return;
        control.stopped = true;
        control.cancel?.();
        control.cancel = undefined;
        try { control.live?.close(); } catch { /* 已经关闭 */ }
        controls.delete(spec.key);
      };

      for (const spec of orderbook) start(spec);

      return {
        ready: Promise.resolve(),
        subscribe(spec) {
          if (spec.channel === 'orderbook') start(spec);
        },
        unsubscribe(spec) {
          stop(spec);
        },
        frames: {
          async *[Symbol.asyncIterator]() {
            while (!ended) {
              const frame = queue.shift();
              if (frame !== undefined) {
                yield frame;
                continue;
              }
              await new Promise<void>((resolve) => { wake = resolve; });
            }
            while (queue.length > 0) yield queue.shift()!;
          },
        },
        async close() {
          ended = true;
          for (const control of [...controls.values()]) stop(control.spec);
          wake?.();
          wake = undefined;
        },
      };
    },
  };
}
