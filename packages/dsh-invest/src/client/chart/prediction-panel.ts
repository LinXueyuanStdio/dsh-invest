/**
 * 预测市场 outcomes 侧栏：同一 question 下的 outcome 与当前概率。
 *
 * 只在 prediction 标的活跃时由控制器注册；数据走 `MarketApi.symbols()` /
 * `bars()`，不直接认识 Polymarket。
 *
 * @module dsh-invest/client/chart/prediction-panel
 */

import type { ChartPanelContribution, PanelApi } from '../../shared/chart-contributions/types.ts';
import { domIdOf } from '../../shared/chart-contributions/ids.ts';
import { loadPredictionRows } from './prediction-data.ts';
import { lastProbabilityOf, predictionGroupOf, probabilityText, tickerOfChartSymbol, type PredictionOutcomeView } from './prediction-view.ts';
import { venueOfChartSymbol } from './prediction.ts';
import { isPredictionOverlayEnabled, setPredictionOverlayEnabled } from './prediction-overlay.ts';

/** 控制器在当前标的上应该对面板做什么。 */
export function predictionPanelAction(isPrediction: boolean, opened: boolean): 'open' | 'close' | 'none' {
  if (isPrediction) return opened ? 'none' : 'open';
  return opened ? 'close' : 'none';
}

/** 面板的注册 id；控制器用它开关面板。 */
export const PREDICTION_PANEL_CONTRIBUTION_ID = 'dsh-invest:prediction';
/** Vela DOM 里的面板 id。 */
export const PREDICTION_PANEL_ID = domIdOf(PREDICTION_PANEL_CONTRIBUTION_ID);

const MAX_PANEL_OUTCOMES = 8;

const STYLE = `
.dsh-invest-prediction-root { display: flex; flex-direction: column; gap: 8px; font-size: 12px; line-height: 1.4; }
.dsh-invest-prediction-question { font-weight: 600; color: inherit; }
.dsh-invest-prediction-toggle { display: flex; align-items: center; gap: 6px; color: color-mix(in srgb, currentColor 70%, transparent); font-size: 11px; }
.dsh-invest-prediction-list { display: flex; flex-direction: column; gap: 2px; }
.dsh-invest-prediction-row { display: flex; align-items: center; gap: 8px; width: 100%; padding: 6px 8px; border: 0; border-radius: 5px; background: transparent; color: inherit; font: inherit; text-align: left; cursor: pointer; }
.dsh-invest-prediction-row:hover { background: color-mix(in srgb, currentColor 7%, transparent); }
.dsh-invest-prediction-row[aria-current="true"] { background: color-mix(in srgb, currentColor 10%, transparent); font-weight: 600; }
.dsh-invest-prediction-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dsh-invest-prediction-prob { margin-left: auto; font-family: ui-monospace, Menlo, monospace; font-variant-numeric: tabular-nums; }
.dsh-invest-prediction-muted { color: color-mix(in srgb, currentColor 55%, transparent); }
.dsh-invest-prediction-retry { align-self: flex-start; padding: 3px 8px; border: 1px solid currentColor; border-radius: 4px; background: transparent; color: inherit; font: inherit; cursor: pointer; }
`;

function textOf(locale: 'zh' | 'en'): {
  loading: string;
  empty: string;
  failed: string;
  retry: string;
  overlay: string;
} {
  return locale === 'zh'
    ? { loading: '正在读取 outcomes…', empty: '没有同市场的其他 outcome。', failed: '读取失败。', retry: '重试', overlay: '叠加全部 outcome' }
    : { loading: 'Loading outcomes…', empty: 'No sibling outcomes.', failed: 'Could not load.', retry: 'Retry', overlay: 'Overlay all outcomes' };
}

const LOAD_TIMEOUT_MS = 10_000;

function withTimeout<T>(promise: Promise<T>): Promise<T | undefined> {
  return Promise.race([
    promise,
    new Promise<undefined>((resolve) => { setTimeout(() => resolve(undefined), LOAD_TIMEOUT_MS); }),
  ]);
}

interface OutcomeProbability {
  readonly outcome: PredictionOutcomeView;
  readonly probability?: number;
}

async function loadOutcomes(api: PanelApi): Promise<{ question: string; rows: readonly OutcomeProbability[] } | undefined> {
  const venue = venueOfChartSymbol(api.symbol);
  if (venue === '') return undefined;
  const rows = await withTimeout(loadPredictionRows(venue, tickerOfChartSymbol(api.symbol)));
  if (rows === undefined) return undefined;
  const group = predictionGroupOf(api.symbol, rows);
  if (group === undefined) return { question: '', rows: [] };
  const visible = group.outcomes.slice(0, MAX_PANEL_OUTCOMES);
  const withProbabilities = await Promise.all(visible.map(async (outcome): Promise<OutcomeProbability> => {
    if (outcome.price !== undefined) return { outcome, probability: outcome.price };
    try {
      const bars = await withTimeout(api.market.bars({
        venue,
        ticker: outcome.ticker,
        timeframe: api.timeframe,
        limit: 2,
      }));
      const probability = bars === undefined ? undefined : lastProbabilityOf(bars);
      return { outcome, ...(probability === undefined ? {} : { probability }) };
    } catch {
      return { outcome };
    }
  }));
  return { question: group.question, rows: withProbabilities };
}

