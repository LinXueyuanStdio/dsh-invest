/**
 * 长连接契约：provider 描述**一条连接**，核心拥有它的生命周期。
 *
 * 这里只有类型，没有定时器、没有重连循环。provider 实现 `connect(init)` 返回
 * 一个 `ConnectionDriver`；Hub（`host/invest/hub/`）负责 0→1 建连、1→0 宽限、
 * 退避重连、引用计数与扇出。
 *
 * @module dsh-invest/shared/invest/stream
 */

import type { EgressPort } from './manifest.ts';
import type { SeriesKey } from './identity.ts';

/** 一条流的通道。M3 只实现 bars；其余留给各自的数据面计划。 */
export type StreamChannel = 'bars' | 'ticker' | 'orderbook' | 'trades';

/** Hub 的订阅单位（不含页面 / 客户端 / 请求 id）。 */
export interface StreamSpec {
  /** 核心分配；帧必须原样带回。 */
  readonly key: string;
  readonly series: SeriesKey;
  readonly channel: StreamChannel;
  /** 服务端盯盘所属工作区；浏览器订阅可缺省。 */
  readonly workspace?: string;
  /** 盘口档数；只对 `orderbook` 有意义。 */
  readonly depth?: number;
  /** 成交/bar 的条数上限。 */
  readonly limit?: number;
}

/** 流的状态；`down` 只在宽限关停或失败放弃时出现。 */
export type StreamState = 'live' | 'retrying' | 'down';

/** provider 推给 Hub 的一帧。 */
export type StreamFrame =
  | { readonly kind: 'frame'; readonly key: string; readonly payload: unknown; readonly closed?: boolean }
  | { readonly kind: 'status'; readonly state: 'live' | 'retrying' };

/**
 * provider 能用的最小 socket 面（由核心创建，代理/UA/超时归核心）。
 *
 * 结构类型，不 import `ws`，因此 shared 层不绑定 Node 的 WebSocket 实现。
 */
export interface ConnectionSocket {
  /** 握手成功；driver 的 `ready` 在它之后解析。 */
  onOpen(handler: () => void): void;
  send(data: string): void;
  close(): void;
  onMessage(handler: (data: string) => void): void;
  onClose(handler: () => void): void;
  onError(handler: (error: unknown) => void): void;
}

/** 建连入参。 */
export interface ConnectionInit {
  /** 物理连接单位：`(venue, connKey)` 里的后半段。 */
  readonly connKey: string;
  /** 建连时一起上路的订阅集合。 */
  readonly specs: readonly StreamSpec[];
  readonly port: EgressPort;
  readonly signal: AbortSignal;
  /**
   * 开一条 WebSocket；核心已经应用好代理/UA/超时。缺席时 facet 只能回 not-covered。
   */
  readonly openSocket?: (url: string, opts?: { readonly workspace?: string }) => Promise<ConnectionSocket> | ConnectionSocket;
}

/**
 * 一条连接的驱动。
 *
 * `ready` 解析 = 连上且首批订阅被上游确认；`subscribe` 幂等，只在 topic 0→1 时调；
 * `close` 幂等；`frames` 结束时 Hub 负责决定「重连还是放弃」。
 */
export interface ConnectionDriver {
  readonly ready: Promise<void>;
  subscribe(spec: StreamSpec): void;
  unsubscribe?(spec: StreamSpec): void;
  readonly frames: AsyncIterable<StreamFrame>;
  close(): Promise<void>;
}
