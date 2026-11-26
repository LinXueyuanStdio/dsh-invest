/**
 * 详情页的「分时」tab：读 `eastmoney:symbol-trends`，画价格线、均价线与昨收基线。
 *
 * 与行情页指数卡的分时同一个上游（`trends2` 的 `f58` 均价），区别是这里按标的
 * 取一次读取，而指数卡是四个指数一份载荷。
 *
 * 三条界面纪律与仓库其余展示面一致：
 * 1. **每个状态都有可断言的文本**（加载中 / 今日暂无分时 / 分时不可用 + 重试），
 *    不靠「转圈」与「空白」区分；
 * 2. **失败自带重试**，重试换一个订阅而不是刷新页面；
 * 3. **隐藏时退订**：tab 没选中或面板不可见时不要让上游按 30s 节奏继续打。
 *
 * @module dsh-invest-provider-eastmoney/client/intraday-tab
 */

import { useCallback, useEffect, useState } from 'react';
import type { ReactElement } from 'react';
import type {
  DatasetEvent,
  DetailContext,
  DetailTabContribution,
  InstrumentDetailFace,
  InvestDataApi,
} from 'dsh-invest/client/service';
import {
  symbolTrendParams,
  SYMBOL_TRENDS_DATASET,
  tickerOfInstrument,
  trendTickerOf,
  type SymbolTrendPayload,
  type TrendPoint,
} from '../shared/trends.ts';
import { translateNow, translator, type Translate } from './locale.ts';

/** 第一帧的等待上限；超时转失败并给重试。 */
const FIRST_FRAME_TIMEOUT_MS = 12_000;

/** tab id（`<plugin>:<local>`）。 */
export const INTRADAY_TAB_ID = 'eastmoney:intraday';

/** 画布尺寸（viewBox；实际宽度由 CSS 决定）。 */
const VIEW_W = 640;
const VIEW_H = 200;
const PAD_X = 2;
const PAD_Y = 10;

/** 订阅折出来的三态。 */
type TrendState =
  | { readonly status: 'loading' }
  | {
    readonly status: 'ready';
    readonly payload: SymbolTrendPayload;
    readonly stale: boolean;
  }
  | { readonly status: 'error'; readonly reason: 'timeout' | 'upstream'; readonly message: string };

/** 一帧的载荷；形状不符时当作还没到（不把半张图当数据）。 */
function payloadOf(value: unknown): SymbolTrendPayload | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const record = value as Record<string, unknown>;
  const points = record['points'];
  const previousClose = record['previousClose'];
  const ticker = record['ticker'];
  const market = record['market'];
  if (!Array.isArray(points)) return undefined;
  if (previousClose !== undefined && typeof previousClose !== 'number') return undefined;
  if (typeof ticker !== 'string' || typeof market !== 'string') return undefined;
  return value as SymbolTrendPayload;
}

/**
 * 订阅一只标的的当天分时。
 * @param data - 浏览器数据面。
 * @param ticker - 归一前的代码。
 * @param visible - 面板可见性；false 时退订。
 * @returns 三态与重试。
 */
function useTrend(
  data: InvestDataApi,
  ticker: string,
  visible: boolean,
): { readonly state: TrendState; readonly retry: () => void } {
  const [state, setState] = useState<TrendState>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!visible) return;
    // 换标的时先回到加载态：否则上一只票的线会挂在新标的下直到下一帧。
    setState({ status: 'loading' });
    const params = symbolTrendParams(ticker);
    let alive = true;
    let settled = false;
    const accept = (event: DatasetEvent): void => {
      const payload = payloadOf(event.data);
      if (payload === undefined) return;
      settled = true;
      setState({ status: 'ready', payload, stale: event.stale === true });
    };
    const cached = data.peek(SYMBOL_TRENDS_DATASET, params);
    if (cached !== undefined) accept(cached);
    const off = data.subscribe(
      SYMBOL_TRENDS_DATASET,
      params,
      (event) => { if (alive) accept(event); },
      (error) => {
        if (!alive) return;
        settled = true;
        setState({ status: 'error', reason: 'upstream', message: error.message });
      },
    );
    const timer = window.setTimeout(() => {
      if (!alive || settled) return;
      setState({ status: 'error', reason: 'timeout', message: '' });
    }, FIRST_FRAME_TIMEOUT_MS);
    return () => {
      alive = false;
      window.clearTimeout(timer);
      off();
    };
  }, [data, ticker, visible, attempt]);

  const retry = useCallback(() => {
    setState({ status: 'loading' });
    setAttempt((value) => value + 1);
  }, []);
  return { state, retry };
}

