/** 主图和标的详情共用的预测市场图例、结算标记和结果叠加。 */
import type { ChartCell } from '@luxalgo/vela/workspace';
import type { ContributionBar, ContributionSymbol } from '../../shared/chart-contributions/types.ts';
import { barsHistory } from '../history/bars-store.ts';
import { historyKeyOf, historyTimeframeMs } from '../history/types.ts';
import { venueOfChartSymbol } from './prediction.ts';
import { loadPredictionRows } from './prediction-data.ts';
import { loadPredictionProfile } from './prediction-meta.ts';
import { lastPriceOf, PREDICTION_MAX_OUTCOMES, predictionGroupOf, tickerOfChartSymbol } from './prediction-view.ts';
import { timeframeMs } from '../../shared/timeframe.ts';
import {
  clearPredictionOverlayData,
  PREDICTION_OUTCOME_COLORS,
  PREDICTION_OVERLAY_TYPE,
  isPredictionOverlayEnabled,
  predictionOverlayData,
  subscribePredictionOverlayEnabled,
  setPredictionOverlayData,
  type PredictionOverlaySeries,
} from './prediction-overlay.ts';
import { mountPredictionLegend, renderPredictionLegend, type PredictionLegendModel } from './prediction-legend.ts';
import { clearPredictionSymbol, renderPredictionSymbol } from './prediction-symbol.ts';

// 同一标的可能同时显示在图表页和详情页，最后一张图退出时才释放共享序列。
const activeCharts = new Map<string, number>();
const PREDICTION_HISTORY_DAYS = 30;
const PREDICTION_OVERLAY_INITIAL_DAYS = 15;
/** 30 天/15 天对应的根数；未知周期退回 720。 */
function predictionBarsForDays(timeframe: string, days: number): number {
  const ms = timeframeMs(timeframe);
  if (!Number.isFinite(ms) || ms <= 0) return 720;
  return Math.max(1, Math.floor((days * 86_400_000) / ms));
}

interface PredictionVisualOptions {
  element: HTMLElement;
  symbolRoot?: HTMLElement;
  locale(): 'zh' | 'en';
  cachedBarsOf(cell: ChartCell): readonly ContributionBar[] | undefined;
  readBars(venue: string, ticker: string, timeframe: string, limit: number): Promise<readonly ContributionBar[]>;
  refreshLabels?(): void;
  rows?: readonly ContributionSymbol[];
}

