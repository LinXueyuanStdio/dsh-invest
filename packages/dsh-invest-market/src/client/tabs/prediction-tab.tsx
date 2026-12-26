/** 预测市场按平台独立排序和退订。每个结果都带自己的详情目标。 */
import { useState, type ReactNode } from 'react';
import {
  PREDICTION_VENUES, predictionScene, type PredictionMarket, type PredictionPayload, type PredictionVenue,
} from '../../shared/prediction-scenes.ts';
import { PredictionBins, bucket, type Axis } from '../components/prediction-bins.tsx';
import { ListFilter } from '../components/list-filter.tsx';
import { LayoutFooter } from '../components/layout-footer.tsx';
import { ModuleSlot } from '../components/module-slot.tsx';
import {
  dataChip, EmptyCard, maybeChip, retryActionOf, Section, SectionBody, SkeletonRows, useLocale, useReportDataTime,
} from '../components/modules/shared.tsx';
import { formatAmount, formatSigned, toneOf } from '../format.ts';
import { useModulePrefs, type ModulePrefsView } from '../module-prefs.ts';
import type { MarketTabProps } from '../types.ts';
import { hiddenByConfiguration, useDataset } from '../use-dataset.ts';

type Sort = 'volume' | 'tight' | 'close';
type BoardProps = ReturnType<typeof useLocale> & {
  venue: PredictionVenue;
  onOpen: MarketTabProps['onOpenInstrument'];
};

function byVolume(a: PredictionMarket, b: PredictionMarket): number {
  return (b.volume ?? -1) - (a.volume ?? -1);
}

function ranked(rows: readonly PredictionMarket[], sort: Sort, now: number): PredictionMarket[] {
  const active = rows.filter((row) => row.endsAt === undefined || row.endsAt > now);
  if (sort === 'close') {
    return active.filter((row) => row.endsAt !== undefined)
      .sort((a, b) => a.endsAt! - b.endsAt! || byVolume(a, b));
  }
  if (sort === 'tight') {
    const distance = (row: PredictionMarket) => Math.abs(row.outcomes[0]!.price - 0.5);
    return active.sort((a, b) => distance(a) - distance(b) || byVolume(a, b));
  }
  return active.sort(byVolume);
}

