/**
 * 分时的数据 hook：整场 1m 历史一次读 + 服务端 bars 展示 + ticker 头部价格。
 *
 * 不做 tick→分钟聚合、不写行情库、没有定时 HTTP 轮询；休市先读前端缓存。
 *
 * @module dsh-invest/client/chart/intraday-series
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  intradayCacheKey,
  localDateOf,
  mergeIntraday,
  pointsOfBars,
  type IntradayPoint,
  type IntradaySeries,
  type IntradaySubject,
} from '../../shared/invest/intraday.ts';
import type { StreamChannel, StreamTicker } from '../../shared/invest/stream.ts';
import type { VenueClock } from '../../shared/venue-clock.ts';
import { nextOpenAt, sessionAt, type VenueSession } from '../../shared/venue-session.ts';
import type { FeedBar } from '../../host/feed/index.ts';
import { withSessionHeader } from '../session.ts';
import { readIntradayCache, writeIntradayCache } from './intraday-cache.ts';
import { subscribeBars, subscribeTicker } from './intraday-live.ts';

const ROUTE = '/dsh-invest';
const DAY = 86_400_000;
/** 1m 历史一次取多少；一场最多 390 分钟。 */
const SESSION_LIMIT = 5_000;

/** 分时状态。 */
export interface IntradaySeriesState {
  readonly status: 'loading' | 'ready' | 'empty' | 'error' | 'unsupported';
  readonly series?: IntradaySeries;
  /** ticker 的最新价（只用于头部/价格标签）。 */
  readonly lastPrice?: number;
  readonly stale: boolean;
  readonly message?: string;
  retry(): void;
  refresh(): void;
}

async function fetchJson(url: string, signal?: AbortSignal): Promise<unknown> {
  const response = await fetch(url, { headers: withSessionHeader(), ...(signal === undefined ? {} : { signal }) });
  const body = await response.json().catch(() => undefined);
  if (!response.ok) {
    const message = typeof body === 'object' && body !== null && 'message' in body
      ? String((body as { message?: unknown }).message ?? '')
      : '';
    throw new Error(message === '' ? `分时读取失败(${response.status})` : message);
  }
  return body;
}

/**
 * 读整场 1m 历史（一次请求，结构化字段）。
 * @param subject - 身份。
 * @param session - 会话窗口。
 * @param signal - 取消。
 * @returns 服务端 bar。
 */
export async function readSession(
  subject: IntradaySubject,
  session: { readonly start: number; readonly end: number },
  signal?: AbortSignal,
): Promise<FeedBar[]> {
  const params = new URLSearchParams({
    venue: subject.venue,
    ticker: subject.ticker,
    timeframe: '1m',
    from: String(session.start),
    to: String(session.end),
    limit: String(SESSION_LIMIT),
  });
  if (subject.market !== undefined && subject.market !== '') params.set('market', subject.market);
  if (subject.type !== undefined && subject.type !== '') params.set('type', subject.type);
  const body = await fetchJson(`${ROUTE}/router/history?${params.toString()}`, signal);
  if (typeof body !== 'object' || body === null) throw new Error('分时历史响应形状不符。');
  const record = body as { ok?: unknown; message?: unknown; data?: { bars?: unknown } };
  if (record.ok !== true) {
    throw new Error(typeof record.message === 'string' && record.message !== '' ? record.message : '分时历史读取失败。');
  }
  const bars = record.data?.bars;
  if (!Array.isArray(bars)) throw new Error('分时历史缺 bars。');
  return bars as FeedBar[];
}

/**
 * 上一场收盘：1d 日线里最后一根「当地日期早于当前场」的收盘。
 * @param subject - 身份。
 * @param sessionDate - 当前场的当地交易日。
 * @param clock - venue 时钟（比较当地日期）。
 * @param signal - 取消。
 * @returns 昨收；取不到 undefined。
 */
export async function readPreviousClose(
  subject: IntradaySubject,
  sessionDate: string,
  clock: VenueClock | undefined,
  signal?: AbortSignal,
): Promise<number | undefined> {
  if (clock === undefined) return undefined;
  const params = new URLSearchParams({
    venue: subject.venue,
    ticker: subject.ticker,
    timeframe: '1d',
    limit: '3',
  });
  if (subject.market !== undefined && subject.market !== '') params.set('market', subject.market);
  if (subject.type !== undefined && subject.type !== '') params.set('type', subject.type);
  const body = await fetchJson(`${ROUTE}/router/history?${params.toString()}`, signal);
  const bars = (body as { data?: { bars?: unknown } }).data?.bars;
  if (!Array.isArray(bars)) return undefined;
  let previous: number | undefined;
  for (const row of bars as { time?: unknown; close?: unknown }[]) {
    if (typeof row.time !== 'number' || typeof row.close !== 'number') continue;
    if (localDateOf(row.time, clock.timezone) < sessionDate) previous = row.close;
  }
  return previous;
}

