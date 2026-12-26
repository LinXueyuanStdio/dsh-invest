import type { Translate } from '../i18n.ts';
import type { PredictionMarket } from '../../shared/prediction-scenes.ts';
import { TopicArt } from './topic-art.tsx';
import { topics, type Topic } from './prediction-topics.ts';

export type TopicFilter = Topic | 'all';

export function TopicShelf({ counts, active, rows, now, choose, t }: {
  counts: ReadonlyMap<Topic, number>; active: TopicFilter; rows: readonly PredictionMarket[];
  now: number; choose: (topic: TopicFilter) => void; t: Translate;
}) {
  const available = topics.filter(key => counts.has(key));
  if (available.length < 2) return null;
  const total = [...counts.values()].reduce((sum, n) => sum + n, 0);
  const soon = rows.filter(r => r.endsAt != null && r.endsAt <= now + 86_400_000).length;
  const options: TopicFilter[] = ['all', ...available];
  return <div className="dsh-invest-market-topic-shelf" role="group" aria-label={t('prediction.topic.heading')}>
    <div className="dsh-invest-market-depth-title">
      <b>{t('prediction.topic.heading')}</b>
      <span role="status">{t('prediction.topic.summary', { count: rows.length, soon })}</span>
    </div>
    <div className="dsh-invest-market-topic-grid" onPointerDown={event => {
      // 有溢出时把触摸横滑留给分类条，避免外层行情翻页。
      if (event.currentTarget.scrollWidth > event.currentTarget.clientWidth) event.stopPropagation();
    }}>
      {options.map(key => <button type="button" key={key} data-topic={key} aria-pressed={active === key}
        onClick={event => {
          event.currentTarget.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
          choose(active === key ? 'all' : key);
        }}>
        <span>{t('prediction.topic.' + key)}</span>
        <strong>{key === 'all' ? total : counts.get(key)}</strong>
        <TopicArt topic={key} />
      </button>)}
    </div>
  </div>;
}
