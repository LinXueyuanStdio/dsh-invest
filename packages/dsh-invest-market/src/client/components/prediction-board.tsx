import { memo, useCallback, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { PredictionMarket, PredictionVenue } from '../../shared/prediction-scenes.ts';
import type { MarketTabProps } from '../types.ts';
import type { useLocale } from './modules/shared.tsx';
import { formatAmount, formatSigned, toneOf } from '../format.ts';
import { topicOf } from './prediction-topics.ts';
import type { TopicFilter } from './topic-shelf.tsx';
import { PredictionBins, bucket, type Axis } from './prediction-bins.tsx';
import { BATCH, PredictionTail, type Continuation } from './prediction-pagination.tsx';
import { ListFilter } from './list-filter.tsx';

export function movers(rows: readonly PredictionMarket[]) {
  const change = (row: PredictionMarket) => Math.abs(row.outcomes[0]?.delta ?? 0);
  return rows.filter(row => change(row) > 0).sort((a, b) => change(b) - change(a) || byVolume(a, b));
}

function outcomeOpener({ question, outcomes }: PredictionMarket, venue: PredictionVenue, onOpen: BoardProps['onOpen']) {
  return (ticker: string, label: string, price: number) => onOpen?.({
    venue, ticker, market: 'prediction', assetClass: 'prediction', price, name: `${question} · ${label}`,
    // 活跃榜和本地目录异步更新，新事件也要能立即切换同一张卡的其它结果。
    predictionRows: outcomes.map((item) => ({
      ticker: item.ticker, description: `${question} · ${item.label}`, price: item.price,
    })),
  });
}

export function PreviewRows({ venue, rows, t, locale, onOpen, changes }: BoardProps & {
  rows: readonly PredictionMarket[]; changes?: boolean;
}) {
  const tokens = venue === 'fortytwo';
  const prices = new Intl.NumberFormat(locale, tokens
    ? { maximumSignificantDigits: 5 } : { style: 'percent', maximumFractionDigits: 2 });
  const sample = changes ? movers(rows) : ranked(rows, 'volume');
  if (!sample.length) return <div className="dsh-invest-market-empty" role="status">
    {t(changes ? 'prediction.noMoves' : 'prediction.empty')}
  </div>;
  return <div className="dsh-invest-market-preview">
    {sample.slice(0, 3).map(row => {
      const { ticker, label, price, delta } = row.outcomes[0]!;
      const open = outcomeOpener(row, venue, onOpen);
      return <button type="button" key={row.id} disabled={!onOpen} className="dsh-invest-market-outcome"
        onClick={() => open(ticker, label, price)}>
        <span>{row.question}</span>
        <strong>{prices.format(price)}{tokens && ' USDT'}</strong>
        <span className="dsh-invest-market-topic-tag" data-topic={topicOf(row)}>{label}</span>
        {changes && delta !== undefined
          ? <small className={`is-${toneOf(delta)}`}>{t('prediction.delta', { value: formatSigned(delta * 100, locale) })}</small>
          : row.volume !== undefined && <small>{t('prediction.volume.' + venue, { value: formatAmount(row.volume, locale) })}</small>}
      </button>;
    })}
  </div>;
}

type Sort = 'moves' | 'volume' | 'tight' | 'close';
type BoardProps = ReturnType<typeof useLocale> & {
  venue: PredictionVenue;
  onOpen: MarketTabProps['onOpenInstrument'];
};

function byVolume(a: PredictionMarket, b: PredictionMarket): number {
  return (b.volume ?? -1) - (a.volume ?? -1);
}

function ranked(rows: readonly PredictionMarket[], sort: Sort): PredictionMarket[] {
  if (sort === 'moves') return movers(rows);
  const active = [...rows];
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

const MarketCard = memo(function MarketCard({ market, venue, locale, t, onOpen, needle }: BoardProps & { market: PredictionMarket; needle: string }): ReactNode {
  const [expanded, setExpanded] = useState(false);
  const tokens = venue === 'fortytwo';
  const { question, outcomes, endsAt, volume } = market;
  const topic = topicOf(market);
  const openOutcome = outcomeOpener(market, venue, onOpen);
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
      <span className="dsh-invest-market-topic-tag" data-topic={topic}>
        {t('prediction.topic.' + topic)}
      </span>
      <h4>{question}</h4>
      {tokens && peak > 0 && outcomes.length > 1 && <div className="dsh-invest-market-token-chart">
        <span>{t('depth.priceScale')}</span>
        <div className="dsh-invest-market-bars-plot">
          {outcomes.map(({ ticker, price, label }) => {
            const text = label + ' · ' + prices.format(price) + ' USDT';
            const height = 42 * price / peak;
            return <button type="button" key={ticker} disabled={!onOpen} title={text} aria-label={text}
              onClick={() => openOutcome(ticker, label, price)}>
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
            onClick={() => openOutcome(ticker, label, price)}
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
});

export interface BoardState {
  topic: TopicFilter;
  sort: Sort;
  query: string;
  shown: readonly string[];
  axis: Axis;
  index: number;
}

type VenueProps = BoardProps & {
  rows: readonly PredictionMarket[]; now: number; topic: TopicFilter;
  continuation?: Continuation;
  initial?: BoardState | undefined; remember?: (state: BoardState) => void;
};

export function Board(props: VenueProps): ReactNode {
  const [sort, setSort] = useState<Sort>(props.initial?.sort ?? 'volume');
  const [query, setQuery] = useState(props.initial?.query ?? '');
  return <BoardContent key={props.topic} {...props} sort={sort} setSort={setSort} query={query} setQuery={setQuery} />;
}

function BoardContent(props: VenueProps & {
  sort: Sort; setSort: (sort: Sort) => void; query: string; setQuery: (query: string) => void;
}): ReactNode {
  const { t, venue, rows, now, sort, setSort, query, setQuery } = props;
  const initial = props.initial?.topic === props.topic ? props.initial : undefined;
  const [pinned, pin] = useState<readonly string[]>(initial?.shown ?? []);
  const needle = query.trim().toLowerCase();
  const [axis, setAxis] = useState<Axis>(initial?.axis ?? (venue === 'fortytwo' ? 'deadline' : 'distribution'));
  const [index, select] = useState(initial?.index ?? -1);
  const sample = ranked(rows, sort).filter(market => !needle || market.question.toLowerCase().includes(needle)
    || market.outcomes.some(outcome => outcome.label.toLowerCase().includes(needle)));
  const counts = [0, 0, 0, 0, 0];
  for (const market of sample) counts[bucket(market, axis, now)]!++;
  const selected = counts[index] ? index : -1;
  const sorted = selected < 0 ? sample : sample.filter(row => bucket(row, axis, now) === selected);
  // 续页可能带来排名更高的合约。滚动时固定已读前缀，主动更改排序或筛选才重排全表。
  const unseen = new Map(sorted.map(row => [row.id, row]));
  const shown: PredictionMarket[] = [];
  for (const id of pinned) {
    const row = unseen.get(id);
    if (row) shown.push(row);
    unseen.delete(id);
  }
  for (const row of unseen.values()) {
    if (shown.length >= Math.max(pinned.length, BATCH)) break;
    shown.push(row);
    unseen.delete(row.id);
  }
  const reveal = () => {
    const ids = shown.map(row => row.id);
    for (const id of unseen.keys()) {
      if (ids.length >= shown.length + BATCH) break;
      ids.push(id);
    }
    pin(ids);
  };
  const sorts: Sort[] = venue === 'fortytwo' ? ['volume', 'close'] : ['volume', 'tight', 'close'];
  if (venue === 'polymarket') sorts.push('moves');
  // 追加一批时复用已有卡片，点击时仍记录最新的筛选条件和已读位置。
  const openRef = useRef(props.onOpen);
  useLayoutEffect(() => {
    openRef.current = target => {
      props.remember?.({ topic: props.topic, sort, query, shown: shown.map(row => row.id), axis, index: selected });
      props.onOpen?.(target);
    };
  });
  const open = useCallback<NonNullable<BoardProps['onOpen']>>(target => openRef.current?.(target), []);
  return (
    <>
      <div className="dsh-invest-market-prediction-tools">
        <div className="dsh-invest-market-segments" role="group" aria-label={t(`prediction.${venue}`)}>
          {sorts.map((key) => (
            <button type="button" key={key} className="dsh-invest-market-segment"
              aria-pressed={key === sort} onClick={() => { setSort(key); pin([]); }}>
              {t(`prediction.${key}`)}
            </button>
          ))}
        </div>
        <span>
          {t(venue === 'fortytwo' ? 'prediction.tokens' : 'prediction.probability')}
          {' · ' + t('prediction.sampleSize', { count: rows.length })}
        </span>
      </div>
      <ListFilter label={t('filter.prediction')} t={t} query={query} count={sorted.length}
        onChange={value => { setQuery(value); select(-1); pin([]); }} />
      <PredictionBins t={t} tokens={venue === 'fortytwo'} axis={axis} counts={counts} selected={selected}
        choose={(next, bin) => { setAxis(next); select(bin); pin([]); }} />
      {sorted.length === 0 ? !needle && <div className="dsh-invest-market-empty" role="status">{t('prediction.empty')}</div> : (
        <div className="dsh-invest-market-prediction-grid">
          {shown.map((market) => (
            <MarketCard key={market.id} needle={needle} venue={venue} t={t} locale={props.locale}
              onOpen={props.onOpen && open} market={market} />
          ))}
        </div>
      )}
      <PredictionTail remaining={sorted.length - shown.length} reveal={reveal}
        continuation={needle || (!sorted.length && rows.length) ? undefined : props.continuation} t={t} />
    </>
  );
}
