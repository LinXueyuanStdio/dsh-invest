import type { HomeCardProps } from '../../../shared/cards.ts';
import { CardErrorState, CardLoadingState } from '../card-state.tsx';
import { pctOf } from '../hot-rows.ts';
import { translator } from './translate.ts';

interface Brief {
  name: string;
  code?: string;
  note?: string;
  changePct?: number;
  rank?: number;
  listing?: string;
  url?: string;
  target?: { venue: string; ticker: string };
}

export function BriefCard(props: HomeCardProps) {
  const t = translator(props.locale);
  const { data, card } = props;
  if (data.status === 'loading') return <CardLoadingState locale={props.locale} />;
  if (data.status === 'error') {
    if (data.code === 'unconfigured' || data.code === 'not-covered') return <p>{t('card.brief.configure')}</p>;
    return <CardErrorState data={data} locale={props.locale} />;
  }
  const page = data.status === 'ready' ? data.value as { rows?: Brief[]; date?: string } : undefined;
  if (!Array.isArray(page?.rows) || !page.rows.length) return <p>{t('card.empty')}</p>;
  return <div className="dsh-invest-home-brief" data-home-card={card.local}>
    {page.date && <small>{page.date}</small>}
    {page.rows.map((row, i) => {
      const pct = pctOf(row.changePct);
      const target = row.target;
      const label = <span>{row.name}<small>{[row.code, row.note].filter(Boolean).join(' · ')}</small></span>;
      if (row.url && /^https?:\/\//iu.test(row.url)) {
        return <a key={i} className="dsh-invest-home-brief-line" href={row.url} target="_blank" rel="noopener noreferrer">{label}<span aria-hidden="true">↗</span></a>;
      }
      const content = <>{label}{card.local === 'ipo' ? <span>{row.listing ?? t('card.brief.pending')}</span>
        : card.local === 'skyrocket' ? <span>{row.rank == null ? '—' : '#' + row.rank}</span>
        : <span className={`dsh-invest-home-hotrank-pct is-${pct.tone}`}>{pct.text}</span>}</>;
      return target ? <button className="dsh-invest-home-brief-line" key={i} type="button"
        onClick={() => props.openInstrument(target, 'stock', row.name)}>{content}</button>
        : <div key={i} className="dsh-invest-home-brief-line">{content}</div>;
    })}
  </div>;
}
