/** 预测市场按平台独立排序和退订。每个结果都带自己的详情目标。 */
import { useState, type ReactNode } from 'react';
import {
  PREDICTION_VENUES, predictionScene, type PredictionMarket, type PredictionPayload, type PredictionVenue,
} from '../../shared/prediction-scenes.ts';
import { TopicShelf, type TopicFilter } from '../components/topic-shelf.tsx';
import { groupTopics } from '../components/prediction-topics.ts';
import { Board, PreviewRows } from '../components/prediction-board.tsx';
import { PredictionPulse, TakerPanel } from '../components/prediction-pulse.tsx';
import { LayoutFooter } from '../components/layout-footer.tsx';
import { ModuleGrid, ModuleTile } from '../components/module-slot.tsx';
import {
  dataChip, EmptyCard, maybeChip, retryActionOf, Section, SectionBody, SkeletonRows, useLocale, useReportDataTime,
} from '../components/modules/shared.tsx';
import { useModulePrefs, type ModulePrefsView } from '../module-prefs.ts';
import type { MarketTabProps } from '../types.ts';
import { hiddenByConfiguration, useDataset } from '../use-dataset.ts';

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
  const [selected, choose] = useState<TopicFilter>('all');
  const samples = new Map<PredictionVenue, readonly PredictionMarket[]>();
  for (const venue of visible) {
    const state = boards[venue];
    if (state.status === 'ready') samples.set(venue, state.value.rows);
  }
  const { present, active, filter } = groupTopics(samples, now, selected);
  const hidden = (venue: PredictionVenue) => filter !== 'all' && active.get(venue)?.length === 0;
  const browse = (venue: PredictionVenue) => page.onPrediction && boards[venue].status === 'ready' &&
    <button type="button" className="dsh-invest-market-chip is-action" data-venue={venue}
      onClick={() => page.onPrediction?.({ venue, topic: filter })}>{t('prediction.browse')} ›</button>;
  return (
    <div className="dsh-invest-market-page">
      <TopicShelf present={present} active={filter} rows={[...active.values()].flat()} now={now} choose={choose} t={t} />
      {visible.includes('polymarket') && !hidden('polymarket') && (
        <div className="dsh-invest-market-pulse-grid">
          <PredictionPulse state={boards.polymarket} browse={browse('polymarket')} t={t} locale={locale} rows={active.get('polymarket') ?? []}
            onOpen={page.onOpenInstrument} />
          <TakerPanel {...page} />
        </div>
      )}
      <ModuleGrid columns={visible.filter(venue => !hidden(venue)).length} localeSource={page.localeSource}>
        {visible.map((venue) => {
          const state = boards[venue];
          return (
            <ModuleTile key={venue} id={`prediction.${venue}` as const} prefs={prefs}
              hidden={hidden(venue)}>
              <Section kind={`prediction-${venue}`} title={t(`prediction.${venue}`)}
                more={browse(venue)}
                chips={maybeChip(dataChip(t, state, locale))} retry={retryActionOf(t, state)}>
                <SectionBody state={state} t={t} closed={false} skeleton={<SkeletonRows rows={3} />}>
                  {() => page.onPrediction
                    ? <PreviewRows venue={venue} rows={active.get(venue) ?? []} t={t} locale={locale} onOpen={page.onOpenInstrument} />
                    : <Board venue={venue} topic={filter} rows={active.get(venue) ?? []} now={now} t={t} locale={locale} onOpen={page.onOpenInstrument} />}
                </SectionBody>
              </Section>
            </ModuleTile>
          );
        })}
      </ModuleGrid>
      {enabled.length > 0 && !visible.length && <EmptyCard title={t('state.empty')} body={t('prediction.missing')} />}
      <LayoutFooter pageKey="prediction" localeSource={page.localeSource} />
    </div>
  );
}
