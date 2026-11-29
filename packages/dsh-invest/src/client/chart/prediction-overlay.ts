/**
 * 同一市场的 outcome 概率叠加。
 *
 * 当前选中 outcome 仍由主图负责；这里只画 sibling。数据从 `EngineApi.market`
 * 取，和面板共用宿主目录/缓存，不把 Polymarket 的协议带进核心。
 *
 * @module dsh-invest/client/chart/prediction-overlay
 */

import { domIdOf } from '../../shared/chart-contributions/ids.ts';
import type {
  ContributionBar,
  EngineApi,
  NativeIndicatorContribution,
  NativeIndicatorInstance,
} from '../../shared/chart-contributions/types.ts';
import { lastProbabilityOf, predictionGroupOf, tickerOfChartSymbol } from './prediction-view.ts';
import { venueOfChartSymbol } from './prediction.ts';

export const PREDICTION_OVERLAY_CONTRIBUTION_ID = 'dsh-invest:prediction-overlay';
export const PREDICTION_OVERLAY_TYPE = domIdOf(PREDICTION_OVERLAY_CONTRIBUTION_ID);

const MAX_OVERLAY_OUTCOMES = 8;
const OVERLAY_BAR_LIMIT = 600;
const OVERLAY_FLAT_LIMIT = 2;
const OVERLAY_TIMEOUT_MS = 60_000;

const OUTCOME_COLORS = [
  '#f59e0b',
  '#8b5cf6',
  '#10b981',
  '#ef4444',
  '#06b6d4',
  '#ec4899',
  '#84cc16',
  '#6366f1',
];

interface OverlayApi extends EngineApi {
  emit(output: unknown): void;
  setStatus?(status: 'loading' | 'live' | 'idle'): void;
}

function withTimeout<T>(promise: Promise<T>): Promise<T | undefined> {
  return Promise.race([
    promise,
    new Promise<undefined>((resolve) => { setTimeout(() => resolve(undefined), OVERLAY_TIMEOUT_MS); }),
  ]);
}

function pointsOf(
  source: readonly ContributionBar[],
  base: readonly ContributionBar[],
): Array<{ time: number; value: number | null }> {
  const sorted = source
    .map((bar) => ({ time: bar.time, value: Number(bar.close) }))
    .filter((bar) => Number.isFinite(bar.value))
    .sort((left, right) => left.time - right.time);
  let at = 0;
  let last: number | null = null;
  return base.map((bar) => {
    while (at < sorted.length && (sorted[at]?.time ?? Infinity) <= bar.time) {
      last = sorted[at]?.value ?? last;
      at += 1;
    }
    return { time: bar.time, value: last };
  });
}

function instance(): NativeIndicatorInstance {
  let api: OverlayApi | undefined;
  let seq = 0;

  const draw = async (): Promise<void> => {
    const current = api;
    if (current === undefined) return;
    const currentSeq = ++seq;
    const venue = venueOfChartSymbol(current.symbol);
    if (venue === '') {
      current.emit({ series: [], paneHint: 'price' });
      return;
    }
    current.setStatus?.('loading');
    try {
      const rows = await withTimeout(current.market.symbols(venue));
      if (rows === undefined || currentSeq !== seq) return;
      const group = predictionGroupOf(current.symbol, rows);
      if (group === undefined) {
        current.emit({ series: [], paneHint: 'price' });
        return;
      }
      const selected = tickerOfChartSymbol(current.symbol);
      const siblings = group.outcomes
        .filter((outcome) => outcome.ticker !== selected)
        .slice(0, MAX_OVERLAY_OUTCOMES);
      const base = current.bars();
      /*
       * 先给目录里的最新概率画一条平线，再慢慢补历史曲线。sibling history
       * 在公共 CLOB 上可能要排队几十秒；没有这一帧，用户会一直看不到叠加。
       */
      const immediate = [];
      for (const [index, outcome] of siblings.entries()) {
        let value = outcome.price;
        if (value === undefined || !Number.isFinite(value)) {
          const tail = await withTimeout(current.market.bars({
            venue,
            ticker: outcome.ticker,
            timeframe: current.timeframe,
            limit: OVERLAY_FLAT_LIMIT,
          }));
          value = tail === undefined ? undefined : lastProbabilityOf(tail);
        }
        if (value === undefined || !Number.isFinite(value)) continue;
        immediate.push({
          id: `${PREDICTION_OVERLAY_TYPE}:${outcome.ticker}`,
          title: outcome.label,
          kind: 'line',
          paneHint: 'price',
          paneId: '',
          points: base.map((bar) => ({ time: bar.time, value })),
          style: { color: OUTCOME_COLORS[index % OUTCOME_COLORS.length], width: 1.4 },
        });
      }
      if (immediate.length > 0) {
        current.emit({ title: 'Outcome overlay', series: immediate, paneHint: 'price' });
      }
      const series = [];
      for (const [index, outcome] of siblings.entries()) {
        const bars = await withTimeout(current.market.bars({
          venue,
          ticker: outcome.ticker,
          timeframe: current.timeframe,
          limit: OVERLAY_BAR_LIMIT,
          ...(current.session === undefined ? {} : { session: current.session }),
        }));
        if (currentSeq !== seq) return;
        const points = bars === undefined ? [] : pointsOf(bars, base);
        if (points.length === 0) continue;
        series.push({
          id: `${PREDICTION_OVERLAY_TYPE}:${outcome.ticker}`,
          title: outcome.label,
          kind: 'line',
          paneHint: 'price',
          paneId: '',
          points,
          style: {
            color: OUTCOME_COLORS[index % OUTCOME_COLORS.length],
            width: 1.4,
          },
        });
      }
      if (currentSeq !== seq) return;
      current.emit({ title: 'Outcome overlay', series, paneHint: 'price' });
      current.setStatus?.('live');
    } catch {
      if (currentSeq !== seq) return;
      current.emit({ series: [], paneHint: 'price' });
      current.setStatus?.('idle');
    }
  };

  return {
    start(next) {
      api = next as OverlayApi;
      void draw();
    },
    onBars() { void draw(); },
    onViewport() {},
    setInputs() {},
    suspend() { seq += 1; },
    resume() { void draw(); },
    stop() { seq += 1; api = undefined; },
  };
}

export const predictionOverlayContribution: NativeIndicatorContribution = {
  id: PREDICTION_OVERLAY_CONTRIBUTION_ID,
  title: 'Outcome overlay',
  paneHint: 'price',
  overlay: true,
  legend: false,
  multiInstance: false,
  inputsSchema: () => [],
  defaultInputs: () => ({}),
  create: instance,
};
