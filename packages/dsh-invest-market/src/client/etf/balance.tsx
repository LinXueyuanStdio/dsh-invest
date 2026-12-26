import type { Translate } from '../i18n.ts';
import { display } from './funds.tsx';
import { totals, type Fund, type Metric } from './model.ts';

export type Slice = 'top' | 'others' | 'positive' | 'negative';

export function splitFunds(rows: readonly Fund[], metric: Metric) {
  const stats = totals(rows, metric);
  if (stats.count < 2) return;
  if (metric === 'amount') {
    if (stats.count <= 3 || !stats.positive) return;
    const ranked = rows.filter(r => r.amount != null && r.amount >= 0).sort((a, b) => b.amount! - a.amount!);
    const top = ranked.slice(0, 3);
    const others = ranked.slice(3);
    if (!others.length) return;
    return { top, others };
  }
  if (!stats.positive && !stats.negative) return;
  return { positive: rows.filter(r => (r[metric] ?? 0) > 0), negative: rows.filter(r => (r[metric] ?? 0) < 0) };
}

export function Balance({ split, metric, t, active, choose, unit }: {
  split: Partial<Record<Slice, Fund[]>>; metric: Metric; t: Translate; active: Slice | undefined;
  choose: (value?: Slice) => void; unit: string;
}) {
  const signed = metric !== 'amount';
  const keys: Slice[] = signed ? ['positive', 'negative'] : ['top', 'others'];
  const values = keys.map(k => totals(split[k] ?? [], metric).sum ?? 0);
  const ratio = Math.abs(values[0]!) / (Math.abs(values[0]!) + Math.abs(values[1]!));
  const color = signed ? 'var(--market-up)' : 'var(--market-accent)';
  const other = signed ? 'var(--market-down)' : 'var(--market-muted)';
  return <div className="etf-balance">
    <div className="dsh-invest-market-depth-title">
      <strong>{signed ? t('etf.field.' + metric) : t('depth.weighted') + ' · ' + (ratio * 100).toFixed(1) + '%'}</strong>
      <button type="button" disabled={!active} onClick={() => choose()}>{t('depth.all')}</button>
    </div>
    <svg width="100%" height="10" aria-hidden="true">
      <rect width="100%" height="10" fill={other} opacity={signed ? 1 : .32} />
      <rect width={ratio * 100 + '%'} height="10" fill={color} />
    </svg>
    <div className="etf-balance-parts">
      {keys.map((key, i) => <button type="button" key={key} disabled={!split[key]?.length} aria-pressed={active === key}
        onClick={() => choose(key === active ? undefined : key)}>
        <span><i className="dsh-invest-market-yield-key" style={{ background: i ? other : color }} />
          {t(signed ? (i ? 'depth.grossOut' : 'depth.grossIn') : 'depth.' + key)} · {split[key]?.length}</span>
        <b>{display(values[i], signed)} {unit}</b>
      </button>)}
    </div>
    {active && <span role="status">{t('etf.flow.detail', { count: split[active]!.length })} · {split[active]!.slice(0, 3).map(r => r.name).join(' / ')}{split[active]!.length > 3 ? ' …' : ''}</span>}
  </div>;
}
