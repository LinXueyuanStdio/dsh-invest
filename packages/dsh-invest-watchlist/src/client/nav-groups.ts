/**
 * 导航「自选」悬停浮层与自选页共享的分组选择面。
 *
 * 浮层与页面不在同一棵树上（浮层由核心导航条渲染），而自选页的分组状态在页面
 * 内部。这里只做一件事：浮层请求切到某个分组，页面取走并执行。
 *
 * 请求**不设作用域键**：浮层按当前页面的会话/工作区读分组，同一份请求只该被
 * 自选一级页消费；窗口与 Vela 侧栏不传这里，也就不会跟着跳组。
 *
 * 页面已挂载时顺带把**当前分组与计数**交给浮层：悬停一次就发一次整份自选文档
 * 的读取，在万行自选上是一笔没必要的账；页面没挂载过（第一次就从浮层进来）才
 * 由浮层自己读。
 *
 * @module dsh-invest-watchlist/client/nav-groups
 */

import type { WatchlistGroup } from 'dsh-invest/client/service';
import type { GroupStat } from './query.ts';

/** 浮层要画的分组与计数。 */
export interface WatchlistNavGroupList {
  readonly groups: readonly WatchlistGroup[];
  /** `GROUP_ALL` 与各分组的计数（含子分组）。 */
  readonly stats: ReadonlyMap<string, GroupStat>;
}

/** 分组选择面。 */
export interface WatchlistNavGroups {
  /** 订阅浮层发来的切组请求。 */
  subscribe(listener: () => void): () => void;
  /** 当前选中的分组；页面还没回报过时为 `undefined`。 */
  activeGroup(): string | undefined;
  /** 页面回报它此刻选中的分组。 */
  publishActive(groupId: string): void;
  /** 页面（或浮层自己读完）交来分组与计数。 */
  publishGroups(next: WatchlistNavGroupList): void;
  /** 已知的分组与计数；没有时为 `undefined`。 */
  list(): WatchlistNavGroupList | undefined;
  /** 浮层请求切到某个分组，然后切页。 */
  select(groupId: string): void;
  /** 页面取走最近一次切组请求（取走即清空）。 */
  consume(): string | undefined;
}

/**
 * 造一个分组选择面。
 * @returns 选择面。
 */
export function createWatchlistNavGroups(): WatchlistNavGroups {
  const listeners = new Set<() => void>();
  let active: string | undefined;
  let pending: string | undefined;
  let known: WatchlistNavGroupList | undefined;

  const notify = (): void => {
    for (const listener of [...listeners]) {
      try {
        listener();
      } catch {
        /* 一个订阅者抛错不该拦住页面取走请求 */
      }
    }
  };

  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    activeGroup: () => active,
    publishActive(groupId) {
      // 请求还没被页面取走时别用旧的选中态盖掉它。
      if (pending !== undefined) return;
      active = groupId;
    },
    publishGroups(next) {
      known = next;
    },
    list: () => known,
    select(groupId) {
      active = groupId;
      pending = groupId;
      notify();
    },
    consume() {
      const next = pending;
      pending = undefined;
      return next;
    },
  };
}
