/**
 * agent 的订阅端口：把 `MuxBroker` 包成 executor 的 `SubscriptionPort`。
 *
 * 一条订阅就是 broker 里的一条引用：同 kind+key 的多个 agent 各占一条 ref，broker
 * 仍只开一份上游。帧不进 mux 连接 —— 它们被折成每个订阅者各自的一次投递（inject），
 * 所以订阅者之间不共享投递状态，也没有默认广播。
 *
 * 两条约束：
 *  1. **按订阅保序**。`sink.push` 是同步回调而投递是异步的；每个订阅一条 promise 链，
 *     帧按到达顺序投递，慢投递不会让后一帧超车。
 *  2. **工作区是授权边界**。`workspaceOf` 解析不出工作区就拒绝（fail closed）。
 *
 * @module dsh-invest/host/mux/session-subscriptions
 */

import type { SubscriptionPort } from 'dsh-invest-executor';
import { isKindId, type KindId } from '../../shared/mux/wire.ts';
import type { MuxBroker } from './broker.ts';
import type { MuxHandle, MuxSink } from './server.ts';

/** 一帧的附加信息（与 `MuxSink.push` 的 meta 同形）。 */
export type SubscriptionFrameMeta = NonNullable<Parameters<MuxSink['push']>[1]>;

/** 一次要交给 agent 的投递。 */
export interface MuxSubscriptionDelivery {
  readonly agentSessionId: string;
  readonly subscriptionId: string;
  readonly kind: KindId;
  readonly key: unknown;
  readonly payload: unknown;
  readonly meta?: SubscriptionFrameMeta;
}

/**
 * 投递端口。返回的 id 是给投影与 UI 用的回执；端口自身不消费它们。
 *
 * 投递失败就是这一次失败：不排队、不重试（重试会让 agent 看到重复的行情）。
 */
export type MuxSubscriptionDeliver = (
  input: MuxSubscriptionDelivery,
) => Promise<{ messageId?: string; agentSeq?: number }>;

/**
 * 端口 + 收尾面。
 *
 * `SubscriptionPort` 只有逐条 open/close；agent 会话结束与宿主关机需要一次释放，
 * 所以另给两个方法。返回值仍满足 `SubscriptionPort`，compose 那边只认它。
 */
export interface PublishFrame {
  readonly kind: KindId;
  readonly key: unknown;
  readonly payload: unknown;
  readonly meta?: SubscriptionFrameMeta;
  /** 只投给这些 agent 会话；省略 = 不投（调用方必须给出归属边界）。 */
  readonly agentSessionIds: readonly string[];
}

export interface MuxSessionSubscriptions extends SubscriptionPort {
  /**
   * 把一帧非上游事件（trigger/fired）投给匹配 kind+key 的订阅者；返回投递条数。
   * 只走已经存在的订阅，不开新上游，也不校验工作区。
   */
  publish(frame: PublishFrame): Promise<number>;
  /** 停掉这个 agent 的全部订阅并返回条数；幂等，不影响别的 agent。 */
  closeAll(agentSessionId: string): Promise<number>;
  /** 停掉全部订阅（宿主关机）；幂等。 */
  dispose(): Promise<void>;
}

/** 构造参数。 */
export interface MuxSessionSubscriptionsOptions {
  readonly broker: Pick<MuxBroker, 'subscribe'>;
  /** agent 会话 → 工作区；解析不出即拒绝开订阅。 */
  readonly workspaceOf: (agentSessionId: string) => string | undefined | Promise<string | undefined>;
  readonly deliver: MuxSubscriptionDeliver;
  /**
   * agent 面的准入：返回说明即在 `open` 阶段拒绝，不碰上游。
   *
   * 页面投影（`exec-view` / `dataset session-view`）不能投给 agent：它们的帧会因为
   * 本次投递写下的 `inject/*` 记账事件而变化，投回去就是「自己唤醒自己」。agent 读
   * 快照走 `executor.snapshot`，跟踪事件走 `exec-journal` / `session-journal`。
   */
  readonly agentDeny?: (kind: KindId, key: unknown) => string | undefined;
  /** 非致命失败的出口（停上游失败、投递失败）。 */
  readonly warn?: (message: string) => void;
}

/** 一条 agent 订阅的登记。 */
interface Subscription {
  readonly subscriptionId: string;
  readonly owner: string;
  readonly kind: KindId;
  readonly key: unknown;
  readonly abort: AbortController;
  /** 投递链：链尾永远是最后一次投递。 */
  chain: Promise<void>;
  stopped: boolean;
  handle?: MuxHandle;
}

/** 失败消息的文本投影。 */
function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * 造订阅端口。
 * @param options - 上游 broker、工作区解析与投递。
 * @returns 逐条订阅面 + 一次释放的收尾面。
 */
