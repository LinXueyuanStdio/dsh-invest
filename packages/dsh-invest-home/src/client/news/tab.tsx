import { StoryMeta, StorySummary } from './story-context.tsx';
import { useEffect, useRef, useState } from 'react';
import type { InvestDataApi } from 'dsh-invest/client/service';
import type { HomeCardData, HomeCardResolved } from '../../shared/cards.ts';
import { CRYPTO_INTERVAL_MS, stories, type Story } from '../../shared/news.ts';
import { dictTranslate } from '../dict.ts';
import { CardErrorState, CardLoadingState } from '../discover/card-state.tsx';
import { useCardData } from '../discover/use-card-data.ts';
import type { InvestHomeTabProps } from '../tab.ts';
import { channels, cryptoFeed, firstPage, identity, merge, pageOf, scene, sections, type Channel, type Section } from './feed.ts';

type Context = { data: InvestDataApi; active: boolean; locale?: string };
type FeedProps = Context & { section: Section; channel: Channel; query: string; secondary?: boolean };

function Status({ state, locale, keyed }: { state: HomeCardData; locale?: string; keyed?: boolean }) {
  if (state.status === 'error') {
    if (keyed && ['not-configured', 'unconfigured', 'not-covered', 'no-source'].includes(state.code)) {
      return <CardErrorState data={{ ...state, message: dictTranslate(locale)('card.brief.configure') }} locale={locale} />;
    }
    return <CardErrorState data={state} locale={locale} />;
  }
  return state.status === 'empty' ? <p role="status">{dictTranslate(locale)('news.empty')}</p>
    : <CardLoadingState locale={locale} />;
}

function Article({ ctx, article }: { ctx: Context; article: string }) {
  const state = useCardData({ ...ctx, resolved: scene('article', { article }) });
  if (state.status !== 'ready') return <Status keyed state={state} locale={ctx.locale} />;
  const row = stories(state.value)[0];
  return <div className="dsh-invest-home-news-body" data-news-article="">
    {row?.code && <small>{row.code}</small>}
    <p>{row?.note || dictTranslate(ctx.locale)('news.empty')}</p>
  </div>;
}

function StoryRow({ ctx, item, topic, open, toggle }: { ctx: Context; item: Story; topic: boolean; open: boolean; toggle: () => void }) {
  const t = dictTranslate(ctx.locale);
  const url = item.url && /^https?:\/\//iu.test(item.url) ? item.url : undefined;
  const date = item.published && Math.abs(item.published) < 8e15 ? new Date(item.published + 28800000).toISOString().slice(0, 16).replace('T', ' ') : item.date;
  const note = item.note?.trim();
  const prefix = '【' + item.name + '】';
  const summary = note?.startsWith(prefix) ? note.slice(prefix.length).trimStart() : note === item.name ? undefined : note;
  return <li className="dsh-invest-home-news-item">
    <StoryMeta date={date} tag={item.code} />
    <div>
      {item.ref ? <button type="button" className="dsh-invest-home-news-title" aria-expanded={open} onClick={toggle}>
        {item.name} <span aria-hidden="true">{open ? '−' : '+'}</span>
      </button> : url ? <a className="dsh-invest-home-news-title" target="_blank" rel="noopener noreferrer" href={url}>{item.name}</a>
        : <strong className="dsh-invest-home-news-title">{item.name}</strong>}
      {item.ref && open ? <>
        <Article ctx={ctx} article={item.ref} />
        {url && <a href={url} target="_blank" rel="noopener noreferrer">{t('news.open')} ↗</a>}
      </> : summary && <StorySummary topic={topic} summary={summary} />}
    </div>
  </li>;
}

// Keep only the first page live. Release each extra subscription after its first usable frame.
function PageRequest({ ctx, target, accept }: {
  ctx: Context; target: HomeCardResolved; accept: (value: unknown) => void;
}) {
  const state = useCardData({ ...ctx, resolved: target });
  const done = useRef(false);
  useEffect(() => {
    if (!ctx.active || done.current || (state.status !== 'ready' && state.status !== 'empty')) return;
    done.current = true;
    accept(state.status === 'ready' ? state.value : undefined);
  }, [ctx.active, state, accept]);
  return state.status === 'ready' || state.status === 'empty' ? null : <Status keyed state={state} locale={ctx.locale} />;
}

function More({ active, load, label }: { active: boolean; load: () => void; label: string }) {
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const node = ref.current;
    if (!node || !active || typeof IntersectionObserver === 'undefined') return;
    let cancelled = false;
    const observer = new IntersectionObserver(entries => {
      if (cancelled || !entries.some(entry => entry.isIntersecting)) return;
      cancelled = true;
      observer.disconnect();
      load();
    }, { rootMargin: '160px 0px' });
    observer.observe(node);
    return () => { cancelled = true; observer.disconnect(); };
  }, [active, load]);
  return <button ref={ref} type="button" className="dsh-invest-home-news-more" onClick={load}>{label}</button>;
}

