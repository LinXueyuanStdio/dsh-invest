/** 脚本插件边界。浏览器直接实现 Vela 端口，宿主按需读取执行会话。 */
import type { ScriptingEngine, PreparedScript } from '@luxalgo/vela';
import type { ContractReport, ContractReplay } from './contract.ts';
import type { ActionSide } from '../actions.ts';
import type { StreamTrade } from '../invest/stream.ts';

export interface ScriptEngineInfo {
  readonly language: string;
  readonly side: ActionSide;
  readonly incremental?: boolean;
}

export type ScriptKind = 'indicator' | 'strategy';

export type ScriptTrade = StreamTrade;
export type SubscribeTrades = (symbol: string, push: (trade: ScriptTrade) => void) => () => void;

export interface ChartScriptEngine extends ScriptingEngine {
  readonly side: 'client';
  prepare(source: string, instanceId: string, options?: { validate: boolean }): Promise<PreparedScript & { kind: ScriptKind }>;
  connectTrades?(subscribe: SubscribeTrades): void;
  dispose?(): void;
}

/** 一根 K 线(指标引擎的输入单位)。 */
export interface ScriptBar {
  /** epoch 毫秒。 */
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
  closeTime?: number;
}

/** 一条指标线。`values` 与输入 bars 等长,缺失点是 `null` 而不是 `NaN`。 */
export interface ScriptPlot {
  title: string;
  color?: string;
  key?: string;
  style?: string;
  options?: Record<string, unknown>;
  pointOptions?: unknown[];
  values: (number | boolean | string | null)[];
}

/** 一条告警。`line` 是脚本里的行号(拿得到就给)。 */
export interface ScriptWarning {
  bar?: number;
  method?: string;
  line?: number;
  message: string;
}

/** 策略脚本的一笔已平仓交易。`size` 带符号:正数做多,负数做空。 */
export interface ScriptStrategyTrade {
  entryTime: number;
  entryPrice: number;
  exitTime: number;
  exitPrice: number;
  size: number;
  /** 已扣佣金的已实现盈亏。 */
  profit: number;
}

/**
 * 策略脚本的券商结算结果。
 *
 * 只有带 `strategy()` 声明的脚本才产出它。`equity` 与输入 bars 等长、按下标对齐,
 * 是逐 K 线的盯市净值;成交与它同属一个账本,不要拿两边的数字互相推算。
 */
export interface ScriptStrategyResult {
  contract?: ContractReport;
  initialCapital: number;
  trades: ScriptStrategyTrade[];
  equity: { time: number; value: number }[];
  /**
   * 引擎自己的盘中路径最大回撤(正整数百分比)。缺省时宿主按收盘权益算,
   * 那是下界:同一根 K 线内先跌后收的路径只看收盘会漏掉。
   */
  maxDrawdownPct?: number;
}

export interface ScriptAlert {
  id: string;
  title?: string;
  message: string;
  time: number;
  barIndex: number;
}

export interface ScriptSnapshot {
  plots: ScriptPlot[];
  warnings?: ScriptWarning[];
  alerts?: ScriptAlert[];
  alertConditions?: string[];
  drawings?: Record<string, unknown>;
  variables?: Record<string, unknown>;
  strategy?: ScriptStrategyResult;
  broker?: Record<string, unknown>;
}

export interface ScriptMarket {
  contract?: ContractReplay;
  symbol: string;
  timeframe: string;
  symbolInfo?: Record<string, unknown>;
  session?: 'regular' | 'extended';
  chartStyle?: string;
  trades?(symbol: string, range: { from: number; to: number }): Promise<readonly ScriptTrade[] | AsyncIterable<readonly ScriptTrade[]>>;
  symbolInfoOf?(symbol: string): Promise<Record<string, unknown>>;
  fetchSeries?(symbol: string, timeframe: string, range: {
    from?: number; to?: number; limit?: number;
  }): Promise<readonly ScriptBar[]>;
}

export interface ScriptParameters {
  inputs?: Record<string, unknown>;
  props?: Record<string, unknown>;
}

export interface PreparedProgram {
  kind: ScriptKind;
  inputs: readonly { name: string; type: string; defval: unknown }[];
  props: readonly { name: string; type: string; defval: unknown }[];
  reactsToViewport: boolean;
  readonly token: unknown;
}

export interface ScriptRequest {
  prepared: PreparedProgram;
  market: ScriptMarket;
  bars: readonly ScriptBar[];
  mode: 'static' | 'live' | 'replay';
  visibleRange?: { left: number; right: number };
  signal?: AbortSignal;
}

export interface ScriptSelection {
  fields?: readonly (keyof ScriptSnapshot)[];
  last?: number;
  names?: readonly string[];
}

/** notifyBars 只接尾部变化，历史修正由调用方重建会话。 */
export interface ScriptSession {
  snapshot(select?: ScriptSelection): ScriptSnapshot;
  notifyBars(bars: readonly ScriptBar[], signal?: AbortSignal): Promise<void>;
  update(parameters: ScriptParameters): Promise<void>;
  setVisibleRange(range: { left: number; right: number }): Promise<void>;
  stop(): void;
}

export interface ScriptEngine {
  readonly language: string;
  readonly side: 'host';
  readonly capabilities: { streaming: boolean; visibleRange: boolean; inputs: boolean; props: boolean };
  prepare(source: string, parameters?: ScriptParameters): Promise<PreparedProgram>;
  execute(request: ScriptRequest): Promise<ScriptSession>;
}

/** 一次性消费者也走同一份 prepare/execute，保证释放。 */
export async function evaluateScript(
  engine: ScriptEngine, source: string, request: Omit<ScriptRequest, 'prepared'>,
  parameters?: ScriptParameters, select?: ScriptSelection,
): Promise<ScriptSnapshot> {
  const prepared = await engine.prepare(source, parameters);
  const session = await engine.execute({ ...request, prepared });
  try {
    return session.snapshot(select);
  } finally {
    session.stop();
  }
}
