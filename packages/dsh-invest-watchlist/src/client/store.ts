/**
 * 自选客户端 store:文档、可见窗口行情、刷新策略与写冲突。
 *
 * ## 刷新由 `refreshSec` 决定,**没有 demo 频率控件**
 *
 * 轮询是一条 `setTimeout` 链(不是 `setInterval`):上一次请求结束后才安排下一次,
 * 慢网络下不会叠加请求。窗口 `visible === false` 时**完全停表**;恢复时只立即刷新
 * 一次,然后按 `refreshSec` 继续。手动「立即刷新」不改变这个节奏。
 *
 * ## 行情只取可见窗口
 *
 * 表格把当前可见范围的 instrumentId 交给 `setQuotesVisible`,store 去重、比较签名、
 * 短暂防抖后再取。10,000 行的自选不会因为打开一次页面就发 10,000 条行情请求。
 *
 * ## 写冲突不合并
 *
 * 所有写都带 `baseRevision`;409 时把错误放进 snapshot 并**保留本地文档** ——
 * 主表显示「已被其它窗口修改」,由用户决定重试,而不是把别人的改动覆盖掉。
 *
 * @module dsh-invest-watchlist/client/store
 */

import type { WatchlistDocument, WatchlistOp, WatchlistQuote } from 'dsh-invest/client/service';
import type { WatchlistApi } from './api.ts';

/** 自选作用域。 */
export type WatchlistScopeKind = 'workspace' | 'global';

/** 可重试的错误说明。 */
export interface WatchlistError {
  readonly code: string;
  readonly message: string;
  readonly retryable: boolean;
}

/** 一次渲染读到的快照。**同一状态在两次变更之间返回同一个对象**。 */
export interface WatchlistSnapshot {
  readonly status: 'loading' | 'ready' | 'unavailable';
  readonly document?: WatchlistDocument;
  readonly quotes: ReadonlyMap<string, WatchlistQuote>;
  readonly error?: WatchlistError;
  readonly source?: 'file' | 'backup' | 'default';
  readonly lastUpdated: number;
  readonly stale: boolean;
  /** 选中的 membership id(同一只票在多个组时选中的是 membership)。 */
  readonly selected: string | null;
  readonly refreshing: boolean;
  readonly visible: boolean;
}

/** 构造参数。 */
export interface WatchlistStoreOptions {
  readonly api: WatchlistApi;
  readonly scope?: WatchlistScopeKind;
  /** 刷新间隔(秒);缺省 5。 */
  readonly refreshSec?: number;
  readonly now?: () => number;
  readonly setTimeoutImpl?: typeof setTimeout;
  readonly clearTimeoutImpl?: typeof clearTimeout;
}

/** 新增一条 membership 的入参。 */
export interface WatchlistAdditionInput {
  readonly instrumentId: string;
  /** 行情来源 id:从目录里选出来时带上,读取期不再猜。 */
  readonly provider?: string;
  /** 规范市场键(`spot` / `linear-usdt` / …):同上。 */
  readonly market?: string;
  readonly groupId: string;
  readonly note?: string;
  readonly tags?: readonly string[];
}

