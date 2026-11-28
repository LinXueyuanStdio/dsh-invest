/**
 * timing 的校验与发生时点计算。
 *
 * cron 与 rrule 都交给宿主的 `@deepseek-ai/dsh-util-time`:纯解析、有界枚举、
 * 显式决策时间。本模块只负责把“调度策略”翻译成那两件操作:
 *  · `nextAfter(timing, after)` —— 第一个严格未来时点;
 *  · `resolveOccurrence(timing, scheduledAt, now)` —— 最新到期时点 + 下一个未来时点,
 *    用于“重启只补最近一次”。
 *
 * @module dsh-invest-schedule/host/recurrence
 */

import { Cron, RRule } from '@deepseek-ai/dsh-util-time';
import type { RecurrenceOccurrence } from '@deepseek-ai/dsh-util-time';
import type { ScheduleTiming } from '../shared/schedule.ts';

/** 求值失败的类型;调用方把它折成 `invalid-input` 或 `no-future-occurrence`。 */
export class TimingError extends Error {
  override readonly name = 'TimingError';

  /**
   * @param code - `invalid` 表示规则本身不合法;`exhausted` 表示没有可表示的未来时点。
   * @param message - 诊断文本。
   */
  constructor(
    readonly code: 'invalid' | 'exhausted',
    message: string,
  ) {
    super(message);
  }
}

/** 解析后的规则。 */
type ParsedRule =
  | { readonly kind: 'cron'; readonly rule: Cron }
  | { readonly kind: 'rrule'; readonly rule: RRule };

/**
 * 校验并解析一条 timing。
 * @param timing - 待校验的时间规则。
 * @returns 宿主时间工具里的已解析规则。
 * @throws TimingError 当语法、时区或枚举成本不被接受。
 */
export function parseTiming(timing: ScheduleTiming): ParsedRule {
  if (timing.kind === 'cron') {
    const result = Cron.parse(timing.expression, timing.timeZone);
    if (result.kind === 'rejected') {
      throw new TimingError('invalid', `cron.${result.reason}: ${result.detail}`);
    }
    return { kind: 'cron', rule: result.rule };
  }
  const result = RRule.parse(timing.rrule, { rejectIneffectiveSetPositions: true });
  if (result.kind === 'rejected') {
    throw new TimingError('invalid', `rrule.${result.reason}: ${result.detail}`);
  }
  return { kind: 'rrule', rule: result.rule };
}

/**
 * 把规则规范化为宿主时间工具的权威文本;等价写法(前导零、空白)因此得到同一个键。
 * @param timing - 已校验的时间规则。
 * @returns 规范化后的规则;cron 保留传入的时区别名,rrule 使用解析器的两行文本。
 */
export function normalizeTiming(timing: ScheduleTiming): ScheduleTiming {
  const parsed = parseTiming(timing);
  return timing.kind === 'cron'
    ? { kind: 'cron', expression: parsed.rule.expression, timeZone: timing.timeZone }
    : { kind: 'rrule', rrule: parsed.rule.expression };
}

/**
 * 第一个严格晚于 `after` 的发生时点。
 * @param timing - 已校验的时间规则。
 * @param after - 下界(epoch 毫秒)。
 * @returns ISO 时刻;规则耗尽时 undefined。
 */
export function nextAfter(timing: ScheduleTiming, after: number): string | undefined {
  const parsed = parseTiming(timing);
  return parsed.rule.next(after);
}

/**
 * 最新到期发生时点与第一个未来时点。
 *
 * `scheduledAt` 是已提交的下界,不能因为当前时区数据或时钟回拨被重算;
 * `resolve` 保留它,只向后找。
 * @param timing - 已校验的时间规则。
 * @param scheduledAt - 已提交的发生时点(规范 UTC)。
 * @param now - 决策时刻(epoch 毫秒)。
 * @returns 最新到期时点与可选的下一未来时点。
 * @throws TimingError 当已提交时点与决策时刻不构成可计算的组合。
 */
export function resolveOccurrence(
  timing: ScheduleTiming,
  scheduledAt: string,
  now: number,
): RecurrenceOccurrence {
  const parsed = parseTiming(timing);
  try {
    return parsed.rule.resolve(scheduledAt, now);
  } catch (error) {
    throw new TimingError('invalid', error instanceof Error ? error.message : String(error));
  }
}

/**
 * 新建/恢复时取第一个严格未来的时点。
 * @param timing - 已校验的时间规则。
 * @param now - 当前时刻(epoch 毫秒)。
 * @returns ISO 时刻。
 * @throws TimingError 当规则没有未来时点。
 */
export function firstFutureOccurrence(timing: ScheduleTiming, now: number): string {
  const next = nextAfter(timing, now);
  if (next === undefined) {
    throw new TimingError('exhausted', 'timing has no representable future occurrence');
  }
  return next;
}