/**
 * 面板贡献。控制器在 prediction 标的时登记它，离开时撤销。
 */
export const predictionPanelContribution: ChartPanelContribution = {
  id: PREDICTION_PANEL_CONTRIBUTION_ID,
  title: 'Outcomes',
  icon: 'dsh-watchlist',
  order: 12,
  width: 300,
  minWidth: 240,
  maxWidth: 460,
  resizable: true,
  fill: true,
  mount(container, api) {
    const root = document.createElement('div');
    root.className = 'dsh-invest-prediction-root';
    root.dataset.testid = 'prediction-panel';
    root.style.height = '100%';
    root.style.overflow = 'auto';
    root.style.padding = '8px';
    const style = document.createElement('style');
    style.textContent = STYLE;
    root.append(style);
    const body = document.createElement('div');
    body.className = 'dsh-invest-prediction-body';
    body.style.display = 'flex';
    body.style.flexDirection = 'column';
    body.style.gap = '8px';
    root.append(body);
    container.append(root);

    let seq = 0;
    let offMarket: (() => void) | undefined;
    let last: { question: string; rows: readonly OutcomeProbability[] } | undefined;
    let retries = 0;

    const renderMessage = (message: string, retry = false): void => {
      body.replaceChildren();
      const line = document.createElement('div');
      line.className = 'dsh-invest-prediction-muted';
      line.textContent = message;
      body.append(line);
      if (retry) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'dsh-invest-prediction-retry';
        button.dataset.testid = 'prediction-retry';
        button.textContent = textOf(api.locale).retry;
        button.addEventListener('click', () => { void refresh(); });
        body.append(button);
      }
    };

    const render = (question: string, outcomes: readonly OutcomeProbability[]): void => {
      body.replaceChildren();
      const title = document.createElement('div');
      title.className = 'dsh-invest-prediction-question';
      title.dataset.testid = 'prediction-question';
      title.textContent = question;
      const toggle = document.createElement('label');
      toggle.className = 'dsh-invest-prediction-toggle';
      const toggleInput = document.createElement('input');
      toggleInput.type = 'checkbox';
      toggleInput.checked = isPredictionOverlayEnabled();
      toggleInput.dataset.testid = 'prediction-overlay-toggle';
      toggleInput.addEventListener('change', () => { setPredictionOverlayEnabled(toggleInput.checked); });
      const toggleText = document.createElement('span');
      toggleText.textContent = textOf(api.locale).overlay;
      toggle.append(toggleInput, toggleText);
      const list = document.createElement('div');
      list.className = 'dsh-invest-prediction-list';
      for (const item of outcomes) {
        const row = document.createElement('button');
        row.type = 'button';
        row.className = 'dsh-invest-prediction-row';
        row.dataset.testid = 'prediction-outcome';
        row.dataset.ticker = item.outcome.ticker;
        if (item.outcome.selected) row.setAttribute('aria-current', 'true');
        const name = document.createElement('span');
        name.className = 'dsh-invest-prediction-name';
        name.textContent = item.outcome.label;
        const probability = document.createElement('span');
        probability.className = 'dsh-invest-prediction-prob';
        probability.textContent = probabilityText(item.probability);
        row.append(name, probability);
        row.addEventListener('click', () => {
          if (item.outcome.selected) return;
          const colon = api.symbol.indexOf(':');
          const prefix = colon < 0 ? '' : api.symbol.slice(0, colon + 1);
          api.setSymbol(`${prefix}${item.outcome.ticker}`);
        });
        list.append(row);
      }
      body.append(title, toggle, list);
    };

    async function refresh(): Promise<void> {
      const current = ++seq;
      const ticker = tickerOfChartSymbol(api.symbol);
      if (last !== undefined && last.rows.some((item) => item.outcome.ticker === ticker)) {
        render(last.question, last.rows.map((item) => ({
          ...item,
          outcome: { ...item.outcome, selected: item.outcome.ticker === ticker },
        })));
      } else {
        renderMessage(textOf(api.locale).loading);
      }
      try {
        const loaded = await loadOutcomes(api);
        if (current !== seq) return;
        if (loaded === undefined && retries < 2) {
          retries += 1;
          setTimeout(() => { void refresh(); }, 1_000);
          return;
        }
        if (loaded === undefined || loaded.rows.length === 0) {
          renderMessage(textOf(api.locale).empty);
          return;
        }
        retries = 0;
        last = loaded;
        render(loaded.question, loaded.rows);
      } catch {
        if (current !== seq) return;
        renderMessage(textOf(api.locale).failed, true);
      }
    }

    offMarket = api.onMarketChange(() => { void refresh(); });
    void refresh();

    return () => {
      seq += 1;
      offMarket?.();
      offMarket = undefined;
      root.remove();
    };
  },
};
