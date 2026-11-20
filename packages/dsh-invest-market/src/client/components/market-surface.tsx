/**
 * 行情页：全球资产、A 股指数、市场脉搏、分时、排行、板块热点与资讯。
 *
 * 页面**不取数**：每个分区订阅一条 dataset，数据由已安装的 provider 经核心的
 * WS Hub 推来。所以这里没有 `fetch`、没有轮询、没有第二份缓存（缓存由
 * `dataset-cache` 负责，只在重开时先把上一帧画出来）。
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
 * 只会把真正需要被看见的旧数据/休市挤掉。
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

/** 一组分区状态条（阶段在前，数据态在后）。 */
function sectionChips<T>(
  t: Translate,
  state: DatasetState<T>,
  locale: string,
  phase: MarketStatus | undefined,
): readonly ChipSpec[] {
  const chips: ChipSpec[] = [];
  if (phase !== undefined) {
    const quiet = phaseChip(t, phase);
    if (quiet !== undefined) chips.push(quiet);
  }
  const data = dataChip(t, state, locale);
  if (data !== undefined) chips.push(data);
  return chips;
}

/** 分区标题下的一句状态。 */
function sectionHint(t: Translate, phase: MarketStatus | undefined): string | undefined {
  return phase !== undefined && isQuietPhase(phase) ? t('state.closedHint') : undefined;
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

/** 一个带标题的分区。 */
function Section(props: {
  readonly title: string;
  readonly className?: string;
  readonly chips?: readonly ChipSpec[];
  readonly retry?: { readonly label: string; readonly onClick: () => void };
  readonly hint?: string;
  readonly children: ReactNode;
}): ReactNode {
  return (
    <section
      className={`dsh-invest-market-section${props.className === undefined ? '' : ` ${props.className}`}`}
      aria-label={props.title}
    >
      <div className="dsh-invest-market-section-head">
        <h3 className="dsh-invest-market-section-title">{props.title}</h3>
        {(props.chips === undefined || props.chips.length === 0) && props.retry === undefined ? null : (
          <span className="dsh-invest-market-chips">
            {props.chips?.map((chip) => <Chip key={`${chip.tone}:${chip.label}`} spec={chip} />)}
            {props.retry === undefined ? null : (
              <button type="button" className="dsh-invest-market-chip is-action" onClick={props.retry.onClick}>
                {props.retry.label}
              </button>
            )}
          </span>
        )}
      </div>
      {props.hint === undefined ? null : <p className="dsh-invest-market-hint">{props.hint}</p>}
      {props.children}
    </section>
  );
}

/** 一张小卡（分区内部的标题 + 内容）。 */
function Card(props: {
  readonly title: string;
  readonly className?: string;
  readonly chips?: readonly ChipSpec[];
  readonly retry?: () => void;
  readonly t: Translate;
  readonly children: ReactNode;
}): ReactNode {
  return (
    <div className={`dsh-invest-market-card${props.className === undefined ? '' : ` ${props.className}`}`}>
      <div className="dsh-invest-market-card-head">
        <h4 className="dsh-invest-market-card-title">{props.title}</h4>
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

/** 七个全球资产。 */
function GlobalStrip(props: {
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
    <div className="dsh-invest-market-global" role="list" aria-label={t('section.global')}>
      {GLOBAL_IDS.map((id) => {
        const quote = quotes.find((one) => one.id === id);
        const missing = quote === undefined || unavailable.includes(id);
        // 有报价但当地日期不是今天：那个市场休市。和「这一帧里没有它」是两回事。
        const closedQuote = quote !== undefined && quoteFromToday(quote, now) === false;
        const tone = toneOf(quote?.changePct);
        return (
          <button
            key={id}
            type="button"
            role="listitem"
            data-global-id={id}
            className={`dsh-invest-market-global-item${missing ? ' is-unavailable' : ''}${quote === undefined ? '' : ' is-clickable'}`}
            title={missing ? t('state.unavailable') : undefined}
            onClick={quote === undefined || props.onOpenInstrument === undefined ? undefined : () => {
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
            }}
          >
            <span className="dsh-invest-market-global-name">{t(`global.${id}`)}</span>
            <span className={`dsh-invest-market-global-price ${toneClass(tone)}`}>
              {quote === undefined ? '—' : formatPrice(quote.price, locale)}
            </span>
            <span className={`dsh-invest-market-global-pct ${toneClass(tone)}`}>
              {quote === undefined ? '—' : formatPct(quote.changePct)}
            </span>
            {missing ? (
              <span className="dsh-invest-market-item-state">{t('state.unavailable')}</span>
            ) : closedQuote ? (
              <span className="dsh-invest-market-item-state">{t('state.closed')}</span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}

/** 一个指数卡。 */
function IndexCard(props: {
  id: IndexId;
  quote: IndexQuote | undefined;
  unavailable: boolean;
  t: Translate;
  locale: string;
  /** 有报价且没有声明不可用时才给；点了打开指数详情。 */
  onOpen?: (quote: IndexQuote) => void;
}): ReactNode {
  const { id, quote, unavailable, t, locale, onOpen } = props;
  const missing = quote === undefined || unavailable;
  const tone = toneOf(quote?.changePct);
  const content = (
    <>
      <span className="dsh-invest-market-index-name">{t(`index.${id}`)}</span>
      <span className={`dsh-invest-market-index-price ${toneClass(tone)}`}>
        {quote === undefined ? '—' : formatPrice(quote.price, locale)}
      </span>
      <span className={`dsh-invest-market-index-pct ${toneClass(tone)}`}>
        {quote === undefined ? '—' : formatPct(quote.changePct)}
      </span>
      <span className="dsh-invest-market-index-amount">
        {quote === undefined ? '—' : formatAmount(quote.amount, locale)}
      </span>
      {missing ? <span className="dsh-invest-market-item-state">{t('state.unavailable')}</span> : null}
    </>
  );
  const className = `dsh-invest-market-index${missing ? ' is-unavailable' : ''}`;
  if (onOpen !== undefined && quote !== undefined && !missing) {
    return (
      <button
        type="button"
        className={`${className} is-clickable`}
        aria-label={t('instrument.open', { name: t(`index.${id}`) })}
        onClick={() => { onOpen(quote); }}
      >
        {content}
      </button>
    );
  }
  return (
    <div className={className} title={missing ? t('state.unavailable') : undefined}>
      {content}
    </div>
  );
}

/** 涨跌家数。 */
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
  return (
    <div
      className="dsh-invest-market-breadth"
      role="img"
      aria-label={`${t('breadth.label')}: ${t('breadth.rising')} ${formatCount(rising, locale)}, ${t('breadth.falling')} ${formatCount(falling, locale)}, ${t('breadth.flat')} ${formatCount(flat, locale)}`}
    >
      <div className="dsh-invest-market-breadth-labels">
        <span className="is-down">{t('breadth.falling')} <strong>{formatCount(falling, locale)}</strong></span>
        <span className="is-flat">{t('breadth.flat')} <strong>{formatCount(flat, locale)}</strong></span>
        <span className="is-up">{t('breadth.rising')} <strong>{formatCount(rising, locale)}</strong></span>
      </div>
      <div className="dsh-invest-market-breadth-track" aria-hidden="true">
        <span className="dsh-invest-market-breadth-seg is-down" style={{ width: width(falling) }} />
        <span className="dsh-invest-market-breadth-seg is-flat" style={{ width: width(flat) }} />
        <span className="dsh-invest-market-breadth-seg is-up" style={{ width: width(rising) }} />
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
        <strong>{formatAmount(latest.amount, locale)}</strong>
        <span>{t('turnover.previousDay')}</span>
        <strong>{previous === undefined ? '—' : formatAmount(previous.amount, locale)}</strong>
      </div>
      <p className="dsh-invest-market-hint">{t('turnover.caveat')}</p>
      <div className="dsh-invest-market-turnover-series" aria-hidden="true">
        {points.map((one) => (
          <span key={one.date} className="dsh-invest-market-turnover-bar-wrap">
            <span
              className="dsh-invest-market-turnover-bar"
              style={{ height: maxSeries > 0 ? `${Math.max(6, (one.amount / maxSeries) * 100)}%` : '6%' }}
            />
            <span className="dsh-invest-market-turnover-bar-label">{formatDay(one.date)}</span>
          </span>
        ))}
      </div>
    </div>
  );
}

/** 四个指数的分时。 */
function TrendsGrid(props: { value: TrendsPayload; t: Translate; closed: boolean }): ReactNode {
  const { value, t, closed } = props;
  const series = listOf(value.series);
  const unavailable = listOf<string>(value.unavailable);
  if (series.length === 0) return <EmptyState t={t} closed={closed} />;
  return (
    <div className="dsh-invest-market-trends">
      {INDEX_IDS.map((id) => {
        const trend = series.find((one) => one.id === id);
        const missing = trend === undefined;
        const points = listOf(trend?.points);
        const last = points.at(-1)?.price;
        const change = trend !== undefined && last !== undefined ? last - trend.previousClose : 0;
        const pct = trend !== undefined && last !== undefined && trend.previousClose > 0
          ? (change / trend.previousClose) * 100
          : undefined;
        return (
          <div key={id} className={`dsh-invest-market-trend${missing ? ' is-unavailable' : ''}`}>
            <div className="dsh-invest-market-trend-head">
              <span className="dsh-invest-market-trend-name">{t(`index.${id}`)}</span>
              {pct === undefined ? null : (
                <span className={`dsh-invest-market-trend-pct ${toneClass(toneOf(pct))}`}>{formatPct(pct)}</span>
              )}
            </div>
            {trend === undefined ? (
              <div className="dsh-invest-market-chart-empty">
                <span>{unavailable.includes(id) ? t('state.unavailable') : t('state.empty')}</span>
              </div>
            ) : (
              <Sparkline
                points={points.map((one) => one.price)}
                averages={points.map((one) => one.averagePrice)}
                baseline={trend.previousClose}
                label={t('chart.aria', { name: t(`index.${id}`) })}
                tone={toneOf(change)}
              />
            )}
          </div>
        );
      })}
    </div>
  );
}

/** 一行个股/板块。 */
function Row(props: {
  rank: number;
  name: string;
  code: string;
  tone: Tone;
  primary: string;
  secondary?: string;
  onOpen?: () => void;
  openLabel?: string;
}): ReactNode {
  const { onOpen } = props;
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
      <span className="dsh-invest-market-rank">{props.rank}</span>
      <span className="dsh-invest-market-identity">
        <span className="dsh-invest-market-name">{props.name}</span>
        <span className="dsh-invest-market-code">{props.code}</span>
      </span>
      <span className="dsh-invest-market-value">
        <span className={`dsh-invest-market-primary ${toneClass(props.tone)}`}>{props.primary}</span>
        {props.secondary === undefined ? null : (
          <span className="dsh-invest-market-secondary">{props.secondary}</span>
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
          tone={toneOf(row.changePct)}
          primary={flow ? (row.netInflow === undefined ? '—' : formatAmount(row.netInflow, locale)) : formatPct(row.changePct)}
          secondary={flow ? formatPct(row.changePct) : formatPrice(row.price, locale)}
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
          <Card key={section} title={t(`movers.${section}`)} t={t}>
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

/** 两组板块热点。 */
function HotspotsGrid(props: {
  value: HotspotsPayload;
  t: Translate;
  locale: string;
  retry: () => void;
  closed: boolean;
  onOpenInstrument?: (target: OpenInstrumentTarget) => void;
}): ReactNode {
  const { value, t, locale, retry, closed } = props;
  const unavailable = listOf<HotspotGroup>(value.unavailable);
  return (
    <div className="dsh-invest-market-hotspots">
      {HOTSPOT_GROUPS.map((group) => {
        const missing = unavailable.includes(group);
        const rows = listOf(value[group]);
        return (
          <Card key={group} title={t(`hotspots.${group}`)} t={t}>
            {missing ? (
              <RetryNotice t={t} retry={retry} />
            ) : rows.length === 0 ? (
              <EmptyState t={t} closed={closed} />
            ) : (
              <ul className="dsh-invest-market-rows">
                {rows.map((row, index) => (
                  <Row
                    key={row.code}
                    rank={index + 1}
                    name={row.name}
                    code={row.code}
                    tone={toneOf(row.changePct)}
                    primary={formatPct(row.changePct)}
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

/** 一个资讯列表（外框由分区里的 Card 提供）。 */
function NewsList(props: { value: NewsPayload; t: Translate; closed: boolean }): ReactNode {
  const { value, t, closed } = props;
  const items = listOf(value.items);
  if (items.length === 0) return <EmptyState t={t} closed={closed} />;
  return (
    <ul className="dsh-invest-market-news">
      {items.map((item) => (
        <li key={item.id} className="dsh-invest-market-news-item">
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
          {item.summary === '' ? null : (
            <p className="dsh-invest-market-news-summary">{item.summary}</p>
          )}
        </li>
      ))}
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
  const phaseOnly = phaseChip(t, phase);
  const allEmpty = states.every((one) => one.status === 'empty');

  /** 一个分区的状态条（阶段 + 数据态）。 */
  const chipsFor = <T,>(state: DatasetState<T>, marketScoped = true): readonly ChipSpec[] =>
    sectionChips(t, state, locale, marketScoped ? phase : undefined);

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

  return (
    <main className="dsh-invest-market-root" aria-label={t('page.title')} data-testid="market-root">
      <header className="dsh-invest-market-header">
        <div className="dsh-invest-market-heading">
          <h2 className="dsh-invest-market-title">{t('page.title')}</h2>
          <p className="dsh-invest-market-subtitle">{t('page.subtitle')}</p>
        </div>
        <div className="dsh-invest-market-actions">
          <span className={`dsh-invest-market-status is-${phase}`}>{t(`status.${phase}`)}</span>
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

      <Section title={t('section.global')} chips={chipsFor(global, false)}>
        <SectionBody state={global} t={t} closed={false} skeleton={<SkeletonRows rows={1} />}>
          {(value) => (
            <GlobalStrip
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
        title={t('section.indices')}
        chips={chipsFor(indices)}
        retry={retryAction(indices)}
        hint={sectionHint(t, phase)}
      >
        <SectionBody state={indices} t={t} closed={quiet} skeleton={<SkeletonRows rows={2} />}>
          {(value) => {
            const quotes = listOf<IndexQuote>(value.quotes);
            // 整份载荷没有一条指数时是空态；四个「不可用」卡片只会让人以为缺了四行。
            if (quotes.length === 0) return <EmptyState t={t} closed={quiet} />;
            return (
              <div className="dsh-invest-market-indices">
                {INDEX_IDS.map((id) => (
                  <IndexCard
                    key={id}
                    id={id}
                    quote={quotes.find((one) => one.id === id)}
                    unavailable={listOf<IndexId>(value.unavailable).includes(id)}
                    t={t}
                    locale={locale}
                    {...(props.onOpenInstrument === undefined
                      ? {}
                      : {
                        onOpen: (quote: IndexQuote) => {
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
                ))}
              </div>
            );
          }}
        </SectionBody>
      </Section>

      <Section
        title={t('section.pulse')}
        chips={phaseOnly === undefined ? [] : [phaseOnly]}
        hint={sectionHint(t, phase)}
      >
        <div className="dsh-invest-market-pulse">
          <Card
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
        title={t('section.trends')}
        chips={chipsFor(trends)}
        retry={retryAction(trends)}
        hint={sectionHint(t, phase)}
      >
        <SectionBody state={trends} t={t} closed={quiet} skeleton={<SkeletonRows rows={2} />}>
          {(value) => <TrendsGrid value={value} t={t} closed={quiet} />}
        </SectionBody>
      </Section>

      <Section
        title={t('section.movers')}
        chips={chipsFor(movers)}
        retry={retryAction(movers)}
        hint={sectionHint(t, phase)}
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
        title={t('section.hotspots')}
        chips={chipsFor(hotspots)}
        retry={retryAction(hotspots)}
        hint={sectionHint(t, phase)}
      >
        <SectionBody state={hotspots} t={t} closed={quiet} skeleton={<SkeletonRows rows={3} />}>
          {(value) => (
            <HotspotsGrid
              value={value}
              t={t}
              locale={locale}
              retry={hotspots.retry}
              closed={quiet}
              {...(props.onOpenInstrument === undefined ? {} : { onOpenInstrument: props.onOpenInstrument })}
            />
          )}
        </SectionBody>
      </Section>

      <Section title={t('section.news')}>
        <div className="dsh-invest-market-news-grid">
          <Card
            title={t('news.headlines')}
            className="dsh-invest-market-news-card"
            t={t}
            chips={maybeChip(dataChip(t, headlines, locale))}
            retry={retryOf(headlines)}
          >
            <SectionBody state={headlines} t={t} closed={false}>
              {(value) => <NewsList value={value} t={t} closed={false} />}
            </SectionBody>
          </Card>
          <Card
            title={t('news.flash')}
            className="dsh-invest-market-news-card"
            t={t}
            chips={maybeChip(dataChip(t, flash, locale))}
            retry={retryOf(flash)}
          >
            <SectionBody state={flash} t={t} closed={false}>
              {(value) => <NewsList value={value} t={t} closed={false} />}
            </SectionBody>
          </Card>
        </div>
      </Section>
    </main>
  );
}
