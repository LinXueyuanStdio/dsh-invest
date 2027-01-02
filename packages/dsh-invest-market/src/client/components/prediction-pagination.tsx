import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { InvestDataApi } from 'dsh-invest/client/service';
import { predictionScene, type PredictionMarket, type PredictionPayload, type PredictionVenue } from '../../shared/prediction-scenes.ts';
import type { Translate } from '../i18n.ts';
import { useDataset } from '../use-dataset.ts';

export type SavedPages = readonly { cursor: string; value: PredictionPayload }[];

export function usePredictionPages(data: InvestDataApi, venue: PredictionVenue, visible: boolean,
  head: PredictionPayload | undefined, saved?: SavedPages) {
  const [pages, setPages] = useState<SavedPages>(saved ?? []);
  const [request, setRequest] = useState<string>();
  const next = (pages.at(-1)?.value ?? head)?.nextCursor;
  const available = !!next && !pages.some(page => page.cursor === next);
  // 首屏保留实时订阅。续页只取一帧，不为每个滚过的游标保留轮询。
  const tail = useDataset<PredictionPayload>(data, predictionScene(venue), request ? { cursor: request } : undefined,
    0, { enabled: !!request, visible });
  useEffect(() => {
    if (!request || tail.status !== 'ready') return;
    setPages(prev => [...prev, { cursor: request, value: tail.value }]);
    setRequest(undefined);
  }, [request, tail]);
  const rows = useMemo(() => {
    const unique = new Map<string, PredictionMarket>();
    for (const value of [head, ...pages.map(page => page.value)]) {
      for (const row of value?.rows ?? []) if (!unique.has(row.id)) unique.set(row.id, row);
    }
    return [...unique.values()];
  }, [head, pages]);
  const load = useCallback(() => {
    if (visible && available && !request) setRequest(next);
  }, [visible, available, request, next]);
  const failed = tail.status === 'error' || tail.status === 'unconfigured' || tail.status === 'empty';
  return { pages, rows, continuation: {
    load: visible && available && !request ? load : undefined,
    pending: !!request && !failed,
    retry: request && failed ? tail.retry : undefined,
  } };
}

export type Continuation = ReturnType<typeof usePredictionPages>['continuation'];
export const BATCH = 12;

// 每批追加后重新测量。宽屏可能连续两批都不足一屏，不能只等下一次滚动。
export function PredictionTail({ remaining, reveal, continuation, t }: {
  remaining: number; reveal: () => void; continuation?: Continuation | undefined; t: Translate;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const { load, pending, retry } = continuation ?? {};
  useEffect(() => {
    const node = ref.current;
    if (!node || (!remaining && !load)) return;
    const root = node.closest<HTMLElement>('.dsh-invest-market-root');
    let done = false;
    const advance = () => {
      if (done) return;
      done = true;
      reveal();
      if (remaining <= BATCH) load?.();
    };
    if (typeof IntersectionObserver !== 'undefined') {
      const observer = new IntersectionObserver(entries => {
        if (entries.some(entry => entry.isIntersecting)) advance();
      }, { root, rootMargin: '0px 0px 640px 0px' });
      observer.observe(node);
      return () => { done = true; observer.disconnect(); };
    }
    const measure = () => {
      const bottom = root?.getBoundingClientRect().bottom ?? window.innerHeight;
      if (node.getClientRects().length && node.getBoundingClientRect().top <= bottom + 640) advance();
    };
    measure();
    const scroller = root ?? window;
    scroller.addEventListener('scroll', measure, { passive: true });
    window.addEventListener('resize', measure);
    return () => {
      scroller.removeEventListener('scroll', measure);
      window.removeEventListener('resize', measure);
    };
  }, [remaining, reveal, load]);
  if (!remaining && !load && !pending && !retry) return null;
  return <div className="dsh-invest-market-prediction-tail" ref={ref}>
    {retry ? <div role="alert">{t('prediction.nextFailed')}
      <button type="button" className="dsh-invest-market-text-button" onClick={retry}>{t('state.retry')}</button>
    </div> : pending && <span role="status">{t('state.loading')}</span>}
  </div>;
}