export function createPredictionVisuals(options: PredictionVisualOptions) {
  const { element, symbolRoot = element, cachedBarsOf } = options;
  let cell: ChartCell | undefined;
  let predictionLoadEnded = false;
  let resumeHistory: (() => void) | undefined;
  function releaseHistory(): void {
    resumeHistory?.();
    resumeHistory = undefined;
  }
  let destroyed = false;
  let predictionOverlay: { remove(): void } | undefined;
  let predictionOverlayChart: unknown;
  let predictionOverlaySeq = 0;
  let predictionLegendRoot: HTMLElement | undefined;
  let predictionLegendModel: PredictionLegendModel | undefined;

  function within<T>(promise: Promise<T>, ms = 45_000): Promise<T | undefined> {
    return Promise.race([
      promise,
      new Promise<undefined>((resolve) => { setTimeout(() => resolve(undefined), ms); }),
    ]);
  }

  function clearPredictionVisual(): void {
    try { cell?.chart.marks.remove('resolution'); } catch { /* 旧图没有 marks */ }
    predictionLegendRoot?.remove();
    predictionLegendRoot = undefined;
    predictionLegendModel = undefined;
    clearPredictionSymbol(symbolRoot);
    options.refreshLabels?.();
  }

  function renderPredictionLegendFor(
    active: ChartCell,
    venue: string,
    group: NonNullable<ReturnType<typeof predictionGroupOf>>,
    series: readonly PredictionOverlaySeries[],
  ): void {
    const cellEl = element.closest<HTMLElement>('.vela-cell')
      ?? element.parentElement
      ?? element;
    if (predictionLegendRoot !== undefined && predictionLegendRoot.parentElement !== cellEl) {
      predictionLegendRoot.remove();
      predictionLegendRoot = undefined;
    }
    predictionLegendRoot ??= mountPredictionLegend(cellEl);
    const selectedTicker = tickerOfChartSymbol(active.symbol);
    const byTicker = new Map(series.map((one) => [one.ticker, one]));
    predictionLegendModel = {
      venue,
      ticker: selectedTicker,
      question: group.question,
      locale: options.locale(),
      outcomes: group.outcomes.slice(0, PREDICTION_MAX_OUTCOMES).map((outcome, index) => {
        const bars = byTicker.get(outcome.ticker)?.bars;
        const price = lastPriceOf(bars ?? []) ?? outcome.price;
        return {
          ticker: outcome.ticker,
          label: outcome.label,
          ...(price === undefined ? {} : { price }),
          selected: outcome.selected,
          color: byTicker.get(outcome.ticker)?.color
            ?? PREDICTION_OUTCOME_COLORS[index % PREDICTION_OUTCOME_COLORS.length]
            ?? '#8b8f98',
        };
      }),
    };
    renderPredictionLegend(predictionLegendRoot, predictionLegendModel);
    predictionLegendRoot.dataset.series = String(series.filter(item => item.bars.length > 0).length);
    const selectedIndex = group.outcomes.findIndex((one) => one.selected);
    const selected = group.outcomes[selectedIndex];
    renderPredictionSymbol(symbolRoot, {
      question: group.question,
      outcome: selected?.label ?? selectedTicker,
      color: (selected === undefined ? undefined : series[selectedIndex]?.color)
        ?? PREDICTION_OUTCOME_COLORS[(selectedIndex < 0 ? 0 : selectedIndex) % PREDICTION_OUTCOME_COLORS.length]
        ?? '#8b8f98',
    });
  }

  /**
   * 读一条 outcome 的历史。选中 outcome 直接用图上已有的那一段，避免再打一次
   * 同一个 CLOB；切候选时同 key 的最近一次结果直接复用。
   */
  async function predictionHistoryOf(
    venue: string,
    ticker: string,
    timeframe: string,
    limit: number,
  ): Promise<readonly ContributionBar[]> {
    const identity = { venue, ticker, timeframe, session: 'prediction' };
    const key = historyKeyOf(identity);
    if (key !== undefined) {
      const record = await barsHistory().read(key);
      const newest = record?.bars.at(-1);
      if (record !== undefined && newest !== undefined
        && record.bars.length >= limit - 1
        && Date.now() - newest.time <= 2 * historyTimeframeMs(timeframe)) {
        return record.bars.slice(-limit);
      }
    }
    const bars = await options.readBars(venue, ticker, timeframe, limit);
    await barsHistory().merge(identity, bars, { closedOnly: true, coveredFrom: bars[0]?.time });
    return bars;
  }

  let predictionDataKey: string | undefined;
  let predictionDataInFlight: string | undefined;

  /**
   * 预取一个预测市场的全部 outcome 历史，写进 store 后再挂 native。
   *
   * 这里不等 panel 打开：legend/面板/native 用的是同一份 store，谁先到谁画。
   */
  function prefetchPrediction(current: ChartCell, key: string): void {
    if (predictionDataInFlight === key) return;
    predictionDataInFlight = key;
    const seq = ++predictionOverlaySeq;
    const symbol = current.symbol;
    const timeframe = current.timeframe;
    const venue = venueOfChartSymbol(symbol);
    try { current.chart.marks.remove('resolution'); } catch { /* 旧图没有 marks */ }
    void (async () => {
      let group: NonNullable<ReturnType<typeof predictionGroupOf>> | undefined;
      try {
        const rows = await within(loadPredictionRows(venue, tickerOfChartSymbol(symbol), options.rows ? 'prediction' : undefined, options.rows));
        if (rows === undefined || seq !== predictionOverlaySeq) return;
        group = predictionGroupOf(symbol, rows);
      } catch {
        group = undefined;
      }
      if (seq !== predictionOverlaySeq) return;
      if (group === undefined) {
        setPredictionOverlayData(symbol, timeframe, []);
        return;
      }
      // 目录价格已经够画 legend/面板；历史可以慢补，不要让它挡住第一屏。
      renderPredictionLegendFor(current, venue, group, []);
      // 主序列由 Vela 读取。让标题和图例先显示，等首屏结束再复用主序列，
      // 避免慢源上重复读取，也避免在结算标记计算之前还没有时间轴。
      if (!predictionLoadEnded && cachedBarsOf(current) === undefined) {
        await new Promise<void>(resolve => { resumeHistory = resolve; });
        if (seq !== predictionOverlaySeq) return;
      }
      const selectedTicker = tickerOfChartSymbol(symbol);
      void loadPredictionProfile(venue, selectedTicker).then((profile) => {
        const at = profile.meta?.endDate;
        if (at === undefined || seq !== predictionOverlaySeq) return;
        const bars = cachedBarsOf(current);
        if (bars === undefined || bars.length < 2) return;
        if (at < bars[0]!.time || at > bars[bars.length - 1]!.time) return;
        try {
          current.chart.marks.add({
            id: 'resolution',
            time: at,
            glyph: { shape: 'pin', color: '#b42318', letter: 'R' },
            title: 'Resolution',
            tooltip: group.question,
          });
        } catch { /* 旧图没有 marks */ }
      });
      const selectedBars = cachedBarsOf(current);
      // 事件可能有 128 个候选；画 8 条已经是一屏能读的上限，也避免把
      // 公共 CLOB 的节流窗口全吃掉。
      const outcomes = group.outcomes.slice(0, PREDICTION_MAX_OUTCOMES);
      // Vela 首次 emit 决定有哪些序列，后续只按 id 更新点值。先占齐位置，
      // 否则只挂上选中项后才到达的其它结果会出现在图例里，却永远画不出来。
      const slots: PredictionOverlaySeries[] = outcomes.map((outcome, index) => ({
        ticker: outcome.ticker,
        label: outcome.label,
        bars: [],
        color: PREDICTION_OUTCOME_COLORS[index % PREDICTION_OUTCOME_COLORS.length],
      }));
      const selectedIndex = outcomes.findIndex((outcome) => outcome.ticker === selectedTicker);
      const initialLimit = predictionBarsForDays(timeframe, PREDICTION_OVERLAY_INITIAL_DAYS);
      const fullLimit = predictionBarsForDays(timeframe, PREDICTION_HISTORY_DAYS);
      const put = (index: number, bars: readonly ContributionBar[]): void => {
        if (seq !== predictionOverlaySeq || destroyed || cell?.chart !== current.chart) return;
        slots[index] = { ...slots[index]!, bars };
        setPredictionOverlayData(symbol, timeframe, slots.slice());
        renderPredictionLegendFor(current, venue, group!, slots);
        mountPredictionOverlay(current.chart);
      };
      if (selectedIndex >= 0 && selectedBars !== undefined) {
        // 选中项已经在图上；先把 legend/native 挂起来，sibling 到一条画一条。
        put(selectedIndex, selectedBars);
      }
      /*
       * 两段深度：先给所有 sibling 最近 15 天，第一屏叠加约 15 秒出来；
       * 再补 30 天。provider 会把最近那个 15 天窗口留在缓存里，第二段
       * 只多取更老的一片。
       */
      await Promise.all(outcomes.map(async (outcome, index) => {
        if (index === selectedIndex && selectedBars !== undefined) return;
        try {
          const bars = await within(predictionHistoryOf(
            venue, outcome.ticker, timeframe, initialLimit,
          ), 30_000);
          if (bars?.length) put(index, bars);
        } catch {
          // 单条失败不挡其它曲线；legend 仍用目录价格。
        }
      }));
      if (seq !== predictionOverlaySeq || destroyed || cell?.chart !== current.chart) return;
      await Promise.all(outcomes.map(async (outcome, index) => {
        if (index === selectedIndex && selectedBars !== undefined) return;
        if ((slots[index]?.bars.length ?? 0) >= fullLimit) return;
        try {
          const bars = await within(predictionHistoryOf(
            venue, outcome.ticker, timeframe, fullLimit,
          ), 30_000);
          if (bars?.length) put(index, bars);
        } catch {
          // 补历史失败时保留 15 天那一段。
        }
      }));
    })().catch(() => {
      if (seq === predictionOverlaySeq) setPredictionOverlayData(symbol, timeframe, []);
    }).finally(() => {
      if (predictionDataInFlight === key) predictionDataInFlight = undefined;
    });
  }

  function removePredictionOverlay(): void {
    if (predictionOverlay === undefined) return;
    try { predictionOverlay.remove(); } catch { /* 已随旧图销毁 */ }
    predictionOverlay = undefined;
    predictionOverlayChart = undefined;
  }

  function mountPredictionOverlay(chart: ChartCell['chart']): void {
    if (!isPredictionOverlayEnabled()) {
      removePredictionOverlay();
      return;
    }
    if (!predictionLoadEnded) return;
    if (predictionOverlay !== undefined && predictionOverlayChart === chart) return;
    removePredictionOverlay();
    try {
      predictionOverlay = chart.addNativeIndicator(PREDICTION_OVERLAY_TYPE);
      predictionOverlayChart = chart;
    } catch {
      predictionOverlay = undefined;
      predictionOverlayChart = undefined;
    }
  }

  function syncPredictionOverlay(): void {
    const current = cell;
    if (current === undefined) return;
    const key = `${current.symbol}\u0000${current.timeframe}`;
    if (predictionDataKey !== key) {
      if (predictionDataKey !== undefined) reset();
      predictionDataKey = key;
      activeCharts.set(key, (activeCharts.get(key) ?? 0) + 1);
      prefetchPrediction(current, key);
    } else if (predictionOverlayData(current.symbol, current.timeframe) !== undefined) {
      mountPredictionOverlay(current.chart);
    } else if (predictionDataInFlight !== key) {
      prefetchPrediction(current, key);
    }
    if (!isPredictionOverlayEnabled()) removePredictionOverlay();
  }

  function reset(): void {
    if (predictionDataKey === undefined) return;
    predictionOverlaySeq += 1;
    releaseHistory();
    predictionDataInFlight = undefined;
    const owners = activeCharts.get(predictionDataKey) ?? 0;
    if (owners > 1) {
      activeCharts.set(predictionDataKey, owners - 1);
    } else {
      activeCharts.delete(predictionDataKey);
      const [symbol, timeframe] = predictionDataKey.split('\u0000');
      if (symbol && timeframe) clearPredictionOverlayData(symbol, timeframe);
    }
    predictionDataKey = undefined;
    removePredictionOverlay();
    clearPredictionVisual();
  }

  const offEnabled = subscribePredictionOverlayEnabled(() => {
    syncPredictionOverlay();
    if (predictionLegendRoot) renderPredictionLegend(predictionLegendRoot, predictionLegendModel);
  });
  return {
    sync(active: ChartCell | undefined, loaded: boolean) {
      if (destroyed) return;
      if (cell?.chart !== active?.chart && cell !== undefined) reset();
      cell = active;
      predictionLoadEnded = loaded;
      if (loaded) releaseHistory();
      syncPredictionOverlay();
    },
    dispose() {
      destroyed = true;
      offEnabled();
      reset();
      cell = undefined;
    },
  };
}
