/**
 * 行情页：全球资产、A 股指数、市场脉搏、排行、板块热点与资讯。
 *
 * 页面**不取数**：每个分区订阅一条 dataset，数据由已安装的 provider 经核心的
 * WS Hub 推来。所以这里没有 `fetch`、没有轮询、没有第二份缓存（缓存由
 * `dataset-cache` 负责，只在重开时先把上一帧画出来）。
 *
 * ## 每个分区按自己的内容排版，不共用一张卡
 *
 * 行情页最容易变成「标题 + 灰盒子 × N」：九条 dataset 各自一块同款卡片，读者
 * 只能靠标题分辨它们。这里的做法是让**版式本身携带信息**：
 *  · 全球市场是一条横向报价带（七格同构，扫读世界）；
 *  · 指数是带分时面积图的卡片（形状 + 报价在同一格里，分时不再单独占一节）；
 *  · 脉搏的左半是红绿对峙的涨跌家数条，右半是日频成交额柱；
 *  · 排行是带名次徽标的榜单，板块热点用行内热度条表示幅度；
 *  · 资讯把头条做成导语式（第一条带摘要），快讯做成带时间轴的一列。
 *
 * 九条订阅各自独立：一条失败只坏一个分区，页面其余部分照常；重试也只重订阅
 * 那一条（头部的一键刷新会重订阅全部）。
 *
 * 每个分区都有可断言的**完整状态面**：
 *  · loading（只在该分区从未有过任何数据时出现）
 *  · live（正在收推送）
 *  · cached / stale（上次看到的值，或断线后的旧值）
 *  · empty（上游确实没有数据）
 *  · closed（A 股非交易时段：休市 / 午间休市 / 未开盘）
 *  · unavailable（某个标的这一帧不在载荷里）
 *  · error（可重试的失败说明）
 *
 * @module dsh-invest-market/client/components/market-surface
 */

import {
  useCallback,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { RefreshCw } from 'lucide-react';
import type { InvestDataApi } from 'dsh-invest/client/service';
import {
  boundTranslate,
  DEFAULT_LOCALE,
  NAMESPACE,
  type LocaleSource,
  type Translate,
} from '../i18n.ts';
import {
  formatAmount,
  formatClock,
  formatCount,
  formatDay,
  formatMarketTime,
  formatPct,
  formatPrice,
  toneOf,
  type Tone,
} from '../format.ts';
import { defaultDatasetCache, type DatasetCache } from '../dataset-cache.ts';
import { useDataset, type DatasetState } from '../use-dataset.ts';
import { isQuietPhase, resolveMarketPhase } from '../market-phase.ts';
import { INDEX_TICKERS } from '../instrument-link.ts';
import type {
  GlobalAssetId,
  GlobalPayload,
  GlobalQuote,
  HotspotGroup,
  HotspotsPayload,
  IndexId,
  IndexQuotesPayload,
  IndexQuote,
  MarketBreadth,
  MarketStatus,
  MoverRow,
  MoverSection,
  MoversPayload,
  NewsPayload,
  TrendsPayload,
  TurnoverPayload,
} from '../market-data.ts';
import { Sparkline } from './sparkline.tsx';

/** 页面 props。 */
export interface MarketSurfaceProps {
  /** 浏览器数据面（只有推送）。 */
  readonly data: InvestDataApi;
  /** 语言面；晚到时页面自己重渲染。 */
  readonly localeSource: LocaleSource;
  /** 整页都没有数据时的「让引导看看数据源」。 */
  readonly onRestartGuide?: () => void;
  /** 快照缓存；缺省用页面级单例，测试注入内存替身。 */
  readonly cache?: DatasetCache;
  /** 时钟（测试注入）；缺省 `Date.now`。 */
  readonly now?: () => number;
  /** 打开标的详情；缺省时卡片/行不可点（没有详情能力的旧宿主）。 */
  readonly onOpenInstrument?: (target: OpenInstrumentTarget) => void;
}

/** 一次「打开标的详情」的请求。 */
export interface OpenInstrumentTarget {
  /** `venue:ticker`。 */
  readonly instrumentId: string;
  /** 显式模板：指数页用 `index`，个股用 `stock`。 */
  readonly template?: string;
  /** 模板判定用的类别（字符串，避免把核心的 AssetClass 类型带进子插件）。 */
  readonly assetClass?: string;
  readonly name?: string;
  readonly price?: number;
  readonly changePct?: number;
}

/** 固定七个全球资产的展示顺序。 */
const GLOBAL_IDS: readonly GlobalAssetId[] = [
  'sse', 'hangSeng', 'nasdaq', 'kospi', 'nikkei', 'brent', 'newYorkGold',
];

/** 每个全球资产所在市场的时区：判断「这条报价是不是今天的」只看当地日期。 */
const GLOBAL_ZONES: Readonly<Record<GlobalAssetId, string>> = {
  sse: 'Asia/Shanghai',
  hangSeng: 'Asia/Hong_Kong',
  nasdaq: 'America/New_York',
  kospi: 'Asia/Seoul',
  nikkei: 'Asia/Tokyo',
  brent: 'Europe/London',
  newYorkGold: 'America/New_York',
};

/** 当地日期 `YYYY-MM-DD`。 */
function localDate(now: number, zone: string): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(now));
}

/**
 * 这条全球报价是不是「今天」的。
 *
 * 新浪的时间戳不保证是交易所当地时钟还是北京时间，所以两个日期任一与报价日期相同
 * 就算今天 —— 宁可少标一次休市，也不要把刚收盘那几小时标成休市。两个都不是今天，
 * 才说明这条报价至少隔了一个交易日：该说「休市」，而不是把昨天的价格冒充成刚取到的。
 * 没有 `marketTime` 的旧载荷不猜。
 * @param quote - 一条全球报价。
 * @param now - 当前时刻。
 * @returns 已知来源日期时给 true/false；没有时间戳时 undefined。
 */
