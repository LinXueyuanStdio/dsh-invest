import { useState } from 'react';
import type { ResearchRow } from '../../shared/research-scenes.ts';
import type { Translate } from '../i18n.ts';
import { toneOf } from '../format.ts';

type Props = { rows: readonly ResearchRow[]; t: Translate };

function percentages(rows: readonly ResearchRow[]) {
  return rows.flatMap(({ name, date, facts }) => {
    const fact = facts?.find(f => f.format === 'percent');
    return typeof fact?.value === 'number' ? [{ name, date, value: fact.value }] : [];
  });
}

export function recovery(drawdown: number) {
  return drawdown >= 100 ? undefined : 100 * drawdown / (100 - drawdown);
}

/** 只有图中完整呈现的单指标行才省略下方明细。 */
export function onlyDrawdowns(rows: readonly ResearchRow[]) {
  return rows.length >= 2 && rows.every(r => Object.keys(r).every(k => k === 'name' || k === 'facts')
    && r.facts?.length === 1 && r.facts[0]?.format === 'percent' && typeof r.facts[0].value === 'number');
}

export function Drawdowns({ rows, t }: Props) {
  const [period, choose] = useState('1Y');
  const data = percentages(rows).map(row => ({ ...row, value: Math.abs(row.value) }));
  const current = data.find(row => row.name === period) ?? data[0];
  if (data.length < 2 || !current) return null;
  const bounce = recovery(current.value);
  const label = (name: string) => name === 'YTD' ? t('research.ytd') : name === 'ALL' ? t('research.sinceLaunch') : name;
  const peak = Math.max(1, ...data.map(r => r.value));
  return <div className="dsh-invest-market-depth">
    <div className="dsh-invest-market-depth-split">
      <div className="dsh-invest-market-drawdowns">
        {data.map(row => <button type="button" key={row.name} className="dsh-invest-market-depth-action"
          aria-pressed={current === row} onClick={() => choose(row.name)}>
          <span>{label(row.name)}</span>
          <svg width="100%" height="8" aria-hidden="true">
            <rect width="100%" height="8" rx="4" fill="var(--market-divider)" />
            <rect width={row.value * 100 / peak + '%'} height="8" rx="4" fill="var(--market-down)" />
          </svg>
          {row.value.toFixed(2)}%
        </button>)}
      </div>
      <div className="dsh-invest-market-depth-readings" aria-live="polite">
        <div>{label(current.name)} · {t('research.drawdowns')}<strong>{current.value.toFixed(2)}%</strong></div>
        <div>{t('depth.recovery')}<strong>{bounce == null ? '—' : bounce.toFixed(2) + '%'}</strong></div>
        <span>{t('depth.recoveryHint')}</span>
      </div>
    </div>
  </div>;
}

export function IndustryWeights({ rows, t }: Props) {
  const [industry, choose] = useState('');
  const data = percentages(rows).filter(r => r.date);
  const dates = [...new Set(data.map(r => r.date!))].sort();
  const names = [...new Set(data.map(r => r.name))];
  const active = names.includes(industry) ? industry : names[0];
  if (dates.length < 2 || !active) return null;
  const values = dates.map(date => data.find(r => r.name === active && r.date === date)?.value);
  const peak = Math.max(1, ...data.map(r => r.value));
  const last = values[values.length - 1];
  const prior = values[values.length - 2];
  const delta = last == null || prior == null ? undefined : last - prior;
  return <div className="dsh-invest-market-depth">
    <div className="dsh-invest-market-depth-title">
      <b>{t('depth.industryTrend')}</b>
      <div className="dsh-invest-market-depth-tools">
        {names.map(name => <button type="button" key={name} className="dsh-invest-market-depth-action"
          aria-pressed={active === name} onClick={() => choose(name)}>{name}</button>)}
      </div>
    </div>
    <div className="dsh-invest-market-depth-split">
      <div className="dsh-invest-market-depth-scroll">
        <div className="dsh-invest-market-quarters">
          {dates.map((date, i) => {
            const v = values[i];
            const h = v == null ? 0 : v * 60 / peak;
            return <div key={date}>
              {v == null ? '—' : v.toFixed(2) + '%'}
              <svg width="100%" height="63" aria-hidden="true">
                <rect x="20%" width="60%" y={62 - h} height={h} rx="3" fill="var(--market-accent)" opacity={i === dates.length - 1 ? 1 : .48} />
                <line y1="62" y2="62" x2="100%" stroke="var(--market-divider)" />
              </svg>
              {date}
            </div>;
          })}
        </div>
      </div>
      <div className="dsh-invest-market-depth-readings" aria-live="polite">
        <div>{active} · {dates[dates.length - 1]}<strong>{last == null ? '—' : last.toFixed(2) + '%'}</strong></div>
        <div>{t('depth.prior')} · {dates[dates.length - 2]}
          <b data-tone={toneOf(delta)}>{delta == null ? '—' : t('depth.pp', { n: (delta > 0 ? '+' : '') + delta.toFixed(2) })}</b>
        </div>
      </div>
    </div>
  </div>;
}
