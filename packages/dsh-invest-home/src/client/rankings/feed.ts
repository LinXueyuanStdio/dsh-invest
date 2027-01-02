/**
 * 榜单数据订阅。
 *
 * 只有当前可见的榜（页面活跃、类目选中、文档可见）才订阅；切走立即退订。
 * 首屏先读内存，再等 IndexedDB 就绪补回快照；
 * 首帧 10s 看门狗与 retry 和卡片同一套数据态约定。
 *
 * @module dsh-invest-home/client/rankings/feed
 */

import { useEffect, useRef, useState } from 'react';
import type { InvestDataApi } from 'dsh-invest/client/service';
import type { HomeRankingResolved, HomeRankingView } from '../../shared/rankings.ts';
import { rankingSceneOf } from '../../shared/rankings.ts';
import { canonicalSceneKey, staleAfterMs } from '../discover/use-card-data.ts';
import { DICT_EN, DICT_ZH } from '../i18n.ts';
import { asRecord } from '../services.ts';
import { rowsOf } from './rows.ts';
import type { RankingEntry, RankingFeedState, RankingRow } from './types.ts';

/** 首帧看门狗。 */
export const RANKING_FRAME_TIMEOUT_MS = 10_000;

/** hook 入参。 */
export interface RankingFeedInput {
  readonly data?: InvestDataApi;
  readonly entry: RankingEntry;
  readonly active: boolean;
  readonly locale?: string;
  /** 宿主解析后的订阅身份；缺席时使用内置榜的场景。 */
  readonly view?: HomeRankingView;
}

/** hook 返回值。 */
export interface RankingFeed {
  readonly target: HomeRankingResolved | undefined;
  readonly state: RankingFeedState;
  readonly rows: readonly RankingRow[];
  retry(): void;
}

function english(locale: string | undefined): boolean {
  return locale?.toLowerCase().startsWith('en') === true;
}

/** 数据面没就绪/连接断了：说人话，不用「数据面」这种内部词。 */
function unavailableText(locale: string | undefined): string {
  return english(locale) ? 'Market data is unavailable. Try again shortly.' : '行情源暂时不可用，稍后重试。';
}

function readPath(value: unknown, path: string): unknown {
  let current = value;
  for (const part of path.split('.')) {
    const record = asRecord(current);
    if (record === null) return undefined;
    current = record[part];
  }
  return current;
}

function codeOf(error: unknown): string {
  const code = asRecord(error)?.['code'];
  return typeof code === 'string' && code !== '' ? code : 'upstream-error';
}

/*
 * 宿主失败以 `{ code, message, retryable }` 的普通对象过线,不是 Error。
 * 只认 `instanceof Error` 会把「东财限流，39 秒后自动重试」这类可读说明丢掉,
 * 界面只剩一句没有信息量的兜底文案。
 */
function messageOf(error: unknown, locale: string | undefined): string {
  if (error instanceof Error && error.message !== '') return error.message;
  const message = asRecord(error)?.['message'];
  if (typeof message === 'string' && message.trim() !== '') return message.trim();
  return english(locale) ? 'Failed to load this board' : '榜单读取失败';
}

/** 文档此刻是否可见（无 document 时按可见处理）。 */
function documentVisible(): boolean {
  try {
    if (typeof document === 'undefined') return true;
    return document.visibilityState !== 'hidden';
  } catch {
    return true;
  }
}

/** 一帧 store 快照折成可立即渲染的状态。 */
function stateOf(
  frame: NonNullable<ReturnType<InvestDataApi['scene']['peek']>>,
  entry: RankingEntry,
  locale: string | undefined,
): { readonly state: RankingFeedState; readonly rows: readonly RankingRow[] } {
  const { data: value, asOf, source, stale } = frame;
  if (entry.unavailablePath !== undefined && entry.section !== undefined) {
    const unavailable = readPath(value, entry.unavailablePath);
    if (Array.isArray(unavailable) && unavailable.includes(entry.section)) {
      return {
        state: {
          status: 'unavailable', ...(source ? { source } : {}),
          code: 'unavailable',
          message: english(locale) ? 'Data unavailable' : '数据暂不可用',
        },
        rows: [],
      };
    }
  }
  const rows = rowsOf(value, entry);
  if (rows === undefined) {
    const message = (english(locale) ? DICT_EN : DICT_ZH)['ranking.invalidPayload'];
    return { state: { status: 'error', code: 'invalid-payload', message }, rows: [] };
  }
  return {
    state: rows.length === 0
      ? { status: 'empty', ...(source ? { source } : {}) }
      : { status: 'ready', asOf, ...(source ? { source } : {}), ...(stale ? { stale: true as const } : {}) },
    rows,
  };
}