function quoteFromToday(quote: GlobalQuote, now: number): boolean | undefined {
  if (typeof quote.marketTime !== 'string' || quote.marketTime.length < 10) return undefined;
  const date = quote.marketTime.slice(0, 10);
  return date === localDate(now, GLOBAL_ZONES[quote.id])
    || date === localDate(now, 'Asia/Shanghai');
}

/** 四个 A 股指数的展示顺序。 */
const INDEX_IDS: readonly IndexId[] = ['sse', 'szse', 'chinext', 'star50'];

/** 四张个股榜。 */
const MOVER_SECTIONS: readonly MoverSection[] = ['gainers', 'losers', 'netInflow', 'netOutflow'];

/** 榜单的方向色：涨幅与净流入用涨色，跌幅与净流出用跌色。 */
const MOVER_TONE: Readonly<Record<MoverSection, Tone>> = {
  gainers: 'up',
  losers: 'down',
  netInflow: 'up',
  netOutflow: 'down',
};

/** 两组板块热点。 */
const HOTSPOT_GROUPS: readonly HotspotGroup[] = ['industry', 'concept'];

/** 每张 dataset 的参数（对象在模块级固定，避免每次渲染重订阅）。 */
const TURNOVER_PARAMS = Object.freeze({ limit: 5 });
const MOVERS_PARAMS = Object.freeze({ limit: 5 });
const HOTSPOTS_PARAMS = Object.freeze({ limit: 5 });
const HEADLINES_PARAMS = Object.freeze({ limit: 10 });
const FLASH_PARAMS = Object.freeze({ limit: 10 });

/** 状态条的色调。 */
type ChipTone = 'loading' | 'live' | 'cached' | 'stale' | 'empty' | 'closed' | 'error';

/** 一个状态条。 */
interface ChipSpec {
  readonly tone: ChipTone;
  readonly label: string;
  readonly title?: string;
}

/** 当前语言 + 翻译函数。 */
function useLocale(source: LocaleSource): { t: Translate; locale: string } {
  const face = useSyncExternalStore(source.subscribe, source.getSnapshot, source.getSnapshot);
  const active = face?.getSnapshot().active ?? DEFAULT_LOCALE;
  return { t: boundTranslate(face, NAMESPACE), locale: active };
}

/** 把未知值收窄成数组；缓存/旧 provider 的形状不认时按空处理。 */
function listOf<T>(value: readonly T[] | undefined): readonly T[] {
  return Array.isArray(value) ? value : [];
}

/** 是合法的交易状态吗（缓存里可能是旧形状）。 */
function isMarketStatus(value: unknown): value is MarketStatus {
  return value === 'preopen' || value === 'auction' || value === 'trading'
    || value === 'break' || value === 'closed';
}

/** 最近一次数据时间（只看 ready 的分区）。 */
function latestAsOf(states: readonly DatasetState<unknown>[]): number | undefined {
  let latest: number | undefined;
  for (const state of states) {
    if (state.status !== 'ready') continue;
    latest = latest === undefined ? state.asOf : Math.max(latest, state.asOf);
  }
  return latest;
}

/** 有没有分区自报「旧数据」（缓存帧也算旧）。 */
function anyStale(states: readonly DatasetState<unknown>[]): boolean {
  return states.some((state) => state.status === 'ready' && state.stale);
}

/** 所有已经画出数据的分区是不是都还停在缓存帧上。 */
function allCached(states: readonly DatasetState<unknown>[]): boolean {
  const ready = states.filter((state) => state.status === 'ready');
  return ready.length > 0 && ready.every((state) => state.status === 'ready' && state.cached);
}

/** 方向 class。 */
function toneClass(tone: Tone): string {
  return `is-${tone}`;
}

/** 已知错误码的人类说明；未知码才显示原始 message。 */
const ERROR_CODES = new Set([
  'rate-limited', 'not-covered', 'upstream-error', 'timeout', 'down', 'bad-request', 'unknown',
]);

/** 把 dataset 错误码折成一句人话；原始 message 只进 title（诊断用）。 */
function errorText(t: Translate, code: string, message: string): string {
  return ERROR_CODES.has(code) ? t(`error.${code}`) : message;
}

/** 一条状态条。 */
function Chip({ spec }: { spec: ChipSpec }): ReactNode {
  return (
    <span className={`dsh-invest-market-chip is-${spec.tone}`} title={spec.title}>
      {spec.label}
    </span>
  );
}

/** 非交易时段的阶段条；交易中/集合竞价不占位置。 */
function phaseChip(t: Translate, phase: MarketStatus): ChipSpec | undefined {
  if (!isQuietPhase(phase)) return undefined;
  if (phase === 'closed') return { tone: 'closed', label: t('state.closed') };
  if (phase === 'break') return { tone: 'closed', label: t('status.break') };
  if (phase === 'preopen') return { tone: 'closed', label: t('status.preopen') };
  return undefined;
}

/**
 * 数据态条：loading / cached / stale / empty / error。
 *
 * 实时（live）不挂条 —— 页面头部已经写着「交易中」，每个分区再挂一个「实时」
 * 只会把真正需要被看见的旧数据/休市挤掉。休市同理：它是整个市场的一件事，
 * 只在页头说一次，不在每个分区重复。
 */
function dataChip<T>(
  t: Translate,
  state: DatasetState<T>,
  locale: string,
): ChipSpec | undefined {
  switch (state.status) {
    case 'loading':
      return { tone: 'loading', label: t('state.loading') };
    case 'error':
      return { tone: 'error', label: t('state.error'), title: state.message };
    case 'empty':
      return { tone: 'empty', label: t('state.empty') };
    case 'ready':
      if (state.cached) {
        return {
          tone: 'cached',
          label: t('state.cached'),
          title: t('state.cachedHint', { time: formatClock(state.asOf, locale) }),
        };
      }
      if (state.stale) return { tone: 'stale', label: t('state.staleChip'), title: t('state.stale') };
      return undefined;
  }
}

/** 把可选的数据态条折成数组（Card / Section 都接受空数组）。 */
function maybeChip(spec: ChipSpec | undefined): readonly ChipSpec[] {
  return spec === undefined ? [] : [spec];
}

