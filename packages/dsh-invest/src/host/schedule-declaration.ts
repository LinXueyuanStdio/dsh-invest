/**
 * 内置周期任务声明的**结构形状**。
 *
 * 真源在 `dsh-invest-schedule` 的 `ScheduleDeclaration`。core 不依赖那个包（它是可选的），
 * 所以在这里重述一次，装配处按可选服务注入；字段与那个包逐项对应。
 *
 * @module dsh-invest/host/schedule-declaration
 */

/** 一段双语文本。 */
export interface ScheduleDeclarationText {
  readonly zh: string;
  readonly en: string;
}

/** 声明的状态。`error` 表示 owner 侧有失败，但任务仍在调度。 */
export type ScheduleDeclarationStatus = 'active' | 'paused' | 'ended' | 'disabled' | 'error';

/** 一次执行的摘要。 */
export interface ScheduleDeclarationRun {
  readonly at: string;
  readonly ok: boolean;
  readonly durationMs?: number;
  readonly error?: string;
}

/** 聚合声明的子项。 */
export interface ScheduleDeclarationChild {
  readonly id: string;
  readonly title: ScheduleDeclarationText;
  readonly cadence?: ScheduleDeclarationText;
  readonly status: ScheduleDeclarationStatus;
  readonly nextAt?: string;
  readonly lastRun?: ScheduleDeclarationRun;
  readonly detail?: ScheduleDeclarationText;
}

/** 一条声明；方法在读取时求值。 */
export interface ScheduleDeclarationLike {
  readonly id: string;
  readonly owner: string;
  readonly title: ScheduleDeclarationText;
  readonly cadence: ScheduleDeclarationText;
  status(): ScheduleDeclarationStatus;
  nextAt(): string | undefined;
  lastRun?(): ScheduleDeclarationRun | undefined;
  children?(): readonly ScheduleDeclarationChild[];
}

/** 毫秒时间戳 → 规范 ISO；0/非有限值视为没有。 */
export function instantOf(at: number | undefined): string | undefined {
  if (at === undefined || !Number.isFinite(at) || at <= 0) return undefined;
  return new Date(at).toISOString();
}
