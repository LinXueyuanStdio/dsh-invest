import { TAKER_FLOW_SCENE, type PredictionMarket, type TakerFlow } from '../../shared/prediction-scenes.ts';
import { formatAmount, formatClock } from '../format.ts';
import type { MarketTabProps } from '../types.ts';
import { FrameSources } from './card-sources.tsx';
import { hiddenByConfiguration, useDataset, type DatasetState } from '../use-dataset.ts';
import { dataChip, maybeChip, retryActionOf, Section, SectionBody, useLocale } from './modules/shared.tsx';
import { PreviewRows } from './prediction-board.tsx';
import { topicOf, type Topic } from './prediction-topics.ts';

type Sample = ReturnType<typeof useLocale> & { state: DatasetState<unknown>; rows: readonly PredictionMarket[] };

export function PredictionPulse({ state, rows, t, locale, onOpen, browse }: Sample & {
  onOpen: MarketTabProps['onOpenInstrument']; browse: React.ReactNode;
}) {
  if (!rows.length) return null;
  const priced = rows.filter(row => row.volume !== undefined);
  const volume = priced.reduce((sum, row) => sum + row.volume!, 0);
  const tight = rows.filter(row => row.outcomes[0]!.price >= .4 && row.outcomes[0]!.price <= .6);
  const counts = { rise: 0, flat: 0, fall: 0 };
  for (const row of rows) {
    const delta = row.outcomes[0]!.delta;
    if (delta !== undefined) counts[delta > 0 ? 'rise' : delta < 0 ? 'fall' : 'flat']++;
  }
  const total = counts.rise + counts.flat + counts.fall;
  const sides = ['rise', 'flat', 'fall'] as const;
  return <>
    <Section more={browse} kind="prediction-pulse" title={t('prediction.pulse')}>
      <FrameSources t={t} states={[state]} />
      <div className="dsh-invest-market-metric">
        <span>{t('prediction.daily')}</span>
        <strong>{priced.length ? '$' + formatAmount(volume, locale) : '—'}</strong>
      </div>
      <div className="dsh-invest-market-balance">
        <span>{t('prediction.tightCount')}</span><b>{tight.length} / {rows.length}</b>
      </div>
      {total > 0 && <>
        <div className="dsh-invest-market-ratio" aria-hidden="true">
          {sides.map(side => <i key={side} data-side={side} style={{ flex: counts[side] }} />)}
        </div>
        <div className="dsh-invest-market-balance">
          {sides.map(side => <span key={side} data-side={side}>{t('prediction.' + side)} <b>{counts[side]}</b></span>)}
        </div>
      </>}
      <small>{t('prediction.breadth', { count: total })}</small>
    </Section>
    <Section kind="prediction-moves" title={t('prediction.moves')}>
      <FrameSources t={t} states={[state]} />
      <PreviewRows venue="polymarket" rows={rows} t={t} locale={locale} onOpen={onOpen} changes />
    </Section>
  </>;
}

export function TakerPanel({ data, localeSource, nonce }: Pick<MarketTabProps, 'data' | 'localeSource' | 'nonce'>) {
  const { t, locale } = useLocale(localeSource);
  const state = useDataset<TakerFlow>(data, TAKER_FLOW_SCENE.id, undefined, nonce);
  if (hiddenByConfiguration(state)) return null;
  return <Section kind="prediction-flow" title={t('prediction.flow')}
    chips={maybeChip(dataChip(t, state, locale))} retry={retryActionOf(t, state)}>
    <SectionBody state={state} t={t} closed={false}>
      {value => {
        if (!('buy' in value)) return <span role="status">{t('state.empty')}</span>;
        const { buy, sell, start, end, count } = value;
        const total = buy + sell;
        const amounts = new Intl.NumberFormat(locale, { style: 'currency', currency: 'USD' });
        return <>
          <div className="dsh-invest-market-metric">
            <span>{t('prediction.share')}</span>
            <strong>{total ? (100 * (buy / total)).toFixed(1) + '%' : '—'}</strong>
          </div>
          <div className="dsh-invest-market-ratio" aria-hidden="true">
            <i data-side="rise" style={{ flex: buy }} /><i data-side="fall" style={{ flex: sell }} />
          </div>
          <div className="dsh-invest-market-balance">
            <span data-side="rise">{t('prediction.buy')} <b>{amounts.format(buy)}</b></span>
            <span data-side="fall">{t('prediction.sell')} <b>{amounts.format(sell)}</b></span>
          </div>
          <small>{t('prediction.flowWindow', { count, start: formatClock(start, locale), end: formatClock(end, locale) })}</small>
          <small>{t('prediction.flowNote')}</small>
        </>;
      }}
    </SectionBody>
  </Section>;
}

export function Turnover({ state, rows, t, locale, choose, active }: Sample & {
  choose: (topic: Topic | 'all') => void; active: Topic | 'all';
}) {
  const sums = new Map<Topic, number>();
  for (const row of rows) {
    if (row.volume === undefined) continue;
    const topic = topicOf(row);
    sums.set(topic, (sums.get(topic) ?? 0) + row.volume);
  }
  const ranked = [...sums].sort((a, b) => b[1] - a[1]);
  const max = ranked[0]?.[1];
  if (!max || sums.size < 2) return null;
  return <Section kind="prediction-turnover" title={t('prediction.turnover')}>
    <FrameSources t={t} states={[state]} />
    <div className="dsh-invest-market-topic-volume">
      {ranked.slice(0, 5).map(([topic, amount]) =>
        <button key={topic} type="button" data-topic={topic} aria-pressed={active === topic}
          onClick={() => choose(active === topic ? 'all' : topic)}>
          {t('prediction.topic.' + topic)}
          <span><i style={{ width: (amount / max * 100) + '%' }} /></span>
          <b>{'$' + formatAmount(amount, locale)}</b>
        </button>)}
    </div>
  </Section>;
}