/** 一段可重试的失败说明。 */
function RetryNotice({ t, retry }: { t: Translate; retry: () => void }): ReactNode {
  return (
    <div className="dsh-invest-market-notice" role="alert">
      <span className="dsh-invest-market-notice-text">{t('state.error')}</span>
      <button type="button" className="dsh-invest-market-text-button" onClick={retry}>
        {t('state.retry')}
      </button>
    </div>
  );
}

/** 骨架行。 */
function SkeletonRows({ rows = 3 }: { rows?: number }): ReactNode {
  return (
    <div className="dsh-invest-market-skeleton-rows" aria-hidden="true">
      {Array.from({ length: rows }, (_, index) => (
        <span key={index} className="dsh-invest-market-skeleton-row" />
      ))}
    </div>
  );
}

/** 空态：可读的标题 + 一句解释（休市时解释换掉，标题仍是「暂无数据」）。 */
function EmptyState({ t, closed }: { t: Translate; closed: boolean }): ReactNode {
  return (
    <div className="dsh-invest-market-empty" role="status">
      <strong className="dsh-invest-market-empty-title">{t('state.empty')}</strong>
      <span className="dsh-invest-market-empty-detail">
        {closed ? t('state.emptyClosed') : t('state.emptyHint')}
      </span>
    </div>
  );
}

/** 一个分区的数据态外壳。 */
function SectionBody<T>(props: {
  readonly state: DatasetState<T>;
  readonly t: Translate;
  readonly closed: boolean;
  readonly skeleton?: ReactNode;
  readonly children: (value: T) => ReactNode;
}): ReactNode {
  const { state, t, closed, skeleton, children } = props;
  if (state.status === 'loading') {
    return (
      <div className="dsh-invest-market-loading" aria-busy="true" aria-label={t('state.loading')}>
        <span className="dsh-invest-market-sr-only">{t('state.loading')}</span>
        {skeleton ?? <SkeletonRows />}
      </div>
    );
  }
  if (state.status === 'error') {
    return (
      <div className="dsh-invest-market-notice" role="alert" title={state.message}>
        <span className="dsh-invest-market-notice-text">{t('state.error')}</span>
        <span className="dsh-invest-market-notice-detail">{errorText(t, state.code, state.message)}</span>
        <button type="button" className="dsh-invest-market-text-button" onClick={state.retry}>
          {t('state.retry')}
        </button>
      </div>
    );
  }
  if (state.status === 'empty') {
    return <EmptyState t={t} closed={closed} />;
  }
  return <>{children(state.value)}</>;
}

/**
 * 一个顶层分区。
 *
 * 标题后面拖一条细线到状态条：它把「这一节叫什么」和「这一节的状态」拉成一行，
 * 代替原来每节一张带边框的卡片 —— 分区之间的分隔靠留白与细线，不靠叠盒子。
 */
function Section(props: {
  readonly kind: string;
  readonly title: string;
  readonly chips?: readonly ChipSpec[];
  readonly retry?: { readonly label: string; readonly onClick: () => void };
  readonly children: ReactNode;
}): ReactNode {
  const chips = props.chips ?? [];
  return (
    <section
      className="dsh-invest-market-section"
      data-section={props.kind}
      aria-label={props.title}
    >
      <div className="dsh-invest-market-section-head">
        <h3 className="dsh-invest-market-section-title">{props.title}</h3>
        <span className="dsh-invest-market-section-rule" aria-hidden="true" />
        {chips.length === 0 && props.retry === undefined ? null : (
          <span className="dsh-invest-market-chips">
            {chips.map((chip) => <Chip key={`${chip.tone}:${chip.label}`} spec={chip} />)}
            {props.retry === undefined ? null : (
              <button type="button" className="dsh-invest-market-chip is-action" onClick={props.retry.onClick}>
                {props.retry.label}
              </button>
            )}
          </span>
        )}
      </div>
      {props.children}
    </section>
  );
}

/**
 * 分区里的一个模块（带标题的一格）。
 *
 * 它比 Section 低一级：Section 是「这一节在说什么」，Card 是这一节里并列的一块。
 */
function Card(props: {
  readonly title: string;
  readonly module: string;
  readonly tone?: Tone;
  readonly className?: string;
  readonly chips?: readonly ChipSpec[];
  readonly retry?: () => void;
  readonly t: Translate;
  readonly children: ReactNode;
}): ReactNode {
  return (
    <div
      className={`dsh-invest-market-card${props.className === undefined ? '' : ` ${props.className}`}`}
      data-module={props.module}
    >
      <div className="dsh-invest-market-card-head">
        <h4 className="dsh-invest-market-card-title">
          {props.tone === undefined ? null : (
            <span className={`dsh-invest-market-card-dot ${toneClass(props.tone)}`} aria-hidden="true" />
          )}
          {props.title}
        </h4>
        <span className="dsh-invest-market-chips">
          {props.chips?.map((chip) => <Chip key={`${chip.tone}:${chip.label}`} spec={chip} />)}
          {props.retry === undefined ? null : (
            <button type="button" className="dsh-invest-market-chip is-action" onClick={props.retry}>
              {props.t('state.retry')}
            </button>
          )}
        </span>
      </div>
      {props.children}
    </div>
  );
}

/**
 * 七个全球资产：一条横向报价带。
 *
 * 七行同构、横向扫读，用分隔线而不是七张卡片 —— 它们本来就是并列的同一个问题
 * 「世界今天怎么样」，拆成七张卡只会让每一张都读不出分量。
 */
