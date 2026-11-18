/**
 * 行情页：全球资产、A 股指数、市场脉搏、分时、排行、板块热点与资讯。
 *
 * 页面**不取数**：每个分区订阅一条 dataset，数据由已安装的 provider 经核心的
 * WS Hub 推来。所以这里没有 `fetch`、没有轮询、没有第二份缓存。
 *
 * 九条订阅各自独立：一条失败只坏一个分区，页面其余部分照常；重试也只重订阅
 * 那一条（头部的一键刷新会重订阅全部）。
 *
 * @module dsh-invest-market/client/components/market-surface
 */

import { useCallback, useState, useSyncExternalStore, type ReactNode } from 'react';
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
import { useDataset, type DatasetState } from '../use-dataset.ts';
import type {
  GlobalAssetId,
  GlobalPayload,
  HotspotGroup,
  HotspotsPayload,
  IndexId,
  IndexQuotesPayload,
  MarketBreadth,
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
}

/** 固定七个全球资产的展示顺序。 */
const GLOBAL_IDS: readonly GlobalAssetId[] = [
  'sse', 'hangSeng', 'nasdaq', 'kospi', 'nikkei', 'brent', 'newYorkGold',
];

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

/** 当前语言 + 翻译函数。 */
function useLocale(source: LocaleSource): { t: Translate; locale: string } {
  const face = useSyncExternalStore(source.subscribe, source.getSnapshot, source.getSnapshot);
  const active = face?.getSnapshot().active ?? DEFAULT_LOCALE;
  return { t: boundTranslate(face, NAMESPACE), locale: active };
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

/** 有没有分区自报「旧数据」。 */
function anyStale(states: readonly DatasetState<unknown>[]): boolean {
  return states.some((state) => state.status === 'ready' && state.stale);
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

/** 一个分区的数据态外壳。 */
function SectionBody<T>(props: {
  readonly state: DatasetState<T>;
  readonly t: Translate;
  readonly skeleton?: ReactNode;
  readonly children: (value: T) => ReactNode;
}): ReactNode {
  const { state, t, skeleton, children } = props;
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
    return <p className="dsh-invest-market-empty">{t('state.empty')}</p>;
  }
  return <>{children(state.value)}</>;
}

/** 一个带标题的分区。 */
function Section(props: {
  readonly title: string;
  readonly className?: string;
  readonly children: ReactNode;
}): ReactNode {
  return (
    <section
      className={`dsh-invest-market-section${props.className === undefined ? '' : ` ${props.className}`}`}
      aria-label={props.title}
    >
      <h3 className="dsh-invest-market-section-title">{props.title}</h3>
      {props.children}
    </section>
  );
}

/** 一张小卡（分区内部的标题 + 内容）。 */
function Card(props: {
  readonly title: string;
  readonly className?: string;
  readonly children: ReactNode;
}): ReactNode {
  return (
    <div className={`dsh-invest-market-card${props.className === undefined ? '' : ` ${props.className}`}`}>
      <h4 className="dsh-invest-market-card-title">{props.title}</h4>
      {props.children}
    </div>
  );
}

/** 七个全球资产。 */
function GlobalStrip(props: { value: GlobalPayload; t: Translate; locale: string }): ReactNode {
  const { value, t, locale } = props;
  return (
    <div className="dsh-invest-market-global" role="list" aria-label={t('section.global')}>
      {GLOBAL_IDS.map((id) => {
        const quote = value.quotes.find((one) => one.id === id);
        const missing = quote === undefined || value.unavailable.includes(id);
        const tone = toneOf(quote?.changePct);
        return (
          <div
            key={id}
            role="listitem"
            className={`dsh-invest-market-global-item${missing ? ' is-unavailable' : ''}`}
          >
            <span className="dsh-invest-market-global-name">{t(`global.${id}`)}</span>
            <span className={`dsh-invest-market-global-price ${toneClass(tone)}`}>
              {quote === undefined ? '—' : formatPrice(quote.price, locale)}
            </span>
            <span className={`dsh-invest-market-global-pct ${toneClass(tone)}`}>
              {quote === undefined ? '—' : formatPct(quote.changePct)}
            </span>
          </div>
        );
      })}
    </div>
  );
}

/** 一个指数卡。 */
function IndexCard(props: {
  id: IndexId;
  quote: IndexQuotesPayload['quotes'][number] | undefined;
  unavailable: boolean;
  t: Translate;
  locale: string;
}): ReactNode {
  const { id, quote, unavailable, t, locale } = props;
  const missing = quote === undefined || unavailable;
  const tone = toneOf(quote?.changePct);
  return (
    <div className={`dsh-invest-market-index${missing ? ' is-unavailable' : ''}`}>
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
    </div>
  );
}

/** 涨跌家数。 */
function BreadthBody(props: { value: MarketBreadth; t: Translate; locale: string }): ReactNode {
  const { value, t, locale } = props;
  const total = value.rising + value.falling + value.flat;
  const width = (count: number): string => (total > 0 ? `${(count / total) * 100}%` : '0%');
  return (
    <div
      className="dsh-invest-market-breadth"
      role="img"
      aria-label={`${t('breadth.label')}: ${t('breadth.rising')} ${formatCount(value.rising, locale)}, ${t('breadth.falling')} ${formatCount(value.falling, locale)}, ${t('breadth.flat')} ${formatCount(value.flat, locale)}`}
    >
      <div className="dsh-invest-market-breadth-labels">
        <span className="is-down">{t('breadth.falling')} <strong>{formatCount(value.falling, locale)}</strong></span>
        <span className="is-flat">{t('breadth.flat')} <strong>{formatCount(value.flat, locale)}</strong></span>
        <span className="is-up">{t('breadth.rising')} <strong>{formatCount(value.rising, locale)}</strong></span>
      </div>
      <div className="dsh-invest-market-breadth-track" aria-hidden="true">
        <span className="dsh-invest-market-breadth-seg is-down" style={{ width: width(value.falling) }} />
        <span className="dsh-invest-market-breadth-seg is-flat" style={{ width: width(value.flat) }} />
        <span className="dsh-invest-market-breadth-seg is-up" style={{ width: width(value.rising) }} />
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
function TurnoverBody(props: { value: TurnoverPayload; t: Translate; locale: string }): ReactNode {
  const { value, t, locale } = props;
  // 失败开放：混装的旧 provider 没有 `points`，按空态画，不让整页崩在 `.at()`。
  const points = Array.isArray(value.points) ? value.points : [];
  const latest = points.at(-1);
  if (latest === undefined) return <p className="dsh-invest-market-empty">{t('state.empty')}</p>;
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
function TrendsGrid(props: { value: TrendsPayload; t: Translate }): ReactNode {
  const { value, t } = props;
  return (
    <div className="dsh-invest-market-trends">
      {INDEX_IDS.map((id) => {
        const trend = value.series.find((one) => one.id === id);
        const missing = trend === undefined || value.unavailable.includes(id);
        const last = trend?.points.at(-1)?.price;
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
              <div className="dsh-invest-market-chart-empty" aria-hidden="true" />
            ) : (
              <Sparkline
                points={trend.points.map((one) => one.price)}
                averages={trend.points.map((one) => one.averagePrice)}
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
}): ReactNode {
  return (
    <li className="dsh-invest-market-row">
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
  rows: readonly MoverRow[];
  section: MoverSection;
  t: Translate;
  locale: string;
}): ReactNode {
  const { rows, section, t, locale } = props;
  if (rows.length === 0) return <p className="dsh-invest-market-empty">{t('state.empty')}</p>;
  const flow = section === 'netInflow' || section === 'netOutflow';
  return (
    <ul className="dsh-invest-market-rows">
      {rows.map((row, index) => (
        <Row
          key={row.ticker}
          rank={index + 1}
          name={row.name}
          code={row.ticker}
          tone={toneOf(row.changePct)}
          primary={flow ? (row.netInflow === undefined ? '—' : formatAmount(row.netInflow, locale)) : formatPct(row.changePct)}
          secondary={flow ? formatPct(row.changePct) : formatPrice(row.price, locale)}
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
}): ReactNode {
  const { value, t, locale, retry } = props;
  return (
    <div className="dsh-invest-market-movers">
      {MOVER_SECTIONS.map((section) => {
        const unavailable = value.unavailable.includes(section);
        return (
          <Card key={section} title={t(`movers.${section}`)}>
            {unavailable
              ? <RetryNotice t={t} retry={retry} />
              : <MoverList rows={value[section]} section={section} t={t} locale={locale} />}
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
}): ReactNode {
  const { value, t, locale, retry } = props;
  return (
    <div className="dsh-invest-market-hotspots">
      {HOTSPOT_GROUPS.map((group) => {
        const unavailable = value.unavailable.includes(group);
        const rows = value[group];
        return (
          <Card key={group} title={t(`hotspots.${group}`)}>
            {unavailable ? (
              <RetryNotice t={t} retry={retry} />
            ) : rows.length === 0 ? (
              <p className="dsh-invest-market-empty">{t('state.empty')}</p>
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

/** 一个资讯列表。 */
function NewsList(props: { value: NewsPayload; title: string; t: Translate }): ReactNode {
  const { value, title, t } = props;
  return (
    <Card title={title} className="dsh-invest-market-news-card">
      {value.items.length === 0 ? (
        <p className="dsh-invest-market-empty">{t('state.empty')}</p>
      ) : (
        <ul className="dsh-invest-market-news">
          {value.items.map((item) => (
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
      )}
    </Card>
  );
}

/**
 * 行情页。
 * @param props - 数据面与语言面。
 * @returns 页面。
 */
export function MarketSurface(props: MarketSurfaceProps): ReactNode {
  const { data, localeSource } = props;
  const { t, locale } = useLocale(localeSource);
  const [nonce, setNonce] = useState(0);
  const refreshAll = useCallback(() => { setNonce((one) => one + 1); }, []);

  const global = useDataset<GlobalPayload>(data, 'sina:global', undefined, nonce);
  const indices = useDataset<IndexQuotesPayload>(data, 'tencent:index-quotes', undefined, nonce);
  const breadth = useDataset<MarketBreadth>(data, 'eastmoney:breadth', undefined, nonce);
  const turnover = useDataset<TurnoverPayload>(data, 'tencent:turnover', TURNOVER_PARAMS, nonce);
  const trends = useDataset<TrendsPayload>(data, 'eastmoney:trends', undefined, nonce);
  const movers = useDataset<MoversPayload>(data, 'eastmoney:movers', MOVERS_PARAMS, nonce);
  const hotspots = useDataset<HotspotsPayload>(data, 'eastmoney:hotspots', HOTSPOTS_PARAMS, nonce);
  const headlines = useDataset<NewsPayload>(data, 'eastmoney:headlines', HEADLINES_PARAMS, nonce);
  const flash = useDataset<NewsPayload>(data, 'eastmoney:flash', FLASH_PARAMS, nonce);

  const states = [global, indices, breadth, turnover, trends, movers, hotspots, headlines, flash] as const;
  const updatedAt = latestAsOf(states as readonly DatasetState<unknown>[]);
  const stale = anyStale(states as readonly DatasetState<unknown>[]);
  const status = indices.status === 'ready' ? indices.value.marketStatus : undefined;
  const allEmpty = states.every((one) => one.status === 'empty');

  return (
    <main className="dsh-invest-market-root" aria-label={t('page.title')} data-testid="market-root">
      <header className="dsh-invest-market-header">
        <div className="dsh-invest-market-heading">
          <h2 className="dsh-invest-market-title">{t('page.title')}</h2>
          <p className="dsh-invest-market-subtitle">{t('page.subtitle')}</p>
        </div>
        <div className="dsh-invest-market-actions">
          {status === undefined ? null : (
            <span className={`dsh-invest-market-status is-${status}`}>{t(`status.${status}`)}</span>
          )}
          {stale ? <span className="dsh-invest-market-stale">{t('state.stale')}</span> : null}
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
          <strong>{t('emptyCard.title')}</strong>
          <p>{t('emptyCard.body')}</p>
          {props.onRestartGuide === undefined ? null : (
            <button type="button" className="dsh-invest-market-empty-card-action" onClick={props.onRestartGuide}>
              {t('emptyCard.action')}
            </button>
          )}
        </div>
      ) : null}

      <Section title={t('section.global')}>
        <SectionBody
          state={global}
          t={t}
          skeleton={<SkeletonRows rows={1} />}
        >
          {(value) => <GlobalStrip value={value} t={t} locale={locale} />}
        </SectionBody>
      </Section>

      <Section title={t('section.indices')}>
        <SectionBody state={indices} t={t} skeleton={<SkeletonRows rows={2} />}>
          {(value) => (
            <div className="dsh-invest-market-indices">
              {INDEX_IDS.map((id) => (
                <IndexCard
                  key={id}
                  id={id}
                  quote={value.quotes.find((one) => one.id === id)}
                  unavailable={value.unavailable.includes(id)}
                  t={t}
                  locale={locale}
                />
              ))}
            </div>
          )}
        </SectionBody>
      </Section>

      <Section title={t('section.pulse')}>
        <div className="dsh-invest-market-pulse">
          <Card title={t('breadth.label')}>
            <SectionBody state={breadth} t={t}>
              {(value) => <BreadthBody value={value} t={t} locale={locale} />}
            </SectionBody>
          </Card>
          <Card title={t('turnover.label')}>
            <SectionBody state={turnover} t={t}>
              {(value) => <TurnoverBody value={value} t={t} locale={locale} />}
            </SectionBody>
          </Card>
        </div>
      </Section>

      <Section title={t('section.trends')}>
        <SectionBody state={trends} t={t} skeleton={<SkeletonRows rows={2} />}>
          {(value) => <TrendsGrid value={value} t={t} />}
        </SectionBody>
      </Section>

      <Section title={t('section.movers')}>
        <SectionBody state={movers} t={t} skeleton={<SkeletonRows rows={4} />}>
          {(value) => <MoversGrid value={value} t={t} locale={locale} retry={movers.status === 'error' ? movers.retry : refreshAll} />}
        </SectionBody>
      </Section>

      <Section title={t('section.hotspots')}>
        <SectionBody state={hotspots} t={t} skeleton={<SkeletonRows rows={3} />}>
          {(value) => <HotspotsGrid value={value} t={t} locale={locale} retry={hotspots.status === 'error' ? hotspots.retry : refreshAll} />}
        </SectionBody>
      </Section>

      <Section title={t('section.news')}>
        <div className="dsh-invest-market-news-grid">
          <SectionBody state={headlines} t={t}>
            {(value) => <NewsList value={value} title={t('news.headlines')} t={t} />}
          </SectionBody>
          <SectionBody state={flash} t={t}>
            {(value) => <NewsList value={value} title={t('news.flash')} t={t} />}
          </SectionBody>
        </div>
      </Section>
    </main>
  );
}
