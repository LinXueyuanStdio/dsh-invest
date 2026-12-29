import type { ScriptSnapshot } from '../../shared/indicator/engine.ts';

export type SignalBinding =
  | { kind: 'plot'; name: string; interpretation: 'position' | 'boolean' | 'cross' }
  | { kind: 'shape'; name: string; event: 'buy' | 'sell' }
  | { kind: 'alert'; name?: string }
  | { kind: 'strategy'; event: 'entry' | 'exit' | 'position-change' };

export function bindingOf(raw: unknown): SignalBinding | undefined {
  if (!raw || typeof raw !== 'object') return;
  const { kind, name, interpretation, event } = raw as Record<string, unknown>;
  if (kind === 'strategy' && (event === 'entry' || event === 'exit' || event === 'position-change')) return { kind, event };
  if (kind === 'alert' && name === undefined) return { kind };
  if (typeof name !== 'string' || !name.trim() || name.length > 200) return;
  if (kind === 'alert') return { kind, name };
  if (kind === 'shape' && (event === 'buy' || event === 'sell')) return { kind, name, event };
  if (kind === 'plot' && (interpretation === 'position' || interpretation === 'boolean' || interpretation === 'cross')) {
    return { kind, name, interpretation };
  }
}

/**
 * 从 `market.pine` 触发器的 params 读绑定。
 *
 * 升级前的 trigger/defined 只存了 `plot`，语义是「正多负空零平，只在切换时触发」，
 * 正好对应 position。旧事件不补写 binding，但也不能被判成缺绑定而静默停用。
 */
export function pineBindingOf(params: Readonly<Record<string, unknown>>): SignalBinding | undefined {
  if (params['binding'] !== undefined) return bindingOf(params['binding']);
  const plot = params['plot'];
  return typeof plot === 'string' ? bindingOf({ kind: 'plot', name: plot, interpretation: 'position' }) : undefined;
}

export interface BindingState {
  previous?: number;
}

/** 每个触发器独立持有上次有效值。null 不重置持仓，shape/alert 是事件。 */
export function readBinding(binding: SignalBinding, output: ScriptSnapshot, at: number, state: BindingState) {
  if (binding.kind === 'alert') {
    if (binding.name && !output.alertConditions?.includes(binding.name)) {
      throw new Error('找不到 alertcondition ' + binding.name);
    }
    const alerts = output.alerts?.filter(a => a.time === at && (!binding.name || binding.name === a.title));
    return alerts?.length ? { event: 'alert', alerts } : undefined;
  }
  if (binding.kind === 'strategy') {
    const broker = output.broker;
    if (!broker || typeof broker.position_size !== 'number') throw new Error('需要 strategy() 账本');
    const previous = state.previous;
    const size = state.previous = broker.position_size;
    if (binding.event === 'position-change') return previous !== undefined && previous !== size
      ? { event: binding.event, value: size } : undefined;
    const trades = [...(broker.opentrades as Record<string, unknown>[]), ...(broker.closedtrades as Record<string, unknown>[])];
    return trades.some(t => t[binding.event + '_time'] === at) ? { event: binding.event, value: size } : undefined;
  }
  const matches = output.plots.filter(p => p.title === binding.name || p.key === binding.name);
  const plot = matches[0];
  if (!plot || matches.length !== 1) throw new Error('输出缺失或不唯一 ' + binding.name);
  const value = plot.values.at(-1);
  if (binding.kind === 'shape') {
    if (plot.style !== 'shape') throw new Error('需要 plotshape ' + binding.name);
    return value === true || (typeof value === 'number' && value !== 0)
      ? { event: binding.event, plot: binding.name, value } : undefined;
  }
  if (value == null) return;
  if (binding.interpretation === 'boolean') {
    if (typeof value !== 'boolean' && typeof value !== 'number') throw new Error('需要布尔或数值输出');
    return value ? { event: 'boolean', plot: binding.name, value } : undefined;
  }
  if (typeof value !== 'number') throw new Error('需要数值输出 ' + binding.name);
  const previous = state.previous;
  state.previous = value;
  if (binding.interpretation === 'cross') {
    if (previous === undefined) return;
    const event = value > 0 && previous <= 0 ? 'cross-up' : value < 0 && previous >= 0 ? 'cross-down' : undefined;
    return event ? { event, plot: binding.name, value } : undefined;
  }
  if (Math.sign(value) === Math.sign(previous ?? 0)) return;
  return { plot: binding.name, state: value > 0 ? 'long' : value < 0 ? 'short' : 'flat', value };
}