function GlobalTape(props: {
  value: GlobalPayload;
  t: Translate;
  locale: string;
  closed: boolean;
  now: number;
  onOpenInstrument?: (target: OpenInstrumentTarget) => void;
}): ReactNode {
  const { value, t, locale, closed, now } = props;
  const quotes = listOf<GlobalQuote>(value.quotes);
  const unavailable = listOf<GlobalAssetId>(value.unavailable);
  if (quotes.length === 0) return <EmptyState t={t} closed={closed} />;
  return (
    <div className="dsh-invest-market-global" role="group" aria-label={t('section.global')}>
      {GLOBAL_IDS.map((id) => {
        const quote = quotes.find((one) => one.id === id);
        const missing = quote === undefined || unavailable.includes(id);
        // 有报价但当地日期不是今天：那个市场休市。和「这一帧里没有它」是两回事。
        const closedQuote = quote !== undefined && quoteFromToday(quote, now) === false;
        const tone = toneOf(quote?.changePct);
        const stateLabel = missing ? t('state.unavailable') : closedQuote ? t('state.closed') : undefined;
        const open = quote === undefined || props.onOpenInstrument === undefined
          ? undefined
          : () => {
            props.onOpenInstrument?.(id === 'sse'
              ? {
                instrumentId: 'eastmoney.index:000001',
                template: 'index',
                assetClass: 'index',
                name: t('global.sse'),
                price: quote.price,
                changePct: quote.changePct,
              }
              : {
                instrumentId: `sina-global:${id}`,
                template: 'market:quote',
                name: t(`global.${id}`),
                price: quote.price,
                changePct: quote.changePct,
              });
          };
        const content = (
          <>
            <span className="dsh-invest-market-global-name">{t(`global.${id}`)}</span>
            <span className={`dsh-invest-market-global-price ${toneClass(tone)}`}>
              {quote === undefined ? '—' : formatPrice(quote.price, locale)}
            </span>
            <span className="dsh-invest-market-global-meta">
              <span className={`dsh-invest-market-global-pct ${toneClass(tone)}`}>
                {quote === undefined ? '—' : formatPct(quote.changePct)}
              </span>
              {stateLabel === undefined ? null : (
                <span className="dsh-invest-market-item-state">{stateLabel}</span>
              )}
            </span>
          </>
        );
        const className = `dsh-invest-market-global-item${missing ? ' is-unavailable' : ''}`;
        if (open === undefined) {
          return (
            <div key={id} className={className} data-global-id={id} title={stateLabel}>
              {content}
            </div>
          );
        }
        return (
          <button
            key={id}
            type="button"
            data-global-id={id}
            className={`${className} is-clickable`}
            aria-label={t('instrument.open', { name: t(`global.${id}`) })}
            onClick={open}
          >
            {content}
          </button>
        );
      })}
    </div>
  );
}

/** 一个指数卡：名字 + 涨跌 / 报价 / 分时面积图。 */
function IndexTile(props: {
  id: IndexId;
  quote: IndexQuote | undefined;
  trend: { readonly points: readonly number[]; readonly averages: readonly number[]; readonly previousClose: number } | undefined;
  unavailable: boolean;
  /** 分时那条 dataset 还没有定论（加载中）：占位而不是断言「不可用」。 */
  trendPending: boolean;
  t: Translate;
  locale: string;
  /** 有报价且没有声明不可用时才给；点了打开指数详情。 */
  onOpen?: (quote: IndexQuote) => void;
}): ReactNode {
  const { id, quote, trend, unavailable, trendPending, t, locale, onOpen } = props;
  const missing = quote === undefined || unavailable;
  const tone = toneOf(quote?.changePct);
  const open = onOpen === undefined || quote === undefined || missing ? undefined : () => { onOpen(quote); };
  const className = `dsh-invest-market-index${missing ? ' is-unavailable' : ''}${open === undefined ? '' : ' is-clickable'}`;
  const content = (
    <>
      <span className="dsh-invest-market-index-head">
        <span className="dsh-invest-market-index-name">{t(`index.${id}`)}</span>
        <span className={`dsh-invest-market-index-pct ${toneClass(tone)}`}>
          {quote === undefined ? '—' : formatPct(quote.changePct)}
        </span>
      </span>
      <span className={`dsh-invest-market-index-price ${toneClass(tone)}`}>
        {quote === undefined ? '—' : formatPrice(quote.price, locale)}
      </span>
      <span className="dsh-invest-market-index-spark">
        {missing ? (
          <span className="dsh-invest-market-index-spark-empty">{t('state.unavailable')}</span>
        ) : trend !== undefined ? (
          <Sparkline
            points={trend.points}
            averages={trend.averages}
            baseline={trend.previousClose}
            label={t('chart.aria', { name: t(`index.${id}`) })}
            tone={tone}
            area
          />
        ) : trendPending ? (
          <span className="dsh-invest-market-index-spark-pending" aria-hidden="true" />
        ) : (
          <span className="dsh-invest-market-index-spark-empty">{t('trends.unavailable')}</span>
        )}
      </span>
    </>
  );
  if (open === undefined) {
    return (
      <div className={className} title={missing ? t('state.unavailable') : undefined}>
        {content}
      </div>
    );
  }
  return (
    <button
      type="button"
      className={className}
      aria-label={t('instrument.open', { name: t(`index.${id}`) })}
      onClick={open}
    >
      {content}
    </button>
  );
}

/** 四个指数（分时数据来自另一条 dataset，缺了只是少一条曲线）。 */
function IndexBoard(props: {
  quotes: readonly IndexQuote[];
  unavailable: readonly IndexId[];
  trends: TrendsPayload | undefined;
  trendsLoading: boolean;
  t: Translate;
  locale: string;
  onOpen?: (id: IndexId, quote: IndexQuote) => void;
}): ReactNode {
  const { quotes, unavailable, trends, trendsLoading, t, locale } = props;
  const series = listOf(trends?.series);
  return (
    <div className="dsh-invest-market-indices">
      {INDEX_IDS.map((id) => {
        const trend = series.find((one) => one.id === id);
        const points = listOf(trend?.points);
        return (
          <IndexTile
            key={id}
            id={id}
            quote={quotes.find((one) => one.id === id)}
            trend={points.length < 2 || trend === undefined
              ? undefined
              : {
                points: points.map((one) => one.price),
                averages: points.map((one) => one.averagePrice),
                previousClose: trend.previousClose,
              }}
            unavailable={unavailable.includes(id)}
            trendPending={trendsLoading}
            t={t}
            locale={locale}
            {...(props.onOpen === undefined
              ? {}
              : { onOpen: (quote: IndexQuote) => { props.onOpen?.(id, quote); } })}
          />
        );
      })}
    </div>
  );
}

