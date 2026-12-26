import type { ResearchRow } from '../../shared/research-scenes.ts';
import { formatAmount, toneOf } from '../format.ts';
import type { Translate } from '../i18n.ts';

export function Figures({ row, locale, t, profile }: { row: ResearchRow; locale: string; t: Translate; profile?: boolean }) {
  if (!row.facts?.length) return null;
  const limit = profile ? 2 : 4;
  const cells = row.facts.map(({ zh, en, value, format, metric }, i) => <div key={i}>
    <dt>{metric === 'rank' ? t('insight.peerRank') : locale.startsWith('zh') ? zh : en}</dt>
    <dd data-direction={metric === 'return' && typeof value === 'number' ? toneOf(value) : undefined}>{typeof value !== 'number' ? value ?? '—' : format === 'amount' ? formatAmount(value, locale)
      : format === 'percent' ? value.toFixed(2) + '%' : value}</dd>
  </div>);
  return <>
    <dl className="dsh-invest-market-reading">{cells.slice(0, limit)}</dl>
    {cells.length > limit && <details className="dsh-invest-market-extra">
      <summary>{t(profile ? 'research.fees' : 'research.details')} · {cells.length - limit}</summary>
      <dl className="dsh-invest-market-reading">{cells.slice(limit)}</dl>
    </details>}
  </>;
}
