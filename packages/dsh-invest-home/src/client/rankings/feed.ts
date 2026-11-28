/**
 * 榜单数据订阅。
 *
 * `active` 时保持活订阅；`warm`（非当前类目）只取首帧就退订，帧留在 hook 状态里，
 * 切回来先画缓存再订阅。首帧 10s 看门狗与 retry 和卡片同一套数据态约定。
 *
 * @module dsh-invest-home/client/rankings/feed
 */

import { useEffect, useRef, useState } from 'react';
import type { InvestDataApi } from 'dsh-invest/client/service';
import { cardCacheKeyOf } from '../../shared/card-cache.ts';
import type { HomeRankingView } from '../../shared/rankings.ts';
import { defaultCardCache, type CardCache } from '../discover/cache.ts';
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
  readonly warm: boolean;
  readonly locale?: string;
  /** 宿主解析后的订阅身份；缺席时退回描述符里的 dataset。 */
  readonly view?: HomeRankingView;
  /** 快照缓存；缺省用页面级单例（测试注入替身）。 */
  readonly cache?: CardCache;
}

/** hook 返回值。 */
export interface RankingFeed {
  readonly state: RankingFeedState;
  readonly rows: readonly RankingRow[];
  retry(): void;
}

function english(locale: string | undefined): boolean {
  return locale?.toLowerCase().startsWith('en') === true;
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

function messageOf(error: unknown, locale: string | undefined): string {
  if (error instanceof Error && error.message !== '') return error.message;
  return english(locale) ? 'Failed to load this board' : '榜单读取失败';
}

/**
 * 订阅一条榜。
 * @param input - 数据面、描述符与激活状态。
 * @returns 状态、行与重试。
 */
export function useRankingFeed(input: RankingFeedInput): RankingFeed {
  const { data, entry, active, warm, locale, view } = input;
  const cache = input.cache ?? defaultCardCache;
  const [state, setState] = useState<RankingFeedState>({ status: 'loading' });
  const [rows, setRows] = useState<readonly RankingRow[]>([]);
  const [attempt, setAttempt] = useState(0);
  const prefetched = useRef(false);
  const target = view?.resolved
    ?? (entry.dataset === undefined
      ? undefined
      : { id: entry.dataset.id, ...(entry.dataset.params === undefined ? {} : { params: entry.dataset.params }), via: 'dataset' as const });
  const targetKey = target === undefined ? '' : cardCacheKeyOf(target.id, target.params ?? {});

  useEffect(() => {
    setState({ status: 'loading' });
    setRows([]);
    prefetched.current = false;
  }, [entry.id]);

  useEffect(() => {
    if (target === undefined) {
      setState({ status: 'error', code: 'unavailable', message: english(locale) ? 'Data source not installed' : '数据源未安装' });
      return undefined;
    }
    if (data === undefined) {
      setState({ status: 'error', code: 'unavailable', message: english(locale) ? 'Data is not ready' : '数据面未就绪' });
      return undefined;
    }
    if (!active && !warm) return undefined;
    if (!active && prefetched.current) return undefined;
    let off: (() => void) | undefined;
    let stopped = false;
    let gotFrame = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const finish = (): void => {
      if (timer !== undefined) clearTimeout(timer);
      timer = undefined;
    };
    const stop = (): void => {
      if (stopped) return;
      stopped = true;
      off?.();
      off = undefined;
    };
    timer = setTimeout(() => {
      if (stopped || gotFrame) return;
      setState({
        status: 'error',
        code: 'timeout',
        message: english(locale) ? 'No data arrived within 10 seconds' : '数据在 10 秒内没有到达',
      });
    }, RANKING_FRAME_TIMEOUT_MS);
    try {
      off = data.subscribe(
        target.id,
        target.params ?? {},
        (event: { readonly data: unknown; readonly asOf: number; readonly stale?: true }) => {
          if (stopped) return;
          gotFrame = true;
          finish();
          if (entry.unavailablePath !== undefined && entry.section !== undefined) {
            const unavailable = readPath(event.data, entry.unavailablePath);
            if (Array.isArray(unavailable) && unavailable.includes(entry.section)) {
              setState({
                status: 'unavailable',
                code: 'unavailable',
                message: english(locale) ? 'Data unavailable' : '数据暂不可用',
              });
              if (warm && !active) {
                prefetched.current = true;
                stop();
              }
              return;
            }
          }
          const next = rowsOf(event.data, entry);
          cache.save({ dataset: target.id, ...(target.params === undefined ? {} : { params: target.params }), data: event.data, asOf: event.asOf });
          setRows(next);
          setState(next.length === 0
            ? { status: 'empty' }
            : {
              status: 'ready',
              asOf: event.asOf,
              ...(warm && !active ? { cached: true as const } : {}),
              ...(event.stale === true ? { stale: true as const } : {}),
            });
          if (warm && !active) {
            prefetched.current = true;
            stop();
          }
        },
        (failure: unknown) => {
          if (stopped) return;
          finish();
          setState({ status: 'error', code: codeOf(failure), message: messageOf(failure, locale) });
          if (warm && !active) prefetched.current = true;
        },
        (status: 'live' | 'retrying' | 'down') => {
          if (stopped || status !== 'down' || gotFrame) return;
          finish();
          setState({ status: 'error', code: 'down', message: english(locale) ? 'Data is not ready' : '数据面未就绪' });
        },
      );
    } catch (failure) {
      finish();
      setState({ status: 'error', code: codeOf(failure), message: messageOf(failure, locale) });
    }
    return () => {
      finish();
      stop();
    };
  }, [data, entry, targetKey, active, warm, locale, attempt, cache]);

  useEffect(() => {
    if (target === undefined || data === undefined) return undefined;
    let cancelled = false;
    void cache.load().then(() => {
      if (cancelled) return;
      const hit = cache.read(target.id, target.params ?? {});
      if (hit === undefined) return;
      setState((current) => (current.status === 'ready' || current.status === 'empty'
        ? current
        : { status: 'ready', asOf: hit.asOf, cached: true, stale: true }));
      setRows((current) => (current.length > 0 ? current : rowsOf(hit.data, entry)));
    }).catch(() => undefined);
    return () => { cancelled = true; };
  }, [cache, targetKey, entry, data]);

  return {
    state,
    rows,
    retry: () => {
      prefetched.current = false;
      setState((current) => (current.status === 'ready' || current.status === 'empty'
        ? current
        : { status: 'loading' }));
      setAttempt((value) => value + 1);
    },
  };
}