/**
 * 涨跌家数：红绿对峙的一条。
 *
 * 数字分列两端、比例居中说清「涨的多还是跌的多」，下面的条是同一件事的形状。
 * 不画成两行数字加一条进度条 —— 那样读者得自己做除法。
 */
function BreadthBody(props: {
  value: MarketBreadth;
  t: Translate;
  locale: string;
  closed: boolean;
}): ReactNode {
  const { value, t, locale, closed } = props;
  const rising = Number.isFinite(value.rising) ? value.rising : 0;
  const falling = Number.isFinite(value.falling) ? value.falling : 0;
  const flat = Number.isFinite(value.flat) ? value.flat : 0;
  const total = rising + falling + flat;
  if (total <= 0) return <EmptyState t={t} closed={closed} />;
  const width = (count: number): string => `${(count / total) * 100}%`;
  const ratio = falling > 0 ? (rising / falling).toFixed(2) : '—';
  return (
    <div
      className="dsh-invest-market-breadth"
      role="img"
      aria-label={`${t('breadth.label')}: ${t('breadth.rising')} ${formatCount(rising, locale)}, ${t('breadth.falling')} ${formatCount(falling, locale)}, ${t('breadth.flat')} ${formatCount(flat, locale)}`}
    >
      <div className="dsh-invest-market-breadth-figures">
        <span className="dsh-invest-market-breadth-figure is-up">
          <strong>{formatCount(rising, locale)}</strong>
          <span>{t('breadth.rising')}</span>
        </span>
        <span className="dsh-invest-market-breadth-figure is-down">
          <strong>{formatCount(falling, locale)}</strong>
          <span>{t('breadth.falling')}</span>
        </span>
      </div>
      <div className="dsh-invest-market-breadth-track" aria-hidden="true">
        <span className="dsh-invest-market-breadth-seg is-up" style={{ width: width(rising) }} />
        <span className="dsh-invest-market-breadth-seg is-flat" style={{ width: width(flat) }} />
        <span className="dsh-invest-market-breadth-seg is-down" style={{ width: width(falling) }} />
      </div>
      <div className="dsh-invest-market-breadth-foot">
        <span>{t('breadth.flat')} {formatCount(flat, locale)}</span>
        <span>{t('breadth.ratio', { ratio })} · {t('breadth.total', { count: formatCount(total, locale) })}</span>
      </div>
    </div>
  );
}

/**
 * 两市成交额：日频序列（最新交易日 / 上一交易日）。
 *
 * 载荷是逐日总额，不是盘中累计，所以这里不写“今日累计 / 同一分钟”。盘中最新的
 * 那根日线是本日累计到此刻的部分值，涨跌幅因此偏低 —— 这句口径写在下面，不让
 * 用户把“部分对全天”当成同比。
 */
function TurnoverBody(props: {
  value: TurnoverPayload;
  t: Translate;
  locale: string;
  closed: boolean;
}): ReactNode {
  const { value, t, locale, closed } = props;
  // 失败开放：混装的旧 provider 没有 `points`，按空态画，不让整页崩在 `.at()`。
  const points = listOf(value.points).filter((one) => one !== null && typeof one === 'object');
  const latest = points.at(-1);
  if (latest === undefined) return <EmptyState t={t} closed={closed} />;
  const previous = points.at(-2);
  const changePct = previous !== undefined && previous.amount > 0
    ? (latest.amount - previous.amount) / previous.amount * 100
    : null;
  const maxSeries = points.reduce((max, one) => Math.max(max, one.amount), 0);
  return (
    <div className="dsh-invest-market-turnover">
      <div className="dsh-invest-market-turnover-main">
        <span className="dsh-invest-market-turnover-amount">{formatAmount(latest.amount, locale)}</span>
        {changePct === null ? null : (
          <span
            className={`dsh-invest-market-turnover-change ${toneClass(toneOf(changePct))}`}
            title={t('turnover.change')}
          >
            {formatPct(changePct)}
          </span>
        )}
      </div>
      <div className="dsh-invest-market-turnover-meta">
        <span>{t('turnover.latestDay', { date: latest.date })}</span>
        <span>{t('turnover.previousDay')} <strong>{previous === undefined ? '—' : formatAmount(previous.amount, locale)}</strong></span>
      </div>
      <div className="dsh-invest-market-turnover-series" aria-hidden="true">
        {points.map((one, index) => (
          <span key={one.date} className="dsh-invest-market-turnover-bar-wrap">
            <span
              className={`dsh-invest-market-turnover-bar${index === points.length - 1 ? ' is-latest' : ''}`}
              style={{ height: maxSeries > 0 ? `${Math.max(6, (one.amount / maxSeries) * 100)}%` : '6%' }}
            />
            <span className="dsh-invest-market-turnover-bar-label">{formatDay(one.date)}</span>
          </span>
        ))}
      </div>
      <p className="dsh-invest-market-hint">{t('turnover.caveat')}</p>
    </div>
  );
}

/**
 * 一行标的/板块。
 *
 * `heat`（0..1）只在板块热点里给：它把行背景染成一条按幅度伸缩的色带，让「哪个
 * 板块最热」在一眼之内可读，而不必逐行比较百分比。榜单不给色带 —— 名次徽标
 * 已经承担了同一件事。
 */
