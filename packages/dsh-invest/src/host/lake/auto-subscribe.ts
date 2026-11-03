/**
 * 读即订阅:谁被读过,谁才进湖;十分钟没人读,就退订。
 *
 * 为什么要有它:湖的订阅文件原先是「全市场常驻」(`symbols: "*"`,≈500 标的 × 2 周期),
 * 而实际被读的序列只有个位数。那 1000 条序列每 60 秒轮一遍,在慢链路上每一轮都在
 * 超时 —— 一份从来没被读到的数据,把链路占满了。
 *
 * 三条边界:
 *  1. **用户手写的条目永远不碰**(没有 `auto: true` 的那些)。自动条目的唯一来源是
 *     这里的 `touch`,所以 `sweep` 可以整条重写它。
 *  2. **`touch` 幂等**:同一序列重复读不产生新条目。
 *  3. **写订阅走 CAS**(`writeScope` 的 revision),冲突就重读重试一次 —— 用户可能
 *     正在界面上编辑订阅。
 *
 * @module dsh-invest/host/lake/auto-subscribe
 */

import { readScope, writeScope, type ScopeEntry, type ScopeFile } from './scope.ts';
import { TF_MS, type SeriesKey } from './types.ts';

/** 构造参数。 */
export interface AutoSubscriptionOptions {
  readonly root: string;
  readonly now?: () => number;
  /** 自动订阅的总序列上限;超了按「最久没读」淘汰。缺省 200。 */
  readonly maxSeries?: number;
  /** 多久没读就退订;缺省 10 分钟。 */
  readonly idleMs?: number;
}

/** 自动订阅面。 */
export interface AutoSubscriptions {
  /** 记一次「这条序列被读过」,必要时写进订阅文件。 */
  touch(key: SeriesKey, sinceMs: number): Promise<void>;
  /** 淘汰过期的自动条目(每个同步周期跑一次)。 */
  sweep(): Promise<void>;
  /** 当前自动订阅的序列(诊断/测试)。 */
  list(): readonly SeriesKey[];
}

const DEFAULT_MAX_SERIES = 200;
const DEFAULT_IDLE_MS = 10 * 60_000;
const DAY = 86_400_000;

/** 序列的稳定键。 */
function keyIdOf(key: SeriesKey): string {
  return [key.venue, key.marketType, key.symbol, key.kind, key.tf].join('\u0000');
}

/** `sinceMs` 的跨度 → `-Nd`(订阅文件里只认这种相对写法)。 */
function sinceOf(spanMs: number): string {
  const days = Math.max(1, Math.round(spanMs / DAY));
  return `-${days}d`;
}

/**
 * 造一个自动订阅器。
 * @param options - 根、时钟、上限与空闲期。
 * @returns 订阅面。
 */
export function createAutoSubscriptions(options: AutoSubscriptionOptions): AutoSubscriptions {
  const now = options.now ?? Date.now;
  const maxSeries = options.maxSeries ?? DEFAULT_MAX_SERIES;
  const idleMs = options.idleMs ?? DEFAULT_IDLE_MS;
  /** 被读过的序列 → 最后读的时刻与跨度。 */
  const touched = new Map<string, { key: SeriesKey; at: number; sinceMs: number }>();
  /**
   * 第一次 sweep 无条件写一次。
   *
   * 进程重启后内存里没有任何 touch 记录,而磁盘上还留着上一次会话写下的 auto
   * 条目 —— 只在「删到了东西」时才写的话,那些条目永远不会被清掉,于是「关掉面板
   * 再重启」仍然在后台采集。第一次 sweep 就是清账的时机。
   */
  let settled = false;

  /** 从内存重建 auto 条目(按 venue+marketType 分组)。 */
  const autoEntries = (): ScopeEntry[] => {
    const groups = new Map<string, { venue: string; marketType: string; symbols: Set<string>; tfs: Set<string>; sinceMs: number }>();
    for (const entry of touched.values()) {
      const id = `${entry.key.venue}\u0000${entry.key.marketType}`;
      let group = groups.get(id);
      if (group === undefined) {
        group = { venue: entry.key.venue, marketType: entry.key.marketType, symbols: new Set(), tfs: new Set(), sinceMs: entry.sinceMs };
        groups.set(id, group);
      }
      group.symbols.add(entry.key.symbol);
      group.tfs.add(entry.key.tf);
      group.sinceMs = Math.max(group.sinceMs, entry.sinceMs);
    }
    return [...groups.values()].map((group) => ({
      venue: group.venue,
      marketType: group.marketType,
      symbols: [...group.symbols],
      kinds: ['trade'] as const,
      tf: [...group.tfs] as SeriesKey['tf'][],
      since: sinceOf(group.sinceMs),
      auto: true as const,
    }));
  };

  /** 读 → 替换 auto 条目 → CAS 写;冲突重试一次。 */
  const persist = async (): Promise<void> => {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const current = await readScope(options.root);
      const kept = current.subscriptions.filter((entry) => entry.auto !== true);
      const next: ScopeFile = { version: 1, revision: current.revision, subscriptions: [...kept, ...autoEntries()] };
      try {
        await writeScope(options.root, next, current.revision);
        return;
      } catch {
        // CAS 冲突(用户在界面上改了订阅):重读再来一次。
      }
    }
  };

  return {
    async touch(key, sinceMs) {
      const id = keyIdOf(key);
      const at = now();
      const existing = touched.get(id);
      if (existing !== undefined && at - existing.at < 1_000) return;
      touched.set(id, { key, at, sinceMs });
      // 超上限:淘汰最久没读的(自己不淘汰)。
      if (touched.size > maxSeries) {
        const victims = [...touched.entries()]
          .filter(([other]) => other !== id)
          .sort((left, right) => left[1].at - right[1].at)
          .slice(0, touched.size - maxSeries);
        for (const [victim] of victims) touched.delete(victim);
      }
      await persist();
    },
    async sweep() {
      const at = now();
      let changed = false;
      for (const [id, entry] of [...touched.entries()]) {
        if (at - entry.at < idleMs) continue;
        touched.delete(id);
        changed = true;
      }
      if (changed || !settled) {
        settled = true;
        await persist();
      }
    },
    list() {
      return [...touched.values()].map((entry) => entry.key);
    },
  };
}

/** 序列的周期毫秒(给调用方算 `sinceMs` 用;未知周期返回一天)。 */
export function timeframeMsOf(key: SeriesKey): number {
  return TF_MS[key.tf] ?? DAY;
}
