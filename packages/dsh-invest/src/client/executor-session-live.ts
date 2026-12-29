/**
 * 会话面板用的执行会话实时面。
 *
 * 列表来自 `dsh-invest:executor-sessions` 推送，首帧另发一次 HTTP 读保证
 * 旧宿主（没有这个 dataset）也能读到；主视图先读快照，再用 mux 的
 * `session-view` 增量流续上。两条路都只读，不写任何交易数据。
 *
 * 宿主在隐藏会话面板、切换 agent 会话时会卸载整个席位，所以这里的列表、主视图
 * 与「有没有持仓」按读取身份做成共享资源：最后一个 React 订阅者离开后先保留
 * 一段宽限期（与宿主 mux 的 30s 宽限同拍），期内重建只重新挂监听，不重发读取、
 * 不重订推送；逾期或池子超限才真正停止并丢掉。池子按身份有界，订阅只在有
 * 消费者时存在。
 *
 * @module dsh-invest/client/executor-session-live
 */

import { useCallback, useMemo, useSyncExternalStore } from 'react';
import type { ExecutorSessionSummaryView, ExecutorSessionView } from 'dsh-invest-executor-api';
import { SESSION_LIST_SCENE } from '../shared/invest/session.ts';
import type { InvestDataApi } from './data-api.ts';
import { executorSessionRowsOf } from './executor-session-binding.ts';
import {
  listExecutorSessions,
  readExecutorSessionView,
  subscribeExecutorSessionView,
  type ExecutorSessionQuery,
  type ExecutorSessionStreamHandlers,
} from './executor-session-api.ts';

const EMPTY_ROWS: readonly ExecutorSessionSummaryView[] = [];
/** 最后一个订阅者离开后保留多久；宿主 broker 的宽限也是 30s，期内回来不重启上游。 */
const RELEASE_MS = 30_000;
/** 每个池子的硬上限；只淘汰没有订阅者的条目，活跃条目由界面本身约束。 */
const MAX_ENTRIES = 64;

/** 列表视图的状态。 */
export interface ExecutorSessionListResult {
  readonly status: 'loading' | 'ready' | 'error';
  readonly rows: readonly ExecutorSessionSummaryView[];
  retry(): void;
}

/** 列表读取的依赖。 */
export type ExecutorSessionListReader = (
  query: ExecutorSessionQuery,
) => Promise<readonly ExecutorSessionSummaryView[]>;

export interface ExecutorSessionListOptions {
  readonly data?: InvestDataApi;
  readonly sessionId?: string;
  readonly workspace?: string;
  /** 读取实现（测试注入）；缺省走 HTTP 列表。 */
  readonly list?: ExecutorSessionListReader;
}

function queryOf(sessionId: string | undefined, workspace: string | undefined): ExecutorSessionQuery {
  // 同一工作区的对话共享列表与快照；目录尚未到达时才按对话隔离。
  if (workspace !== undefined && workspace.trim() !== '') return { workspace };
  return sessionId === undefined ? {} : { sessionId };
}

function scopeKeyOf(query: ExecutorSessionQuery): string {
  return query.workspace === undefined ? `session:${query.sessionId ?? ''}` : `ws:${query.workspace}`;
}

const identities = new WeakMap<object, number>();
let nextIdentity = 1;

/** 读取函数是模块级函数或组件外闭包；用它把「换了一个读取实现」也编进资源键。 */
function identityOf(value: object | undefined): string {
  if (value === undefined) return '';
  let id = identities.get(value);
  if (id === undefined) {
    id = nextIdentity;
    nextIdentity += 1;
    identities.set(value, id);
  }
  return String(id);
}

interface Lifetime {
  readonly listeners: Set<() => void>;
  releaseTimer: ReturnType<typeof setTimeout> | undefined;
}

function notifyAll(listeners: ReadonlySet<() => void>): void {
  for (const listener of [...listeners]) {
    try {
      listener();
    } catch {
      /* 一个坏订阅不能带走整个面板 */
    }
  }
}

function cancelRelease(entry: Lifetime): void {
  if (entry.releaseTimer === undefined) return;
  clearTimeout(entry.releaseTimer);
  entry.releaseTimer = undefined;
}

function scheduleRelease(entry: Lifetime, close: () => void): void {
  if (entry.releaseTimer !== undefined) return;
  entry.releaseTimer = setTimeout(() => {
    entry.releaseTimer = undefined;
    if (entry.listeners.size === 0) close();
  }, RELEASE_MS);
}

