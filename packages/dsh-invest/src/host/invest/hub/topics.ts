/**
 * Hub 的 topic 账本：订阅单位、扇出、`peek` 与统计。
 *
 * 这一层是**纯内存**的：`push`/`reset`/`status` 必须便宜（不许 await 网络、不许
 * 解析大 JSON、不许写盘）。一个 sink 抛错不能影响其它 sink；错误计入 `dropped`
 * 并把该 sink 摘掉。
 *
 * 两种投递语义（docs/websocket §27.4）:
 * - `latest`：新订阅者立刻拿 `last`；慢消费者只留 1 个待发值；`coalesceMs`
 *   把窗口内的多次 publish 合成一次扇出。
 * - `journal`：按序每一帧；`push` 返回 `false` 表示这一帧没接住，进有界队列，
 *   **下一次 publish 时重试**。溢出时不静默丢：走 `reset(last)`（快照）或断开。
 *
 * @module dsh-invest/host/invest/hub/topics
 */

import type { StreamState } from '../../../shared/invest/stream.ts';

/** 投递语义：`latest` 只要最后一帧，`journal` 要按序每一帧。 */
export type TopicDelivery = 'latest' | 'journal';

/** 一个 topic 的配置。 */
export interface TopicSpec {
  /** `topicKey()`：只放会改变数据的身份。 */
  readonly key: string;
  readonly delivery: TopicDelivery;
  /** latest 的合并窗口；0/缺省 = 不合并。 */
  readonly coalesceMs?: number;
  /** 1→0 后的宽限（由 slot 层消费，账本只保存）。 */
  readonly idleGraceMs?: number;
  /** journal 的 per-sink 上限，缺省 64。 */
  readonly maxQueue?: number;
  /** journal 溢出策略：重置到最后一帧，或断开该 sink。 */
  readonly overflow?: 'reset' | 'disconnect';
}

/** 一个订阅者的投递目标。三个方法都必须非阻塞。 */
export interface TopicSink<T> {
  /** 返回 `false` = 这一帧没接住（journal 会入队重试）。 */
  push(frame: T): void | boolean;
  reset?(snapshot: T): void;
  status?(state: StreamState): void;
}

/** 一个 topic 的统计。 */
export interface TopicStats {
  readonly key: string;
  readonly delivery: TopicDelivery;
  readonly sinks: number;
  readonly dropped: number;
}

/** 造账本的入参；合并窗口需要一个注入的定时器。 */
export interface BroadcastPoolOptions {
  schedule?(fn: () => void, ms: number): () => void;
}

/** Hub 对内的 topic 面（pump / slot 调用）。 */
export interface BroadcastPool {
  subscribe<T>(spec: TopicSpec, sink: TopicSink<T>): { stop(): void };
  peek<T>(spec: Pick<TopicSpec, 'key'>): T | undefined;
  publish(key: string, payload: unknown): void;
  status(state: StreamState, keys?: ReadonlySet<string>): void;
  stats(): readonly TopicStats[];
  /** 累计计数（合并掉的帧）；`/health` 的 `coalesced`。 */
  counters(): { readonly coalesced: number };
  /** 取消待扇出的合并窗口；Hub 释放时调用。 */
  dispose(): void;
}

/** 一条已存在的 topic。 */
interface Topic {
  spec: TopicSpec;
  last: unknown;
  readonly entries: Set<Entry>;
  dropped: number;
  /** `publish` 先于订阅建账：第一个订阅者带来真正的 spec（delivery 等）。 */
  synthetic: boolean;
  cancelFlush?: () => void;
}

/** 一个 sink 的账本项。 */
interface Entry {
  readonly sink: TopicSink<unknown>;
  stopped: boolean;
  /** 没被接住的帧（journal 按序，latest 至多 1 个）。 */
  queue: unknown[];
  /** 一次溢出后进入「快照模式」：后续帧走 reset，直到 status('live') 或重新订阅。 */
  overflowed: boolean;
}

const DEFAULT_MAX_QUEUE = 64;

/**
 * 造一个 topic 账本。
 * @param options - 可选定时器（只为 `coalesceMs`）。
 * @returns 内存账本；不自己造定时器。
 */