/** 数字：两位小数，缺失给破折号。 */
function priceOf(value: number | undefined): string {
  return value === undefined || !Number.isFinite(value)
    ? '—'
    : value.toFixed(2);
}

/** `a,b` 串的坐标。 */
function polylineOf(points: ReadonlyArray<readonly [number, number]>): string {
  return points.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
}

/** 折线下方的面积；没有点时为空串。 */
function areaOf(points: ReadonlyArray<readonly [number, number]>): string {
  const first = points[0];
  const last = points[points.length - 1];
  if (first === undefined || last === undefined) return '';
  const line = points.map(([x, y]) => `L ${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
  return `M ${first[0].toFixed(1)},${VIEW_H} ${line} L ${last[0].toFixed(1)},${VIEW_H} Z`;
}

/**
 * 分时图：价格实线（补面积）、均价细线、昨收虚线。
 * @param props - 点、昨收、方向与无障碍名。
 * @returns SVG。
 */
function TrendChart(props: {
  readonly points: readonly TrendPoint[];
  readonly previousClose?: number;
  readonly tone: 'up' | 'down' | 'flat';
  readonly label: string;
}): ReactElement {
  const { points, previousClose, tone, label } = props;
  const values = [
    ...points.map((point) => point.price),
    ...points.map((point) => point.averagePrice),
    ...(previousClose === undefined ? [] : [previousClose]),
  ];
  let min = Math.min(...values);
  let max = Math.max(...values);
  if (max - min < 1e-9) {
    min -= 1;
    max += 1;
  }
  const xOf = (index: number): number =>
    points.length <= 1 ? VIEW_W / 2 : PAD_X + (index / (points.length - 1)) * (VIEW_W - PAD_X * 2);
  const yOf = (value: number): number =>
    VIEW_H - PAD_Y - ((value - min) / (max - min)) * (VIEW_H - PAD_Y * 2);
  const pricePoints = points.map((point, index) => [xOf(index), yOf(point.price)] as const);
  const averagePoints = points.map((point, index) => [xOf(index), yOf(point.averagePrice)] as const);

  return (
    <svg
      className={`dsh-invest-eastmoney-trend is-${tone}`}
      viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
      preserveAspectRatio="none"
      role="img"
      aria-label={label}
    >
      <path className="dsh-invest-eastmoney-trend-area" d={areaOf(pricePoints)} />
      {previousClose === undefined ? null : (
        <line
          className="dsh-invest-eastmoney-trend-baseline"
          x1={0}
          x2={VIEW_W}
          y1={yOf(previousClose)}
          y2={yOf(previousClose)}
        />
      )}
      <polyline className="dsh-invest-eastmoney-trend-average" points={polylineOf(averagePoints)} />
      <polyline className="dsh-invest-eastmoney-trend-price" points={polylineOf(pricePoints)} />
      {pricePoints.length === 1 ? (
        <circle
          className="dsh-invest-eastmoney-trend-dot"
          cx={pricePoints[0]![0]}
          cy={pricePoints[0]![1]}
          r={2.5}
        />
      ) : null}
    </svg>
  );
}

/** 一条事实（标签 + 数值）。 */
function fact(t: Translate, label: string, value: string, tone?: 'up' | 'down' | 'flat'): ReactElement {
  return (
    <div className="dsh-invest-eastmoney-trend-fact">
      <dt>{label}</dt>
      <dd className={tone === undefined ? undefined : `is-${tone}`}>{value}</dd>
    </div>
  );
}

/** 加载/失败态；失败自带重试，重试换一条订阅。 */
function placeholder(
  t: Translate,
  state: Exclude<TrendState, { status: 'ready' }>,
  retry: () => void,
): ReactElement {
  if (state.status === 'loading') {
    return (
      <div className="dsh-invest-eastmoney-detail">
        <div className="dsh-invest-eastmoney-state" role="status">
          {t('intraday.loading')}
        </div>
      </div>
    );
  }
  return (
    <div className="dsh-invest-eastmoney-detail">
      <div className="dsh-invest-eastmoney-state dsh-invest-eastmoney-state-error" role="alert">
        <span>{t('intraday.unavailable')}</span>
        <span className="dsh-invest-eastmoney-error-message">
          {state.reason === 'timeout'
            ? t('intraday.timeout', { seconds: FIRST_FRAME_TIMEOUT_MS / 1000 })
            : state.message}
        </span>
        <button type="button" className="dsh-invest-eastmoney-retry" onClick={retry}>
          {t('state.retry')}
        </button>
      </div>
    </div>
  );
}

/**
 * 分时 tab 的正文。
 * @param props - 详情 context 与浏览器数据面。
 * @returns React 节点。
 */
export function IntradayTab(props: { readonly ctx: DetailContext; readonly data: InvestDataApi }): ReactElement {
  const { ctx, data } = props;
  const t = translator(ctx.locale);
  const raw = tickerOfInstrument(ctx.target.instrumentId) ?? '';
  const { state, retry } = useTrend(data, raw, ctx.visible);

  if (state.status !== 'ready') return placeholder(t, state, retry);
  const points = state.payload.points;
  if (points.length === 0) {
    return (
      <div className="dsh-invest-eastmoney-detail">
        <div className="dsh-invest-eastmoney-state" role="status">{t('intraday.empty')}</div>
      </div>
    );
  }

  const last = points[points.length - 1]!;
  const previousClose = state.payload.previousClose;
  const change = previousClose === undefined ? undefined : last.price - previousClose;
  const pct = change === undefined || previousClose === undefined || previousClose === 0
    ? 0
    : (change / previousClose) * 100;
  const tone = change === undefined || change === 0 ? 'flat' : change > 0 ? 'up' : 'down';

  return (
    <div className="dsh-invest-eastmoney-detail dsh-invest-eastmoney-trend-panel">
      {state.stale ? (
        <div className="dsh-invest-eastmoney-stale" role="status">{t('state.stale')}</div>
      ) : null}
      <dl className="dsh-invest-eastmoney-trend-facts">
        {fact(t, t('intraday.price'), priceOf(last.price), tone)}
        {change === undefined ? null : fact(
          t,
          t('intraday.change'),
          `${change >= 0 ? '+' : ''}${change.toFixed(2)} ${pct.toFixed(2)}%`,
          tone,
        )}
        {fact(t, t('intraday.average'), priceOf(last.averagePrice))}
        {fact(t, t('intraday.prevClose'), priceOf(previousClose))}
      </dl>
      <TrendChart
        points={points}
        previousClose={previousClose}
        tone={tone}
        label={t('intraday.aria', { ticker: state.payload.ticker })}
      />
    </div>
  );
}

/**
 * 注册分时 tab。
 *
 * 只在「代码像 A/港/美股」的个股与 ETF 上出现：指数有自己的模板与分时卡，加密
 * 代码折不出 `secid`。`when` 是纯函数，不发请求。
 * @param detail - 核心的详情面。
 * @param data - 浏览器数据面。
 * @returns 撤销函数。
 */
export function registerIntradayTab(detail: InstrumentDetailFace, data: InvestDataApi): () => void {
  const contribution: DetailTabContribution = {
    id: INTRADAY_TAB_ID,
    title: () => translateNow()('intraday.title'),
    order: 5,
    templates: ['stock', 'etf', 'market:etf'],
    when: (ctx) => {
      const ticker = tickerOfInstrument(ctx.target.instrumentId);
      return ticker !== undefined && trendTickerOf(ticker) !== undefined;
    },
    render: (ctx) => <IntradayTab ctx={ctx} data={data} />,
  };
  return detail.slots.registerTab(contribution);
}