/** 池子超限时丢掉最老的空闲条目；活跃条目一个都不动。 */
function evictIdle<T extends Lifetime>(entries: Map<string, T>, close: (key: string, entry: T) => void): void {
  if (entries.size < MAX_ENTRIES) return;
  for (const [key, entry] of [...entries.entries()]) {
    if (entries.size < MAX_ENTRIES) break;
    if (entry.listeners.size === 0) close(key, entry);
  }
}

interface ListInit {
  readonly query: ExecutorSessionQuery;
  readonly data: InvestDataApi | undefined;
  readonly list: ExecutorSessionListReader;
}

interface ListState {
  readonly status: ExecutorSessionListResult['status'];
  readonly rows: readonly ExecutorSessionSummaryView[];
}

const LOADING_LIST: ListState = { status: 'loading', rows: EMPTY_ROWS };

interface ListEntry extends Lifetime {
  state: ListState;
  readonly init: ListInit;
  started: boolean;
  generation: number;
  stop: (() => void) | undefined;
}

const listEntries = new Map<string, ListEntry>();

function listKeyOf(init: ListInit): string {
  return [scopeKeyOf(init.query), identityOf(init.data), identityOf(init.list)].join('\u0000');
}

function closeList(key: string, entry: ListEntry): void {
  cancelRelease(entry);
  entry.generation += 1;
  entry.stop?.();
  entry.stop = undefined;
  entry.started = false;
  entry.listeners.clear();
  if (listEntries.get(key) === entry) listEntries.delete(key);
}

function startList(entry: ListEntry): void {
  entry.generation += 1;
  const generation = entry.generation;
  entry.stop?.();
  entry.stop = undefined;
  if (entry.state !== LOADING_LIST) {
    entry.state = LOADING_LIST;
    notifyAll(entry.listeners);
  }
  let framed = false;
  const applyPushed = (rows: readonly ExecutorSessionSummaryView[]): void => {
    if (entry.generation !== generation) return;
    framed = true;
    entry.state = { status: 'ready', rows };
    notifyAll(entry.listeners);
  };
  void entry.init.list(entry.init.query).then(
    (rows) => {
      if (entry.generation !== generation || framed) return;
      entry.state = { status: 'ready', rows };
      notifyAll(entry.listeners);
    },
    () => {
      if (entry.generation !== generation || framed) return;
      entry.state = { status: 'error', rows: EMPTY_ROWS };
      notifyAll(entry.listeners);
    },
  );
  const data = entry.init.data;
  if (data !== undefined) {
    try {
      const off = data.scene.subscribe(
        SESSION_LIST_SCENE,
        entry.init.query.workspace === undefined ? {} : { workspace: entry.init.query.workspace },
        (frame) => {
          const rows = executorSessionRowsOf(frame.data);
          if (rows !== undefined) applyPushed(rows);
        },
      );
      if (entry.generation === generation) entry.stop = off;
      else off();
    } catch {
      // 推送只是加速层，HTTP 读还兜着。
    }
  }
}

function subscribeList(key: string, init: ListInit, listener: () => void): () => void {
  let entry = listEntries.get(key);
  if (entry === undefined) {
    evictIdle(listEntries, closeList);
    entry = { state: LOADING_LIST, listeners: new Set(), releaseTimer: undefined, init, started: false, generation: 0, stop: undefined };
    listEntries.set(key, entry);
  }
  cancelRelease(entry);
  entry.listeners.add(listener);
  if (!entry.started) {
    entry.started = true;
    startList(entry);
  }
  return () => {
    if (!entry.listeners.delete(listener)) return;
    if (entry.listeners.size === 0) scheduleRelease(entry, () => closeList(key, entry));
  };
}

function retryList(key: string): void {
  const entry = listEntries.get(key);
  if (entry !== undefined) startList(entry);
}

/**
 * 订阅执行会话列表。推送先到就覆盖 HTTP，晚到的 HTTP 结果不会盖回旧列表。
 * @param options - 数据面、会话身份与读取实现。
 * @returns 列表状态与重试入口。
 */
export function useExecutorSessionList(options: ExecutorSessionListOptions): ExecutorSessionListResult {
  const { data, sessionId, workspace } = options;
  const list = options.list ?? listExecutorSessions;
  const enabled = sessionId !== undefined || workspace !== undefined;
  const init = useMemo(() => ({ query: queryOf(sessionId, workspace), data, list }), [sessionId, workspace, data, list]);
  const key = enabled ? listKeyOf(init) : '';
  const subscribe = useCallback(
    (listener: () => void) => (enabled ? subscribeList(key, init, listener) : () => undefined),
    [enabled, key, init],
  );
  const getSnapshot = useCallback(
    (): ListState => (enabled ? (listEntries.get(key)?.state ?? LOADING_LIST) : LOADING_LIST),
    [enabled, key],
  );
  const state = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  const retry = useCallback(() => { if (enabled) retryList(key); }, [enabled, key]);
  return { status: state.status, rows: state.rows, retry };
}