export function createBroadcastPool(options: BroadcastPoolOptions = {}): BroadcastPool {
  const topics = new Map<string, Topic>();
  const schedule = options.schedule;
  let coalesced = 0;

  const topicOf = (spec: TopicSpec): Topic => {
    const existing = topics.get(spec.key);
    if (existing !== undefined) {
      if (existing.synthetic) {
        existing.spec = spec;
        existing.synthetic = false;
        return existing;
      }
      if (existing.spec.delivery !== spec.delivery) {
        throw new Error(`topic ${spec.key} 的 delivery 不一致：已有 ${existing.spec.delivery}，新来 ${spec.delivery}`);
      }
      return existing;
    }
    const created: Topic = { spec, last: undefined, entries: new Set(), dropped: 0, synthetic: false };
    topics.set(spec.key, created);
    return created;
  };

  /** 把一个 sink 从 topic 上摘掉（幂等）。 */
  const remove = (topic: Topic, entry: Entry): void => {
    if (entry.stopped) return;
    entry.stopped = true;
    topic.entries.delete(entry);
  };

  /** 投一帧；抛错的 sink 摘掉并计入 dropped。 */
  const deliver = (topic: Topic, entry: Entry, payload: unknown): 'ok' | 'retry' | 'dropped' => {
    try {
      return entry.sink.push(payload) === false ? 'retry' : 'ok';
    } catch {
      topic.dropped += 1;
      remove(topic, entry);
      try {
        entry.sink.status?.('down');
      } catch {
        // 状态回调本身失败也只能吞掉：它不能反过来打断扇出。
      }
      return 'dropped';
    }
  };

  /** 按序重试队列；遇到 `retry` 停下，等下一次 publish。 */
  const drain = (topic: Topic, entry: Entry): void => {
    while (entry.queue.length > 0 && !entry.stopped) {
      const result = deliver(topic, entry, entry.queue[0]);
      if (result === 'retry') return;
      entry.queue.shift();
      if (result === 'dropped') {
        entry.queue.length = 0;
        return;
      }
    }
  };

  /** journal 溢出：清队列，发快照或断开。 */
  const overflow = (topic: Topic, entry: Entry, payload: unknown): void => {
    entry.queue.length = 0;
    if ((topic.spec.overflow ?? 'reset') === 'disconnect' || entry.sink.reset === undefined) {
      remove(topic, entry);
      try {
        entry.sink.status?.('down');
      } catch {
        // 同上。
      }
      return;
    }
    entry.overflowed = true;
    try {
      entry.sink.reset(payload);
    } catch {
      topic.dropped += 1;
      remove(topic, entry);
    }
  };

  const fanout = (topic: Topic, payload: unknown): void => {
    const isJournal = topic.spec.delivery === 'journal';
    const maxQueue = Math.max(1, topic.spec.maxQueue ?? DEFAULT_MAX_QUEUE);
    for (const entry of [...topic.entries]) {
      if (entry.stopped) continue;
      if (!isJournal) {
        // latest：只留最新的待发值，慢消费者不堆积。
        entry.queue.length = 0;
        if (deliver(topic, entry, payload) === 'retry') entry.queue.push(payload);
        continue;
      }
      if (entry.overflowed) {
        if (entry.sink.reset === undefined) {
          remove(topic, entry);
          continue;
        }
        try {
          entry.sink.reset(payload);
        } catch {
          topic.dropped += 1;
          remove(topic, entry);
        }
        continue;
      }
      if (entry.queue.length >= maxQueue) {
        overflow(topic, entry, payload);
        continue;
      }
      entry.queue.push(payload);
      drain(topic, entry);
    }
  };

  return {
    subscribe(spec, sink) {
      const topic = topicOf(spec);
      const entry: Entry = { sink: sink as TopicSink<unknown>, stopped: false, queue: [], overflowed: false };
      topic.entries.add(entry);
      if (topic.last !== undefined) {
        if (topic.spec.delivery === 'journal') {
          if (entry.sink.reset !== undefined) {
            try {
              entry.sink.reset(topic.last);
            } catch {
              topic.dropped += 1;
            }
          }
        } else if (deliver(topic, entry, topic.last) === 'retry') {
          entry.queue.push(topic.last);
        }
      }
      let active = true;
      return {
        stop() {
          if (!active) return;
          active = false;
          remove(topic, entry);
        },
      };
    },

    peek<T>(spec: Pick<TopicSpec, 'key'>): T | undefined {
      return topics.get(spec.key)?.last as T | undefined;
    },

    publish(key, payload) {
      let topic = topics.get(key);
      if (topic === undefined) {
        // 没有订阅者也要留住 last：迟到者靠 peek 拿到「现在是什么」。
        topic = { spec: { key, delivery: 'latest' }, last: undefined, entries: new Set(), dropped: 0, synthetic: true };
        topics.set(key, topic);
      }
      topic.last = payload;
      if (topic.spec.delivery === 'journal') {
        fanout(topic, payload);
        return;
      }
      const coalesceMs = topic.spec.coalesceMs ?? 0;
      if (coalesceMs > 0 && schedule !== undefined && topic.entries.size > 0) {
        // 窗口内只扇出一次；`last` 已被最新值覆盖。被覆盖掉的帧数就是 coalesced。
        if (topic.cancelFlush !== undefined) coalesced += 1;
        topic.cancelFlush ??= schedule(() => {
          topic.cancelFlush = undefined;
          fanout(topic, topic.last);
        }, coalesceMs);
        return;
      }
      fanout(topic, payload);
    },

    status(state, keys) {
      for (const topic of topics.values()) {
        if (keys !== undefined && !keys.has(topic.spec.key)) continue;
        for (const entry of [...topic.entries]) {
          if (entry.stopped) continue;
          if (state === 'live') {
            // 恢复：清掉快照模式的标记，下一次 publish 重新从 push 开始。
            entry.overflowed = false;
            entry.queue.length = 0;
          }
          try {
            entry.sink.status?.(state);
          } catch {
            // 同上。
          }
        }
      }
    },

    counters() {
      return { coalesced };
    },

    stats() {
      return [...topics.values()]
        .filter((topic) => topic.entries.size > 0)
        .map((topic) => ({
          key: topic.spec.key,
          delivery: topic.spec.delivery,
          sinks: topic.entries.size,
          dropped: topic.dropped,
        }));
    },

    dispose() {
      for (const topic of topics.values()) topic.cancelFlush?.();
      topics.clear();
    },
  };
}

/** journal 的默认上限；导出给 slot/pump 的测试与文档共用。 */
export const JOURNAL_MAX_QUEUE = DEFAULT_MAX_QUEUE;