function Feed(props: FeedProps) {
  const { section, channel, query, data, active, locale, secondary } = props;
  const t = dictTranslate(locale);
  const ctx = { data, active, locale };
  const ref = useRef<HTMLElement>(null);
  const [target, extra] = firstPage(section, channel);
  const crypto = extra !== undefined;
  // Adjacent tabs seed from the scene cache. The second column only subscribes when visible.
  const firstSource = useCardData({
    ...ctx, resolved: target, targetRef: secondary ? ref : undefined,
    minIntervalMs: crypto ? CRYPTO_INTERVAL_MS : undefined,
  });
  const secondSource = useCardData({ ...ctx, resolved: extra, minIntervalMs: CRYPTO_INTERVAL_MS });
  const state = crypto ? cryptoFeed(firstSource, secondSource, t('news.cryptoUnavailable')) : firstSource;
  const missing = crypto && state.status === 'ready'
    ? firstSource.status === 'error' ? 'CoinDesk' : secondSource.status === 'error' ? 'The Block' : undefined
    : undefined;
  const [expanded, expand] = useState<string>();
  const [count, setCount] = useState(12);
  const [history, setHistory] = useState<ReturnType<typeof pageOf>>();
  const [newer, setNewer] = useState<Story[]>([]);
  const [request, setRequest] = useState<{ target: HomeCardResolved; before?: string }>();
  const [noUpdates, setNoUpdates] = useState(false);
  const first = pageOf(section, state.status === 'ready' ? state.value : undefined);
  // A new live frame can overtake the last manual refresh.
  const caughtUp = newer.length > 0 && first.rows.some(row => identity(row) === identity(newer[0]!));
  const all = caughtUp ? merge(first.rows, newer, history?.rows ?? []) : merge(newer, first.rows, history?.rows ?? []);
  const next = history ? history.next : first.next;
  const rows = query ? all.filter(row => [row.name, row.note, row.code].join(' ').toLowerCase().includes(query)) : all;
  const top = all[0];
  function refresh() {
    setNoUpdates(false);
    if (!crypto && section === 'headlines' && top?.cursor && top.published) {
      setRequest({ target: scene('updates', { channel, cursor: top.cursor, published: top.published }) });
      return;
    }
    data.scene.refresh(target.id, target.params);
    if (extra) data.scene.refresh(extra.id, extra.params);
  }
  function more() {
    if (rows.length > count) setCount(count + 12);
    else if (next && !request) setRequest({ before: next, target: section === 'topics'
      ? scene('topics', { cursor: next, limit: 10 }) : scene('headlines', { channel, before: next }) });
  }
  function accept(value: unknown) {
    const page = pageOf(section, value);
    if (request?.before) {
      const advanced = page.next !== request.before && merge(all, page.rows).length > all.length;
      setHistory({ rows: merge(history?.rows ?? [], page.rows), next: advanced ? page.next : undefined });
      setCount(count + 12);
    } else {
      setNewer(merge(page.rows, newer));
      setNoUpdates(page.rows.length === 0);
    }
    setRequest(undefined);
  }
  return <section ref={ref} data-news-feed={section} className="dsh-invest-home-news-feed">
    <header>
      <h3>{crypto ? t('news.crypto') : t(`news.${section}`)}</h3>
      {state.status === 'ready' && <>
        <small>{state.cached || state.stale ? t('news.stale') + ' ' : ''}
          {new Date(state.asOf).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit', hour12: false })}</small>
        <button type="button" disabled={!!request} onClick={refresh}>{t('news.refresh')}</button>
      </>}
    </header>
    {noUpdates && <small role="status">{t('news.none')}</small>}
    {missing && <small role="status">{t('news.sourceUnavailable', { source: missing })}</small>}
    {state.status !== 'ready' ? <Status keyed={!crypto && (section === 'topics' || section === 'headlines')} state={state} locale={locale} /> : <>
      {!rows.length && <p role="status">{t(query ? 'news.noMatch' : 'news.empty')}</p>}
      <ul>{rows.slice(0, count).map(row => {
        const key = identity(row);
        return <StoryRow key={key} ctx={ctx} topic={section === 'topics'} item={row} open={expanded === key} toggle={() => expand(key === expanded ? undefined : key)} />;
      })}</ul>
      {request ? <PageRequest ctx={ctx} target={request.target} accept={accept} />
        : (rows.length > count || next) && <More key={count} active={active && !query} load={more} label={t('news.more')} />}
    </>}
  </section>;
}

export function NewsTab(props: InvestHomeTabProps & { data?: InvestDataApi }) {
  const { data, active, locale } = props;
  const t = dictTranslate(locale);
  const [section, select] = useState<Section>('wire');
  const [channel, choose] = useState<Channel>('a-share');
  const [filter, setFilter] = useState('');
  if (!data?.scene) return <p role="status">{t('news.failed')}</p>;
  const query = filter.trim().toLowerCase();
  const secondary = section === 'lead' ? 'wire' : 'lead';
  const shared = { data, active, locale, channel, query };
  return <div className="dsh-invest-home-news" data-testid="home-news">
    <div className="dsh-invest-home-news-tools">
      <div role="group" aria-label={t('tab.news')}>
        {sections.map(key => <button key={key} type="button" data-news-section={key} aria-pressed={section === key}
          onClick={() => select(key)}>{t(`news.${key}`)}</button>)}
      </div>
      <input type="search" value={filter} onChange={event => setFilter(event.target.value)}
        aria-label={t('news.filter')} placeholder={t('news.filter')} />
    </div>
    {section === 'headlines' && <div className="dsh-invest-home-news-channels" role="group" aria-label={t('news.headlines')}>
      {channels.map(key => <button key={key} type="button" data-news-channel={key} aria-pressed={channel === key}
        onClick={() => choose(key)}>{t(`news.${key}`)}</button>)}
    </div>}
    <div className="dsh-invest-home-news-columns">
      <Feed key={section + channel} {...shared} section={section} />
      <Feed key={'secondary-' + secondary} {...shared} section={secondary} secondary />
    </div>
  </div>;
}
