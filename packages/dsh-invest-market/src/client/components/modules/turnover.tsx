/** @module dsh-invest-market/client/components/modules/turnover */

import { useState, type PointerEvent, type ReactNode } from 'react';
import { TURNOVER_PARAMS } from '../../dataset-params.ts';
import { formatAmount, formatDay, formatPct, toneOf } from '../../format.ts';
import type { Translate } from '../../i18n.ts';
import type { TurnoverPayload } from '../../market-data.ts';
import { EmptyState, listOf, toneClass } from './shared.tsx';

const periods = [5, 20, TURNOVER_PARAMS.limit];

export function TurnoverBody(props: {
  value: TurnoverPayload;
  t: Translate;
  locale: string;
  closed: boolean;
}): ReactNode {
  const { value, t, locale, closed } = props;
  const [days, setDays] = useState<number>(TURNOVER_PARAMS.limit);
  // 按日期固定读数，避免新交易日到来时选中位置对应到另一天。
  const [pinned, setPinned] = useState<string>();
  const [hover, preview] = useState<string>();
  const points = listOf(value.points).filter(p => p && Number.isFinite(p.amount) && p.amount >= 0);
  const latest = points.at(-1);
  if (!latest) return <EmptyState t={t} closed={closed} />;

  const ranges = periods.filter((_, i) => (periods[i - 1] ?? 0) < points.length);
  const visible = points.slice(-days);
  const max = Math.max(...visible.map(p => p.amount));
  const selected = visible.find(p => p.date === pinned);
  const current = visible.find(p => p.date === hover) ?? selected ?? latest;
  const position = visible.indexOf(current);
  // 窗口最左边仍可用窗口外的历史作比较，均额不计所选日的盘中部分值。
  const index = points.length - visible.length + position;
  const previous = points[index - 1];
  const average = index >= 5 ? points.slice(index - 5, index).reduce((sum, p) => sum + p.amount, 0) / 5 : null;
  const delta = previous ? current.amount - previous.amount : null;
  const pct = previous && previous.amount > 0 && delta != null ? ' ' + formatPct(delta / previous.amount * 100) : '';
  const change = delta == null ? '' : (delta > 0 ? '+' : '') + formatAmount(delta, locale) + pct;
  const amount = formatAmount(current.amount, locale);
  const date = t(current === latest ? 'turnover.latestDay' : 'turnover.selectedDay', { date: current.date });
  const clamp = (i: number) => Math.max(0, Math.min(visible.length - 1, i));
  function inspect(event: PointerEvent<HTMLDivElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    if (!rect.width) return undefined;
    return visible[clamp(Math.floor((event.clientX - rect.left) * visible.length / rect.width))]?.date;
  }
  function commit(day?: string) {
    preview(undefined);
    setPinned(day === latest?.date ? undefined : day);
  }

  return (
    <div className="dsh-invest-market-turnover">
      <div className="dsh-invest-market-turnover-head">
        <span>{date}</span>
        {ranges.length > 1 && <div className="dsh-invest-market-signal-options">
          {ranges.map(n => <button type="button" key={n} aria-pressed={visible.length === Math.min(n, points.length)}
            onClick={() => { setDays(n); commit(); }}>{t('returns.days', { n: Math.min(n, points.length) })}</button>)}
        </div>}
      </div>
      <div className="dsh-invest-market-turnover-main">
        <span className="dsh-invest-market-turnover-amount">{amount}</span>
        {change && <span className={`dsh-invest-market-turnover-change ${toneClass(toneOf(delta))}`}
          title={t('turnover.change')}>{change}</span>}
        <button type="button" className="dsh-invest-market-text-button" disabled={!selected}
          // 快速横拖后浏览器可能吞掉紧接着的触屏 click。
          onPointerUp={e => {
            if (e.pointerType === 'touch' && e.currentTarget === document.elementFromPoint(e.clientX, e.clientY)) commit();
          }}
          onClick={() => commit()}>{t('activity.back')}</button>
      </div>
      <div className="dsh-invest-market-turnover-meta">
        <span>{t('turnover.previousDay')} <strong>{previous ? formatAmount(previous.amount, locale) : '—'}</strong></span>
        <span>{t('turnover.average')} <strong>{average == null ? '—' : formatAmount(average, locale)}</strong></span>
      </div>
      <div className="dsh-invest-market-turnover-series" role="slider" tabIndex={0}
        aria-label={t('turnover.label')} aria-valuemin={1} aria-valuemax={visible.length}
        aria-valuenow={position + 1} aria-valuetext={[date, amount, change && t('turnover.change'), change].join(' ').trim()}
        onPointerDown={event => {
          if (event.button !== 0 || !event.isPrimary) return;
          event.stopPropagation();
          event.currentTarget.setPointerCapture(event.pointerId);
          preview(inspect(event));
        }}
        onPointerMove={event => {
          if (event.currentTarget.hasPointerCapture(event.pointerId) || (event.pointerType === 'mouse' && !selected)) {
            preview(inspect(event));
          }
        }}
        onPointerUp={event => { if (event.currentTarget.hasPointerCapture(event.pointerId)) commit(inspect(event)); }}
        onPointerLeave={() => preview(undefined)} onPointerCancel={() => preview(undefined)}
        onKeyDown={event => {
          const next = { ArrowLeft: position - 1, ArrowDown: position - 1, ArrowRight: position + 1,
            ArrowUp: position + 1, Home: 0, End: visible.length - 1 }[event.key];
          if (next == null && event.key !== 'Escape') return;
          event.stopPropagation();
          event.preventDefault();
          commit(next == null ? undefined : visible[clamp(next)]?.date);
        }}>
        {visible.map(one => (
          <span key={one.date} className="dsh-invest-market-turnover-bar-wrap" data-active={one === current}>
            <span className={`dsh-invest-market-turnover-bar${one === latest ? ' is-latest' : ''}`}
              style={{ height: max ? `${one.amount / max * 100}%` : '0%' }} />
            {visible.length <= 5 && <span className="dsh-invest-market-turnover-bar-label">{formatDay(one.date)}</span>}
          </span>
        ))}
      </div>
      {visible.length > 5 && <div className="dsh-invest-market-turnover-meta" aria-hidden="true">
        {[0, Math.floor(visible.length / 2), visible.length - 1].map(i => <span key={i}>{formatDay(visible[i]!.date)}</span>)}
      </div>}
      <p className="dsh-invest-market-hint">{t('turnover.caveat')}</p>
    </div>
  );
}