export function createMuxSessionSubscriptions(options: MuxSessionSubscriptionsOptions): MuxSessionSubscriptions {
  const warn = options.warn ?? ((): void => {});
  const records = new Map<string, Subscription>();
  let seq = 0;

  function report(subscriptionId: string, code: string, message: string): void {
    warn(`[mux] 订阅 ${subscriptionId} ${code}:${message}`);
  }

  /** 工作区解析；抛错等同于解析不出。 */
  async function workspaceFor(agentSessionId: string): Promise<string | undefined> {
    try {
      return await options.workspaceOf(agentSessionId);
    } catch {
      return undefined;
    }
  }

  /** 投一帧；失败只记账，链继续往下走。 */
  async function flush(record: Subscription, payload: unknown, meta?: SubscriptionFrameMeta): Promise<void> {
    if (record.stopped) return;
    try {
      await options.deliver({
        agentSessionId: record.owner,
        subscriptionId: record.subscriptionId,
        kind: record.kind,
        key: record.key,
        payload,
        ...(meta === undefined ? {} : { meta }),
      });
    } catch (error) {
      report(record.subscriptionId, 'deliver-failed', messageOf(error));
    }
  }

  /** 稳定序列化：kind 的 key 是小对象，顺序不同不该算不同订阅。 */
  function stableKey(value: unknown): string {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) return JSON.stringify(value);
    const entries = Object.entries(value as Record<string, unknown>)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, entry]) => [key, stableKey(entry)]);
    return JSON.stringify(entries);
  }

  /** 这条订阅的接收端：同步入链，保证到达顺序就是投递顺序。 */
  function createSink(record: Subscription): MuxSink {
    return {
      push(payload, meta) {
        if (record.stopped) return false;
        record.chain = record.chain.then(() => flush(record, payload, meta));
        return true;
      },
      status() {
        // 投递面只有 inject 的四个状态；live/retrying/down 只对浏览器订阅者有意义。
      },
      error(code, message) {
        report(record.subscriptionId, code, message);
      },
    };
  }

  /** 停掉一条订阅（幂等）。先断信号再停上游，与 mux server 的顺序一致。 */
  function stop(record: Subscription): void {
    if (record.stopped) return;
    record.stopped = true;
    record.abort.abort(new Error('mux: 订阅已停止'));
    try {
      record.handle?.stop();
    } catch (error) {
      report(record.subscriptionId, 'stop-failed', messageOf(error));
    }
    record.handle = undefined;
  }

  /** 停掉一批记录并返回条数；closeAll 与 dispose 共用。 */
  function closeWhere(match: (record: Subscription) => boolean): number {
    let closed = 0;
    // 先拷一份：循环里会删账本。
    for (const record of [...records.values()]) {
      if (!match(record)) continue;
      records.delete(record.subscriptionId);
      stop(record);
      closed += 1;
    }
    return closed;
  }

  return {
    async publish(frame) {
      const allowed = new Set(frame.agentSessionIds);
      if (allowed.size === 0) return 0;
      const wanted = stableKey(frame.key);
      let delivered = 0;
      for (const record of [...records.values()]) {
        if (record.stopped || record.kind !== frame.kind || !allowed.has(record.owner)) continue;
        if (stableKey(record.key) !== wanted) continue;
        record.chain = record.chain.then(() => flush(record, frame.payload, frame.meta));
        delivered += 1;
      }
      return delivered;
    },
    async open({ agentSessionId, kind, key, subscriptionId }) {
      if (!isKindId(kind)) {
        throw Object.assign(new Error(`未知订阅 kind '${kind}'`), { code: 'unsupported' });
      }
      const denial = options.agentDeny?.(kind, key);
      if (denial !== undefined) {
        throw Object.assign(new Error(denial), { code: 'forbidden' });
      }
      // 工作区只在这里当授权判据；转发给 kind 的是 agent 会话 id（见下）。
      if ((await workspaceFor(agentSessionId)) === undefined) {
        throw Object.assign(new Error(`agent 会话 ${agentSessionId} 没有工作区`), { code: 'forbidden' });
      }
      if (subscriptionId !== undefined) {
        const existing = records.get(subscriptionId);
        if (existing !== undefined) {
          // 恢复会被重复调用（手动 open + 开机 restore）；同一条订阅只开一次。
          if (existing.owner === agentSessionId && existing.kind === kind
            && !existing.stopped && stableKey(existing.key) === stableKey(key)) {
            return { subscriptionId };
          }
          throw Object.assign(new Error(`订阅 ${subscriptionId} 已被占用`), { code: 'conflict' });
        }
      }
      const id = subscriptionId ?? `sub_${String(++seq)}`;
      if (subscriptionId !== undefined) {
        const minted = /^sub_(\d+)$/.exec(subscriptionId);
        if (minted !== null) seq = Math.max(seq, Number(minted[1]));
      }
      const record: Subscription = {
        subscriptionId: id,
        owner: agentSessionId,
        kind,
        key,
        abort: new AbortController(),
        chain: Promise.resolve(),
        stopped: false,
      };
      const sink = createSink(record);
      records.set(record.subscriptionId, record);
      try {
        /*
         * `sessionId` 传 agent 会话 id：kind 的规划器拿它经同一个 `workspaceOf` 解析工作区，
         * 并把它算进共享身份。缺了它，不同工作区的两个 agent 会话会共用一条上游。
         */
        record.handle = await options.broker.subscribe({
          kind,
          key,
          sessionId: agentSessionId,
          sink,
          signal: record.abort.signal,
        });
      } catch (error) {
        record.stopped = true;
        records.delete(record.subscriptionId);
        throw error;
      }
      /*
       * 开的过程中被 closeAll/dispose 收走（agent 会话在订阅还没开好时就结束了）：
       * 这条句柄没人能再 close，自己停掉，别把上游留成孤儿。
       */
      if (record.stopped) {
        try {
          record.handle.stop();
        } catch (error) {
          report(record.subscriptionId, 'stop-failed', messageOf(error));
        }
        record.handle = undefined;
        throw Object.assign(new Error('订阅在打开期间被关闭'), { code: 'aborted' });
      }
      return { subscriptionId: record.subscriptionId };
    },
    async close({ agentSessionId, subscriptionId }) {
      const record = records.get(subscriptionId);
      if (record === undefined) return false;
      if (record.owner !== agentSessionId) return false;
      records.delete(subscriptionId);
      stop(record);
      return true;
    },
    async closeAll(agentSessionId) {
      return closeWhere((record) => record.owner === agentSessionId);
    },
    async dispose() {
      closeWhere(() => true);
    },
  };
}
