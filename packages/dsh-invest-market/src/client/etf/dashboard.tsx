import { useRef, useState } from 'react';
import type { MarketTabProps } from '../types.ts';
import type { DatasetState } from '../use-dataset.ts';
import type { EtfQuotesPayload } from '../market-data.ts';
import { Section, SkeletonRows, listOf, useLocale } from '../components/modules/shared.tsx';
import { toneOf as tone } from '../format.ts';
import { display, FundTable } from './funds.tsx';
import { groupsOf, liveFunds, parseSnapshot, periods, totals, type Period, type Snapshot } from './model.ts';
import { FlowTrend } from './trend.tsx';
import { useShares } from './use-shares.ts';

const days = { f1: 1, w: 7, f20: 30, f60: 90 } as const;
type LivePeriod = keyof typeof days;

export function EtfDashboard({ page, amount }: { page: MarketTabProps; amount: DatasetState<EtfQuotesPayload> }) {
  const { t } = useLocale(page.localeSource);
  const file = useRef<HTMLInputElement>(null);
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const [reading, setReading] = useState(false);
  const [invalid, setInvalid] = useState(false);
  const [period, setPeriod] = useState<Period>('f1');
  const [byAmount, setByAmount] = useState(false);
  const [industry, setIndustry] = useState(false);
  const [group, setGroup] = useState('');
  const [query, setQuery] = useState('');
  const [asset, setAsset] = useState('');
  const [alerts, setAlerts] = useState(false);
  const reset = () => { setGroup(''); setQuery(''); setAsset(''); setAlerts(false); };
  const changeSource = (next?: Snapshot) => {
    reset();
    setPeriod('f1');
    setIndustry(false);
    setByAmount(false);
    setInvalid(false);
    setSnapshot(next);
  };
  const read = async (input: File) => {
    setReading(true);
    try {
      if (input.size > 16 * 1024 * 1024) throw new Error('File too large');
      changeSource(parseSnapshot(JSON.parse(await input.text())));
    } catch {
      setInvalid(true);
    } finally {
      setReading(false);
    }
  };
  const { sh, sz, base, date } = useShares(page, days[period as LivePeriod] ?? 1, !snapshot);
  const states = [sh, sz, ...(date ? [base] : [])];
  const pending = (sh.status === 'ready' && !date) || states.some((one) => one.status === 'loading');
  const failed = states.filter((one) => one.status === 'error' || one.status === 'unconfigured'
    || (one.status === 'ready' && (one.cached || one.stale)));
  const quotes = amount.status === 'ready' ? listOf(amount.value.rows) : [];
  const funds = snapshot ? snapshot.funds.map((row) => ({ ...row, ...row.windows[period] })) : liveFunds(
    sh.status === 'ready' ? sh.value : undefined,
    sz.status === 'ready' ? sz.value : undefined,
    base.status === 'ready' && base.value.date === date ? base.value : undefined, quotes, t,
  );
  const comparison = sh.status === 'ready' && base.status === 'ready' && base.value.date === date;
  const useAmount = quotes.length > 0 && (byAmount || sh.status !== 'ready');
  const metric = snapshot ? 'flow' : useAmount ? 'amount' : 'delta';
  const assets = [...new Set(funds.flatMap((row) => row.asset ? [row.asset] : []))];
  const q = query.trim().toLowerCase();
  const matches = funds.filter((row) =>
    (!asset || asset === row.asset) && (!alerts || row.alert)
    && (!q || [row.name, row.code, row.category, row.industry, row.sub].some((s) => s?.toLowerCase().includes(q))));
  const groups = groupsOf(matches, metric, industry);
  const filtered = group ? matches.filter((row) => group === (industry ? row.industry : row.category)) : matches;
  const stats = totals(filtered, metric);
  const size = totals(filtered, snapshot ? 'aum' : 'shares');
  const breadth = snapshot ? totals(filtered, 'delta') : stats;
  const largest = Math.max(...groups.map((item) => Math.abs(item.sum ?? 0))) || 1;
  const unit = t(metric === 'delta' ? 'etf.flow.shares' : 'etf.flow.yuan');
  const signed = metric !== 'amount';
  const dates = snapshot ? t('etf.flow.snapshot', { date: snapshot.date }) : [
    sh.status === 'ready' && t('etf.flow.sh') + ' ' + (comparison && signed ? base.value.date + ' → ' : '') + sh.value.date,
    sz.status === 'ready' && t('etf.flow.sz') + ' ' + sz.value.date,
  ].filter(Boolean).join(' · ');
  return (
    <Section kind="etf-flow" title={t(snapshot ? 'etf.flow.title' : 'etf.flow.live')}>
      <div className="dsh-invest-market-flow" aria-busy={!snapshot && pending}>
        <div className="etf-tools">
          <span className="etf-sub">{dates || (pending ? t('state.loading') : '')}</span>
          <input ref={file} hidden type="file" accept=".json,application/json" onChange={(event) => {
            const input = event.currentTarget.files?.[0];
            event.currentTarget.value = '';
            if (input) void read(input);
          }} />
          {snapshot && <button type="button" disabled={reading} onClick={() => changeSource()}>{t('etf.flow.back')}</button>}
          <button type="button" className="etf-link" disabled={reading} onClick={() => file.current?.click()}>
            {t(reading ? 'state.loading' : 'etf.flow.load')}
          </button>
        </div>
        {invalid && <span role="alert" className="etf-alert">{t('etf.flow.invalid')}</span>}
        {!snapshot && failed.length > 0 && (
          <div className="etf-tools etf-sub" role="status">
            {t('etf.flow.partial')} · {failed.map((item) =>
              t(item === sh ? 'etf.flow.sh' : item === sz ? 'etf.flow.sz' : 'etf.flow.start')).join(' / ')}
            <button type="button" onClick={() => failed.forEach((one) => one.retry())}>{t('state.retry')}</button>
          </div>
        )}
        {!snapshot && !funds.length ? pending ? <SkeletonRows rows={3} /> : <span className="etf-sub">{t('state.empty')}</span> : (
          <>
            <div className="etf-tools">
              {!snapshot && quotes.length > 0 && (
                <div className="etf-choice">
                  <button type="button" aria-pressed={signed} disabled={sh.status !== 'ready'}
                    onClick={() => setByAmount(false)}>{t('etf.field.delta')}</button>
                  <button type="button" aria-pressed={!signed} onClick={() => setByAmount(true)}>{t('etf.field.amount')}</button>
                </div>
              )}
              {signed && (
                <div className="etf-choice">
                  {periods.filter((key) => snapshot || key in days).map((key) => (
                    <button key={key} type="button" aria-pressed={period === key} onClick={() => setPeriod(key)}>
                      {t(snapshot ? `etf.period.${key}` : `etf.live.${key}`)}
                    </button>
                  ))}
                </div>
              )}
              <input type="search" aria-label={t('etf.flow.search')} placeholder={t('etf.flow.search')}
                value={query} onChange={(event) => { setQuery(event.currentTarget.value); setGroup(''); }} />
              <button type="button" disabled={!group && !query && !asset && !alerts} onClick={reset}>{t('etf.flow.reset')}</button>
            </div>
            {snapshot && (
              <div className="etf-tools">
                <div className="etf-choice">
                  {['', ...assets].map((key) => (
                    <button type="button" key={key} aria-pressed={asset === key}
                      onClick={() => { setAsset(key); setGroup(''); }}>{key || t('etf.flow.all')}</button>
                  ))}
                </div>
                <button type="button" aria-pressed={alerts} onClick={() => { setAlerts(!alerts); setGroup(''); }}>
                  {t('etf.flow.alerts')}
                </button>
              </div>
            )}
            <div className="etf-metrics">
              <div>
                <span>{t('etf.field.' + metric)} · {unit}</span>
                <b data-tone={signed ? tone(stats.sum) : undefined}>{display(stats.sum, signed)}</b>
                <small>{t('etf.flow.coverage', { n: stats.count, total: filtered.length })}</small>
              </div>
              <div>
                <span>{t(snapshot ? 'etf.field.aum' : 'etf.field.shares')} · {t(snapshot ? 'etf.flow.yuan' : 'etf.flow.shares')}</span>
                <b>{display(size.sum, false)}</b>
                <small>{t('etf.flow.coverage', { n: size.count, total: filtered.length })}</small>
              </div>
              {signed && breadth.count > 0 && (
                <div>
                  <span>{t('etf.flow.breadth')}</span>
                  <b><span data-tone="up">{breadth.inc}</span> / <span data-tone="down">{breadth.dec}</span></b>
                  <div className="etf-split" aria-hidden="true">
                    <i style={{ flexGrow: breadth.inc }} /><i style={{ flexGrow: breadth.dec }} />
                  </div>
                </div>
              )}
            </div>
            <div className="etf-tools">
              <strong>{t(industry ? 'etf.flow.industry' : 'etf.flow.heat')} · {t('etf.field.' + metric)} ({unit})</strong>
              {snapshot && <div className="etf-choice">
                {[false, true].map((mode) => (
                  <button type="button" key={String(mode)} aria-pressed={mode === industry}
                    onClick={() => { setIndustry(mode); setGroup(''); }}>{t(mode ? 'etf.flow.industry' : 'etf.flow.theme')}</button>
                ))}
              </div>}
              {group && <button type="button" className="etf-link" onClick={() => setGroup('')}>{group} ×</button>}
            </div>
            <div className="etf-heat" data-count={groups.length}>
              {groups.map(({ name, sum, count, size: total }) => {
                const weight = Math.abs(sum ?? 0) / largest;
                return (
                  <button type="button" key={name} aria-pressed={group === name}
                    aria-label={`${name} ${display(sum, signed)} ${unit} · ${t('etf.flow.coverage', { n: count, total })}`}
                    data-tone={signed ? tone(sum) : 'accent'} onClick={() => setGroup(group === name ? '' : name)}>
                    <i style={{ opacity: sum === undefined ? 0 : 0.05 + Math.sqrt(weight) * 0.22 }} />
                    <span>{name}</span>
                    <b>{display(sum, signed)}</b>
                    <small>{count}/{total}</small>
                    <i style={{ transform: `scaleX(${weight})` }} />
                  </button>
                );
              })}
            </div>
            {industry && !groups.length && <span className="etf-sub">{t('etf.flow.noIndustry')}</span>}
            <details className="etf-sub">
              <summary>{t('etf.flow.method')}</summary>
              {t(snapshot ? 'etf.flow.note' : 'etf.flow.liveNote')}
            </details>
            {snapshot && <FlowTrend snapshot={snapshot} category={industry ? '' : group} t={t} />}
            <FundTable key={JSON.stringify([query, asset, group, alerts, metric, period, snapshot?.date])}
              rows={filtered} metric={metric} snapshot={!!snapshot} t={t} onOpen={page.onOpenInstrument}
              period={`${snapshot?.date ?? (sh.status === 'ready' ? sh.value.date : 'live')}-${period}`} />
          </>
        )}
      </div>
    </Section>
  );
}
