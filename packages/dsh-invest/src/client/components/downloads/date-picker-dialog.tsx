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

import { useState, type ReactElement } from 'react';
import { DayPicker } from 'react-day-picker';
import { Button, Modal } from '@deepseek-ai/dsh-client-ui-primitives';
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
  const today = startOfDay(now());
  const [month, setMonth] = useState(() => (value === undefined ? new Date(today) : new Date(startOfDay(value))));
  return (
    <Modal
      open
      headless
      title={t('downloads.date.title')}
      onClose={onCancel}
      className="dsh-invest-downloads-date-dialog"
    >
      <DayPicker
        mode="single"
        month={month}
        onMonthChange={setMonth}
        selected={value === undefined ? undefined : new Date(startOfDay(value))}
        // 未来日期不可点；host 对 from/to > now 回 400，让用户先点再报错是错的。
        disabled={{ after: new Date(today) }}
        showOutsideDays
        data-testid="downloads-date-dialog"
        onSelect={(date) => {
          if (date === undefined) return;
          onPick(startOfDay(date.getTime()));
        }}
      />
      <div className="dsh-invest-downloads-dialog-foot">
        <Button size="sm" variant="outline" data-action="date-today" onClick={() => { onPick(today); }}>
          {t('downloads.date.today')}
        </Button>
        <Button size="sm" variant="outline" data-action="date-cancel" onClick={onCancel}>
          {t('downloads.date.cancel')}
        </Button>
      </div>
    </Modal>
  );
}