/** 客户端 store 面。 */
export interface WatchlistStore {
  subscribe(listener: () => void): () => void;
  getSnapshot(): WatchlistSnapshot;
  /**
   * 可见性。`false` 停表,`true` 立即刷新一次再按间隔继续。
   * @param visible - 是否可见。
   */
  setVisible(visible: boolean): void;
  /**
   * 手动刷新(不改变轮询节奏)。
   * @returns 完成后 resolve。
   */
  refresh(): Promise<void>;
  /** 改刷新间隔(秒,夹到 1–300)。 */
  setRefreshSec(seconds: number): void;
  add(items: readonly WatchlistAdditionInput[]): Promise<boolean>;
  remove(itemIds: readonly string[]): Promise<boolean>;
  removeInstrument(instrumentId: string): Promise<boolean>;
  move(itemIds: readonly string[], groupId: string): Promise<boolean>;
  /** 新建一个顶层分组;成功返回 group id。 */
  createGroup(name: string): Promise<string | undefined>;
  pin(itemIds: readonly string[], pinned: boolean): Promise<boolean>;
  /** 持久化本自选的列/排序(不改文档其它字段)。 */
  setView(view: NonNullable<WatchlistDocument['view']>): Promise<boolean>;
  /**
   * 浅合并几个文档字段(分组排序等只改一处的写入)。
   *
   * 与 `replace` 的差别只在**发出去多少**:patch 只带改动的字段,服务端保留
   * items/labels/view,另一个窗口同时改的成员关系不会被这份旧文档盖回去。
   * @param patch - 要替换的字段(数组字段整块替换)。
   */
  patch(patch: Partial<Pick<WatchlistDocument, 'groups' | 'items' | 'labels' | 'view'>>): Promise<boolean>;
  /** 整份替换(导入/重置)。 */
  replace(document: WatchlistDocument): Promise<boolean>;
  /** 选中一条 membership;`null` 取消。 */
  select(itemId: string | null): void;
  /** 表格把可见窗口的标的交给这里;store 只对**变化**的窗口取行情。 */
  setQuotesVisible(instrumentIds: readonly string[]): void;
  /** 清定时器与订阅。 */
  dispose(): void;
}

/** 刷新间隔的下限/上限/默认值。 */
export const REFRESH_SEC_MIN = 1;
export const REFRESH_SEC_MAX = 300;
export const REFRESH_SEC_DEFAULT = 5;

/** 可见范围变化到取行情的防抖窗口。 */
const QUOTES_DEBOUNCE_MS = 80;

/**
 * 文档的**内容**指纹(不含 revision / updatedAt)。
 *
 * 轮询每 5 秒都会读到一份新解析的对象:引用永远不同,直接换掉就等于让整张表
 * 每 5 秒重建一次(滚动位置、焦点、展开态都可能跟着跳)。用户能看见的只有
 * 分组/成员/显示缓存/视图,这四样都没变时不换引用、不通知。
 *
 * revision / updatedAt 仍然要单独记住:它们是写冲突(CAS)的依据,内容没变也可能
 * 因为另一个窗口提交而 +1。
 */
function contentSignatureOf(document: WatchlistDocument): string {
  return JSON.stringify([document.groups, document.items, document.labels, document.view]);
}

/** 夹一次刷新间隔。 */
export function clampRefreshSec(seconds: number): number {
  if (!Number.isFinite(seconds)) return REFRESH_SEC_DEFAULT;
  return Math.min(REFRESH_SEC_MAX, Math.max(REFRESH_SEC_MIN, Math.round(seconds)));
}

/**
 * 造一个自选 store。
 * @param options - API、作用域、间隔与时钟/定时器注入。
 * @returns store。
 */
