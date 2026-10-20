/**
 * Run 聚合指标：把列表/详情页要的三处读取（`result.json`、`transactions`、Run 时间）
 * 压成一次。
 *
 * 数字只来自已落盘的记录：`result.json` 有 metrics 就用它，没有就是 0，不做任何推算
 * （PnL 不能从 paper 余额反推 —— 那会把未记账的成交当成收益）。缺整个 Run 的 key 由
 * 调用方负责，界面据此显示 `—`；这里只保证“有这一行时，每个数字都有来源”。
 *
 * 单格 Run 的落盘文件损坏/不可读只丢这一格（与未知 id 同语义）；`summarizeRun` 和
 * 分类逻辑本身的程序错误必须照抛，否则聚合会把 bug 伪装成“这个 Run 没数据”。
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

/** 读一格 Run 的 IO 端口；runtime 注入 journal，测试可以直接给函数。 */
export interface RunSummarySource {
  readonly run: TradingRun;
  readonly now: number;
  readResult(): Promise<unknown>;
  readTransactions(): Promise<readonly Record<string, unknown>[]>;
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

/** 取 Node 错误码；只有 IO 层会带 code。 */
function codeOf(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null) return undefined;
  const code = (error as { code?: unknown }).code;
  return typeof code === 'string' ? code : undefined;
}

/**
 * 单个 Run 的读取失败是否可以只丢这一格。
 *
 * 只认三种证据：`result.json` 的 `JSON.parse`（SyntaxError）、journal 自己判定的中间
 * 坏行、以及带 `code` 的文件系统错误。其余（TypeError 之类）是程序错误，必须抛。
 * @param error - 捕获到的错误。
 * @returns 是单格数据问题返回 true。
 */
export function isPerRunReadFailure(error: unknown): boolean {
  if (error instanceof SyntaxError) return true;
  if (error instanceof Error && error.message.startsWith('journal corrupt')) return true;
  return codeOf(error) !== undefined;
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
   * duration 是“运行时长”，不是“存在多久”：没 startedAt 就是 0，Task 4/5 才能把它
   * 当 runtime 展示。已停止的 Run 冻结在 stoppedAt；运行中的用 now。时间倒挂（时钟
   * 回拨/手改文件）钳到 0，不给出负数。
   */
  const startedAt = numberOf(input.run.startedAt);
  const stoppedAt = numberOf(input.run.stoppedAt) ?? input.now;
  return {
    runId: input.run.id,
    pnl: numberOf(metrics?.['pnl']) ?? 0,
    pnlPct: numberOf(metrics?.['returnPct']) ?? 0,
    orders,
    trades,
    fees: numberOf(metrics?.['fees']) ?? 0,
    durationMs: startedAt === undefined ? 0 : Math.max(0, stoppedAt - startedAt),
  };
}

/**
 * 读一格 Run 的指标；单格损坏/IO 失败返回 undefined，程序错误照抛。
 * @param source - Run、时间与两处读取。
 * @returns 指标；该格读不到时 undefined。
 */
export async function readRunSummary(source: RunSummarySource): Promise<RunSummary | undefined> {
  try {
    const [result, transactions] = await Promise.all([source.readResult(), source.readTransactions()]);
    return summarizeRun({ run: source.run, result, transactions, now: source.now });
  } catch (error) {
    if (!isPerRunReadFailure(error)) throw error;
    return undefined;
  }
}
