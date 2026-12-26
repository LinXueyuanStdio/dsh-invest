import type { ReactNode } from 'react';
import type { Translate } from '../i18n.ts';

/** 只过滤已收到的帧，保留输入框和清空入口，即使没有命中。 */
export function ListFilter({ label, query, onChange, count, t }: {
  label: string;
  query: string;
  onChange: (text: string) => void;
  count: number;
  t: Translate;
}): ReactNode {
  return (
    <div className="dsh-invest-market-filter">
      <input type="search" aria-label={label} placeholder={label} value={query}
        onChange={event => onChange(event.target.value)} />
      <span role="status">{query.trim() && (count ? t('filter.count', { count }) : t('filter.empty'))}</span>
    </div>
  );
}
