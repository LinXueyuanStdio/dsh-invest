/**
 * 涨停池：今日涨停的股票、连板数与封板时间。
 *
 * 一条涨停的信息比「涨幅榜」多三样：连板梯队（`streak`）、首次封板时间、
 * 以及东财给的原因/行业。所以它不需要名次榜的「名次 + 涨跌幅」两列，而是
 * 「名字 + 连板徽标」一行、「代码 · 时间 · 原因」一行、右侧一个涨停幅。
 *
 * @module dsh-invest-market/client/components/modules/limit-up
 */

import type { KeyboardEvent, ReactNode } from 'react';
import { formatCount, formatPct, formatMarketTime } from '../../format.ts';
import type { Translate } from '../../i18n.ts';
import type { LimitUpPayload, LimitUpRow } from '../../market-data.ts';
import type { OpenInstrumentTarget } from '../../types.ts';
import { EmptyState, listOf } from './shared.tsx';

/** 一行涨停。 */
function LimitUpItem(props: {
  row: LimitUpRow;
  rank: number;
  t: Translate;
  onOpen?: () => void;
  openLabel?: string;
}): ReactNode {
  const { row, rank, t, onOpen } = props;
  const meta = [
    row.time === undefined ? undefined : formatMarketTime(row.time),
    row.reason ?? row.industry,
  ].filter((one): one is string => one !== undefined && one !== '');
  return (
    <li
      className={`dsh-invest-market-limit-up-row${onOpen === undefined ? '' : ' is-clickable'}`}
      {...(onOpen === undefined
        ? {}
        : {
          role: 'button',
          tabIndex: 0,
          'aria-label': props.openLabel,
          onClick: onOpen,
          onKeyDown: (event: KeyboardEvent<HTMLLIElement>) => {
            if (event.key !== 'Enter' && event.key !== ' ') return;
            event.preventDefault();
            onOpen();
          },
        })}
    >
      <span className="dsh-invest-market-rank">{rank}</span>
      <span className="dsh-invest-market-identity">
        <span className="dsh-invest-market-limit-up-head">
          <span className="dsh-invest-market-name">{row.name}</span>
          {row.streak === undefined || row.streak < 2 ? null : (
            <span className="dsh-invest-market-limit-up-streak">
              {t('limitUp.streak', { count: row.streak })}
            </span>
          )}
        </span>
        <span className="dsh-invest-market-code">
          {[row.ticker, ...meta].join(' · ')}
        </span>
      </span>
      <span className="dsh-invest-market-primary is-up">{formatPct(row.changePct)}</span>
    </li>
  );
}

/** 涨停池。 */
export function LimitUpBoard(props: {
  readonly value: LimitUpPayload;
  readonly t: Translate;
  readonly locale: string;
  readonly closed: boolean;
  readonly onOpenInstrument?: (target: OpenInstrumentTarget) => void;
}): ReactNode {
  const { value, t, locale, closed } = props;
  const rows = listOf(value.rows);
  if (rows.length === 0) return <EmptyState t={t} closed={closed} />;
  const count = Number.isFinite(value.count) && value.count >= rows.length ? value.count : rows.length;
  return (
    <div className="dsh-invest-market-limit-up">
      <p className="dsh-invest-market-limit-up-count">
        {t('limitUp.count', { count: formatCount(count, locale) })}
      </p>
      <ul className="dsh-invest-market-rows is-limit-up">
        {rows.map((row, index) => (
          <LimitUpItem
            key={row.ticker}
            row={row}
            rank={index + 1}
            t={t}
            {...(props.onOpenInstrument === undefined || !/^\d{6}$/.test(row.ticker)
              ? {}
              : {
                openLabel: t('instrument.open', { name: row.name }),
                onOpen: () => {
                  props.onOpenInstrument?.({
                    instrumentId: `tencent:${row.ticker}`,
                    template: 'stock',
                    name: row.name,
                    price: row.price,
                    changePct: row.changePct,
                  });
                },
              })}
          />
        ))}
      </ul>
    </div>
  );
}
