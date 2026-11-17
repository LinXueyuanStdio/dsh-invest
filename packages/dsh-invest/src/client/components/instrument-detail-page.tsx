/**
 * 「标的详情」页:窄屏整页 / 宽屏右栏共用的一副布局。
 *
 * 与 Vela 侧栏里的 {@link StockDetailPanel} 的关系:**同一份数据面,不同的壳**。
 * 侧栏面板把 tab 条 portal 到 Vela 的 header、跟随图表的活动 cell;这个页面自己
 * 拥有 header(横向切标的 + 搜索)与 tab 条,所以它不依赖 Vela,也不 import 图表库。
 *
 * ## 一条横向的手势,两条键盘路径
 *
 * 手机上的「左右滑动切标的」落在 header 上:pointer 位移超过阈值且横向占优才算数
 * (纵向留给滚动)。桌面/键盘用户走同一组按钮(上一只/下一只),不把动作只藏在
 * 手势里。箭头到两端**回绕**,因为翻自选时最常用的动作是从最后一只回到第一只。
 *
 * ## tab 条吸附
 *
 * header 在滚动容器**外面**,tab 条在滚动容器里面 `position: sticky; top: 0`:
 * 往上滑时 tab 条吸在 header 下沿,继续滑只有内容在动。把 header 也放进滚动容器
 * 会让它和 tab 条一起被顶走,吸住的位置就找不到了。
 *
 * ## 三段的顺序是 盘口 / 资讯 / 简况
 *
 * 与 Vela 侧栏(资讯在前)不同:整页/分栏里第一眼要看的是盘口,资讯是第二屏。
 * 顺序只影响这个页面,不改共享数据的契约。
 *
 * @module dsh-invest/client/components/instrument-detail-page
 */

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactElement } from 'react';
import { ArrowLeft, ChevronLeft, ChevronRight, Search } from 'lucide-react';
import type { DetailSection, DetailResponse, DepthSnapshot, NewsFeed, ProfileDocument } from '../../shared/detail.ts';
import type { InstrumentDetailProps, InstrumentDetailSymbol } from '../invest/types.ts';
import { createDetailApi, DetailClientError, type DetailApi } from '../detail-api.ts';
import { sharedDetailStream, type DetailStream } from '../detail-stream.ts';
import { getShell } from '../shell.ts';
import { registerDetailChartActions } from '../detail-chart-actions.ts';
import { formatAmount, formatPercent, formatPrice, formatVolume } from '../detail-format.ts';
import { InstrumentDetailChart } from './instrument-detail-chart.tsx';
import { DetailSectionBody } from '../detail-section-body.tsx';
import { initialDetailState, parseDetailSymbol, type DetailSectionState } from '../detail-model.ts';

/** tab 顺序与文案(这里的顺序就是这个页面的顺序)。 */
const TABS: readonly DetailSection[] = ['depth', 'news', 'profile'];

const TAB_TEXT: Readonly<Record<DetailSection, { zh: string; en: string }>> = {
  depth: { zh: '盘口', en: 'Depth' },
  news: { zh: '资讯', en: 'News' },
  profile: { zh: '简况', en: 'Profile' },
};

/** 滑动切换的判定阈值(CSS px)。 */
const SWIPE_MIN_PX = 44;

function copy(locale: 'zh' | 'en', zh: string, en: string): string {
  return locale === 'en' ? en : zh;
}

function isSection(value: unknown): value is DetailSection {
  return value === 'depth' || value === 'news' || value === 'profile';
}

function depthOf(state: DetailSectionState): DepthSnapshot | undefined {
  return state.data as DepthSnapshot | undefined;
}

/** 一个 tab 的状态。 */
type States = Record<DetailSection, DetailSectionState>;

/** 组件 props(由服务面类型派生,数据入口除外)。 */
export interface InstrumentDetailPageProps extends InstrumentDetailProps {
  /** 测试/嵌入方可以注入;缺省自己造一个。 */
  readonly api?: DetailApi;
  /** 推送面;缺席时只走首屏 HTTP。 */
  readonly stream?: DetailStream;
}