function Row(props: {
  rank: number;
  name: string;
  code: string;
  tone: Tone;
  primary: string;
  secondary?: string;
  /** 次要值的涨跌色：资金榜里「金额的方向」和「当天涨跌」不是一回事。 */
  secondaryTone?: Tone;
  heat?: number;
  onOpen?: () => void;
  openLabel?: string;
}): ReactNode {
  const { onOpen, heat } = props;
  return (
    <li
      className={`dsh-invest-market-row${onOpen === undefined ? '' : ' is-clickable'}`}
      {...(onOpen === undefined
        ? {}
        : {
          role: 'button',
          tabIndex: 0,
          'aria-label': props.openLabel,
          onClick: onOpen,
          onKeyDown: (event: KeyboardEvent<HTMLLIElement>) => {
            if (event.key !== 'Enter' && event.key !== ' ') return;
            event.preventDefault();
            onOpen();
          },
        })}
    >
      {heat === undefined ? null : (
        <span
          className={`dsh-invest-market-heat-bar ${toneClass(props.tone)}`}
          style={{ width: `${Math.max(0, Math.min(1, heat)) * 100}%` }}
          aria-hidden="true"
        />
      )}
      <span className={`dsh-invest-market-rank${props.rank === 1 ? ` ${toneClass(props.tone)}` : ''}`}>
        {props.rank}
      </span>
      <span className="dsh-invest-market-identity">
        <span className="dsh-invest-market-name">{props.name}</span>
        <span className="dsh-invest-market-code">{props.code}</span>
      </span>
      <span className="dsh-invest-market-value">
        <span className={`dsh-invest-market-primary ${toneClass(props.tone)}`}>{props.primary}</span>
        {props.secondary === undefined ? null : (
          <span className={`dsh-invest-market-secondary${props.secondaryTone === undefined ? '' : ` ${toneClass(props.secondaryTone)}`}`}>
            {props.secondary}
          </span>
        )}
      </span>
    </li>
  );
}

/** 一张个股榜。 */
function MoverList(props: {
  rows: readonly MoverRow[] | undefined;
  section: MoverSection;
  t: Translate;
  locale: string;
  closed: boolean;
  onOpenInstrument?: (target: OpenInstrumentTarget) => void;
}): ReactNode {
  const { rows, section, t, locale, closed, onOpenInstrument } = props;
  const safeRows = listOf(rows);
  if (safeRows.length === 0) return <EmptyState t={t} closed={closed} />;
  const flow = section === 'netInflow' || section === 'netOutflow';
  return (
    <ul className="dsh-invest-market-rows">
      {safeRows.map((row, index) => (
        <Row
          key={row.ticker}
          rank={index + 1}
          name={row.name}
          code={row.ticker}
          // 资金榜的主值是金额，它的红绿跟着**资金方向**走；当天涨跌另给次要值上色。
          tone={flow ? MOVER_TONE[section] : toneOf(row.changePct)}
          primary={flow ? (row.netInflow === undefined ? '—' : formatAmount(row.netInflow, locale)) : formatPct(row.changePct)}
          secondary={flow ? formatPct(row.changePct) : formatPrice(row.price, locale)}
          {...(flow ? { secondaryTone: toneOf(row.changePct) } : {})}
          {...(onOpenInstrument === undefined || !/^\d{6}$/.test(row.ticker)
            ? {}
            : {
              openLabel: t('instrument.open', { name: row.name }),
              onOpen: () => {
                onOpenInstrument({
                  instrumentId: `tencent:${row.ticker}`,
                  template: 'stock',
                  name: row.name,
                  price: row.price,
                  changePct: row.changePct,
                });
              },
            })}
        />
      ))}
    </ul>
  );
}

/** 四张个股榜。 */
function MoversGrid(props: {
  value: MoversPayload;
  t: Translate;
  locale: string;
  retry: () => void;
  closed: boolean;
  onOpenInstrument?: (target: OpenInstrumentTarget) => void;
}): ReactNode {
  const { value, t, locale, retry, closed, onOpenInstrument } = props;
  const unavailable = listOf<MoverSection>(value.unavailable);
  return (
    <div className="dsh-invest-market-movers">
      {MOVER_SECTIONS.map((section) => {
        const missing = unavailable.includes(section);
        return (
          <Card
            key={section}
            module={section}
            title={t(`movers.${section}`)}
            tone={MOVER_TONE[section]}
            t={t}
          >
            {missing
              ? <RetryNotice t={t} retry={retry} />
              : (
                <MoverList
                  rows={value[section]}
                  section={section}
                  t={t}
                  locale={locale}
                  closed={closed}
                  {...(onOpenInstrument === undefined ? {} : { onOpenInstrument })}
                />
              )}
          </Card>
        );
      })}
    </div>
  );
}

/** 两组板块热点：行内色带按该组最大涨跌幅归一（开方压缩，免得一个 15% 的异常值把其余压成细线）。 */
function HotspotsGrid(props: {
  value: HotspotsPayload;
  t: Translate;
  retry: () => void;
  closed: boolean;
  onOpenInstrument?: (target: OpenInstrumentTarget) => void;
}): ReactNode {
  const { value, t, retry, closed } = props;
  const unavailable = listOf<HotspotGroup>(value.unavailable);
  return (
    <div className="dsh-invest-market-hotspots">
      {HOTSPOT_GROUPS.map((group) => {
        const missing = unavailable.includes(group);
        const rows = listOf(value[group]);
        const peak = rows.reduce((max, row) => Math.max(max, Math.abs(row.changePct)), 0);
        return (
          <Card key={group} module={group} title={t(`hotspots.${group}`)} t={t}>
            {missing ? (
              <RetryNotice t={t} retry={retry} />
            ) : rows.length === 0 ? (
              <EmptyState t={t} closed={closed} />
            ) : (
              <ul className="dsh-invest-market-rows is-heat">
                {rows.map((row, index) => (
                  <Row
                    key={row.code}
                    rank={index + 1}
                    name={row.name}
                    code={row.code}
                    tone={toneOf(row.changePct)}
                    primary={formatPct(row.changePct)}
                    heat={peak > 0 ? Math.sqrt(Math.abs(row.changePct) / peak) : 0}
                    {...(props.onOpenInstrument === undefined || !/^BK\d{4}$/.test(row.code)
                      ? {}
                      : {
                        openLabel: t('instrument.open', { name: row.name }),
                        onOpen: () => {
                          props.onOpenInstrument?.({
                            instrumentId: `eastmoney.board:${row.code}`,
                            template: 'market:board',
                            assetClass: 'index',
                            name: row.name,
                            ...(row.price === undefined ? {} : { price: row.price }),
                            changePct: row.changePct,
                          });
                        },
                      })}
                  />
                ))}
              </ul>
            )}
          </Card>
        );
      })}
    </div>
  );
}

