import { StoryMeta, StorySummary } from './story-context.tsx';
import { useEffect, useRef, useState } from 'react';
import type { InvestDataApi } from 'dsh-invest/client/service';
import type { HomeCardData, HomeCardResolved } from '../../shared/cards.ts';
import { CRYPTO_INTERVAL_MS, stories, type Story } from '../../shared/news.ts';
import { dictTranslate } from '../dict.ts';
import { CardErrorState, CardLoadingState } from '../discover/card-state.tsx';
import { TabHeading, TabSceneSource, useHomeSources } from '../discover/scene-sources.tsx';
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

function sourceOf(state: HomeCardData) {
  return state.status === 'ready' || state.status === 'empty' ? state.source : undefined;
}

function needsKey(state: HomeCardData) {
  return state.status === 'error' && state.code === 'unconfigured';
}

function sourceStatus(state: HomeCardData, locale?: string, missing?: string) {
  const t = dictTranslate(locale);
  if (state.status === 'loading') return { label: t('card.loading') };
  if (state.status === 'error' && !needsKey(state)) {
    return {
      label: t('card.failed'),
      title: missing ? t('news.sourceUnavailable', { source: missing }) : state.message,
      retry: state.retry,
    };
  }
  if (state.status === 'ready' && (state.cached || state.stale)) {
    const time = new Date(state.asOf).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit', hour12: false });
    return {
      label: state.cached ? t('card.cached') : t('card.staleShort'),
      title: t('news.stale') + ' ' + time,
      retry: state.retry,
    };
  }
  return undefined;
}

function Article({ ctx, article }: { ctx: Context; article: string }) {
  const target = scene('article', { article });
  const state = useCardData({ ...ctx, resolved: target });
  const t = dictTranslate(ctx.locale);
  const sources = useHomeSources(target, sourceOf(state), needsKey(state), ctx.locale, t('news.article'));
  const row = state.status === 'ready' ? stories(state.value)[0] : undefined;
  return <div {...sources.events} className="dsh-invest-home-news-body" data-news-article="">
    <div className="dsh-invest-home-news-byline">
      <TabHeading status={sourceStatus(state, ctx.locale)} locale={ctx.locale}>
        <small>{row?.code || t('news.article')}</small>
      </TabHeading>
      {sources.badge}
    </div>
    {sources.menu}
    {sources.setup ?? (state.status === 'ready' ? <p>{row?.note || t('news.empty')}</p>
      : <Status keyed state={state} locale={ctx.locale} />)}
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
  ctx: Context; target: HomeCardResolved; accept: (value: unknown, source?: string) => void;
}) {
  const state = useCardData({ ...ctx, resolved: target });
  const done = useRef(false);
  useEffect(() => {
    if (!ctx.active || done.current || (state.status !== 'ready' && state.status !== 'empty')) return;
    done.current = true;
    accept(state.status === 'ready' ? state.value : undefined, state.source);
  }, [ctx.active, state, accept]);
  if (needsKey(state)) return <TabSceneSource scene={target.id} params={target.params ?? {}}
    title={dictTranslate(ctx.locale)('news.more')} locale={ctx.locale} unconfigured />;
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
  const title = crypto ? t('news.crypto') : t(`news.${section}`);
  const source = sourceOf(firstSource);
  const primary = useHomeSources(target, source, needsKey(firstSource), locale, crypto ? t('source.coindesk') : title);
  const partner = useHomeSources(extra, sourceOf(secondSource), needsKey(secondSource), locale, t('source.theblock'));
  const state = crypto ? cryptoFeed(firstSource, secondSource, t('news.cryptoUnavailable')) : firstSource;
  const primaryStatus = sourceStatus(firstSource, locale, crypto ? 'CoinDesk' : undefined);
  const partnerStatus = crypto ? sourceStatus(secondSource, locale, 'The Block') : undefined;
  // 双源共用一个标题，只重试有问题的订阅。
  const status = primaryStatus?.retry && partnerStatus?.retry
    ? { ...primaryStatus, retry: () => { primaryStatus.retry?.(); partnerStatus.retry?.(); } }
    : partnerStatus?.retry ? partnerStatus : primaryStatus ?? partnerStatus;
  const [expanded, expand] = useState<string>();
  const [count, setCount] = useState(12);
  const [history, setHistory] = useState<ReturnType<typeof pageOf>>();
  const [newer, setNewer] = useState<Story[]>([]);
  const [request, setRequest] = useState<{ target: HomeCardResolved; before?: string }>();
  const [noUpdates, setNoUpdates] = useState(false);
  const [updates, setUpdates] = useState<{ target: HomeCardResolved; source: string }>();
  // 游标只属于原始供数源。切源后不能继续用旧游标翻页，也不能混入已加载的旧行。
  const [previous, remember] = useState(source);
  if (source !== previous) {
    remember(source);
    setRequest(undefined);
    setHistory(undefined);
    setUpdates(undefined);
    setNewer([]);
    setNoUpdates(false);
    setCount(12);
    expand(undefined);
  }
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
  function accept(value: unknown, pageSource?: string) {
    const page = pageOf(section, value);
    if (request?.before) {
      const advanced = page.next !== request.before && merge(all, page.rows).length > all.length;
      setHistory({ rows: merge(history?.rows ?? [], page.rows), next: advanced ? page.next : undefined });
      setCount(count + 12);
    } else {
      if (request && pageSource) setUpdates({ target: request.target, source: pageSource });
      setNewer(merge(page.rows, newer));
      setNoUpdates(page.rows.length === 0);
    }
    setRequest(undefined);
  }
  return <section {...primary.events} ref={ref} data-news-feed={section} className="dsh-invest-home-news-feed">
    <header>
      <TabHeading status={status} locale={locale}><h3>{title}</h3></TabHeading>
      {state.status === 'ready' &&
        <button type="button" disabled={!!request} onClick={refresh}>{t('news.refresh')}</button>}
      {primary.badge}
      {extra && <span {...partner.events}>{partner.badge}{partner.menu}</span>}
    </header>
    {primary.menu}
    {primary.setup}
    {partner.setup}
    {updates && <TabSceneSource scene={updates.target.id} params={updates.target.params ?? {}}
      source={updates.source} title={t('news.updates')} locale={locale} />}
    {noUpdates && <small role="status" className="dsh-invest-home-sr">{t('news.none')}</small>}
    {state.status !== 'ready' ? (primary.setup || partner.setup ? null : <Status keyed={!crypto && (section === 'topics' || section === 'headlines')} state={state} locale={locale} />) : <>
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
