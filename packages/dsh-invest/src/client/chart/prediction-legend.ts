/**
 * 图内 outcome legend。Vela 原生 legend 只有「标题 + 单值」，表达不了
 * 每个 outcome 各自的概率；这里按原型在 chart cell 左上角画一组 chip。
 */

export const PREDICTION_LEGEND_TESTID = 'prediction-legend';

export interface PredictionLegendOutcome {
  readonly ticker: string;
  readonly label: string;
  readonly probability?: number;
  readonly selected: boolean;
  readonly color: string;
}

export interface PredictionLegendModel {
  readonly venue: string;
  readonly ticker: string;
  readonly question: string;
  readonly outcomes: readonly PredictionLegendOutcome[];
}

function percentOf(value: number | undefined): string {
  return value === undefined || !Number.isFinite(value)
    ? '—'
    : `${(value * 100).toFixed(value > 0 && value < 0.01 ? 1 : 0)}%`;
}

export function mountPredictionLegend(cell: HTMLElement): HTMLElement {
  const existing = cell.querySelector<HTMLElement>(`[data-testid="${PREDICTION_LEGEND_TESTID}"]`);
  if (existing !== null) return existing;
  if (getComputedStyle(cell).position === 'static') cell.style.position = 'relative';
  const root = document.createElement('div');
  root.dataset.testid = PREDICTION_LEGEND_TESTID;
  Object.assign(root.style, {
    position: 'absolute',
    top: '50px',
    left: '8px',
    zIndex: '4',
    pointerEvents: 'none',
    display: 'flex',
    flexDirection: 'column',
    gap: '4px',
    maxWidth: 'calc(100% - 80px)',
    padding: '6px 8px',
    borderRadius: '6px',
    background: 'color-mix(in srgb, #111 72%, transparent)',
    color: '#f5f5f5',
    font: '11px/1.35 ui-sans-serif, system-ui, sans-serif',
    boxShadow: '0 1px 4px rgba(0,0,0,.24)',
  } satisfies Partial<CSSStyleDeclaration>);
  cell.append(root);
  return root;
}

export function renderPredictionLegend(root: HTMLElement, model: PredictionLegendModel | undefined): void {
  if (model === undefined) {
    root.replaceChildren();
    root.style.display = 'none';
    return;
  }
  root.style.display = 'flex';
  root.replaceChildren();
  const head = document.createElement('div');
  head.textContent = `${model.venue.toUpperCase()} · ${model.ticker}`;
  head.style.opacity = '0.72';
  head.style.fontSize = '10px';
  const question = document.createElement('div');
  question.textContent = model.question;
  question.style.fontWeight = '600';
  question.style.maxWidth = '100%';
  question.style.overflow = 'hidden';
  question.style.textOverflow = 'ellipsis';
  question.style.whiteSpace = 'nowrap';
  const items = document.createElement('div');
  items.style.display = 'flex';
  items.style.flexWrap = 'wrap';
  items.style.gap = '3px 8px';
  for (const outcome of model.outcomes) {
    const item = document.createElement('span');
    item.dataset.ticker = outcome.ticker;
    item.setAttribute('role', 'listitem');
    if (outcome.selected) item.setAttribute('aria-current', 'true');
    item.style.display = 'inline-flex';
    item.style.alignItems = 'center';
    item.style.gap = '4px';
    item.style.padding = '1px 4px';
    item.style.borderRadius = '4px';
    if (outcome.selected) {
      item.style.background = 'color-mix(in srgb, currentColor 13%, transparent)';
      item.style.fontWeight = '600';
    }
    const dot = document.createElement('span');
    Object.assign(dot.style, {
      width: '6px',
      height: '6px',
      borderRadius: '50%',
      background: outcome.color,
      flex: '0 0 auto',
    } satisfies Partial<CSSStyleDeclaration>);
    const label = document.createElement('span');
    label.textContent = outcome.label;
    label.style.overflow = 'hidden';
    label.style.textOverflow = 'ellipsis';
    label.style.whiteSpace = 'nowrap';
    label.style.maxWidth = '150px';
    const value = document.createElement('b');
    value.textContent = percentOf(outcome.probability);
    value.style.fontVariantNumeric = 'tabular-nums';
    item.append(dot, label, value);
    items.append(item);
  }
  root.append(head, question, items);
  root.title = model.question;
  root.setAttribute('role', 'list');
}
