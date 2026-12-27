/** Pine 回测比较。在同一批 K 线上跑当前参数、候选组合与其他标签，选中后只回填草稿。 */
import { MAX_COMPARISON_ROWS, type BacktestMetrics, type ComparisonResult } from '../../../shared/backtest/comparison.ts';
import { dateTime } from './analytics.ts';
import type { PineInputField, PinePanelHost, PineTab } from './types.ts';

type Copy = (zh: string, en: string) => string;
type Order = 'totalReturnPct' | 'sharpe' | 'maxDrawdownPct';
type Inputs = Readonly<Record<string, unknown>>;

interface Spec {
  tab: PineTab;
  peers: PineTab[];
  fields: readonly PineInputField[];
  range: { valid: boolean; from?: number; to?: number };
  rangeEditor: HTMLElement;
  copy: Copy;
  host: PinePanelHost;
  back(inputs?: Inputs): void;
  redraw(): void;
  valid(): boolean;
}

/** 在展开下一维前限量。基准参数始终占第一个位置，用户再次列出它时只保留一份。 */
export function gridOf(fields: readonly PineInputField[], raw: ReadonlyMap<string, string>,
  base: Inputs, copy: Copy): Inputs[] {
  let grid: Inputs[] = [base];
  for (const field of fields) {
    const text = raw.get(field.key)?.trim();
    if (!text) continue;
    const tokens = text.split(/[,，]/).map((v) => v.trim());
    const values = [...new Set(tokens.map(Number))];
    if (tokens.includes('') || values.some((value) => !Number.isFinite(value)
      || (field.type === 'int' && !Number.isSafeInteger(value))
      || (field.min !== undefined && value < field.min) || (field.max !== undefined && value > field.max))) {
      throw new Error(copy(`${field.title} 的数值或范围无效`, `Invalid values or bounds for ${field.title}`));
    }
    if (grid.length * values.length > MAX_COMPARISON_ROWS) {
      throw new Error(copy('组合过多，请缩小参数范围', 'Reduce the number of parameter combinations'));
    }
    grid = grid.flatMap((inputs) => values.map((value) => ({ ...inputs, [field.key]: value })));
  }
  return grid.filter((inputs) => fields.some(({ key, defval }) => (inputs[key] ?? defval) !== (base[key] ?? defval)));
}

function node<K extends keyof HTMLElementTagNameMap>(tag: K, text?: string): HTMLElementTagNameMap[K] {
  const item = document.createElement(tag);
  if (text !== undefined) item.textContent = text;
  return item;
}

function button(label: string, click: () => void, selected?: boolean): HTMLButtonElement {
  const item = node('button', label);
  item.type = 'button';
  item.addEventListener('click', click);
  if (selected !== undefined) item.setAttribute('aria-pressed', String(selected));
  return item;
}

function pct(value: number): string {
  return `${Number(value.toFixed(4))}%`;
}

interface Batch {
  result: ComparisonResult;
  labels: string[];
  inputs: Inputs[];
  sources: string[];
  activeCount: number;
}

