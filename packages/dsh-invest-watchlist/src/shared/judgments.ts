/** 自选 AI 列方向留样。仅解释独立方向词，不从自由文本、数值评分推断。 */
export type Direction = 'up' | 'down' | 'wait';
export const WINDOWS = [1, 5, 20] as const;
export type EvaluationWindow = typeof WINDOWS[number];
export const SAMPLE_LIMIT = 120;

export interface Judgment {
  at: number;
  venue: string;
  market?: string;
  ticker: string;
  name?: string;
  column: string;
  provider: string;
  model: string;
  instruction: string;
  version: string;
  direction: Direction;
  inputPrice?: number;
  inputTime?: number;
}

export interface Outcome {
  start: number;
  end: number;
  open: number;
  close: number;
  changePct: number;
  hit: boolean;
}

export interface CheckedJudgment extends Judgment {
  id: number;
  outcome?: Outcome;
  status: 'pending' | 'unavailable' | 'wait' | 'checked';
}

export function directionOf(text?: string): Direction | undefined {
  switch (text?.trim().toUpperCase()) {
    case '看涨': case '上涨': case 'UP': case 'BULLISH': return 'up';
    case '看跌': case '下跌': case 'DOWN': case 'BEARISH': return 'down';
    case '观望': case '中性': case 'WAIT': case 'NEUTRAL': return 'wait';
    default: return undefined;
  }
}

export function judgmentStats(rows: readonly CheckedJudgment[]) {
  const checked = rows.flatMap((row) => row.outcome ? [row.outcome] : []);
  const hits = checked.filter((row) => row.hit).length;
  return {
    n: checked.length, hits,
    rate: checked.length ? 100 * hits / checked.length : undefined,
    pending: rows.filter((row) => row.status === 'pending').length,
    unavailable: rows.filter((row) => row.status === 'unavailable').length,
    wait: rows.filter((row) => row.status === 'wait').length,
  };
}
