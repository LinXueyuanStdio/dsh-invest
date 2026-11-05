/**
 * 日期弹窗:月历,精确到日。
 *
 * ### 为什么是「日」而不是「时刻」
 *
 * 下载窗口的语义是「某一个交易日到某一个交易日」,用户能表达的最小单位就是天。
 * 所以这里只回传**本地零点**;「这一天的结尾」由调用方在提交时自己算(并且要按
 * 现在截断 —— host 拒绝 `to > now`,而今天的结尾还在未来)。
 *
 * ### 未来禁用
 *
 * 未来日期不可点,连「下一月」在整月都在未来时也禁用。理由不是界面整洁:host 对
 * `from > now` 与 `static` 的 `to > now` 都回 400,让用户先点再看到一句报错等于把
 * 校验放在错误的位置。
 *
 * 弹窗 portal 到 `document.body`:交易页根带 `container-type`,尺寸 containment 会
 * 把 `position: fixed` 的包含块换成那个容器(AGENTS「样式」一节)。
 *
 * @module dsh-invest/client/components/downloads/date-picker-dialog
 */

import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useRef, useState, type ReactElement } from 'react';
import { createPortal } from 'react-dom';
import { useModalLayer } from '@deepseek-ai/dsh-client-ui-primitives';
import type { Translate } from '../../i18n.ts';

/**
 * 某一天在**本地**时区的零点。
 * @param ts - 任意时刻。
 * @returns 同一本地日的零点。
 */
export function startOfDay(ts: number): number {
  const date = new Date(ts);
  date.setHours(0, 0, 0, 0);
  return date.getTime();
}

/**
 * 某一天按**日历日**平移。
 *
 * ⚠️ 不用 `ts ± n × 86_400_000`:夏令时的那两天一天不是 24 小时,加减固定毫秒会把
 * 结果落到前/后一天的 23:00 或 01:00,于是「近 30 天」的起点不再是一个日界。
 * @param day - 任一天(取它的本地日)。
 * @param delta - 平移天数,负数往前。
 * @returns 平移后的本地零点。
 */
export function addDays(day: number, delta: number): number {
  const date = new Date(day);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + delta).getTime();
}

/**
 * 某一天的最后时刻(本地 23:59:59.999)。
 *
 * 用「下一天的零点 − 1ms」而不是 `+86_400_000 − 1`:前者在夏令时切换日仍然正确。
 * @param day - 本地零点。
 * @returns 那天最后一毫秒。
 */
export function endOfDay(day: number): number {
  // 用「下一天 00:00」作为开区间上界：上一根 bar 的收盘正好落在这里，
  // 减 1ms 会让 1h/5m 的最后一根被误判成未收线（E2E 里表现为永远 99%）。
  return addDays(day, 1);
}

/**
 * 本地日的 `YYYY-MM-DD`。
 * @param ts - 任意时刻。
 * @returns 日期文本。
 */