/** 执行会话主视图的状态。 */
export interface ExecutorSessionViewResult {
  readonly status: 'idle' | 'loading' | 'ready' | 'error';
  readonly view?: ExecutorSessionView;
  /** 已有快照但增量流断开：数据仍可读，只是不再实时。 */
  readonly stale: boolean;
  retry(): void;
}

/** 主视图读取的依赖。 */
export type ExecutorSessionViewReader = (sessionId: string, query?: ExecutorSessionQuery) => Promise<ExecutorSessionView>;

/** 主视图订阅的依赖。 */
export type ExecutorSessionViewSubscriber = (
  sessionId: string,
  fromSeq: number,
  handlers: ExecutorSessionStreamHandlers,
  workspace?: string,
) => () => void;

export interface ExecutorSessionViewOptions {
  readonly sessionId?: string;
  /** 工作区未就绪时，用面板所属的对话定位目录。 */
  readonly agentSessionId?: string;
  /** 会话所在工作区；标题尾部与正文都拿它解析同样的执行会话栈。 */
  readonly workspace?: string;
  /** 读取实现（测试注入）；缺省走 HTTP 快照。 */
  readonly read?: ExecutorSessionViewReader;
  /** 订阅实现（测试注入）；缺省走 mux 端口。 */
  readonly subscribe?: ExecutorSessionViewSubscriber;
}

interface ViewInit {
  readonly sessionId: string;
  readonly query: ExecutorSessionQuery;
  readonly read: ExecutorSessionViewReader;
  readonly subscribe: ExecutorSessionViewSubscriber;
}

interface ViewState {
  readonly status: ExecutorSessionViewResult['status'];
  readonly view?: ExecutorSessionView;
  readonly stale: boolean;
}

const IDLE_VIEW: ViewState = { status: 'idle', stale: false };
const LOADING_VIEW: ViewState = { status: 'loading', stale: false };

interface ViewEntry extends Lifetime {
  state: ViewState;
  readonly init: ViewInit;
  generation: number;
  stop: (() => void) | undefined;
}

const viewEntries = new Map<string, ViewEntry>();

function viewKeyOf(init: ViewInit): string {
  return [
    init.sessionId,
    scopeKeyOf(init.query),
    identityOf(init.read),
    identityOf(init.subscribe),
  ].join('\u0000');
}

function notifyView(entry: ViewEntry): void {
  notifyAll(entry.listeners);
}

function followView(entry: ViewEntry, generation: number, view: ExecutorSessionView): void {
  if (view.asOfSeq === 0) return;
  try {
    const stop = entry.init.subscribe(entry.init.sessionId, view.asOfSeq + 1, {
      onView: (next) => {
        if (entry.generation !== generation) return;
        entry.state = { status: 'ready', view: next, stale: false };
        notifyView(entry);
      },
      onPatch: (patch) => {
        if (entry.generation !== generation) return;
        if (entry.state.status !== 'ready' || entry.state.view === undefined) return;
        entry.state = {
          status: 'ready',
          view: { ...entry.state.view, ...patch } as ExecutorSessionView,
          stale: entry.state.stale,
        };
        notifyView(entry);
      },
      onError: () => {
        if (entry.generation !== generation) return;
        if (entry.state.status !== 'ready') return;
        entry.state = { ...entry.state, stale: true };
        notifyView(entry);
      },
    }, entry.init.query.workspace);
    if (entry.generation === generation) entry.stop = stop;
    else stop();
  } catch {
    if (entry.generation === generation && entry.state.status === 'ready') {
      entry.state = { ...entry.state, stale: true };
      notifyView(entry);
    }
  }
}

function startView(entry: ViewEntry): void {
  entry.generation += 1;
  const generation = entry.generation;
  entry.stop?.();
  entry.stop = undefined;
  if (entry.state !== LOADING_VIEW) {
    entry.state = LOADING_VIEW;
    notifyView(entry);
  }
  void entry.init.read(entry.init.sessionId, entry.init.query).then(
    (view) => {
      if (entry.generation !== generation) return;
      entry.state = { status: 'ready', view, stale: false };
      notifyView(entry);
      followView(entry, generation, view);
    },
    () => {
      if (entry.generation !== generation) return;
      entry.state = { status: 'error', stale: false };
      notifyView(entry);
    },
  );
}

