import { useLayoutEffect, useRef, useState } from 'react';
import { PageHeader } from 'dsh-invest/client';
import { PREDICTION_VENUES, predictionScene, type PredictionPayload } from '../../shared/prediction-scenes.ts';
import type { MarketSurfaceProps } from '../components/market-surface.tsx';
import { Board, type BoardState } from '../components/prediction-board.tsx';
import { usePredictionPages, type SavedPages } from '../components/prediction-pagination.tsx';
import { Turnover } from '../components/prediction-pulse.tsx';
import { groupTopics } from '../components/prediction-topics.ts';
import { TopicShelf } from '../components/topic-shelf.tsx';
import { DetailSources } from './detail-sources.tsx';
import { dataChip, retryActionOf, SectionBody, useLocale } from '../components/modules/shared.tsx';
import { useDataset, isNotCovered } from '../use-dataset.ts';
import { useDocumentVisible, useElementVisible } from '../visibility.ts';

type Props = MarketSurfaceProps & NonNullable<MarketSurfaceProps['predictionPage']>;

// 栈只挂载顶页。按同一条 entry 的参数对象恢复浏览位置，弹出后随它一起释放。
const positions = new WeakMap<Props['route'], { board: BoardState; scroll: number; pages: SavedPages }>();

export function PredictionPage(props: Props) {
  const root = useRef<HTMLDivElement>(null);
  const visible = useElementVisible(root);
  const foreground = useDocumentVisible();
  const { t, locale } = useLocale(props.localeSource);
  const { route, back, coreT, data, onOpenInstrument } = props;
  const { venue, topic } = route;
  const [position] = useState(() => positions.get(route));
  const [selected, choose] = useState(position?.board.topic ?? topic);
  const [initial, setInitial] = useState(position?.board);
  const changeTopic = (next: typeof topic) => {
    setInitial(undefined);
    choose(next);
  };
  const state = useDataset<PredictionPayload>(data, predictionScene(venue), undefined, 0, {
    visible: visible && foreground, enabled: PREDICTION_VENUES.includes(venue),
  });
  const feed = usePredictionPages(data, venue, visible && foreground,
    state.status === 'ready' ? state.value : undefined, position?.pages);
  useLayoutEffect(() => {
    if (state.status === 'ready' && root.current && position) root.current.scrollTop = position.scroll;
  }, [state.status, position]);
  const now = props.now?.() ?? Date.now();
  const chip = dataChip(t, state, locale);
  const valid = PREDICTION_VENUES.includes(venue);
  return <div ref={root} className="dsh-invest-market-root" data-prediction-page={venue}>
    <PageHeader title={t(valid ? 'prediction.' + venue : 'category.prediction')} back={back} t={coreT}
      actions={valid && <DetailSources states={[state]} t={t} chip={chip} retry={retryActionOf(t, state)} />} />
    <div className="dsh-invest-market-page dsh-invest-market-venue">
      {!valid || isNotCovered(state)
        ? <div role="status">{t('prediction.missing')}</div>
        : <SectionBody state={state} t={t} closed={false}>
          {() => {
            const samples = new Map([[venue, feed.rows]]);
            const { active, present, filter } = groupTopics(samples, now, selected);
            const rows = active.get(venue) ?? [];
            return <>
              <TopicShelf present={present} active={filter} rows={rows} now={now} choose={changeTopic} t={t} />
              {venue === 'polymarket' && <Turnover state={state} rows={groupTopics(samples, now, 'all').active.get(venue) ?? []}
                t={t} locale={locale} active={filter} choose={changeTopic} />}
              <Board venue={venue} topic={filter} rows={rows} now={now} t={t} locale={locale}
                initial={initial} continuation={feed.continuation} onOpen={onOpenInstrument}
                remember={board => positions.set(route, { board, pages: feed.pages, scroll: root.current?.scrollTop ?? 0 })} />
            </>;
          }}
        </SectionBody>}
    </div>
  </div>;
}
