/**
 * 会话面板自选区的工作台 store 池。
 *
 * 宿主在面板停靠态与隐藏态之间切换、以及切换 agent 会话时会卸载席位。席位
 * 自己建 store 会让每次重建都重新读文档、重订行情与变更推送；这里按工作区
 * （拿不到工作区时按会话）共享一份 store，最后一个 React 订阅者离开后保留
 * 30s 宽限期，期内重建直接拿回同一份状态。逾期或池子超限才真正 dispose。
 *
 * @module dsh-invest-watchlist/client/panel-store
 */

import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react';
import type { InvestWorkbenchServiceLike } from 'dsh-invest/client/service';
import { createWatchlistApi } from './api.ts';
import { createWatchlistChanges } from './changes.ts';
import { quotesStreamOf } from './quotes-window.ts';
import { createWatchlistStore, type WatchlistStore } from './store.ts';

/** 最后一个订阅者离开后先保留多久；宿主 mux 的宽限也是 30s。 */
const RELEASE_MS = 30_000;
/** 最多同时保留几个工作区的 store。 */
const MAX_ENTRIES = 8;

interface PanelScope {
  sessionId?: string;
  workspace?: string;
}

interface PanelStoreEntry {
  readonly key: string;
  readonly store: WatchlistStore;
  readonly scope: PanelScope;
  readonly listeners: Set<() => void>;
  offStore: () => void;
  releaseTimer: ReturnType<typeof setTimeout> | undefined;
}

const entries = new Map<string, PanelStoreEntry>();
const investIds = new WeakMap<object, number>();
let nextInvestId = 1;

function investIdentityOf(invest: InvestWorkbenchServiceLike): string {
  let id = investIds.get(invest);
  if (id === undefined) {
    id = nextInvestId;
    nextInvestId += 1;
    investIds.set(invest, id);
  }
  return String(id);
}

function keyOf(invest: InvestWorkbenchServiceLike, cacheKey: string): string {
  return `${cacheKey}\u0000${investIdentityOf(invest)}`;
}

function closeEntry(entry: PanelStoreEntry): void {
  if (entry.releaseTimer !== undefined) {
    clearTimeout(entry.releaseTimer);
    entry.releaseTimer = undefined;
  }
  entry.listeners.clear();
  entry.offStore();
  entry.store.dispose();
  if (entries.get(entry.key) === entry) entries.delete(entry.key);
}

function ensureEntry(invest: InvestWorkbenchServiceLike, cacheKey: string, scope: PanelScope): PanelStoreEntry {
  const key = keyOf(invest, cacheKey);
  const existing = entries.get(key);
  if (existing !== undefined) {
    existing.scope.sessionId = scope.sessionId;
    existing.scope.workspace = scope.workspace;
    return existing;
  }
  if (entries.size >= MAX_ENTRIES) {
    for (const other of [...entries.values()]) {
      if (entries.size < MAX_ENTRIES) break;
      if (other.listeners.size === 0) closeEntry(other);
    }
  }
  const entryScope: PanelScope = { ...scope };
  const api = createWatchlistApi({
    fetcher: (input, init) => (globalThis.fetch as unknown as (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>)(input, init),
    sessionId: () => entryScope.sessionId,
    workspace: () => entryScope.workspace,
  });
  const quotesStream = quotesStreamOf(invest.quotes, invest.features);
  const changesStream = createWatchlistChanges({
    ...(invest.watchlistDocument === undefined ? {} : { document: invest.watchlistDocument }),
    scope: 'workspace',
    ...(entryScope.workspace === undefined ? {} : { workspace: entryScope.workspace }),
    delta: invest.features.includes('tableDelta'),
  });
  const store = createWatchlistStore({
    api,
    scope: 'workspace',
    cacheKey,
    ...(quotesStream === undefined ? {} : { quotesStream }),
    ...(changesStream === undefined ? {} : { changesStream }),
  });
  const entry: PanelStoreEntry = {
    key,
    store,
    scope: entryScope,
    listeners: new Set(),
    offStore: () => undefined,
    releaseTimer: undefined,
  };
  entry.offStore = store.subscribe(() => {
    for (const listener of [...entry.listeners]) {
      try {
        listener();
      } catch {
        /* 一个坏订阅不能带走整个面板 */
      }
    }
  });
  entries.set(key, entry);
  return entry;
}

function subscribeEntry(entry: PanelStoreEntry, listener: () => void): () => void {
  if (entry.releaseTimer !== undefined) {
    clearTimeout(entry.releaseTimer);
    entry.releaseTimer = undefined;
  }
  entry.listeners.add(listener);
  return () => {
    if (!entry.listeners.delete(listener)) return;
    if (entry.listeners.size > 0) return;
    entry.releaseTimer = setTimeout(() => {
      entry.releaseTimer = undefined;
      if (entry.listeners.size === 0) closeEntry(entry);
    }, RELEASE_MS);
  };
}

/** 会话面板使用的参数；`refreshSec` 变化只改节奏，不换 store。 */
export interface PanelStoreOptions {
  readonly invest: InvestWorkbenchServiceLike | undefined;
  readonly cacheKey: string;
  readonly sessionId: string | undefined;
  readonly workspace: string | undefined;
  readonly refreshSec: number;
}

/**
 * 拿会话面板的共享 store。首次渲染返回 undefined（store 在订阅后建立，
 * 随即重渲染），之后与面板同生共死。
 * @param options - 工作台服务、缓存键与当前作用域。
 * @returns store。
 */
export function usePanelWatchlistStore(options: PanelStoreOptions): WatchlistStore | undefined {
  const { invest, cacheKey, sessionId, workspace, refreshSec } = options;
  const enabled = invest !== undefined && sessionId !== undefined;
  const key = enabled ? keyOf(invest, cacheKey) : '';
  const latest = useRef({ invest, cacheKey, sessionId, workspace });
  latest.current = { invest, cacheKey, sessionId, workspace };
  const subscribe = useCallback((listener: () => void) => {
    const current = latest.current;
    if (current.invest === undefined || current.sessionId === undefined) return () => undefined;
    const entry = ensureEntry(current.invest, current.cacheKey, {
      sessionId: current.sessionId,
      workspace: current.workspace,
    });
    return subscribeEntry(entry, listener);
  }, [key]);
  const getSnapshot = useCallback(
    () => (enabled ? (entries.get(key) ?? undefined) : undefined),
    [enabled, key],
  );
  const entry = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  useEffect(() => {
    if (entry === undefined) return;
    entry.store.setRefreshSec(refreshSec);
  }, [entry, refreshSec]);
  useEffect(() => {
    if (entry === undefined) return;
    entry.scope.sessionId = sessionId;
    entry.scope.workspace = workspace;
  }, [entry, sessionId, workspace]);
  return entry?.store;
}

/**
 * 会话面板池里当前保留的 store 数；测试用来确认有界与清理。
 * @returns 条目数。
 */
export function panelWatchlistStoreCount(): number {
  return entries.size;
}

/** 关掉全部共享 store（测试收尾与插件卸载用）。 */
export function disposePanelWatchlistStores(): void {
  for (const entry of [...entries.values()]) closeEntry(entry);
  entries.clear();
}