function exportBatch(batch: Batch): void {
  const url = URL.createObjectURL(new Blob([JSON.stringify(batch, null, 2)], { type: 'application/json' }));
  const anchor = node('a');
  anchor.href = url;
  anchor.download = 'pine-comparison.json';
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** 仅在当前面板内保留，不向图文档追加未确认的报告。 */
export class StrategyComparison {
  readonly values = new Map<string, string>();
  readonly selected = new Set<string>();
  holdout = true;
  busy = false;
  order: Order = 'totalReturnPct';
  error = '';
  batch?: Batch;

  render(spec: Spec): HTMLElement {
    const { tab, fields, peers, copy, range, redraw } = spec;
    const root = node('section');
    root.className = 'dsh-invest-pine-compare dsh-invest-pine-scroll';
    root.dataset.testid = 'pine-comparison';
    const bar = node('div');
    bar.append(button(copy('← 返回', '← Back'), () => spec.back()), node('strong', copy('参数优化与策略比较', 'Optimize & compare')));
    root.append(bar);
    if (this.batch) {
      this.results(root, spec, this.batch);
      return root;
    }
    const form = node('fieldset');
    form.disabled = this.busy;
    form.append(spec.rangeEditor);
    const explanation = copy('数字用逗号分隔，多项自动组合。留空沿用当前值。', 'Separate values with commas. Blank fields keep their current values.');
    if (fields.length > 0) form.append(node('p', explanation));
    else form.append(node('p', copy('当前脚本没有数值输入。可在新标签打开另一份策略进行比较。',
      'No numeric inputs. Open a strategy in a new tab to compare.')));
    const hint = node('p');
    const submit = button('', () => { void run(); });
    submit.dataset.testid = 'pine-compare-run';
    submit.className = 'dsh-invest-pine-compare-run';
    let variants: Inputs[] = [];
    const others = peers.filter((peer) => this.selected.has(peer.id));
    const preview = () => {
      try {
        variants = gridOf(fields, this.values, tab.inputs, copy);
        const count = 1 + variants.length + others.length;
        submit.textContent = this.busy ? copy('正在比较…', 'Comparing…') : copy(`比较 ${count} 组`, `Compare ${count}`);
        submit.disabled = !range.valid || count < 2 || count > MAX_COMPARISON_ROWS || this.busy;
        hint.textContent = count < 2
          ? copy('请填写其他参数值或选择另一个策略标签。', 'Add values or select another strategy tab.')
          : copy(`含当前参数，最多 ${MAX_COMPARISON_ROWS} 组。费用和资金按各策略声明。确定后才回填参数。`,
            `Includes current inputs, max ${MAX_COMPARISON_ROWS}. Each script sets its own costs and capital. Applying is manual.`);
      } catch (error) {
        submit.disabled = true;
        submit.textContent = copy('比较', 'Compare');
        hint.textContent = (error as Error).message;
      }
    };
    for (const field of fields) {
      const label = node('label');
      const control = node('input');
      control.className = 'dsh-invest-pine-input';
      control.dataset.gridKey = field.key;
      control.placeholder = copy('如 5, 10, 20', 'e.g. 5, 10, 20');
      control.value = this.values.get(field.key) ?? '';
      control.addEventListener('input', () => {
        this.values.set(field.key, control.value);
        preview();
      });
      label.append(node('span', `${field.title} · ${String(tab.inputs[field.key] ?? field.defval)}`), control);
      form.append(label);
    }
    if (peers.length) {
      form.append(node('strong', copy('其他策略 · 使用各自当前参数', 'Other strategies · current inputs')));
      for (const peer of peers) {
        form.append(button(peer.title || peer.id, () => {
          if (this.selected.has(peer.id)) this.selected.delete(peer.id);
          else this.selected.add(peer.id);
          redraw();
        }, this.selected.has(peer.id)));
      }
    }
    form.append(button(copy('后 30% 独立验证', 'Hold out last 30%'), () => {
      this.holdout = !this.holdout;
      redraw();
    }, this.holdout));
    if (fields.length || peers.length) form.append(hint, submit);
    if (this.error) {
      const error = node('p', this.error);
      error.setAttribute('role', 'alert');
      form.append(error);
    }
    root.append(form);
    preview();

    const run = async () => {
      if (submit.disabled || this.busy || !spec.valid()) return;
      const source = tab.source;
      const inputs = [tab.inputs, ...variants, ...others.map((peer) => peer.inputs)].map((v) => ({ ...v }));
      const names = [tab.title || tab.id, ...variants.map(() => tab.title || tab.id), ...others.map((peer) => peer.title || peer.id)];
      const sources = [source, ...others.map((peer) => peer.source)];
      const labels = inputs.map((values, i) => {
        const keys = Object.keys(values).filter((key) => i === 0 || i > variants.length || values[key] !== inputs[0]![key]);
        return [i === 0 ? copy('基准', 'Baseline') : '', names[i], ...keys.map((key) => `${key}=${String(values[key])}`)]
          .filter(Boolean).join(' · ');
      });
      this.busy = true;
      this.error = '';
      redraw();
      try {
        const result = await spec.host.compare({
          study: tab.studyId ?? tab.id, source, inputs: inputs[0]!,
          ...(range.from === undefined ? {} : { from: range.from }),
          ...(range.to === undefined ? {} : { to: range.to }),
        }, {
          variants, holdout: this.holdout,
          peers: others.map((peer) => ({ source: peer.source, inputs: { ...peer.inputs } })),
        });
        if (spec.valid()) this.batch = { result, labels, inputs, sources, activeCount: 1 + variants.length };
      } catch (error) {
        this.error = error instanceof Error ? error.message : String(error);
      } finally {
        this.busy = false;
        if (spec.valid()) redraw();
      }
    };
    return root;
  }

  private results(root: HTMLElement, { copy, redraw, back, valid }: Spec, batch: Batch): void {
    const { result, labels } = batch;
    const controls = node('div');
    controls.append(button(copy('改参数', 'Edit grid'), () => { this.batch = undefined; redraw(); }),
      button(copy('导出 JSON', 'Export JSON'), () => exportBatch(batch)));
    root.append(controls, node('strong', `${result.instrument} · ${result.timeframe} · ${result.count} ${copy('根', 'bars')}`),
      node('p', `${dateTime(result.from)} – ${dateTime(result.to)}`));
    if (result.validationFrom !== undefined) {
      root.append(node('p', copy(`按前 70% 排名。自 ${dateTime(result.validationFrom)} 起重置资金和持仓，独立验证。`,
        `Ranked on first 70%. Capital and positions reset for validation at ${dateTime(result.validationFrom)}.`)));
    }
    const names: Record<Order, string> = { totalReturnPct: copy('收益率', 'Return'), sharpe: copy('夏普', 'Sharpe'), maxDrawdownPct: copy('回撤', 'Drawdown') };
    const orders = node('div');
    for (const field of Object.keys(names) as Order[]) {
      orders.append(button(names[field] + (field === 'maxDrawdownPct' ? ' ↑' : ' ↓'), () => {
        this.order = field; redraw();
      }, this.order === field));
    }
    root.append(orders);
    const rows = result.rows.map((row, i) => ({ row, i })).sort(({ row: a }, { row: b }) => {
      if ('error' in a || 'error' in b) return Number('error' in a) - Number('error' in b);
      return (a.metrics[this.order] - b.metrics[this.order]) * (this.order === 'maxDrawdownPct' ? 1 : -1);
    });
    const table = node('table');
    const head = table.createTHead().insertRow();
    for (const label of [copy('区间', 'Sample'), names.totalReturnPct, names.sharpe, names.maxDrawdownPct, copy('成交', 'Trades')]) {
      head.append(node('th', label));
    }
    for (const { row, i } of rows) {
      const body = table.createTBody();
      const title = body.insertRow().insertCell();
      title.colSpan = 5;
      title.append(node('strong', labels[i]));
      if ('error' in row) {
        title.append(node('p', row.error));
        continue;
      }
      if (i > 0 && i < batch.activeCount) {
        title.append(button(copy('回填参数', 'Use inputs'), () => { if (valid()) back(batch.inputs[i]); }));
      }
      for (const warning of row.warnings) title.append(node('p', warning));
      const line = (name: string, metrics: BacktestMetrics) => {
        const tr = body.insertRow();
        const cells = [name, pct(metrics.totalReturnPct), metrics.sharpe.toFixed(2), pct(metrics.maxDrawdownPct), String(metrics.trades)];
        for (const cell of cells) tr.insertCell().textContent = cell;
      };
      line(row.validation ? copy('样本内', 'Train') : copy('全部', 'All'), row.metrics);
      if (row.validation) line(copy('验证', 'Test'), row.validation);
    }
    root.append(table);
  }
}
