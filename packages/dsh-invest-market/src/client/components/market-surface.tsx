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
  type ReactNode,
} from 'react';
import { RefreshCw } from 'lucide-react';
import type { InvestDataApi } from 'dsh-invest/client/service';
import type { LocaleSource, Translate } from '../i18n.ts';
import {
  formatClock,
  formatPct,
  formatPrice,
  toneOf,
} from '../format.ts';
import { defaultDatasetCache, type DatasetCache } from '../dataset-cache.ts';
import {
  FLASH_PARAMS,
  HEADLINES_PARAMS,
  HOTSPOTS_PARAMS,
  MOVERS_PARAMS,
  TURNOVER_PARAMS,
} from '../dataset-params.ts';
import { useDataset, type DatasetState } from '../use-dataset.ts';
import { isQuietPhase, resolveMarketPhase } from '../market-phase.ts';
import { INDEX_TICKERS } from '../instrument-link.ts';
import type {
  GlobalAssetId,
  GlobalPayload,
  GlobalQuote,
  HotspotsPayload,
  IndexId,
  IndexQuotesPayload,
  IndexQuote,
  MarketBreadth,
  MarketStatus,
  MoversPayload,
  NewsPayload,
  TrendsPayload,
  TurnoverPayload,
} from '../market-data.ts';
import type { OpenInstrumentTarget } from '../types.ts';
import {
  Card,
  EmptyCard,
  EmptyState,
  RetryNotice,
  Section,
  SectionBody,
  SkeletonRows,
  dataChip,
  latestAsOf,
  listOf,
  maybeChip,
  toneClass,
  useLocale,
  type ChipSpec,
} from './modules/shared.tsx';
import { BreadthBody } from './modules/breadth.tsx';
import { GlobalIndices } from './modules/global-indices.tsx';
import { HotspotsGrid } from './modules/hotspots.tsx';
import { INDEX_IDS, IndexBoard } from './modules/index-board.tsx';
import { MoversGrid } from './modules/movers.tsx';
import { NewsList } from './modules/news.tsx';
import { TurnoverBody } from './modules/turnover.tsx';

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

/** 是合法的交易状态吗（缓存里可能是旧形状）。 */
function isMarketStatus(value: unknown): value is MarketStatus {
  return value === 'preopen' || value === 'auction' || value === 'trading'
    || value === 'break' || value === 'closed';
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

/** 非交易时段的阶段条；交易中/集合竞价不占位置。 */
function phaseChip(t: Translate, phase: MarketStatus): ChipSpec | undefined {
  if (!isQuietPhase(phase)) return undefined;
  if (phase === 'closed') return { tone: 'closed', label: t('state.closed') };
  if (phase === 'break') return { tone: 'closed', label: t('status.break') };
  if (phase === 'preopen') return { tone: 'closed', label: t('status.preopen') };
  return undefined;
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
        <EmptyCard
          title={quiet ? t('emptyCard.closedTitle') : t('emptyCard.title')}
          body={quiet ? t('emptyCard.closedBody') : t('emptyCard.body')}
          actionLabel={t('emptyCard.action')}
          {...(props.onRestartGuide === undefined ? {} : { onAction: props.onRestartGuide })}
        />
      ) : null}

      <Section kind="global" title={t('section.global')} chips={chipsFor(global)}>
        <SectionBody state={global} t={t} closed={false} skeleton={<SkeletonRows rows={1} />}>
          {(value) => (
            <GlobalIndices
              value={value}
              t={t}
              locale={locale}
              now={nowMs}
              {...(props.onOpenInstrument === undefined ? {} : { onOpen: props.onOpenInstrument })}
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