function sessionKeyOf(session: VenueSession | undefined): string {
  return session === undefined ? '' : `${session.start}:${session.end}:${session.date}:${session.open ? 'open' : 'closed'}`;
}

/**
 * 分时数据：缓存先画、开盘读整场并订阅、收盘只读缓存/一次历史。
 * @param subject - 结构化身份。
 * @param clock - venue 时钟。
 * @param channels - venue 的实时通道（`caps.stream.channels`）。
 * @returns 状态与重试/刷新。
 */
export function useIntradaySeries(
  subject: IntradaySubject,
  clock: VenueClock | undefined,
  channels: readonly StreamChannel[] | undefined,
): IntradaySeriesState {
  const [status, setStatus] = useState<IntradaySeriesState['status']>('loading');
  const [series, setSeries] = useState<IntradaySeries | undefined>(undefined);
  const [lastPrice, setLastPrice] = useState<number | undefined>(undefined);
  const [stale, setStale] = useState(false);
  const [message, setMessage] = useState<string | undefined>(undefined);
  const [attempt, setAttempt] = useState(0);
  const pointsRef = useRef<IntradayPoint[]>([]);
  const sessionRef = useRef<VenueSession | undefined>(undefined);

  const subjectKey = `${subject.venue}\u0000${subject.ticker}\u0000${subject.market ?? ''}\u0000${subject.type ?? ''}`;
  const channelsKey = channels === undefined ? '' : [...channels].sort().join(',');
  const session = sessionAt(clock, Date.now());
  const sessionKey = sessionKeyOf(session);

  useEffect(() => {
    const controller = new AbortController();
    let disposed = false;
    let offBars: (() => void) | undefined;
    let offTicker: (() => void) | undefined;
    let closeTimer: ReturnType<typeof setTimeout> | undefined;

    const publish = (points: IntradayPoint[], previousClose: number | undefined, nextStatus?: IntradaySeriesState['status']): void => {
      if (disposed) return;
      const ordered = mergeIntraday([], points).sort((left, right) => left.time - right.time);
      pointsRef.current = ordered;
      const next: IntradaySeries = {
        ...(previousClose === undefined ? {} : { previousClose }),
        points: ordered,
        session: session ?? { start: 0, end: 0, date: '' },
      };
      setSeries(next);
      setStatus(nextStatus ?? (ordered.length === 0 ? 'empty' : 'ready'));
    };

    let reloadedAt = 0;

    /**
     * 整场重读（替换，不分页）。断线/大洞/收盘后共用；5 秒内只读一次。
     * @param force - 休市缓存命中时也读（收盘后补最后一根）。
     */
    const load = async (force = false): Promise<void> => {
      if (session === undefined) {
        if (!disposed) setStatus('unsupported');
        return;
      }
      sessionRef.current = session;
      setStatus((current) => (current === 'ready' ? current : 'loading'));
      const cacheKey = intradayCacheKey(subject, session.date);
      const cached = readIntradayCache(cacheKey);
      if (cached !== undefined && cached.date === session.date && cached.points.length > 0) {
        pointsRef.current = cached.points as IntradayPoint[];
        setSeries({
          ...(cached.previousClose === undefined ? {} : { previousClose: cached.previousClose }),
          points: cached.points as IntradayPoint[],
          session,
        });
        setStatus('ready');
      }
      // 休市且缓存命中：0 请求；收盘后的强行补读除外。
      if (!session.open && !force && cached !== undefined && cached.date === session.date) return;
      try {
        const bars = await readSession(subject, session, controller.signal);
        if (disposed) return;
        const points = pointsOfBars(bars as never);
        const previousClose = cached?.date === session.date
          ? cached.previousClose
          : await readPreviousClose(subject, session.date, clock, controller.signal);
        publish(points, previousClose);
        writeIntradayCache(cacheKey, {
          date: session.date,
          ...(previousClose === undefined ? {} : { previousClose }),
          points: pointsRef.current,
          savedAt: Date.now(),
        });
        setMessage(undefined);
      } catch (error) {
        if (disposed) return;
        if ((error as { name?: string }).name === 'AbortError') return;
        if (pointsRef.current.length > 0) {
          setStale(true);
          setMessage(error instanceof Error ? error.message : String(error));
        } else {
          setStatus('error');
          setMessage(error instanceof Error ? error.message : String(error));
        }
      }
    };

    const reload = (): void => {
      if (disposed) return;
      const now = Date.now();
      if (now - reloadedAt < 5_000) return;
      reloadedAt = now;
      void load(true);
    };

    void load();

    if (session?.open === true && channels !== undefined) {
      // 开盘但没有 1m bars 通道：分钟点不会动，头部明确说「实时不可用」。
      if (!channels.includes('bars')) setStale(true);
      if (channels.includes('bars')) {
        offBars = subscribeBars(subject, (bar) => {
          if (disposed) return;
          const previous = pointsRef.current.at(-1);
          if (previous !== undefined && (bar as { time: number }).time - previous.time >= 5 * 60_000) reload();
          const next = mergeIntraday(pointsRef.current, pointsOfBars([bar as never]));
          pointsRef.current = next;
          setSeries((current) => (current === undefined ? current : { ...current, points: next }));
          setStatus(next.length === 0 ? 'empty' : 'ready');
        }, () => { if (!disposed) { setStale(true); reload(); } });
      }
      if (channels.includes('ticker')) {
        offTicker = subscribeTicker(subject, (ticker: StreamTicker) => {
          if (disposed) return;
          if (ticker.last !== undefined) setLastPrice(ticker.last);
          setSeries((current) => {
            if (current === undefined) return current;
            const previousClose = current.previousClose ?? ticker.prevClose;
            return {
              ...current,
              ...(previousClose === undefined ? {} : { previousClose }),
              ...(ticker.open === undefined && ticker.high === undefined && ticker.low === undefined && ticker.baseVolume === undefined
                ? {}
                : {
                  day: {
                    ...(ticker.open === undefined ? {} : { open: ticker.open }),
                    ...(ticker.high === undefined ? {} : { high: ticker.high }),
                    ...(ticker.low === undefined ? {} : { low: ticker.low }),
                    ...(ticker.baseVolume === undefined ? {} : { volume: ticker.baseVolume }),
                  },
                }),
            };
          });
        }, () => { if (!disposed) { setStale(true); reload(); } });
      }
      const untilClose = session.end - Date.now() + 1_000;
      if (untilClose > 0) {
        closeTimer = setTimeout(() => {
          offBars?.();
          offTicker?.();
          offBars = undefined;
          offTicker = undefined;
          // 收盘后补一次整场读：把服务端还没推送的最后一根拿回来并缓存。
          void load(true);
        }, untilClose);
        (closeTimer as { unref?: () => void }).unref?.();
      }
    }

    const onVisible = (): void => {
      if (typeof document === 'undefined' || document.visibilityState !== 'visible') return;
      if (session?.open === true) void load();
    };
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisible);
    let openTimer: ReturnType<typeof setTimeout> | undefined;
    if (session?.open === false) {
      const next = nextOpenAt(clock, Date.now());
      if (next !== undefined) {
        openTimer = setTimeout(() => { setAttempt((value) => value + 1); }, Math.max(1_000, next - Date.now() + 1_000));
        (openTimer as { unref?: () => void }).unref?.();
      }
    }
    return () => {
      if (openTimer !== undefined) clearTimeout(openTimer);
      disposed = true;
      controller.abort();
      if (closeTimer !== undefined) clearTimeout(closeTimer);
      offBars?.();
      offTicker?.();
      if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisible);
    };
  }, [subjectKey, sessionKey, channelsKey, attempt, clock?.timezone]);

  const refresh = useCallback(() => { setAttempt((value) => value + 1); }, []);
  return {
    status,
    ...(series === undefined ? {} : { series }),
    ...(lastPrice === undefined ? {} : { lastPrice }),
    stale,
    ...(message === undefined ? {} : { message }),
    retry: refresh,
    refresh,
  };
}

/** 会话窗口（给图表页/详情图算收盘定时器/日期）。 */
export { sessionAt, type VenueSession };
/** 暴露给测试的窗口常量。 */
export const INTRADAY_SESSION_LIMIT = SESSION_LIMIT;
/** 日线窗口常量（测试用）。 */
export const INTRADAY_DAY_MS = DAY;