/** 取当前标的在序列里的位置;不在序列里时 -1。 */
function indexOfSymbol(symbols: readonly InstrumentDetailSymbol[], active: string): number {
  return symbols.findIndex((one) => one.id === active);
}

/** 标题/代码:优先用详情接口返回的,退到主表给的,再退到 id。 */
function identityOf(
  parsed: { venue: string; ticker: string },
  name: string | undefined,
  code: string | undefined,
  symbol: InstrumentDetailSymbol | undefined,
): { name: string; code: string } {
  const ticker = code ?? symbol?.code ?? parsed.ticker;
  const label = name ?? symbol?.name;
  if (label !== undefined && label !== '') return { name: label, code: ticker };
  if (symbol?.name !== undefined && symbol.name !== '') return { name: symbol.name, code: ticker };
  return { name: ticker, code: ticker };
}

/**
 * 带自动推送的页面:核心的服务面用它,子插件不必自己管 DetailStream 的生命周期
 * (单例由 detail-stream 持有,多挂一处也只是多一条订阅)。
 * @param props - 见 {@link InstrumentDetailPageProps}。
 * @returns 页面。
 */
export function InstrumentDetailPageLive(props: InstrumentDetailProps): ReactElement {
  return InstrumentDetailPage({ ...props, stream: sharedDetailStream() });
}

/**
 * 标的详情页。
 * @param props - 见 {@link InstrumentDetailPageProps}。
 * @returns 页面。
 */