export function createWatchlistStore(options: WatchlistStoreOptions): WatchlistStore {
  const now = options.now ?? (() => Date.now());
  const setTimer = options.setTimeoutImpl ?? setTimeout;
  const clearTimer = options.clearTimeoutImpl ?? clearTimeout;
  const scope: WatchlistScopeKind = options.scope ?? 'workspace';

  let refreshSec = clampRefreshSec(options.refreshSec ?? REFRESH_SEC_DEFAULT);
  const listeners = new Set<() => void>();
  let disposed = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let quotesTimer: ReturnType<typeof setTimeout> | undefined;
  let inflight: Promise<void> | undefined;
  let visible = false;
  let visibleIds: readonly string[] = [];
  let quotesSignature = '';
  /*
   * 行情 Map **每次合并都换新引用**:Grid 的更新 effect 按引用比较 props,
   * 原地 set 会让「窗口先挂载、行情后到」的那一帧永远停在 `—`。
   */
  let quotes: ReadonlyMap<string, WatchlistQuote> = new Map();
  /** 最近一次从服务端看到的 revision;写操作用它做 CAS(即使内容没变)。 */
  let latestRevision = 0;

  let snapshot: WatchlistSnapshot = {
    status: 'loading',
    quotes,
    lastUpdated: 0,
    stale: false,
    selected: null,
    refreshing: false,
    visible: false,
  };

  const notify = (): void => {
    for (const listener of [...listeners]) {
      try {
        listener();
      } catch {
        /* 一个坏订阅不能带走整个面板 */
      }
    }
  };

  /** 换一份快照并通知。 */
  const commit = (patch: Partial<WatchlistSnapshot>): void => {
    snapshot = { ...snapshot, ...patch, quotes };
    notify();
  };

  const stopTimer = (): void => {
    if (timer !== undefined) {
      clearTimer(timer);
      timer = undefined;
    }
  };

  const stopQuotesTimer = (): void => {
    if (quotesTimer !== undefined) {
      clearTimer(quotesTimer);
      quotesTimer = undefined;
    }
  };

  /** 安排下一次轮询;不可见/已销毁时不安排。 */
  const schedule = (): void => {
    stopTimer();
    if (disposed || !visible) return;
    timer = setTimer(() => {
      timer = undefined;
      void tick();
    }, refreshSec * 1000);
  };

  /** 一次轮询:刷新文档(与行情)后再安排下一次。 */
  const tick = async (): Promise<void> => {
    await refresh();
    schedule();
  };

  /** 取当前可见窗口的行情;同一签名不重复请求。 */
  const fetchQuotes = async (force = false): Promise<void> => {
    if (disposed || !visible) return;
    const ids = [...new Set(visibleIds)];
    if (ids.length === 0) return;
    const signature = ids.join(',');
    if (!force && signature === quotesSignature) return;
    quotesSignature = signature;
    const result = await options.api.quotes(scope, ids);
    if (disposed) return;
    if (!result.ok) {
      // 行情失败不该把已有文档压成 error:表继续显示,状态行说明行情不可用。
      commit({
        error: { code: result.code, message: result.message, retryable: true },
        stale: true,
      });
      return;
    }
    const next = new Map(quotes);
    for (const quote of result.quotes) next.set(quote.instrumentId, quote);
    quotes = next;
    commit({
      lastUpdated: now(),
      stale: result.quotes.some((quote) => quote.stale),
      ...(snapshot.error?.code === 'quote-failed' || snapshot.error?.code === 'quote-source-missing'
        ? { error: undefined }
        : {}),
    });
  };

  /** 刷新文档。并发调用共享同一次在途请求。 */
  const refresh = (): Promise<void> => {
    if (disposed) return Promise.resolve();
    if (inflight !== undefined) return inflight;
    /*
     * 只有首屏(还没有文档)把 refreshing 摆到界面上:后台轮询每 5 秒闪一次
     * 「正在刷新」既会让读屏一直播报,也会让整页多两次重画。
     */
    if (snapshot.document === undefined) commit({ refreshing: true });
    inflight = (async () => {
      const result = await options.api.read(scope);
      if (disposed) return;
      if (!result.ok) {
        commit({
          status: snapshot.document === undefined ? 'unavailable' : 'ready',
          error: { code: result.code, message: result.message, retryable: result.retryable },
          stale: true,
          refreshing: false,
        });
        return;
      }
      const fresh = result.document;
      /*
       * 在途读可能比一次写入更旧(读请求先发、写入后提交):revision 倒退的响应
       * 直接丢掉,不能让旧内容盖掉刚写下的那一份。
       */
      if (fresh.revision < latestRevision) {
        await fetchQuotes(true);
        return;
      }
      latestRevision = fresh.revision;
      const previous = snapshot.document;
      const source = result.source;
      const stale = source !== 'file';
      // 内容没变 = 用户看见的东西没变:保留旧引用,整张表不必重建。
      const sameContent = previous !== undefined
        && contentSignatureOf(previous) === contentSignatureOf(fresh);
      const changed = previous === undefined
        || !sameContent
        || snapshot.source !== source
        || snapshot.stale !== stale
        || snapshot.status !== 'ready'
        || snapshot.error !== undefined
        || snapshot.refreshing;
      if (changed) {
        commit({
          status: 'ready',
          document: sameContent ? previous : fresh,
          source,
          lastUpdated: now(),
          stale,
          error: undefined,
          refreshing: false,
        });
      }
      /*
       * 文档没变也要刷行情:价格是另一个时钟(5 秒一轮),与文档 revision 无关。
       */
      await fetchQuotes(true);
    })().finally(() => {
      inflight = undefined;
    });
    return inflight;
  };

  /**
   * 一次写入:带 baseRevision,成功就采用核心返回的文档。
   * @param body - ops/patch/document 之一。
   * @returns 是否成功。
   */
  const write = async (body: {
    ops?: readonly WatchlistOp[];
    patch?: Record<string, unknown>;
    document?: WatchlistDocument;
  }): Promise<boolean> => {
    const document = snapshot.document;
    if (document === undefined) return false;
    commit({ refreshing: true });
    const result = await options.api.write(scope, { baseRevision: latestRevision, ...body });
    if (disposed) return false;
    if (!result.ok) {
      commit({
        refreshing: false,
        error: { code: result.code, message: result.message, retryable: result.code !== 'stale-revision' },
      });
      return false;
    }
    latestRevision = result.document.revision;
    commit({
      status: 'ready',
      document: result.document,
      refreshing: false,
      lastUpdated: now(),
      stale: false,
      error: undefined,
    });
    return true;
  };

  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    getSnapshot: () => snapshot,
    setVisible(next) {
      if (disposed || visible === next) return;
      visible = next;
      commit({ visible: next });
      if (!next) {
        stopTimer();
        stopQuotesTimer();
        return;
      }
      // 恢复:只立即刷新一次,然后按 refreshSec 继续。
      void tick();
    },
    refresh,
    setRefreshSec(seconds) {
      const next = clampRefreshSec(seconds);
      if (next === refreshSec) return;
      refreshSec = next;
      if (visible) schedule();
    },
    add(items) {
      return write({ ops: [{ kind: 'add', items: items as never }] });
    },
    remove(itemIds) {
      return write({ ops: [{ kind: 'remove', itemIds }] });
    },
    removeInstrument(instrumentId) {
      return write({ ops: [{ kind: 'remove-instrument', instrumentId: instrumentId as never }] });
    },
    move(itemIds, groupId) {
      return write({ ops: [{ kind: 'move', itemIds, groupId }] });
    },
    async createGroup(name) {
      const current = snapshot.document;
      const trimmed = name.trim();
      if (current === undefined || trimmed === '') return undefined;
      const id = `g-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
      const group = {
        id,
        name: trimmed,
        parentId: null,
        order: current.groups.length,
      };
      const ok = await write({ patch: { groups: [...current.groups, group] } });
      return ok ? id : undefined;
    },
    pin(itemIds, pinned) {
      return write({ ops: [{ kind: 'pin', itemIds, pinned }] });
    },
    setView(view) {
      return write({ ops: [{ kind: 'view', view }] });
    },
    patch(patch) {
      return write({ patch });
    },
    replace(document) {
      return write({ document });
    },
    select(itemId) {
      if (snapshot.selected === itemId) return;
      commit({ selected: itemId });
    },
    setQuotesVisible(instrumentIds) {
      visibleIds = instrumentIds;
      if (!visible || disposed) return;
      stopQuotesTimer();
      quotesTimer = setTimer(() => {
        quotesTimer = undefined;
        void fetchQuotes();
      }, QUOTES_DEBOUNCE_MS);
    },
    dispose() {
      disposed = true;
      stopTimer();
      stopQuotesTimer();
      listeners.clear();
    },
  };
}