function MarketCard({ market, venue, locale, t, onOpen, needle }: BoardProps & { market: PredictionMarket; needle: string }): ReactNode {
  const [expanded, setExpanded] = useState(false);
  const tokens = venue === 'fortytwo';
  const { question, outcomes, endsAt, volume } = market;
  const peak = tokens ? Math.max(...outcomes.map(o => o.price)) : 0;
  const reveal = needle && outcomes.slice(3).some(outcome => outcome.label.toLowerCase().includes(needle));
  const language = locale.startsWith('zh') ? 'zh-CN' : 'en-US';
  const prices = new Intl.NumberFormat(language, tokens
    ? { maximumSignificantDigits: 5 }
    : { style: 'percent', maximumFractionDigits: 2 });
  const end = endsAt === undefined ? undefined : new Intl.DateTimeFormat(language, {
    year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).format(endsAt);
  return (
    <article aria-label={question} className="dsh-invest-market-card dsh-invest-market-prediction-card">
      <h4>{question}</h4>
      {tokens && peak > 0 && outcomes.length > 1 && <div className="dsh-invest-market-token-chart">
        <span>{t('depth.priceScale')}</span>
        <div className="dsh-invest-market-bars-plot">
          {outcomes.map(({ ticker, price, label }) => {
            const text = label + ' · ' + prices.format(price) + ' USDT';
            const height = 42 * price / peak;
            return <button type="button" key={ticker} disabled={!onOpen} title={text} aria-label={text}
              onClick={() => onOpen?.({ venue, ticker, market: 'prediction', assetClass: 'prediction', price, name: question + ' · ' + label })}>
              <svg aria-hidden="true">
                <rect x="12%" width="76%" y={44 - height} height={height} rx="2" fill="currentColor" opacity={price === peak ? 1 : .48} />
              </svg>
            </button>;
          })}
        </div>
      </div>}
      <div className="dsh-invest-market-outcomes">
        {(expanded || reveal ? outcomes : outcomes.slice(0, 3)).map(({ ticker, label, price, delta }) => (
          <button
            type="button" key={ticker} disabled={!onOpen}
            className="dsh-invest-market-outcome"
            onClick={() => onOpen?.({
              venue, ticker, market: 'prediction', assetClass: 'prediction', price, name: `${question} · ${label}`,
            })}
          >
            {!tokens && <span aria-hidden="true" className="dsh-invest-market-probability" style={{ transform: `scaleX(${price})` }} />}
            <span>{label}</span>
            {delta !== undefined && (
              <small className={`is-${toneOf(delta)}`}>{t('prediction.delta', { value: formatSigned(delta * 100, locale) })}</small>
            )}
            <strong>{prices.format(price)}{tokens && ' USDT'}</strong>
          </button>
        ))}
        {outcomes.length > 3 && !reveal && (
          <button type="button" aria-expanded={expanded} className="dsh-invest-market-text-button"
            onClick={() => setExpanded(!expanded)}>
            {expanded ? t('prediction.less') : t('prediction.all', { count: outcomes.length })}
          </button>
        )}
      </div>
      <footer>
        {volume !== undefined && <span>{t(`prediction.volume.${venue}`, { value: formatAmount(volume, locale) })}</span>}
        {endsAt !== undefined && end && <time dateTime={new Date(endsAt).toISOString()}>{t('prediction.ends', { date: end })}</time>}
      </footer>
    </article>
  );
}

function Board(props: BoardProps & { rows: readonly PredictionMarket[]; now: number }): ReactNode {
  const { t, venue, rows, now } = props;
  const [sort, setSort] = useState<Sort>('volume');
  const [limit, setLimit] = useState(3);
  const [query, setQuery] = useState('');
  const needle = query.trim().toLowerCase();
  const [axis, setAxis] = useState<Axis>(venue === 'fortytwo' ? 'deadline' : 'distribution');
  const [index, select] = useState(-1);
  const sample = ranked(rows, sort, now).filter(market => !needle || market.question.toLowerCase().includes(needle)
    || market.outcomes.some(outcome => outcome.label.toLowerCase().includes(needle)));
  const counts = [0, 0, 0, 0, 0];
  for (const market of sample) counts[bucket(market, axis, now)]!++;
  const selected = counts[index] ? index : -1;
  const sorted = selected < 0 ? sample : sample.filter(row => bucket(row, axis, now) === selected);
  const sorts: Sort[] = venue === 'fortytwo' ? ['volume', 'close'] : ['volume', 'tight', 'close'];
  return (
    <>
      <div className="dsh-invest-market-prediction-tools">
        <div className="dsh-invest-market-segments" role="group" aria-label={t(`prediction.${venue}`)}>
          {sorts.map((key) => (
            <button type="button" key={key} className="dsh-invest-market-segment"
              aria-pressed={key === sort} onClick={() => { setSort(key); setLimit(3); }}>
              {t(`prediction.${key}`)}
            </button>
          ))}
        </div>
        <span>
          {t(venue === 'fortytwo' ? 'prediction.tokens' : 'prediction.probability')}
          {venue === 'kalshi' && ` · ${t('prediction.sample', { count: rows.length })}`}
        </span>
      </div>
      <ListFilter label={t('filter.prediction')} t={t} query={query} count={sorted.length}
        onChange={value => { setQuery(value); select(-1); setLimit(3); }} />
      <PredictionBins t={t} tokens={venue === 'fortytwo'} axis={axis} counts={counts} selected={selected}
        choose={(next, bin) => { setAxis(next); select(bin); setLimit(3); }} />
      {sorted.length === 0 ? !needle && <div className="dsh-invest-market-empty" role="status">{t('prediction.empty')}</div> : (
        <div className="dsh-invest-market-prediction-grid">
          {sorted.slice(0, limit).map((market) => (
            <MarketCard key={market.id} needle={needle} {...props} market={market} />
          ))}
        </div>
      )}
      {sorted.length > 3 && (
        <div className="dsh-invest-market-prediction-actions">
          {limit < sorted.length && <button type="button" className="dsh-invest-market-text-button"
            onClick={() => setLimit(limit + 6)}>{t('prediction.more')}</button>}
          {limit > 3 && <button type="button" className="dsh-invest-market-text-button"
            onClick={() => setLimit(3)}>{t('prediction.less')}</button>}
        </div>
      )}
    </>
  );
}

function useBoard(page: MarketTabProps, prefs: ModulePrefsView, venue: PredictionVenue) {
  return useDataset<PredictionPayload>(page.data, predictionScene(venue), undefined, page.nonce, {
    enabled: prefs.enabled(`prediction.${venue}`),
  });
}

export function PredictionTab(page: MarketTabProps): ReactNode {
  const { t, locale } = useLocale(page.localeSource);
  const prefs = useModulePrefs('prediction');
  const boards = {
    polymarket: useBoard(page, prefs, 'polymarket'),
    kalshi: useBoard(page, prefs, 'kalshi'),
    fortytwo: useBoard(page, prefs, 'fortytwo'),
  };
  useReportDataTime(Object.values(boards), page.onDataTime);
  const enabled = PREDICTION_VENUES.filter((venue) => prefs.enabled(`prediction.${venue}`));
  const visible = enabled.filter((venue) => !hiddenByConfiguration(boards[venue]));
  const now = page.now?.() ?? Date.now();
  return (
    <div className="dsh-invest-market-page">
      {visible.map((venue) => {
        const state = boards[venue];
        return (
          <ModuleSlot key={venue} id={`prediction.${venue}`} prefs={prefs}>
            <Section kind={`prediction-${venue}`} title={t(`prediction.${venue}`)}
              chips={maybeChip(dataChip(t, state, locale))} retry={retryActionOf(t, state)}>
              <SectionBody state={state} t={t} closed={false} skeleton={<SkeletonRows rows={3} />}>
                {({ rows }) => <Board venue={venue} rows={rows} now={now} t={t} locale={locale} onOpen={page.onOpenInstrument} />}
              </SectionBody>
            </Section>
          </ModuleSlot>
        );
      })}
      {enabled.length > 0 && !visible.length && <EmptyCard title={t('state.empty')} body={t('prediction.missing')} />}
      <LayoutFooter pageKey="prediction" localeSource={page.localeSource} />
    </div>
  );
}
