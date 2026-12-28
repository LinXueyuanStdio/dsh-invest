import type { Context } from 'pinets';
import type {
  ScriptBar, ScriptPlot, ScriptSelection, ScriptSnapshot, ScriptStrategyResult, ScriptStrategyTrade,
} from 'dsh-invest';

interface PinePlotEntry {
  title?: string;
  options?: Record<string, unknown>;
  data?: { time?: number; value?: unknown; options?: Record<string, unknown> }[];
}

const EQUITY_PLOT_TITLE = '__dsh_strategy_equity__';

export function equityTitle(script: string): string {
  let title = EQUITY_PLOT_TITLE;
  while (script.includes(title)) title += '_';
  return title;
}

/** PineTS 仅公开标量净值，追加一条隐藏输出以保留逐根净值和原始行号。 */
export function withEquityPlot(script: string): string {
  return `${script}\nplot(strategy.equity, "${equityTitle(script)}")\n`;
}

/** 读一个必须是有限数的字段;缺失或类型不对就是引擎契约违约。 */
function finiteField(value: unknown, field: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error(`策略状态里的 ${field} 不是有限数(收到 ${JSON.stringify(value)})`);
  }
  return value;
}

/**
 * 从注入的净值线取逐 K 线净值。
 *
 * 用「末点等于引擎自己的 `strategy.equity`」来认领这条线:脚本自己也可能有一个
 * 同名前缀的 plot,靠数值对账比靠标题唯一更可靠。
 * @param plots - `context.plots`(未经验证)。
 * @param bars - 本次运行的 K 线。
 * @param finalEquity - 引擎报的期末净值。
 * @returns 与 bars 等长、按下标对齐的净值点。
 */
function equityOf(
  plots: unknown,
  bars: readonly ScriptBar[],
  finalEquity: number,
  equityKey: string,
): { time: number; value: number }[] {
  if (typeof plots === 'object' && plots !== null) {
    for (const [key, entry] of Object.entries(plots as Record<string, unknown>)) {
      if (key !== equityKey) continue;
      const data = (entry as PinePlotEntry | null)?.data;
      if (!Array.isArray(data)) continue;
      // updateTail 会重新执行上一根。相同时间只认最后一次计算的净值。
      const byTime = new Map(data.map(point => [point.time, point.value]));
      const values: number[] = [];
      for (const bar of bars) {
        const value = byTime.get(bar.time);
        if (typeof value !== 'number' || !Number.isFinite(value)) break;
        values.push(value);
      }
      if (values.length !== bars.length) continue;
      const last = values[values.length - 1] as number;
      if (Math.abs(last - finalEquity) > Math.max(1, Math.abs(finalEquity)) * 1e-9) continue;
      return values.map((value, index) => ({ time: (bars[index] as ScriptBar).time, value }));
    }
  }
  throw new Error(
    '策略脚本没有产出可用的逐 K 线净值(pinets 版本过旧或 plots 形状变了)',
  );
}

/** 把 pinets 的 `closedtrades` 投影成契约成交。 */
function tradesOf(raw: unknown): ScriptStrategyTrade[] {
  if (!Array.isArray(raw)) {
    throw new Error('策略状态里的 closedtrades 不是数组');
  }
  return raw.map((entry, index) => {
    if (typeof entry !== 'object' || entry === null) {
      throw new Error(`策略状态里的 closedtrades[${index}] 不是对象`);
    }
    const trade = entry as Record<string, unknown>;
    const field = (name: string): number => finiteField(trade[name], `closedtrades[${index}].${name}`);
    return {
      entryTime: field('entry_time'),
      entryPrice: field('entry_price'),
      exitTime: field('exit_time'),
      exitPrice: field('exit_price'),
      size: field('size'),
      profit: field('profit'),
    };
  });
}

/**
 * 把策略状态投影成契约结果。
 * @param context - runner 的返回值(`plots` 与 `strategy` 都未经验证)。
 * @param bars - 本次运行的 K 线。
 * @returns 成交与逐 K 线净值。
 */
