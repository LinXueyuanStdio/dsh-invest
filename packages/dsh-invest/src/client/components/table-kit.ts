/**
 * 策略列表与策略详情共用的表格工具条原语。
 *
 * @module dsh-invest/client/components/table-kit
 */

import type { ExecutorSessionStatus } from '../../shared/trading/index.ts';

/** 状态筛选项。 */
export const STATUSES: readonly ExecutorSessionStatus[] = ['created', 'running', 'stopped', 'failed'];

/** 日期范围选项(天;0 = 不限)。 */
export const RANGES = [
  { id: 'all', days: 0 },
  { id: '7d', days: 7 },
  { id: '30d', days: 30 },
] as const;

/** 日期范围 id。 */
export type RangeId = typeof RANGES[number]['id'];

/** 起始时间戳;0 表示不限。 */
export function rangeSince(range: RangeId, now = Date.now()): number {
  const days = RANGES.find((item) => item.id === range)?.days ?? 0;
  return days === 0 ? 0 : now - days * 24 * 60 * 60 * 1000;
}

/** CSV 字段转义:逗号、引号、换行都要包起来。 */
export function csvField(value: string): string {
  return /[",\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;
}
