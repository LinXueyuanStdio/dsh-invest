/**
 * 资讯列表：同一条载荷的两种读法。
 *
 * `lead`（要闻）第一条给整行导语 + 摘要，其余收成单行标题；`wire`（快讯）是带
 * 时间轴的流水。两者不共用一套行样式 —— 版式本身在回答「这是文章还是播报」。
 *
 * @module dsh-invest-market/client/components/modules/news
 */

import { useState, type ReactNode } from 'react';
import { ListFilter } from '../list-filter.tsx';
import { formatMarketTime } from '../../format.ts';
import type { Translate } from '../../i18n.ts';
import type { NewsPayload } from '../../market-data.ts';
import { EmptyState, listOf } from './shared.tsx';

/** 一张资讯卡的内容。 */
export function NewsList(props: {
  value: NewsPayload;
  t: Translate;
  closed: boolean;
  variant: 'lead' | 'wire';
  compact?: boolean;
}): ReactNode {
  const { value, t, closed, variant } = props;
  const [query, setQuery] = useState('');
  const needle = query.trim().toLowerCase();
  const items = listOf(value.items);
  if (items.length === 0) return <EmptyState t={t} closed={closed} />;
  const filtered = needle ? items.filter(item => [item.title, item.summary].some(text => text.toLowerCase().includes(needle))) : items;
  return (
    <>
      {!props.compact && variant === 'wire' && <ListFilter label={t('filter.news')} t={t} query={query} onChange={setQuery} count={filtered.length} />}
      <ul className={`dsh-invest-market-news is-${variant}`}>
        {filtered.map((item, index) => {
          const lead = variant === 'lead' && index === 0;
          return (
            <li
              key={item.id}
              className={`dsh-invest-market-news-item${lead ? ' is-lead' : ''}`}
            >
              <span className="dsh-invest-market-news-time">
                {item.time.match(/^\d{4}[-/](\d{2}[-/]\d{2})\s+\d{2}:/)?.[1]}{' '}{formatMarketTime(item.time)}
              </span>
              {item.url === undefined ? (
                <span className="dsh-invest-market-news-title">{item.title}</span>
              ) : (
                <a
                  className="dsh-invest-market-news-title"
                  href={item.url}
                  target="_blank"
                  rel="noreferrer noopener"
                >
                  {item.title}
                </a>
              )}
              {(lead || !props.compact) && item.summary && item.summary !== item.title && (
                lead || (needle && item.summary.toLowerCase().includes(needle))
                  ? <p className="dsh-invest-market-news-summary">{item.summary}</p>
                  : <details className="dsh-invest-market-news-details">
                      <summary>{t('news.summary')}</summary>
                      <p className="dsh-invest-market-news-summary">{item.summary}</p>
                    </details>
              )}
            </li>
          );
        })}
      </ul>
    </>
  );
}