/** store 里这一帧还在时直接种子；没有就不发请求。 */
function peekState(
  data: InvestDataApi | undefined,
  target: { readonly id: string; readonly params?: Readonly<Record<string, unknown>> } | undefined,
  entry: RankingEntry,
  locale: string | undefined,
): { readonly state: RankingFeedState; readonly rows: readonly RankingRow[] } | undefined {
  if (data === undefined || target === undefined) return undefined;
  let event;
  try {
    event = data.scene.peek(target.id, target.params ?? {});
  } catch {
    return undefined;
  }
  if (!event || !Number.isFinite(event.asOf)) return undefined;
  const seeded = stateOf(event, entry, locale);
  if (seeded.state.status === 'error') return undefined;
  return {
    ...seeded,
    state: seeded.state.status === 'ready' ? { ...seeded.state, cached: true } : seeded.state,
  };
}

/**
 * 订阅一条榜。
 * @param input - 数据面、描述符与激活状态。
 * @returns 状态、行与重试。
 */
export function useRankingFeed(input: RankingFeedInput): RankingFeed {
  const { data, entry, active, locale, view } = input;
  const entryRef = useRef(entry);
  entryRef.current = entry;
  const entryKey = `${entry.id}\u0000${entry.itemsPath}\u0000${entry.unavailablePath ?? ''}\u0000${entry.section ?? ''}`;
  // 目录首帧到达后只认宿主解析的场景，包含不可用状态。
  const target: HomeRankingResolved | undefined = view === undefined
    ? rankingSceneOf(entry.id) ?? (entry.scene ? { id: entry.scene, via: 'scene', ...(entry.params && { params: entry.params }) } : undefined)
    : view.resolved?.via === 'scene' ? view.resolved : undefined;
  const targetKey = target === undefined ? '' : canonicalSceneKey(target);
  const renderKey = JSON.stringify([targetKey, entryKey]);
  const staleAfter = staleAfterMs(view?.minIntervalMs);

  const seed = () => peekState(data, target, entry, locale);

  const [state, setState] = useState<RankingFeedState>(() => seed()?.state ?? { status: 'loading' });
  const [rows, setRows] = useState<readonly RankingRow[]>(() => seed()?.rows ?? []);
  const [rendered, setRendered] = useState({ renderKey, data });
  const [attempt, setAttempt] = useState(0);
  const [docVisible, setDocVisible] = useState(documentVisible);
  const stateRef = useRef(state);
  stateRef.current = state;
  const dataRef = useRef(data);
  dataRef.current = data;
  const targetRef = useRef(target);
  targetRef.current = target;

  if (rendered.renderKey !== renderKey || rendered.data !== data) {
    setRendered({ renderKey, data });
    const seeded = seed();
    setState(seeded?.state ?? { status: 'loading' });
    setRows(seeded?.rows ?? []);
  }

  useEffect(() => {
    if (typeof document === 'undefined') return undefined;
    const onChange = (): void => { setDocVisible(documentVisible()); };
    document.addEventListener('visibilitychange', onChange);
    return () => { document.removeEventListener('visibilitychange', onChange); };
  }, []);

  /*
   * 没有新帧时由本地定时器把旧值标旧；和卡片一样用 3× 有效刷新间隔、15s 地板。
   * 只挂一个定时器，不是轮询。
   */
  useEffect(() => {
    if (state.status !== 'ready' || state.stale === true) return undefined;
    const wait = Math.min(2_147_483_647, Math.max(0, state.asOf + staleAfter - Date.now()));
    const timer = setTimeout(() => {
      setState((current) => {
        if (current.status !== 'ready' || current.stale === true) return current;
        if (Date.now() - current.asOf < staleAfter) return current;
        const next: RankingFeedState = { ...current, stale: true };
        stateRef.current = next;
        return next;
      });
    }, wait);
    return () => { clearTimeout(timer); };
  }, [state, staleAfter]);

  const armRef = useRef<(() => void) | undefined>(undefined);
  const subscribed = useRef(false);

  useEffect(() => {
    if (target === undefined) {
      setState({ status: 'error', code: 'unavailable', message: english(locale) ? 'Data source not installed' : '数据源未安装' });
      return undefined;
    }
    if (data === undefined) {
      setState({ status: 'error', code: 'unavailable', message: unavailableText(locale) });
      return undefined;
    }
    if (!active || !docVisible) return undefined;
    let off: (() => void) | undefined;
    let stopped = false;
    let received = false;
    const publish = (next: RankingFeedState, nextRows: readonly RankingRow[] = []) => {
      stateRef.current = next;
      setState(next);
      setRows(nextRows);
    };
    let timer: ReturnType<typeof setTimeout> | undefined;
    const finish = (): void => {
      if (timer !== undefined) clearTimeout(timer);
      timer = undefined;
    };
    const markStale = (): void => {
      setState((current) => {
        if (current.status !== 'ready' || current.stale === true) return current;
        const next: RankingFeedState = { ...current, stale: true };
        stateRef.current = next;
        return next;
      });
    };
    const arm = (): void => {
      finish();
      timer = setTimeout(() => {
        if (stopped || stateRef.current.status !== 'loading') return;
        publish({
          status: 'error',
          code: 'timeout',
          message: english(locale) ? 'No data arrived within 10 seconds' : '数据在 10 秒内没有到达',
        });
      }, RANKING_FRAME_TIMEOUT_MS);
    };
    armRef.current = arm;
    if (stateRef.current.status !== 'ready' && stateRef.current.status !== 'empty') arm();

    const restore = () => {
      if (stopped || received || stateRef.current.status === 'ready' || stateRef.current.status === 'empty') return;
      if (stateRef.current.status === 'error' && stateRef.current.code === 'unconfigured') return;
      const hit = peekState(data, target, entryRef.current, locale);
      // 首次推送已失败时，只允许有可显示行的迟到快照替换错误提示。
      if (!hit || (stateRef.current.status === 'error' && hit.state.status !== 'ready')) return;
      finish();
      publish(hit.state.status === 'ready' ? { ...hit.state, stale: true } : hit.state, hit.rows);
    };
    try {
      if (data.ready) void data.ready().then(restore, () => {});
      else restore();
    } catch { /* 订阅不依赖浏览器持久层。 */ }

    const stop = (): void => {
      if (stopped) return;
      stopped = true;
      subscribed.current = false;
      off?.();
      off = undefined;
    };
    try {
      off = data.scene.subscribe(
        target.id,
        target.params ?? {},
        (event) => {
          if (stopped) return;
          const prev = stateRef.current;
          if (event.stale && prev.status === 'ready' && event.asOf < prev.asOf) return;
          finish();
          const next = stateOf(event, entryRef.current, locale);
          if (next.state.status === 'error' && prev.status === 'ready') {
            markStale();
            return;
          }
          if (next.state.status !== 'error') received = true;
          publish(next.state, next.rows);
        },
        (failure: unknown) => {
          if (stopped) return;
          finish();
          const code = codeOf(failure);
          if (code !== 'unconfigured' && stateRef.current.status === 'ready') {
            markStale();
            return;
          }
          publish({ status: 'error', code, message: messageOf(failure, locale) });
        },
        (status: 'live' | 'retrying' | 'down') => {
          if (stopped) return;
          if (status === 'retrying' || status === 'down') {
            if (stateRef.current.status === 'ready') {
              markStale();
              return;
            }
            if (status === 'down' && stateRef.current.status === 'loading') {
              finish();
              publish({ status: 'error', code: 'down', message: unavailableText(locale) });
            }
          }
        },
      );
      subscribed.current = true;
    } catch (failure) {
      finish();
      if (stateRef.current.status === 'ready') markStale();
      else publish({ status: 'error', code: codeOf(failure), message: messageOf(failure, locale) });
    }
    return () => {
      armRef.current = undefined;
      finish();
      stop();
    };
  }, [data, entryKey, targetKey, active, docVisible, locale, attempt]);

  return {
    target,
    state,
    rows,
    retry: () => {
      const currentTarget = targetRef.current;
      const api = dataRef.current;
      if (currentTarget === undefined || api === undefined) return;
      setState((current) => {
        const next: RankingFeedState = current.status === 'ready'
          ? { ...current, stale: true }
          : { status: 'loading' };
        stateRef.current = next;
        return next;
      });
      armRef.current?.();
      if (!subscribed.current) {
        setAttempt(value => value + 1);
        return;
      }
      try {
        api.scene.refresh(currentTarget.id, currentTarget.params ?? {});
        return;
      } catch {
        // 旧数据面没有 refresh:退回重开订阅。
      }
      setAttempt((value) => value + 1);
    },
  };
}