function closeView(key: string, entry: ViewEntry): void {
  cancelRelease(entry);
  entry.generation += 1;
  entry.stop?.();
  entry.stop = undefined;
  entry.listeners.clear();
  if (viewEntries.get(key) === entry) viewEntries.delete(key);
}

function acquireView(key: string, init: ViewInit): ViewEntry {
  let entry = viewEntries.get(key);
  if (entry !== undefined) return entry;
  evictIdle(viewEntries, closeView);
  entry = { state: LOADING_VIEW, listeners: new Set(), releaseTimer: undefined, init, generation: 0, stop: undefined };
  viewEntries.set(key, entry);
  return entry;
}

function subscribeViewEntry(key: string, init: ViewInit, listener: () => void): () => void {
  const entry = acquireView(key, init);
  cancelRelease(entry);
  entry.listeners.add(listener);
  if (entry.generation === 0) startView(entry);
  return () => {
    if (!entry.listeners.delete(listener)) return;
    if (entry.listeners.size === 0) scheduleRelease(entry, () => closeView(key, entry));
  };
}

function retryView(key: string, init: ViewInit): void {
  let entry = viewEntries.get(key);
  if (entry === undefined) {
    entry = acquireView(key, init);
  }
  startView(entry);
}

/**
 * 读一条执行会话的主视图并接上增量；取消订阅会随 id 变化或卸载停止。
 * @param options - 会话 id 与读取/订阅实现。
 * @returns 主视图、状态与重试入口。
 */
export function useExecutorSessionView(options: ExecutorSessionViewOptions): ExecutorSessionViewResult {
  const { sessionId, agentSessionId, workspace } = options;
  const read = options.read ?? readExecutorSessionView;
  const subscribe = options.subscribe ?? subscribeExecutorSessionView;
  const enabled = sessionId !== undefined && sessionId !== '';
  const init = useMemo<ViewInit | undefined>(
    () => (enabled ? { sessionId, query: queryOf(agentSessionId, workspace), read, subscribe } : undefined),
    [enabled, sessionId, agentSessionId, workspace, read, subscribe],
  );
  const key = init === undefined ? '' : viewKeyOf(init);
  const subscribeStore = useCallback(
    (listener: () => void) => (init === undefined ? () => undefined : subscribeViewEntry(key, init, listener)),
    [key, init],
  );
  const getSnapshot = useCallback(
    (): ViewState => (enabled ? (viewEntries.get(key)?.state ?? LOADING_VIEW) : IDLE_VIEW),
    [enabled, key],
  );
  const state = useSyncExternalStore(subscribeStore, getSnapshot, getSnapshot);
  const retry = useCallback(() => { if (init !== undefined) retryView(key, init); }, [key, init]);
  return {
    status: enabled ? state.status : 'idle',
    ...(state.view === undefined ? {} : { view: state.view }),
    stale: state.stale,
    retry,
  };
}

/** 一组执行会话是否有持仓；用于会话面板决定交易区是否值得显示。 */
export interface ExecutorSessionPositionsOptions {
  readonly sessionIds: readonly string[];
  readonly agentSessionId?: string;
  readonly workspace?: string;
  readonly read?: ExecutorSessionViewReader;
  readonly subscribe?: ExecutorSessionViewSubscriber;
}

/** 组内任一视图有持仓，以及所有视图是否都读到了空持仓。 */
export interface ExecutorSessionPositionsResult {
  readonly hasPositions: boolean;
  /** 所有视图都读到了；读取失败时保持 false，避免把未知当成空。 */
  readonly settled: boolean;
}

interface PositionsState {
  readonly hasPositions: boolean;
  readonly settled: boolean;
}

const NO_POSITIONS: PositionsState = { hasPositions: false, settled: true };
const PENDING_POSITIONS: PositionsState = { hasPositions: false, settled: false };

interface PositionsInit {
  readonly ids: readonly string[];
  readonly query: ExecutorSessionQuery;
  readonly read: ExecutorSessionViewReader;
  readonly subscribe: ExecutorSessionViewSubscriber;
}

interface PositionsEntry extends Lifetime {
  state: PositionsState;
  readonly init: PositionsInit;
  detach: (() => void) | undefined;
}

const positionsEntries = new Map<string, PositionsEntry>();

function positionsKeyOf(init: PositionsInit): string {
  return [
    init.ids.join('\u0000'),
    scopeKeyOf(init.query),
    identityOf(init.read),
    identityOf(init.subscribe),
  ].join('\u0001');
}

