import { useState } from 'react';
import type { InvestDataApi } from 'dsh-invest/client/service';
import { MEMBER_REPORTS, type ResearchPage } from '../../shared/research-scenes.ts';
import type { Translate } from '../i18n.ts';
import { aShareParamsOf, etfHoldingsOf } from '../instrument-link.ts';
import { BatchSection } from '../components/batch-section.tsx';
import { Figures } from '../components/figures.tsx';
import type { ConstituentListRow } from './constituent-list.tsx';

type Props = {
  data: InvestDataApi;
  matches: readonly { row: ConstituentListRow }[];
  t: Translate;
  locale: string;
};

const kinds = ['income', 'balance', 'cashFlow'] as const;

export function MemberReports({ data, matches, t, locale }: Props) {
  const [kind, setKind] = useState<typeof kinds[number]>('income');
  const members = new Map<string, string>();
  for (const { row } of matches) {
    if (row.venue !== 'tencent' || !aShareParamsOf(row) || etfHoldingsOf(row)) continue;
    members.set(row.code, row.name);
    if (members.size === 10) break;
  }
  if (!members.size) return null;
  return <div data-member-reports={kind}>
    <BatchSection<ResearchPage> data={data} scene={MEMBER_REPORTS[kind]} tickers={[...members.keys()]}
      title={t('members.annual', { n: members.size })} t={t}
      controls={kinds.map(id => <button type="button" className="dsh-invest-market-segment" key={id}
        data-report={id} aria-pressed={kind === id} onClick={() => setKind(id)}>
        {t(id === 'income' ? 'research.fundIncome' : 'research.' + id)}
      </button>)}>
      {value => <div className="dsh-invest-market-period-grid">
        {[...members].map(([ticker, name]) => {
          const row = value.rows.find(item => item.name === ticker);
          return <div key={ticker} className="dsh-invest-market-member-report" data-member={ticker}>
            <strong>{name}</strong>
            <small>{[ticker, row?.date, row?.code].filter(Boolean).join(' · ')}</small>
            {row ? <Figures row={row} t={t} locale={locale} /> : <small>{t('state.unavailable')}</small>}
          </div>;
        })}
      </div>}
    </BatchSection>
  </div>;
}