export function InstrumentDetailPage(props: InstrumentDetailPageProps): ReactElement {
  const { locale, active, symbols, onSelect, onBack, onSearch, variant = 'split', api, stream } = props;
  const localApi = useMemo(() => api ?? createDetailApi({ locale: () => locale }), [api, locale]);
  const parsed = parseDetailSymbol(active);
  const key = `${parsed.venue}:${parsed.ticker}`;
  const [tab, setTab] = useState<DetailSection>('depth');
  const [states, setStates] = useState<States>(initialDetailState);
  const [reload, setReload] = useState(0);
  const [detailName, setDetailName] = useState<string | undefined>(undefined);
  const [moreLoading, setMoreLoading] = useState(false);
  const flights = useRef<Partial<Record<DetailSection, AbortController | undefined>>>({});
  const swipeOrigin = useRef<{ x: number; y: number } | undefined>(undefined);
  const backRef = useRef<HTMLButtonElement | null>(null);
  const pagerOrigin = useRef<{ x: number; y: number } | undefined>(undefined);
  const [condensed, setCondensed] = useState(false);
  const [slide, setSlide] = useState<'left' | 'right' | undefined>(undefined);
  const [dragX, setDragX] = useState(0);
  const [dragging, setDragging] = useState(false);

  const index = indexOfSymbol(symbols, active);
  const symbol = index < 0 ? undefined : symbols[index];
  const identity = identityOf(parsed, detailName, props.code, symbol);
  const depth = states.depth.status === 'ready' ? depthOf(states.depth) : undefined;
  const price = depth?.last ?? props.price;
  const changePct = depth?.changePct ?? props.changePct;
  const tone = changePct === undefined ? '' : changePct >= 0 ? 'is-up' : 'is-down';

  /** 切到相对位置的标的;两端回绕,空序列不动。 */
  const go = useCallback((delta: number): void => {
    if (symbols.length < 2 || onSelect === undefined) return;
    const from = index < 0 ? 0 : index;
    const next = symbols[(from + delta + symbols.length) % symbols.length];
    if (next !== undefined) onSelect(next.id);
  }, [index, onSelect, symbols]);

  /** 切 tab:点击和 viewpager 共用;方向只决定滑入动画,不改变数据加载语义。 */
  const selectTab = useCallback((next: DetailSection): void => {
    if (next === tab) return;
    setSlide(TABS.indexOf(next) > TABS.indexOf(tab) ? 'left' : 'right');
    setTab(next);
  }, [tab]);

  const moveTab = useCallback((delta: number): void => {
    const at = TABS.indexOf(tab);
    const next = TABS[Math.max(0, Math.min(TABS.length - 1, at + delta))];
    if (next !== undefined && next !== tab) selectTab(next);
  }, [selectTab, tab]);

  const applySuccess = useCallback((section: DetailSection, response: Extract<DetailResponse<unknown>, { ok: true }>): void => {
    setStates((current) => ({
      ...current,
      [section]: {
        status: 'ready',
        data: response.data,
        source: response.source,
        asOf: response.asOf,
        fetchedAt: response.fetchedAt,
        ...(response.stale === true ? { stale: true } : {}),
        ...(section === 'news' && (response.data as NewsFeed).nextCursor !== undefined
          ? { nextCursor: (response.data as NewsFeed).nextCursor }
          : {}),
      },
    }));
    if (section === 'depth') {
      const snapshot = response.data as DepthSnapshot;
      if (snapshot.name !== undefined) setDetailName(snapshot.name);
    } else if (section === 'profile') {
      setDetailName((response.data as ProfileDocument).title);
    }
  }, []);

  const applyFailure = useCallback((section: DetailSection, code: string, message: string, retryable: boolean): void => {
    const empty = code === 'not-covered';
    setStates((current) => ({
      ...current,
      [section]: empty
        ? { status: 'empty', message }
        : { status: 'error', code, message, retryable },
    }));
  }, []);

  // 换标的后不能残留上一只票的内容:清三个 tab,并中止在飞的请求。
  useEffect(() => {
    setStates(initialDetailState());
    setDetailName(undefined);
    for (const controller of Object.values(flights.current)) controller?.abort();
    flights.current = {};
  }, [key]);

  // 首屏/切 tab 的一次读取。每次切 tab 都重新读 —— 详情页的来回切换不频繁,
  // 用一个会过期的缓存换「切回来看到旧价」不划算。
  useEffect(() => {
    if (parsed.venue === '' || parsed.ticker === '') {
      setStates((current) => ({
        ...current,
        [tab]: { status: 'empty', message: copy(locale, '无法解析标的。', 'Cannot resolve the instrument.') },
      }));
      return undefined;
    }
    const controller = new AbortController();
    flights.current[tab]?.abort();
    flights.current[tab] = controller;
    setStates((current) => ({ ...current, [tab]: { status: 'loading' } }));
    const query = { venue: parsed.venue, ticker: parsed.ticker, locale, signal: controller.signal };
    void (async () => {
      try {
        const response = tab === 'news'
          ? await localApi.news({ ...query, limit: 20 })
          : tab === 'profile'
            ? await localApi.profile(query)
            : await localApi.depth(query);
        if (controller.signal.aborted) return;
        if (response.ok === true) applySuccess(tab, response);
        else applyFailure(tab, response.code, response.message, response.retryable);
      } catch (error) {
        if (controller.signal.aborted) return;
        const code = error instanceof DetailClientError ? error.code : 'upstream-error';
        const retryable = error instanceof DetailClientError ? error.retryable : true;
        const message = error instanceof Error ? error.message : String(error);
        applyFailure(tab, code, message, retryable);
      } finally {
        if (flights.current[tab] === controller) flights.current[tab] = undefined;
      }
    })();
    return () => {
      if (flights.current[tab] === controller) controller.abort();
    };
  }, [applyFailure, applySuccess, key, locale, localApi, parsed.ticker, parsed.venue, reload, tab]);

  // 自动推送:只订阅当前 tab;连接断开由 DetailStream 自己退避重连。
  useEffect(() => {
    if (stream === undefined || parsed.venue === '' || parsed.ticker === '') return undefined;
    return stream.subscribe(
      { venue: parsed.venue, ticker: parsed.ticker, section: tab, locale },
      (response) => {
        if (response.ok === true) applySuccess(tab, response);
        else applyFailure(tab, response.code, response.message, response.retryable);
      },
      (code, message) => { applyFailure(tab, code, message, true); },
    );
  }, [applyFailure, applySuccess, locale, parsed.ticker, parsed.venue, stream, tab]);

  // 卸载时中止全部在飞请求。
  useEffect(() => () => {
    for (const controller of Object.values(flights.current)) controller?.abort();
  }, []);

  // 整页详情是「压到列表上面的一页」:焦点先落在返回,读屏/键盘立刻知道怎么回去。
  // 只在 mount 时做 —— 父组件每次渲染都会传一个新的 onBack,按依赖跑会反复抢焦点。
  useEffect(() => {
    backRef.current?.focus();
  }, []);

  // 滑动/点击切 tab 后清掉方向标记,下一次同一方向才能重新触发动画。
  useEffect(() => {
    if (slide === undefined) return undefined;
    const timer = setTimeout(() => { setSlide(undefined); }, 240);
    return () => { clearTimeout(timer); };
  }, [slide]);

  // detail.chart.* 动作:详情页打开时注册,关闭时注销。图表句柄由详情图组件提供。
  useEffect(() => {
    const actions = getShell()?.actions;
    if (actions === undefined) return undefined;
    return registerDetailChartActions(actions);
  }, []);

  const retry = (): void => { setReload((value) => value + 1); };

  const loadMore = async (): Promise<void> => {
    const feed = states.news.data as NewsFeed | undefined;
    const cursor = states.news.nextCursor;
    if (feed === undefined || cursor === undefined || moreLoading) return;
    setMoreLoading(true);
    try {
      const response = await localApi.news({
        venue: parsed.venue,
        ticker: parsed.ticker,
        locale,
        limit: 20,
        cursor,
      });
      if (response.ok !== true) {
        applyFailure('news', response.code, response.message, response.retryable);
        return;
      }
      setStates((current) => {
        const previous = current.news.data as NewsFeed | undefined;
        if (previous === undefined) return current;
        return {
          ...current,
          news: {
            ...current.news,
            data: {
              items: [...previous.items, ...response.data.items],
              ...(response.data.nextCursor === undefined ? {} : { nextCursor: response.data.nextCursor }),
            },
            nextCursor: response.data.nextCursor,
          },
        };
      });
    } catch (error) {
      const code = error instanceof DetailClientError ? error.code : 'upstream-error';
      const retryable = error instanceof DetailClientError ? error.retryable : true;
      const message = error instanceof Error ? error.message : String(error);
      applyFailure('news', code, message, retryable);
    } finally {
      setMoreLoading(false);
    }
  };

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>): void => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    swipeOrigin.current = { x: event.clientX, y: event.clientY };
  };
  const onPointerUp = (event: ReactPointerEvent<HTMLDivElement>): void => {
    const origin = swipeOrigin.current;
    swipeOrigin.current = undefined;
    if (origin === undefined) return;
    const dx = event.clientX - origin.x;
    const dy = event.clientY - origin.y;
    // 纵向手势留给滚动:横向必须明显占优,才不是在斜着滚页面。
    if (Math.abs(dx) < SWIPE_MIN_PX || Math.abs(dx) <= Math.abs(dy)) return;
    go(dx > 0 ? -1 : 1);
  };

  const style = {
    ...(props.upColor === undefined ? {} : { '--dsh-detail-up': props.upColor }),
    ...(props.downColor === undefined ? {} : { '--dsh-detail-down': props.downColor }),
  } as CSSProperties;

  const summaryFacts: ReadonlyArray<{ key: string; label: string; value: string }> = depth === undefined
    ? []
    : [
      { key: 'open', label: copy(locale, '今开', 'Open'), value: formatPrice(depth.open) },
      { key: 'high', label: copy(locale, '最高', 'High'), value: formatPrice(depth.high) },
      { key: 'low', label: copy(locale, '最低', 'Low'), value: formatPrice(depth.low) },
      { key: 'prevClose', label: copy(locale, '昨收', 'Prev close'), value: formatPrice(depth.prevClose) },
      { key: 'volume', label: copy(locale, '成交量', 'Volume'), value: formatVolume(depth.volume) },
      { key: 'turnover', label: copy(locale, '成交额', 'Turnover'), value: formatAmount(depth.turnover) },
    ];

  return (
    <section
      className={`dsh-invest-instrument-detail is-${variant}`}
      data-testid="instrument-detail-page"
      data-symbol={active}
      data-variant={variant}
      data-tab={tab}
      data-condensed={condensed ? 'true' : 'false'}
      style={style}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || onBack === undefined) return;
        event.preventDefault();
        onBack();
      }}
    >
      <header className="dsh-invest-instrument-header" data-testid="instrument-detail-header">
        {onBack === undefined ? null : (
          <button
            type="button"
            ref={backRef}
            className="dsh-invest-instrument-icon-button"
            data-testid="instrument-detail-back"
            aria-label={copy(locale, '返回自选', 'Back to watchlist')}
            title={copy(locale, '返回自选', 'Back to watchlist')}
            onClick={onBack}
          >
            <ArrowLeft size={18} strokeWidth={1.8} aria-hidden="true" />
          </button>
        )}
        <div
          className="dsh-invest-instrument-switcher"
          data-testid="instrument-detail-switcher"
          onPointerDown={onPointerDown}
          onPointerUp={onPointerUp}
          onPointerCancel={() => { swipeOrigin.current = undefined; }}
        >
          <button
            type="button"
            className="dsh-invest-instrument-arrow"
            data-testid="instrument-detail-prev"
            aria-label={copy(locale, '上一个标的', 'Previous instrument')}
            title={copy(locale, '上一个标的', 'Previous instrument')}
            disabled={symbols.length < 2}
            onClick={() => { go(-1); }}
          >
            <ChevronLeft size={18} strokeWidth={1.8} aria-hidden="true" />
          </button>
          <div className="dsh-invest-instrument-identity" data-testid="instrument-detail-identity">
            <strong className="dsh-invest-instrument-name" title={identity.name}>{identity.name}</strong>
            <span className={`dsh-invest-instrument-meta${condensed ? ' is-condensed' : ''}`}>
              {condensed && price !== undefined ? (
                <span className={`dsh-invest-instrument-header-quote ${tone}`} data-testid="instrument-detail-header-quote">
                  <strong>{formatPrice(price)}</strong>
                  <span>{formatPercent(changePct)}</span>
                </span>
              ) : (
                <>
                  <span className="dsh-invest-instrument-code">{identity.code}</span>
                  {parsed.venue === '' ? null : <span className="dsh-invest-instrument-venue">{parsed.venue.toUpperCase()}</span>}
                  {symbols.length > 1 ? (
                    <span className="dsh-invest-instrument-position" data-testid="instrument-detail-position">
                      {`${(index < 0 ? 0 : index) + 1} / ${symbols.length}`}
                    </span>
                  ) : null}
                </>
              )}
            </span>
          </div>
          <button
            type="button"
            className="dsh-invest-instrument-arrow"
            data-testid="instrument-detail-next"
            aria-label={copy(locale, '下一个标的', 'Next instrument')}
            title={copy(locale, '下一个标的', 'Next instrument')}
            disabled={symbols.length < 2}
            onClick={() => { go(1); }}
          >
            <ChevronRight size={18} strokeWidth={1.8} aria-hidden="true" />
          </button>
        </div>
        {onSearch === undefined ? null : (
          <button
            type="button"
            className="dsh-invest-instrument-icon-button"
            data-testid="instrument-detail-search"
            aria-label={copy(locale, '搜索标的', 'Search instruments')}
            title={copy(locale, '搜索标的', 'Search instruments')}
            onClick={onSearch}
          >
            <Search size={18} strokeWidth={1.8} aria-hidden="true" />
          </button>
        )}
      </header>

      <div
        className="dsh-invest-instrument-scroll"
        data-testid="instrument-detail-scroll"
        onScroll={(event) => {
          const next = event.currentTarget.scrollTop > 24;
          setCondensed((current) => (current === next ? current : next));
        }}
      >
        <div className="dsh-invest-instrument-quote">
          <div className={`dsh-invest-instrument-price ${tone}`} data-testid="instrument-detail-price">
            <strong>{price === undefined ? '—' : formatPrice(price)}</strong>
            <span>{formatPercent(changePct)}</span>
          </div>
          {summaryFacts.length === 0 ? null : (
            <dl className="dsh-invest-instrument-facts" data-testid="instrument-detail-facts">
              {summaryFacts.map((fact) => (
                <div className="dsh-invest-instrument-fact" key={fact.key}>
                  <dt>{fact.label}</dt>
                  <dd>{fact.value}</dd>
                </div>
              ))}
            </dl>
          )}
        </div>

        <InstrumentDetailChart
          symbol={active}
          locale={locale}
          {...(props.upColor === undefined ? {} : { upColor: props.upColor })}
          {...(props.downColor === undefined ? {} : { downColor: props.downColor })}
          mobile={variant === 'full'}
          onSymbolChange={async (next) => {
            if (onSelect === undefined) throw new Error('详情页没有标的切换入口');
            const raw = next.trim();
            const lower = raw.toLowerCase();
            const match = symbols.find((one) => one.id.toLowerCase() === lower)
              ?? symbols.find((one) => one.code?.toLowerCase() === lower)
              ?? symbols.find((one) => one.id.toLowerCase().endsWith(`:${lower}`));
            if (match === undefined) throw new Error(`自选里没有 ${next}`);
            onSelect(match.id);
          }}
        />

        <div
          className="dsh-invest-instrument-tabs"
          role="tablist"
          aria-label={copy(locale, '标的详情', 'Instrument details')}
          data-testid="instrument-detail-tabs"
          onKeyDown={(event) => {
            const at = TABS.indexOf(tab);
            if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
              event.preventDefault();
              const delta = event.key === 'ArrowRight' ? 1 : -1;
              const next = TABS[(at + delta + TABS.length) % TABS.length]!;
              selectTab(next);
            }
          }}
        >
          {TABS.map((id) => (
            <button
              key={id}
              type="button"
              role="tab"
              id={`dsh-invest-instrument-tab-${id}`}
              className="dsh-invest-instrument-tab"
              data-testid={`instrument-detail-tab-${id}`}
              aria-selected={id === tab ? 'true' : 'false'}
              aria-controls={`dsh-invest-instrument-panel-${id}`}
              tabIndex={id === tab ? 0 : -1}
              onClick={() => { if (isSection(id)) selectTab(id); }}
            >
              {TAB_TEXT[id][locale]}
            </button>
          ))}
        </div>

        <div
          className="dsh-invest-instrument-body"
          id={`dsh-invest-instrument-panel-${tab}`}
          role="tabpanel"
          aria-labelledby={`dsh-invest-instrument-tab-${tab}`}
          data-testid="instrument-detail-body"
          data-slide={slide}
          style={dragging ? { transform: `translateX(${Math.round(dragX * 0.32)}px)` } : undefined}
          onPointerDown={(event) => {
            if (event.pointerType === 'mouse' && event.button !== 0) return;
            const target = event.target;
            if (target instanceof Element && target.closest('button, a, input, textarea, select, [role="button"], [role="menuitem"]') !== null) return;
            pagerOrigin.current = { x: event.clientX, y: event.clientY };
          }}
          onPointerMove={(event) => {
            const origin = pagerOrigin.current;
            if (origin === undefined) return;
            const dx = event.clientX - origin.x;
            const dy = event.clientY - origin.y;
            if (!dragging) {
              if (Math.abs(dx) < 10 || Math.abs(dx) <= Math.abs(dy)) return;
              setDragging(true);
            }
            setDragX(dx);
          }}
          onPointerUp={(event) => {
            const origin = pagerOrigin.current;
            pagerOrigin.current = undefined;
            const dx = origin === undefined ? 0 : event.clientX - origin.x;
            const dy = origin === undefined ? 0 : event.clientY - origin.y;
            setDragging(false);
            setDragX(0);
            if (Math.abs(dx) < SWIPE_MIN_PX || Math.abs(dx) <= Math.abs(dy)) return;
            moveTab(dx < 0 ? 1 : -1);
          }}
          onPointerCancel={() => {
            pagerOrigin.current = undefined;
            setDragging(false);
            setDragX(0);
          }}
        >
          {DetailSectionBody({
            tab,
            state: states[tab],
            locale,
            onRetry: retry,
            onMore: () => { void loadMore(); },
          })}
          {moreLoading ? (
            <div className="dsh-invest-instrument-hint" role="status" data-testid="instrument-detail-more-loading">
              {copy(locale, '正在加载…', 'Loading…')}
            </div>
          ) : null}
        </div>
      </div>
    </section>
  );
}
