/** 一批回测共用一份经过裁剪的行情。第 0 行是用户当前的参数。 */
export const MAX_COMPARISON_ROWS = 24;

export type BacktestMetrics = {
  readonly finalEquity: number;
  readonly totalReturnPct: number;
  readonly maxDrawdownPct: number;
  readonly sharpe: number;
  readonly sortino: number;
  readonly trades: number;
};

export interface StrategyCandidate {
  readonly source: string;
  readonly inputs: Readonly<Record<string, unknown>>;
}

export interface ComparisonRequest {
  /** 当前标签的其他输入组合，基准组由普通回测请求的 inputs 提供。 */
  readonly variants: readonly Readonly<Record<string, unknown>>[];
  /** 其余标签按各自当前参数运行。 */
  readonly peers: readonly StrategyCandidate[];
  readonly holdout: boolean;
}

export type ComparisonRow = {
  readonly metrics: BacktestMetrics;
  readonly validation?: BacktestMetrics;
  readonly warnings: readonly string[];
} | { readonly error: string };

export interface ComparisonResult {
  readonly instrument: string;
  readonly timeframe: string;
  readonly from: number;
  readonly to: number;
  readonly count: number;
  readonly validationFrom?: number;
  readonly rows: readonly ComparisonRow[];
}

export function isComparisonRequest(value: unknown): value is ComparisonRequest {
  if (typeof value !== 'object' || value === null) return false;
  const { variants, peers, holdout } = value as Partial<ComparisonRequest>;
  if (!Array.isArray(variants) || !Array.isArray(peers) || typeof holdout !== 'boolean') return false;
  const total = variants.length + peers.length + 1;
  if (total < 2 || total > MAX_COMPARISON_ROWS) return false;
  const inputsOk = (inputs: unknown): boolean => typeof inputs === 'object' && inputs !== null && !Array.isArray(inputs)
    && Object.values(inputs).every((v) => typeof v === 'string' || typeof v === 'boolean' || Number.isFinite(v));
  return variants.every(inputsOk) && peers.every((entry: Partial<StrategyCandidate>) =>
    typeof entry?.source === 'string' && /(^|\n)[ \t]*strategy\s*\(/.test(entry.source) && inputsOk(entry.inputs));
}
