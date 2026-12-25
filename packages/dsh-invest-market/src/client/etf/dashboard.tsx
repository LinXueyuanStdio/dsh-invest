import { useState } from 'react';
import type { MarketTabProps } from '../types.ts';
import { useDataset, type DatasetState } from '../use-dataset.ts';
import type { EtfQuotesPayload } from '../market-data.ts';
import { Section, SkeletonRows, listOf, useLocale } from '../components/modules/shared.tsx';
import { toneOf as tone } from '../format.ts';
import { display, FundTable } from './funds.tsx';
import { fundsOf, groupsOf, totals, type Metric } from './model.ts';
import { FLOW_SOURCE, periods, type FlowPanel, type Period } from '../../shared/etf-flow.ts';
import { FlowTrend } from './trend.tsx';

export function EtfDashboard({ page, amount }: { page: MarketTabProps; amount: DatasetState<EtfQuotesPayload> }) {
  const { t } = useLocale(page.localeSource);
  const flow = useDataset<FlowPanel>(page.data, FLOW_SOURCE, {}, page.nonce);
  const panel = flow.status === 'ready' ? flow.value : undefined;
  const [period, setPeriod] = useState<Period>('f1');
  const [selected, setSelected] = useState<Metric>('flow');
  const [industry, setIndustry] = useState(false);
  const [group, setGroup] = useState('');
  const [query, setQuery] = useState('');
  const [asset, setAsset] = useState('');
  const [alerts, setAlerts] = useState(false);
  const reset = () => { setGroup(''); setQuery(''); setAsset(''); setAlerts(false); };
  const quotes = amount.status === 'ready' ? listOf(amount.value.rows) : [];
  const funds = fundsOf(panel, period, quotes, t);
  const pending = flow.status === 'loading';
  const metric = !panel && quotes.length ? 'amount' : selected;
  const assets = [...new Set(funds.flatMap((row) => row.asset ? [row.asset] : []))];
  const q = query.trim().toLowerCase();
  const matches = funds.filter((row) =>
    (!asset || asset === row.asset) && (!alerts || row.alert)
    && (!q || [row.name, row.code, row.category, row.industry].some((s) => s?.toLowerCase().includes(q))));
  const groups = groupsOf(matches, metric, industry);
  const filtered = group ? matches.filter((row) => group === (industry ? row.industry : row.category)) : matches;
  const stats = totals(filtered, metric);
  const estimated = metric === 'amount' ? 0 : filtered.filter((r) => r.estimated && r[metric] !== undefined).length;
  const size = totals(filtered, metric === 'flow' ? 'aum' : 'shares');
  const breadth = totals(filtered, 'delta');
  const largest = Math.max(...groups.map((item) => Math.abs(item.sum ?? 0))) || 1;
  const unit = t(metric === 'delta' ? 'etf.flow.shares' : 'etf.flow.yuan');
  const signed = metric !== 'amount';
  const since = panel?.since[periods.indexOf(period)];
  return (
    <Section kind="etf-flow" title={t('etf.flow.title')}>
      <div className="dsh-invest-market-flow" aria-busy={pending}>
        <div className="etf-tools etf-sub" role="status">
          {pending && t('state.loading')}
          {panel && <>
            <span>{t('etf.flow.sh')} {signed && since ? since + ' → ' : ''}{panel.date}</span>
            <span>{t('etf.flow.sz')} {panel.szDate ?? '—'}{panel.szSource === 'tencent' && ' · ' + t('etf.flow.backup')}</span>
          </>}
          {(!pending && (flow.status !== 'ready' || flow.stale || flow.cached || panel?.stale || panel?.szDate !== panel?.date)) && <>
            <span>{t('etf.flow.partial')}</span>
            {flow.status !== 'ready' && <button type="button" onClick={flow.retry}>{t('state.retry')}</button>}
          </>}
        </div>
        {!funds.length ? pending ? <SkeletonRows rows={3} /> : <span className="etf-sub">{t('state.empty')}</span> : (
          <>
            <div className="etf-tools">
              <div className="etf-choice">
                {(['flow', 'delta', 'amount'] as const).map((key) => (
                  <button key={key} type="button" aria-pressed={metric === key}
                    disabled={key === 'amount' ? !quotes.length : !panel}
                    onClick={() => setSelected(key)}>{t('etf.field.' + key)}</button>
                ))}
              </div>
              {signed && (
                <div className="etf-choice">
                  {periods.map((key, i) => (
                    <button key={key} type="button" aria-pressed={period === key} disabled={!panel?.since[i]} onClick={() => setPeriod(key)}>
                      {t('etf.period.' + key)}
                    </button>
                  ))}
                </div>
              )}
              <input type="search" aria-label={t('etf.flow.search')} placeholder={t('etf.flow.search')}
                value={query} onChange={(event) => { setQuery(event.currentTarget.value); setGroup(''); }} />
              <button type="button" disabled={!group && !query && !asset && !alerts} onClick={reset}>{t('etf.flow.reset')}</button>
            </div>
            {panel && (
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
                <small>{t('etf.flow.coverage', { n: stats.count, total: filtered.length })}{estimated > 0 && ' · ' + t('etf.flow.estCount', { n: estimated })}</small>
              </div>
              <div>
                <span>{t(metric === 'flow' ? 'etf.field.aum' : 'etf.field.shares')} · {t(metric === 'flow' ? 'etf.flow.yuan' : 'etf.flow.shares')}</span>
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
              {panel && <div className="etf-choice">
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
              {t('etf.flow.note')}
            </details>
            {panel && <FlowTrend panel={panel} category={industry ? '' : group} t={t} />}
            <FundTable key={JSON.stringify([query, asset, group, alerts, metric, period, panel?.date])}
              rows={filtered} metric={metric} t={t} onOpen={page.onOpenInstrument}
              period={`${panel?.date ?? 'live'}-${period}`} />
          </>
        )}
      </div>
    </Section>
  );
}
