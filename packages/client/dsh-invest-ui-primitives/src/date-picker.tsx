/**
 * 单日日期选择器（日期 + 日历弹层）。
 *
 * Ark UI 的 DatePicker 负责焦点、键盘、ARIA、月份切换与不可选日；这里只做三件
 * 事：把值收成单个 `DateValue`、把弹层 portal 到 body（避开容器的 fixed 包含块）、
 * 以及窄屏/触屏下的尺寸（弹层在 body 下，容器查询覆盖不到，所以触屏档走
 * `(pointer: coarse)`）。
 *
 * 时间部分不塞进这个组件：Ark 的 DatePicker 不保存 time；需要时刻时组合
 * `TimeField`，避免把「日期」和「时间」的契约搅成一个字符串。
 *
 * @module dsh-invest-ui-primitives/date-picker
 */

import { useId, type ReactElement } from 'react';
import { DatePicker as ArkDatePicker } from '@ark-ui/react/date-picker';
import { Portal } from '@ark-ui/react/portal';
import { CalendarDays, ChevronLeft, ChevronRight, X } from 'lucide-react';
import { clsx } from 'clsx';
import type { DateValue } from '@internationalized/date';
import { useUiPrimitivesStyles } from './use-styles.ts';

/** 日期选择器入参。 */
export interface DatePickerProps {
  readonly value?: DateValue | null;
  readonly onValueChange?: (value: DateValue | null) => void;
  /** 可见标签，同时作为输入与触发按钮的无障碍名字。 */
  readonly label: string;
  readonly locale?: string;
  readonly min?: DateValue;
  readonly max?: DateValue;
  readonly disabled?: boolean;
  readonly placeholder?: string;
  /** 提供时画一个清除按钮；不提供则没有清除入口。 */
  readonly clearLabel?: string;
  /** 上一月按钮的可读标签（必填，避免把英文写进双语界面）。 */
  readonly previousMonthLabel: string;
  /** 下一月按钮的可读标签（必填）。 */
  readonly nextMonthLabel: string;
  readonly className?: string;
}

/**
 * 单日日期选择器。
 * @param props - 见 {@link DatePickerProps}。
 * @returns 日期选择器。
 */
export function DatePicker({
  value,
  onValueChange,
  label,
  locale,
  min,
  max,
  disabled = false,
  placeholder = 'YYYY-MM-DD',
  clearLabel,
  previousMonthLabel,
  nextMonthLabel,
  className,
}: DatePickerProps): ReactElement {
  useUiPrimitivesStyles();
  const id = useId();
  return (
    <ArkDatePicker.Root
      id={id}
      className={clsx('dsh-invest-ui-date', className)}
      value={value === null || value === undefined ? [] : [value]}
      onValueChange={(details) => { onValueChange?.(details.value[0] ?? null); }}
      {...(locale === undefined ? {} : { locale })}
      {...(min === undefined ? {} : { min })}
      {...(max === undefined ? {} : { max })}
      disabled={disabled}
      closeOnSelect
    >
      <ArkDatePicker.Label className="dsh-invest-ui-date-label">{label}</ArkDatePicker.Label>
      <ArkDatePicker.Control className="dsh-invest-ui-date-control">
        <ArkDatePicker.Input className="dsh-invest-ui-date-input" placeholder={placeholder} aria-label={label} />
        <ArkDatePicker.Trigger className="dsh-invest-ui-date-trigger" aria-label={label} title={label}>
          <CalendarDays size={14} aria-hidden="true" />
        </ArkDatePicker.Trigger>
        {clearLabel === undefined || value === null || value === undefined ? null : (
          <ArkDatePicker.ClearTrigger className="dsh-invest-ui-date-trigger dsh-invest-ui-date-clear" aria-label={clearLabel} title={clearLabel}>
            <X size={13} aria-hidden="true" />
          </ArkDatePicker.ClearTrigger>
        )}
      </ArkDatePicker.Control>
      <Portal>
        <ArkDatePicker.Positioner className="dsh-invest-ui-date-positioner">
          <ArkDatePicker.Content className="dsh-invest-ui-date-content">
            <ArkDatePicker.View view="day" className="dsh-invest-ui-date-view">
              <ArkDatePicker.Context>
                {(datePicker) => (
                  <>
                    <div className="dsh-invest-ui-date-view-control">
                      <ArkDatePicker.PrevTrigger className="dsh-invest-ui-date-nav" aria-label={previousMonthLabel}>
                        <ChevronLeft size={14} aria-hidden="true" />
                      </ArkDatePicker.PrevTrigger>
                      <ArkDatePicker.RangeText className="dsh-invest-ui-date-range" />
                      <ArkDatePicker.NextTrigger className="dsh-invest-ui-date-nav" aria-label={nextMonthLabel}>
                        <ChevronRight size={14} aria-hidden="true" />
                      </ArkDatePicker.NextTrigger>
                    </div>
                    <table className="dsh-invest-ui-date-table">
                      <thead>
                        <tr>
                          {datePicker.weekDays.map((weekDay, at) => (
                            <th key={`${weekDay.long}-${at}`} scope="col" className="dsh-invest-ui-date-weekday">
                              {weekDay.short}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {datePicker.weeks.map((week, weekIndex) => (
                          <tr key={`week-${weekIndex}`}>
                            {week.map((day) => (
                              <ArkDatePicker.TableCell key={day.toString()} value={day} className="dsh-invest-ui-date-cell">
                                <ArkDatePicker.TableCellTrigger className="dsh-invest-ui-date-day">
                                  {day.day}
                                </ArkDatePicker.TableCellTrigger>
                              </ArkDatePicker.TableCell>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </>
                )}
              </ArkDatePicker.Context>
            </ArkDatePicker.View>
          </ArkDatePicker.Content>
        </ArkDatePicker.Positioner>
      </Portal>
    </ArkDatePicker.Root>
  );
}