function viewInitOf(positions: PositionsInit, sessionId: string): ViewInit {
  return { sessionId, query: positions.query, read: positions.read, subscribe: positions.subscribe };
}

function positionsStateOf(init: PositionsInit): PositionsState {
  let hasPositions = false;
  let settled = true;
  for (const id of init.ids) {
    const state = viewEntries.get(viewKeyOf(viewInitOf(init, id)))?.state ?? LOADING_VIEW;
    if (state.status !== 'ready') settled = false;
    if ((state.view?.positions.length ?? 0) > 0) hasPositions = true;
  }
  return { hasPositions, settled };
}

function recomputePositions(entry: PositionsEntry): void {
  const next = positionsStateOf(entry.init);
  if (next.hasPositions === entry.state.hasPositions && next.settled === entry.state.settled) return;
  entry.state = next;
  notifyAll(entry.listeners);
}

function closePositions(key: string, entry: PositionsEntry): void {
  cancelRelease(entry);
  entry.detach?.();
  entry.detach = undefined;
  entry.listeners.clear();
  if (positionsEntries.get(key) === entry) positionsEntries.delete(key);
}

function startPositions(entry: PositionsEntry): void {
  entry.detach?.();
  entry.detach = undefined;
  const offs: Array<() => void> = [];
  for (const id of entry.init.ids) {
    const init = viewInitOf(entry.init, id);
    offs.push(subscribeViewEntry(viewKeyOf(init), init, () => { recomputePositions(entry); }));
  }
  entry.detach = () => { for (const off of offs) off(); };
  recomputePositions(entry);
}

function subscribePositions(key: string, init: PositionsInit, listener: () => void): () => void {
  let entry = positionsEntries.get(key);
  if (entry === undefined) {
    evictIdle(positionsEntries, closePositions);
    entry = {
      state: positionsStateOf(init),
      listeners: new Set(),
      releaseTimer: undefined,
      init,
      detach: undefined,
    };
    positionsEntries.set(key, entry);
  }
  cancelRelease(entry);
  entry.listeners.add(listener);
  if (entry.detach === undefined) startPositions(entry);
  return () => {
    if (!entry.listeners.delete(listener)) return;
    if (entry.listeners.size === 0) scheduleRelease(entry, () => closePositions(key, entry));
  };
}

/**
 * 订阅一组执行会话的主视图，只汇总「有没有持仓」。
 *
 * 会话列表本身不带持仓，工作区里有会话不等于有内容；这里按 id 读一遍并
 * 接上增量，全部视图读到且都没有持仓时调用方才把这组当成空的。
 * @param options - 会话 id 组、工作区与读取/订阅实现。
 * @returns 是否有持仓、是否已确认全空。
 */
export function useExecutorSessionPositions(options: ExecutorSessionPositionsOptions): ExecutorSessionPositionsResult {
  const { agentSessionId, workspace } = options;
  const read = options.read ?? readExecutorSessionView;
  const subscribe = options.subscribe ?? subscribeExecutorSessionView;
  const idsKey = [...new Set(options.sessionIds.filter((id) => id !== ''))].join('\u0000');
  const ids = useMemo(() => (idsKey === '' ? [] : idsKey.split('\u0000')), [idsKey]);
  const enabled = ids.length > 0;
  const init = useMemo<PositionsInit | undefined>(
    () => (enabled ? { ids, query: queryOf(agentSessionId, workspace), read, subscribe } : undefined),
    [enabled, ids, agentSessionId, workspace, read, subscribe],
  );
  const key = init === undefined ? '' : positionsKeyOf(init);
  const subscribeStore = useCallback(
    (listener: () => void) => (init === undefined ? () => undefined : subscribePositions(key, init, listener)),
    [key, init],
  );
  const getSnapshot = useCallback(
    (): PositionsState => (enabled ? (positionsEntries.get(key)?.state ?? PENDING_POSITIONS) : NO_POSITIONS),
    [enabled, key],
  );
  return useSyncExternalStore(subscribeStore, getSnapshot, getSnapshot);
}

/** 关闭全部共享资源（测试收尾、插件卸载用）；等待中的请求结果由 generation 丢掉。 */
export function disposeExecutorSessionLivePools(): void {
  for (const [key, entry] of [...positionsEntries.entries()]) closePositions(key, entry);
  for (const [key, entry] of [...viewEntries.entries()]) closeView(key, entry);
  for (const [key, entry] of [...listEntries.entries()]) closeList(key, entry);
  positionsEntries.clear();
  viewEntries.clear();
  listEntries.clear();
}