/**
 * 一个资讯列表。
 *
 * `lead`（要闻）第一条给整行导语 + 摘要，其余收成单行标题；`wire`（快讯）是带
 * 时间轴的流水。同一条载荷的两种读法，所以不共用一套行样式。
 */
function NewsList(props: {
  value: NewsPayload;
  t: Translate;
  closed: boolean;
  variant: 'lead' | 'wire';
}): ReactNode {
  const { value, t, closed, variant } = props;
  const items = listOf(value.items);
  if (items.length === 0) return <EmptyState t={t} closed={closed} />;
  return (
    <ul className={`dsh-invest-market-news is-${variant}`}>
      {items.map((item, index) => {
        const lead = variant === 'lead' && index === 0;
        return (
          <li
            key={item.id}
            className={`dsh-invest-market-news-item${lead ? ' is-lead' : ''}`}
          >
            <span className="dsh-invest-market-news-time">{formatMarketTime(item.time)}</span>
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
            {item.summary !== '' && lead ? (
              <p className="dsh-invest-market-news-summary">{item.summary}</p>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

/**
 * 行情页。
 * @param props - 数据面、语言面、缓存与时钟。
 * @returns 页面。
 */
export function MarketSurface(props: MarketSurfaceProps): ReactNode {
  const { data, localeSource } = props;
  const cache = props.cache ?? defaultDatasetCache;
  const now = props.now ?? (() => Date.now());
  const { t, locale } = useLocale(localeSource);
  const [nonce, setNonce] = useState(0);
  const refreshAll = useCallback(() => { setNonce((one) => one + 1); }, []);

  const global = useDataset<GlobalPayload>(data, 'sina:global', undefined, nonce, cache);
  const indices = useDataset<IndexQuotesPayload>(data, 'tencent:index-quotes', undefined, nonce, cache);
  const breadth = useDataset<MarketBreadth>(data, 'eastmoney:breadth', undefined, nonce, cache);
  const turnover = useDataset<TurnoverPayload>(data, 'tencent:turnover', TURNOVER_PARAMS, nonce, cache);
  const trends = useDataset<TrendsPayload>(data, 'eastmoney:trends', undefined, nonce, cache);
  const movers = useDataset<MoversPayload>(data, 'eastmoney:movers', MOVERS_PARAMS, nonce, cache);
  const hotspots = useDataset<HotspotsPayload>(data, 'eastmoney:hotspots', HOTSPOTS_PARAMS, nonce, cache);
  const headlines = useDataset<NewsPayload>(data, 'eastmoney:headlines', HEADLINES_PARAMS, nonce, cache);
  const flash = useDataset<NewsPayload>(data, 'eastmoney:flash', FLASH_PARAMS, nonce, cache);

  const states = [global, indices, breadth, turnover, trends, movers, hotspots, headlines, flash] as const;
  const updatedAt = latestAsOf(states as readonly DatasetState<unknown>[]);
  const stale = anyStale(states as readonly DatasetState<unknown>[]);
  const cached = allCached(states as readonly DatasetState<unknown>[]);
  const reported = indices.status === 'ready' ? indices.value.marketStatus : undefined;
  const nowMs = now();
  const phase = resolveMarketPhase(isMarketStatus(reported) ? reported : undefined, nowMs);
  const quiet = isQuietPhase(phase);
  const quietChip = phaseChip(t, phase);
  const allEmpty = states.every((one) => one.status === 'empty');

  /** 一个分区的数据态条（休市贴在页头，不在每个分区重复）。 */
  const chipsFor = <T,>(state: DatasetState<T>): readonly ChipSpec[] => maybeChip(dataChip(t, state, locale));

  /** 只有缓存/旧数据时才给分区级重试；实时分区不需要它占位置。 */
  const retryOf = <T,>(state: DatasetState<T>): (() => void) | undefined =>
    state.status === 'ready' && (state.cached || state.stale) ? state.retry : undefined;

  /** 分区标题行的重试按钮（有缓存/旧值才出现）。 */
  const retryAction = <T,>(
    state: DatasetState<T>,
  ): { readonly label: string; readonly onClick: () => void } | undefined => {
    const retry = retryOf(state);
    return retry === undefined ? undefined : { label: t('state.retry'), onClick: retry };
  };

  /** 分时失败时指数区仍要能重试它自己那一条：两条 dataset 各自独立。 */
  const trendRetry = trends.status === 'error'
    ? { label: t('state.retry'), onClick: trends.retry }
    : undefined;
  const indexChips: readonly ChipSpec[] = trends.status === 'error'
    ? [...chipsFor(indices), { tone: 'error', label: t('trends.unavailable') }]
    : chipsFor(indices);

  return (
    <main className="dsh-invest-market-root" aria-label={t('page.title')} data-testid="market-root">
      <header className="dsh-invest-market-header">
        <div className="dsh-invest-market-heading">
          <h2 className="dsh-invest-market-title">{t('page.title')}</h2>
          <span className={`dsh-invest-market-status is-${phase}`}>
            <span className="dsh-invest-market-status-dot" aria-hidden="true" />
            {t(`status.${phase}`)}
          </span>
        </div>
        <div className="dsh-invest-market-actions">
          {cached ? <span className="dsh-invest-market-stale">{t('state.cached')}</span> : null}
          {!cached && stale ? <span className="dsh-invest-market-stale">{t('state.stale')}</span> : null}
          <span className="dsh-invest-market-updated">
            {updatedAt === undefined ? t('page.never') : t('page.updated', { time: formatClock(updatedAt, locale) })}
          </span>
          <button
            type="button"
            className="dsh-invest-market-icon-button"
            onClick={refreshAll}
            aria-label={t('page.refresh')}
            title={t('page.refresh')}
          >
            <RefreshCw size={14} aria-hidden="true" />
          </button>
        </div>
      </header>

      {quietChip === undefined ? null : (
        <p className="dsh-invest-market-phase-note" role="status">
          <span className={`dsh-invest-market-chip is-${quietChip.tone}`}>{quietChip.label}</span>
          {t('state.closedHint')}
        </p>
      )}

      {allEmpty ? (
        <div className="dsh-invest-market-empty-card" role="status">
          <strong>{quiet ? t('emptyCard.closedTitle') : t('emptyCard.title')}</strong>
          <p>{quiet ? t('emptyCard.closedBody') : t('emptyCard.body')}</p>
          {props.onRestartGuide === undefined ? null : (
            <button type="button" className="dsh-invest-market-empty-card-action" onClick={props.onRestartGuide}>
              {t('emptyCard.action')}
            </button>
          )}
        </div>
      ) : null}

      <Section kind="global" title={t('section.global')} chips={chipsFor(global)}>
        <SectionBody state={global} t={t} closed={false} skeleton={<SkeletonRows rows={1} />}>
          {(value) => (
            <GlobalTape
              value={value}
              t={t}
              locale={locale}
              closed={false}
              now={nowMs}
              {...(props.onOpenInstrument === undefined ? {} : { onOpenInstrument: props.onOpenInstrument })}
            />
          )}
        </SectionBody>
      </Section>

      <Section
        kind="indices"
        title={t('section.indices')}
        chips={indexChips}
        retry={retryAction(indices) ?? trendRetry}
      >
        <SectionBody state={indices} t={t} closed={quiet} skeleton={<SkeletonRows rows={2} />}>
          {(value) => {
            const quotes = listOf<IndexQuote>(value.quotes);
            // 整份载荷没有一条指数时是空态；四个「不可用」卡片只会让人以为缺了四行。
            if (quotes.length === 0) return <EmptyState t={t} closed={quiet} />;
            return (
              <IndexBoard
                quotes={quotes}
                unavailable={listOf<IndexId>(value.unavailable)}
                trends={trends.status === 'ready' ? trends.value : undefined}
                trendsLoading={trends.status === 'loading'}
                t={t}
                locale={locale}
                {...(props.onOpenInstrument === undefined
                  ? {}
                  : {
                    onOpen: (id: IndexId, quote: IndexQuote) => {
                      const ticker = quote.ticker === '' ? INDEX_TICKERS[id] : quote.ticker;
                      props.onOpenInstrument?.({
                        instrumentId: `eastmoney.index:${ticker.replace(/^(sh|sz)/, '')}`,
                        template: 'index',
                        assetClass: 'index',
                        name: t(`index.${id}`),
                        price: quote.price,
                        changePct: quote.changePct,
                      });
                    },
                  })}
              />
            );
          }}
        </SectionBody>
      </Section>

      <Section kind="pulse" title={t('section.pulse')}>
        <div className="dsh-invest-market-pulse">
          <Card
            module="breadth"
            title={t('breadth.label')}
            t={t}
            chips={maybeChip(dataChip(t, breadth, locale))}
            retry={retryOf(breadth)}
          >
            <SectionBody state={breadth} t={t} closed={quiet}>
              {(value) => <BreadthBody value={value} t={t} locale={locale} closed={quiet} />}
            </SectionBody>
          </Card>
          <Card
            module="turnover"
            title={t('turnover.label')}
            t={t}
            chips={maybeChip(dataChip(t, turnover, locale))}
            retry={retryOf(turnover)}
          >
            <SectionBody state={turnover} t={t} closed={quiet}>
              {(value) => <TurnoverBody value={value} t={t} locale={locale} closed={quiet} />}
            </SectionBody>
          </Card>
        </div>
      </Section>

      <Section
        kind="movers"
        title={t('section.movers')}
        chips={chipsFor(movers)}
        retry={retryAction(movers)}
      >
        <SectionBody state={movers} t={t} closed={quiet} skeleton={<SkeletonRows rows={4} />}>
          {(value) => (
            <MoversGrid
              value={value}
              t={t}
              locale={locale}
              retry={movers.retry}
              closed={quiet}
              {...(props.onOpenInstrument === undefined ? {} : { onOpenInstrument: props.onOpenInstrument })}
            />
          )}
        </SectionBody>
      </Section>

      <Section
        kind="hotspots"
        title={t('section.hotspots')}
        chips={chipsFor(hotspots)}
        retry={retryAction(hotspots)}
      >
        <SectionBody state={hotspots} t={t} closed={quiet} skeleton={<SkeletonRows rows={3} />}>
          {(value) => (
            <HotspotsGrid
              value={value}
              t={t}
              retry={hotspots.retry}
              closed={quiet}
              {...(props.onOpenInstrument === undefined ? {} : { onOpenInstrument: props.onOpenInstrument })}
            />
          )}
        </SectionBody>
      </Section>

      <Section kind="news" title={t('section.news')}>
        <div className="dsh-invest-market-news-grid">
          <Card
            module="headlines"
            title={t('news.headlines')}
            className="dsh-invest-market-news-card"
            t={t}
            chips={maybeChip(dataChip(t, headlines, locale))}
            retry={retryOf(headlines)}
          >
            <SectionBody state={headlines} t={t} closed={false}>
              {(value) => <NewsList value={value} t={t} closed={false} variant="lead" />}
            </SectionBody>
          </Card>
          <Card
            module="flash"
            title={t('news.flash')}
            className="dsh-invest-market-news-card"
            t={t}
            chips={maybeChip(dataChip(t, flash, locale))}
            retry={retryOf(flash)}
          >
            <SectionBody state={flash} t={t} closed={false}>
              {(value) => <NewsList value={value} t={t} closed={false} variant="wire" />}
            </SectionBody>
          </Card>
        </div>
      </Section>
    </main>
  );
}