export function formatDay(ts: number): string {
  const date = new Date(ts);
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

/** 某天所在月份的 1 号零点。 */
function startOfMonth(ts: number): number {
  const date = new Date(ts);
  return new Date(date.getFullYear(), date.getMonth(), 1).getTime();
}

/** 月份平移;`delta` 为负是往前。 */
function shiftMonth(monthStart: number, delta: number): number {
  const date = new Date(monthStart);
  return new Date(date.getFullYear(), date.getMonth() + delta, 1).getTime();
}

/** 日期弹窗入参。 */
export interface DatePickerDialogProps {
  readonly t: Translate;
  /** 当前值(任意时刻,取它的本地日);缺省表示还没选。 */
  readonly value?: number;
  readonly onCancel: () => void;
  /** 选中某一天;回传的是那天的本地零点。 */
  readonly onPick: (ts: number) => void;
  /**
   * 取「现在」。
   *
   * 做成入参只为让「未来日期禁用」可被确定地断言;生产路径一律 `Date.now`。
   */
  readonly now?: () => number;
}

/**
 * 日期弹窗。
 * @param props - 见 {@link DatePickerDialogProps}。
 * @returns 弹窗。
 */
export function DatePickerDialog({
  t, value, onCancel, onPick, now = Date.now,
}: DatePickerDialogProps): ReactElement {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  useModalLayer(dialogRef, true, onCancel);

  const today = startOfDay(now());
  const [month, setMonth] = useState(() => startOfMonth(value ?? today));
  const first = new Date(month);
  const year = first.getFullYear();
  const monthIndex = first.getMonth();
  // 周日在前,和 `Date#getDay()` 的 0 对齐;translate 那份也按同一顺序写。
  const lead = new Date(year, monthIndex, 1).getDay();
  const total = new Date(year, monthIndex + 1, 0).getDate();
  const nextMonth = shiftMonth(month, 1);
  const selected = value === undefined ? undefined : startOfDay(value);
  const weekdays = t('downloads.date.weekdays').split(',');

  const cells: readonly (number | undefined)[] = [
    ...Array.from({ length: lead }, () => undefined),
    ...Array.from({ length: total }, (_, index) => new Date(year, monthIndex, index + 1).getTime()),
  ];

  return createPortal(
    (
      <div className="dsh-invest-downloads-modal-backdrop is-nested">
        <div
          ref={dialogRef}
          className="dsh-invest-downloads-dialog is-date"
          role="dialog"
          aria-modal="true"
          aria-label={t('downloads.date.title')}
          data-testid="downloads-date-dialog"
        >
          <div className="dsh-invest-downloads-calendar-head">
            <button
              type="button"
              className="dsh-invest-downloads-icon-button"
              data-action="date-prev"
              aria-label={t('downloads.date.prev')}
              onClick={() => { setMonth((current) => shiftMonth(current, -1)); }}
            >
              <ChevronLeft size={12} aria-hidden="true" />
            </button>
            <span className="dsh-invest-downloads-month" data-testid="downloads-date-month">
              {t('downloads.date.month', { year, month: monthIndex + 1 })}
            </span>
            <button
              type="button"
              className="dsh-invest-downloads-icon-button"
              data-action="date-next"
              aria-label={t('downloads.date.next')}
              disabled={nextMonth > today}
              onClick={() => { setMonth((current) => shiftMonth(current, 1)); }}
            >
              <ChevronRight size={12} aria-hidden="true" />
            </button>
          </div>
          <div className="dsh-invest-downloads-weekdays" data-testid="downloads-date-weekdays" aria-hidden="true">
            {weekdays.map((label, index) => (
              <span key={`${label}-${index}`} className="dsh-invest-downloads-weekday">{label}</span>
            ))}
          </div>
          <div className="dsh-invest-downloads-days">
            {cells.map((cell, index) => (cell === undefined
              ? <span key={`blank-${index}`} className="dsh-invest-downloads-day is-blank" aria-hidden="true" />
              : (
                <button
                  key={cell}
                  type="button"
                  className="dsh-invest-downloads-day"
                  data-action="date-day"
                  data-day={cell}
                  data-selected={selected === cell ? 'true' : undefined}
                  aria-pressed={selected === cell}
                  disabled={cell > today}
                  onClick={() => { onPick(cell); }}
                >
                  {new Date(cell).getDate()}
                </button>
              )))}
          </div>
          <div className="dsh-invest-downloads-dialog-foot">
            <button
              type="button"
              className="dsh-invest-downloads-action"
              data-action="date-today"
              onClick={() => { onPick(today); }}
            >
              {t('downloads.date.today')}
            </button>
            <button
              type="button"
              className="dsh-invest-downloads-action"
              data-action="date-cancel"
              onClick={onCancel}
            >
              {t('downloads.date.cancel')}
            </button>
          </div>
        </div>
      </div>
    ),
    document.body,
  );
}
