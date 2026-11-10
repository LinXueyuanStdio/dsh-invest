/**
 * Hub 的 topic 账本：订阅单位、扇出、`peek` 与统计。
 *
 * 这一层是**纯内存**的：`push`/`reset`/`status` 必须便宜（不许 await 网络、不许
 * 解析大 JSON、不许写盘）。一个 sink 抛错不能影响其它 sink；错误计入 `dropped`
 * 并把该 sink 摘掉。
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
  push(frame: T): void;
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

/** Hub 对内的 topic 面（pump / slot 调用）。 */
export interface BroadcastPool {
  subscribe<T>(spec: TopicSpec, sink: TopicSink<T>): { stop(): void };
  peek<T>(spec: Pick<TopicSpec, 'key'>): T | undefined;
  publish(key: string, payload: unknown): void;
  status(state: StreamState): void;
  stats(): readonly TopicStats[];
}

/** 一条已存在的 topic。 */
interface Topic {
  readonly spec: TopicSpec;
  last: unknown;
  readonly entries: Set<Entry>;
  dropped: number;
}

/** 一个 sink 的账本项。 */
interface Entry {
  readonly sink: TopicSink<unknown>;
  stopped: boolean;
  /** journal 已投递但未被消费的帧数（同步 sink 只是计数）。 */
  queue: unknown[];
  /** 一次溢出后进入「快照模式」：后续帧走 reset，直到 status('live') 或重新订阅。 */
  overflowed: boolean;
}

const DEFAULT_MAX_QUEUE = 64;

/**
 * 造一个 topic 账本。
 * @returns 内存账本；不持有定时器。
 */
export function createBroadcastPool(): BroadcastPool {
  const topics = new Map<string, Topic>();

  const topicOf = (spec: TopicSpec): Topic => {
    const existing = topics.get(spec.key);
    if (existing !== undefined) {
      if (existing.spec.delivery !== spec.delivery) {
        throw new Error(`topic ${spec.key} 的 delivery 不一致：已有 ${existing.spec.delivery}，新来 ${spec.delivery}`);
      }
      return existing;
    }
    const created: Topic = { spec, last: undefined, entries: new Set(), dropped: 0 };
    topics.set(spec.key, created);
    return created;
  };

  /** 把一个 sink 从 topic 上摘掉（幂等）。 */
  const remove = (topic: Topic, entry: Entry): void => {
    if (entry.stopped) return;
    entry.stopped = true;
    topic.entries.delete(entry);
  };

  return {
    subscribe(spec, sink) {
      const topic = topicOf(spec);
      const entry: Entry = { sink: sink as TopicSink<unknown>, stopped: false, queue: [], overflowed: false };
      topic.entries.add(entry);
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
        topic = { spec: { key, delivery: 'latest' }, last: undefined, entries: new Set(), dropped: 0 };
        topics.set(key, topic);
      }
      topic.last = payload;
      const isJournal = topic.spec.delivery === 'journal';
      const maxQueue = topic.spec.maxQueue ?? DEFAULT_MAX_QUEUE;
      for (const entry of [...topic.entries]) {
        if (entry.stopped) continue;
        if (isJournal) {
          if (entry.overflowed) {
            // 已经判定跟不上：继续给完整快照，而不是把队列越堆越长。
            try {
              entry.sink.reset?.(payload);
            } catch {
              topic.dropped += 1;
            }
            continue;
          }
          if (entry.queue.length >= maxQueue) {
            entry.queue.length = 0;
            const overflow = topic.spec.overflow ?? 'reset';
            if (overflow === 'disconnect') {
              remove(topic, entry);
              try {
                entry.sink.status?.('down');
              } catch {
                // 状态回调失败不能反过来打断扇出。
              }
            } else {
              entry.overflowed = true;
              try {
                entry.sink.reset?.(payload);
              } catch {
                topic.dropped += 1;
              }
            }
            continue;
          }
          entry.queue.push(payload);
        }
        try {
          entry.sink.push(payload);
        } catch {
          topic.dropped += 1;
          remove(topic, entry);
          try {
            entry.sink.status?.('down');
          } catch {
            // 状态回调本身失败也只能吞掉：它不能反过来打断扇出。
          }
        }
      }
    },

    status(state) {
      for (const topic of topics.values()) {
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
  };
}

/** journal 的默认上限；导出给 slot/pump 的测试与文档共用。 */
export const JOURNAL_MAX_QUEUE = DEFAULT_MAX_QUEUE;
