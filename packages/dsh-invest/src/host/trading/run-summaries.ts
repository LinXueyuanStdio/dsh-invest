/**
 * Run 聚合指标：把列表/详情页要的三处读取（`result.json`、`transactions`、Run 时间）
 * 压成一次。
 *
 * 数字只来自已落盘的记录：`result.json` 有 metrics 就用它，没有就是 0，不做任何推算
 * （PnL 不能从 paper 余额反推 —— 那会把未记账的成交当成收益）。缺整个 Run 的 key 由
 * 调用方负责，界面据此显示 `—`；这里只保证“有这一行时，每个数字都有来源”。
 *
 * @module dsh-invest/host/trading/run-summaries
 */

import type { RunSummary, TradingRun } from '../../shared/trading/index.ts';

/** 聚合一格 Run 所需的原始输入。 */
export interface RunSummaryInput {
  readonly run: TradingRun;
  /** `result.json` 原文；文件不存在时 undefined。 */
  readonly result: unknown;
  /** `transactions.jsonl` 的记录（按 seq 顺序）。 */
  readonly transactions: readonly Record<string, unknown>[];
  readonly now: number;
}

/** 只接受有限数字；字符串、NaN、Infinity 都当缺失。 */
function numberOf(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

/** 从 `result.json` 里取 metrics 对象；形状不对当没有。 */
function metricsOf(result: unknown): Record<string, unknown> | undefined {
  if (typeof result !== 'object' || result === null || Array.isArray(result)) return undefined;
  const metrics = (result as Record<string, unknown>)['metrics'];
  return typeof metrics === 'object' && metrics !== null && !Array.isArray(metrics)
    ? metrics as Record<string, unknown>
    : undefined;
}

/**
 * 聚合一格 Run 的指标。
 * @param input - Run、result.json、transactions 与当前时间。
 * @returns 指标。
 */
export function summarizeRun(input: RunSummaryInput): RunSummary {
  const metrics = metricsOf(input.result);
  let orders = 0;
  let trades = 0;
  for (const record of input.transactions) {
    if (record['type'] === 'intent') orders += 1;
    else if (record['type'] === 'fill') trades += 1;
  }
  /*
   * 未启动的 Run 用 createdAt 兜底：列表要能回答“它存在多久了”。已停止的 Run 冻结在
   * stoppedAt；运行中的用 now，duration 才会随刷新增长。时间倒挂（时钟回拨/手改文件）
   * 钳到 0，不给出负数。
   */
  const startedAt = numberOf(input.run.startedAt) ?? numberOf(input.run.createdAt) ?? input.now;
  const stoppedAt = numberOf(input.run.stoppedAt) ?? input.now;
  return {
    runId: input.run.id,
    pnl: numberOf(metrics?.['pnl']) ?? 0,
    pnlPct: numberOf(metrics?.['returnPct']) ?? 0,
    orders,
    trades,
    fees: numberOf(metrics?.['fees']) ?? 0,
    durationMs: Math.max(0, stoppedAt - startedAt),
  };
}