function projectStrategy(
  context: { plots?: unknown; strategy?: unknown },
  bars: readonly ScriptBar[],
  equityKey: string,
): ScriptStrategyResult {
  if (typeof context.strategy !== 'object' || context.strategy === null) {
    throw new Error('脚本声明了 strategy(),但引擎没有返回策略状态(pinets 版本过旧?)');
  }
  const state = context.strategy as Record<string, unknown>;
  const maxDrawdownPct = state['max_drawdown_percent_value'];
  return {
    initialCapital: finiteField(state['initial_capital'], 'initial_capital'),
    trades: tradesOf(state['closedtrades']),
    equity: equityOf(context.plots, bars, finiteField(state['equity'], 'equity'), equityKey),
    ...(typeof maxDrawdownPct === 'number' && Number.isFinite(maxDrawdownPct) && maxDrawdownPct >= 0
      ? { maxDrawdownPct }
      : {}),
  };
}


const containers = new Set(['__labels__', '__lines__', '__boxes__', '__linefills__', '__polylines__', '__tables__']);

function scalar(value: unknown) {
  if (typeof value === 'string' || typeof value === 'boolean') return value;
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function variables(ctx: Context) {
  const out: Record<string, unknown> = Object.create(null);
  for (const scope of [ctx.const, ctx.let, ctx.var]) {
    for (const [key, series] of Object.entries(scope as Record<string, { data?: unknown[] }>)) {
      const match = /^glb\d+_(.+)$/.exec(key);
      if (match && Array.isArray(series?.data)) out[match[1]!] = scalar(series.data.at(-1));
    }
  }
  return out;
}

export function snapshot(ctx: Context, bars: readonly ScriptBar[], equityKey: string | undefined, select: ScriptSelection = {}): ScriptSnapshot {
  const wants = (field: keyof ScriptSnapshot) => !select.fields || select.fields.includes(field);
  const out: ScriptSnapshot = { plots: [] };
  const start = select.last === undefined ? 0 : Math.max(0, bars.length - Math.max(1, Math.floor(select.last)));
  const since = bars[start]?.time ?? 0;
  if (wants('drawings')) out.drawings = Object.create(null);
  for (const [key, entry] of Object.entries(ctx.plots as Record<string, PinePlotEntry>)) {
    if (key === equityKey) continue;
    const data = entry.data ?? [];
    if (containers.has(key)) {
      if (out.drawings) out.drawings[key] = structuredClone(data.at(-1)?.value ?? []);
      continue;
    }
    const title = entry.title ?? key;
    if (!wants('plots') || (select.names && !select.names.includes(key) && !select.names.includes(title))) continue;
    const plot: ScriptPlot = { title, key, values: Array(bars.length - start).fill(null) };
    if (entry.options) plot.options = structuredClone(entry.options);
    if (typeof entry.options?.style === 'string') plot.style = entry.options.style;
    const color = entry.options?.color ?? data[0]?.options?.color;
    if (typeof color === 'string') plot.color = color;
    let i = bars.length - 1;
    for (let j = data.length - 1; j >= 0 && i >= start; j--) {
      const point = data[j]!;
      if (point.time !== undefined) {
        if (point.time < since) break;
        while (i >= start && bars[i]!.time > point.time) i--;
        if (i < start || bars[i]!.time !== point.time) continue;
      }
      plot.values[i - start] = scalar(point.value);
      if (point.options && select.last === undefined) (plot.pointOptions ??= [])[i - start] = structuredClone(point.options);
      i--;
    }
    out.plots.push(plot);
  }
  if (wants('warnings')) out.warnings = structuredClone(ctx.warnings);
  if (wants('variables')) out.variables = variables(ctx);
  if (wants('alerts')) {
    out.alerts = [];
    for (let i = ctx.alerts.length - 1; i >= 0; i--) {
      const { bar_index, ...alert } = ctx.alerts[i]!;
      if (alert.time < since) break;
      out.alerts.push({ ...alert, barIndex: bar_index });
    }
    out.alerts.reverse();
  }
  if (equityKey && wants('strategy')) out.strategy = projectStrategy(ctx, bars, equityKey);
  if (equityKey && wants('broker') && ctx.strategy) {
    const { position_size, position_avg_price, opentrades, closedtrades, pending_orders, equity } = ctx.strategy;
    out.broker = structuredClone({ position_size, position_avg_price, equity, opentrades, pending_orders,
      closedtrades: select.last ? closedtrades.slice(-select.last) : closedtrades });
  }
  return out;
}
