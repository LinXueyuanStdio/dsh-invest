/**
 * 限售解禁日历：按解禁日分组的未来窗口解禁批次。
 *
 * 数值缺格画 `—`，不补 0 —— 解禁 0 股与上游没给这一格是两回事。
 *
 * @module dsh-invest-market/client/components/modules/lockup
 */

import { useMemo, type ReactNode } from 'react';
import { formatAmount, formatCount } from '../../format.ts';
import type { Translate } from '../../i18n.ts';
import type { LockupPayload, LockupRow } from '../../../shared/lockup-scene.ts';
import { LOCKUP_RANGES, type LockupRange } from '../../dataset-params.ts';
import type { OpenInstrumentTarget } from '../../types.ts';
import { aShareStockTargetOf } from '../../instrument-target.ts';
import { clickableRowProps, EmptyState, listOf } from './shared.tsx';

const DASH = '—';

/** 一个解禁日的一组批次。 */
interface LockupDay {
  readonly date: string;
  readonly rows: readonly LockupRow[];
  readonly marketCap: number;
  readonly hasMarketCap: boolean;
}

/** 按日期分组（上游已按解禁日升序，同一天内保持原序）。 */
function byDate(rows: readonly LockupRow[]): readonly LockupDay[] {
  const days: LockupDay[] = [];
  for (const row of rows) {
    const last = days[days.length - 1];
    if (last !== undefined && last.date === row.date) {
      const marketCap = last.marketCap + (row.marketCap ?? 0);
      days[days.length - 1] = {
        date: last.date,
        rows: [...last.rows, row],
        marketCap,
        hasMarketCap: last.hasMarketCap || row.marketCap !== undefined,
      };
    } else {
      days.push({
        date: row.date,
        rows: [row],
        marketCap: row.marketCap ?? 0,
        hasMarketCap: row.marketCap !== undefined,
      });
    }
  }
  return days;
}

/** 一行解禁批次。 */
function LockupItem(props: {
  readonly row: LockupRow;
  readonly locale: string;
  readonly t: Translate;
  readonly onOpen?: () => void;
  readonly openLabel?: string;
}): ReactNode {
  const { row, locale, t, onOpen } = props;
  const ratio = row.ratioPct === undefined ? DASH : `${row.ratioPct.toFixed(2)}%`;
  const cap = row.marketCap === undefined ? DASH : formatAmount(row.marketCap, locale);
  const shares = row.shares === undefined ? undefined : t('lockup.sharesValue', { amount: formatAmount(row.shares, locale) });
  const meta = [
    row.ticker,
    row.type,
    shares,
  ].filter((one): one is string => one !== undefined).join(' · ');
  return (
    <li
      className={`dsh-invest-market-lockup-row${onOpen === undefined ? '' : ' is-clickable'}`}
      {...clickableRowProps(onOpen, props.openLabel)}
    >
      <span className="dsh-invest-market-lockup-identity">
        <span className="dsh-invest-market-limit-up-head">
          <span className="dsh-invest-market-name">{row.name}</span>
          {row.confirmed === undefined ? null : (
            <span
              className={`dsh-invest-market-lockup-stamp${row.confirmed ? ' is-confirmed' : ' is-estimated'}`}
            >
              {t(row.confirmed ? 'lockup.confirmed' : 'lockup.estimated')}
            </span>
          )}
        </span>
        <span className="dsh-invest-market-code" title={meta}>{meta}</span>
      </span>
      <span className="dsh-invest-market-lockup-metric">
        <span className="dsh-invest-market-primary">{ratio}</span>
        <span className="dsh-invest-market-lockup-cap">{cap}</span>
      </span>
    </li>
  );
}

/** 限售解禁日历卡。 */
export function LockupBoard(props: {
  readonly value: LockupPayload;
  readonly t: Translate;
  readonly locale: string;
  readonly closed: boolean;
  readonly days: LockupRange;
  readonly onDaysChange: (days: LockupRange) => void;
  readonly onOpenInstrument?: (target: OpenInstrumentTarget) => void;
}): ReactNode {
  const { value, t, locale, closed, days } = props;
  const rows = useMemo(() => listOf(value.rows), [value.rows]);
  const daysList = useMemo(() => byDate(rows), [rows]);
  const total = typeof value.count === 'number' && Number.isFinite(value.count) ? value.count : rows.length;

  return (
    <div className="dsh-invest-market-lockup">
      <div className="dsh-invest-market-lockup-toolbar">
        <p className="dsh-invest-market-lockup-count">
          {t('lockup.count', { count: formatCount(total, locale), days })}
          {` · ${value.from.slice(5)} → ${value.to.slice(5)}`}
        </p>
        <div className="dsh-invest-market-lockup-ranges" role="group" aria-label={t('lockup.ranges')}>
          {LOCKUP_RANGES.map((option) => (
            <button
              key={option}
              type="button"
              className="dsh-invest-market-lockup-range"
              aria-pressed={option === days}
              data-days={option}
              onClick={() => { props.onDaysChange(option); }}
            >
              {t('lockup.range', { days: option })}
            </button>
          ))}
        </div>
      </div>
      {rows.length === 0
        ? <EmptyState t={t} closed={closed} />
        : (
          <>
            {total > rows.length
              ? (
                <p className="dsh-invest-market-lockup-truncated">
                  {t('lockup.truncated', { shown: formatCount(rows.length, locale), count: formatCount(total, locale) })}
                </p>
              )
              : null}
            <div className="dsh-invest-market-lockup-days">
              {daysList.map((day) => (
                <div key={day.date} className="dsh-invest-market-lockup-day">
                  <div className="dsh-invest-market-lockup-day-head">
                    <span className="dsh-invest-market-lockup-date">{day.date.slice(5)}</span>
                    <span className="dsh-invest-market-lockup-day-meta">
                      {t('lockup.dayTotal', {
                        count: day.rows.length,
                        amount: day.hasMarketCap ? formatAmount(day.marketCap, locale) : DASH,
                      })}
                    </span>
                  </div>
                  <ul className="dsh-invest-market-lockup-rows">
                    {day.rows.map((row, index) => {
                      const target = aShareStockTargetOf(row);
                      const key = `${row.ticker}:${row.date}:${row.type ?? ''}:${String(index)}`;
                      return (
                        <LockupItem
                          key={key}
                          row={row}
                          locale={locale}
                          t={t}
                          {...(props.onOpenInstrument === undefined || target === undefined
                            ? {}
                            : {
                              openLabel: t('instrument.open', { name: row.name }),
                              onOpen: () => { props.onOpenInstrument?.(target); },
                            })}
                        />
                      );
                    })}
                  </ul>
                </div>
              ))}
            </div>
          </>
        )}
    </div>
  );
}
