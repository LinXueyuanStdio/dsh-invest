/** A 股分段共用行情页的布局偏好，只订阅当前分段需要的数据。 */
import { limitEvents } from '../activity.ts';
import { LimitTimeline, SectorLeaders, StockActivity } from '../components/modules/activity.tsx';
import { More, StockHeat } from '../pages/heat.tsx';
import { MarketVisibilityContext } from '../visibility.ts';
import { useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  BOARD_FLOW_PARAMS,
  LOCKUP_PARAMS_BY_DAYS,
  type LockupRange,
  CAPITAL_FLOW_PARAMS,
  HOTSPOTS_PARAMS,
  LIMIT_POOLS_PARAMS,
  HOT_SECTORS_PARAMS,
  LHB_PARAMS,
  LIMIT_UP_PARAMS,
  MARGIN_PARAMS,
  MOVERS_PARAMS,
  TURNOVER_PARAMS,
} from '../dataset-params.ts';
import { hiddenByConfiguration, useDataset, type DatasetState } from '../use-dataset.ts';
import { A_SHARE_PAGE_KEYS, useModulePrefs } from '../module-prefs.ts';
import { LayoutFooter } from '../components/layout-footer.tsx';
import { ModuleGrid, ModuleTile, ScenePanel } from '../components/module-slot.tsx';
import { CARD_SCENES } from '../card-scenes.ts';
import type { MarginPayload } from '../../shared/margin-scene.ts';
import type { LockupPayload } from '../../shared/lockup-scene.ts';
import { INDEX_TICKERS } from '../instrument-link.ts';
import { isMarketStatus, isQuietPhase, resolveMarketPhase } from '../market-phase.ts';
import type { DictKey } from '../i18n.ts';
import type {
  BoardFlowPayload,
  CapitalFlowPayload,
  DistributionPayload,
  LimitUpReviewPayload,
  SizeStylePayload,
  IndexFundamentalPayload,
  HotSectorsPayload,
  IndexId,
  IndexQuote,
  IndexQuotesPayload,
  LhbPayload,
  LimitPoolsPayload,
  LimitUpPayload,
  MarketBreadth,
  MoversPayload,
  HotspotsPayload,
  TrendsPayload,
  TurnoverPayload,
} from '../market-data.ts';
import { TRENDS_HISTORY } from '../history.ts';
import type { MarketTabProps } from '../types.ts';
import { BreadthBody } from '../components/modules/breadth.tsx';
import { CapitalFlowList } from '../components/modules/capital-flow.tsx';
import { HotSectorList } from '../components/modules/hot-sectors.tsx';
import { HotspotsGrid } from '../components/modules/hotspots.tsx';
import { MarketValuation, signals, SignalSection } from '../components/a-share-signals.tsx';
import { PeriodReturns } from '../components/period-returns.tsx';
import { INDEX_IDS, IndexBoard } from '../components/modules/index-board.tsx';
import { IpoCalendar, Review, SectorDirectory } from './research.tsx';
import { LhbBoard } from '../components/modules/lhb.tsx';
import { LimitSentimentBoard } from '../components/modules/limit-sentiment.tsx';
import { LimitReviewBoard } from '../components/modules/limit-review.tsx';
import { DistributionBoard } from '../components/modules/distribution.tsx';
import { SizeStyleBoard } from '../components/modules/size-style.tsx';
import { SectorHeatmap } from '../components/modules/sector-heat.tsx';
import { MarginBoard } from '../components/modules/margin.tsx';
import { LockupBoard } from '../components/modules/lockup.tsx';
import { LimitUpBoard } from '../components/modules/limit-up.tsx';
import { MoversGrid } from '../components/modules/movers.tsx';
import {
  Card,
  EmptyCard,
  EmptyState,
  Section,
  SectionBody,
  SkeletonRows,
  dataChip,
  maybeChip,
  phaseChip,
  retryActionOf,
  useLocale,
  useReportDataTime,
  type ChipSpec,
} from '../components/modules/shared.tsx';
import { TurnoverBody } from '../components/modules/turnover.tsx';
import { ValuationSection, type ValuationSpec } from '../components/modules/valuation.tsx';

/** A 股页内导航。 */
export type AShareSegment = 'market' | 'sectors' | 'stocks' | 'review' | 'lhb' | 'ipo';

/** 宽基估值概览。 */
const VALUATIONS: readonly ValuationSpec[] = [
  { id: 'csi300', labelKey: 'valuation.csi300', market: 'cn', index: '000300' },
  { id: 'sse50', labelKey: 'valuation.sse50', market: 'cn', index: '000016' },
  { id: 'csi500', labelKey: 'valuation.csi500', market: 'cn', index: '000905' },
];

/** 页签的顺序与标题。 */
const SEGMENTS: readonly { readonly id: AShareSegment; readonly titleKey: DictKey }[] = [
  { id: 'market', titleKey: 'aShare.segment.market' },
  { id: 'review', titleKey: 'research.review' },
  { id: 'sectors', titleKey: 'aShare.segment.sectors' },
  { id: 'stocks', titleKey: 'aShare.segment.stocks' },
  { id: 'lhb', titleKey: 'section.lhb' },
  { id: 'ipo', titleKey: 'research.ipo' },
];

/**
 * A 股页。
 * @param props - 数据面、语言面、刷新 nonce 与打开动作。
 * @returns 页面内容。
 */
export function AShareTab(props: MarketTabProps): ReactNode {
  const { data, nonce, localeSource } = props;
  const { t, locale } = useLocale(localeSource);
  const now = props.now ?? (() => Date.now());
  const [segment, setSegment] = useState<AShareSegment>('market');
  const [lockupDays, setLockupDays] = useState<LockupRange>(90);
  const marketPrefs = useModulePrefs('a-share/market');
  const sectorPrefs = useModulePrefs('a-share/sectors');
  const stockPrefs = useModulePrefs('a-share/stocks');

  const overview = segment === 'market';
  // 切分类后核心保留上一页订阅 1 秒。次屏卡等旧订阅释放，避免挤占首屏轮询名额。
  const visible = useContext(MarketVisibilityContext) && overview;
  const [secondaryVisible, setSecondaryVisible] = useState(visible && typeof IntersectionObserver === 'undefined');
  useEffect(() => {
    if (!visible) { setSecondaryVisible(false); return; }
    if (secondaryVisible) return;
    const timer = setTimeout(() => setSecondaryVisible(true), 1100);
    return () => clearTimeout(timer);
  }, [visible, secondaryVisible]);
  const stocks = segment === 'stocks';
  const sectors = segment === 'sectors';
  const timelineEnabled = overview && marketPrefs.enabled('a-share.timeline');
  const activityEnabled = timelineEnabled || (overview && marketPrefs.enabled('a-share.activity'));
  const timeline = useDataset<LimitUpPayload>(data, CARD_SCENES['a-share.timeline'][0], LIMIT_POOLS_PARAMS, nonce, { enabled: activityEnabled });
  const indices = useDataset<IndexQuotesPayload>(data, CARD_SCENES['a-share.indices'][0], undefined, nonce, { enabled: overview && marketPrefs.enabled('a-share.indices') });
  const trends = useDataset<TrendsPayload>(data, CARD_SCENES['a-share.indices'][1], undefined, nonce, {
    enabled: timelineEnabled || (overview && marketPrefs.enabled('a-share.indices')),
    history: TRENDS_HISTORY,
  });
  const breadth = useDataset<MarketBreadth>(data, CARD_SCENES['a-share.pulse'][0], undefined, nonce, {
    enabled: overview && marketPrefs.enabled('a-share.pulse'), firstFrameTimeoutMs: 40_000,
  });
  const turnover = useDataset<TurnoverPayload>(data, CARD_SCENES['a-share.pulse'][1], TURNOVER_PARAMS, nonce, { enabled: overview && marketPrefs.enabled('a-share.pulse') });
  const capital = useDataset<CapitalFlowPayload>(data, CARD_SCENES['a-share.capital'][0], CAPITAL_FLOW_PARAMS, nonce, { enabled: overview && marketPrefs.enabled('a-share.capital') });
  const sentiment = useDataset<LimitPoolsPayload>(data, CARD_SCENES['a-share.sentiment'][0], LIMIT_POOLS_PARAMS, nonce, {
    enabled: activityEnabled || (overview && marketPrefs.enabled('a-share.sentiment')),
  });
  const distribution = useDataset<DistributionPayload>(data, CARD_SCENES['a-share.distribution'][0], undefined, nonce, {
    enabled: overview && marketPrefs.enabled('a-share.distribution'), visible: secondaryVisible, firstFrameTimeoutMs: 40_000,
  });
  const sizeStyle = useDataset<SizeStylePayload>(data, CARD_SCENES['a-share.size-style'][0], undefined, nonce, {
    enabled: overview && marketPrefs.enabled('a-share.size-style'), visible: secondaryVisible,
  });
  // 与「涨跌停情绪」共用同一次涨停四池读取（同 dataset + 同参数由宿主去重）。
  const limitReview = useDataset<LimitUpReviewPayload>(data, CARD_SCENES['a-share.limit-review'][0], LIMIT_POOLS_PARAMS, nonce, {
    enabled: overview && marketPrefs.enabled('a-share.limit-review'), visible: secondaryVisible,
  });
  const margin = useDataset<MarginPayload>(data, CARD_SCENES['a-share.margin'][0], MARGIN_PARAMS, nonce, { enabled: overview && marketPrefs.enabled('a-share.margin'), visible: secondaryVisible });
  const lockup = useDataset<LockupPayload>(data, CARD_SCENES['a-share.lockup'][0], LOCKUP_PARAMS_BY_DAYS[lockupDays], nonce, { enabled: overview && marketPrefs.enabled('a-share.lockup'), visible: secondaryVisible });
  const limitUp = useDataset<LimitUpPayload>(data, CARD_SCENES['a-share.limit-up'][0], LIMIT_UP_PARAMS, nonce, { enabled: stocks && stockPrefs.enabled('a-share.limit-up') });
  const lhb = useDataset<LhbPayload>(data, CARD_SCENES['a-share.billboard'][0], LHB_PARAMS, nonce, { enabled: segment === 'lhb' || (stocks && stockPrefs.enabled('a-share.billboard')) });
  const movers = useDataset<MoversPayload>(data, CARD_SCENES['a-share.movers'][0], MOVERS_PARAMS, nonce, { enabled: stocks && stockPrefs.enabled('a-share.movers') });
  const hotspots = useDataset<HotspotsPayload>(data, CARD_SCENES['a-share.hotspots'][0], HOTSPOTS_PARAMS, nonce, {
    visible: sectors || secondaryVisible,
    enabled: (sectors && sectorPrefs.enabled('a-share.hotspots')) || (overview && marketPrefs.enabled('a-share.leaders')),
  });
  /*
   * 板块热力是 48 行的横截面，只在「板块」段真的被打开时才订阅：它是 push2 上最重
   * 的一条，和指数 / 脉搏 / 资金 / 热点排在同一条配额上，提前订阅会让最后一条排到
   * 8 秒的排队上限之外。切段时先出骨架，比首屏少一块数据更划算。
   */
  const boardFlow = useDataset<BoardFlowPayload>(data, CARD_SCENES['a-share.sector-heat'][0], BOARD_FLOW_PARAMS, nonce, {
    enabled: sectors && sectorPrefs.enabled('a-share.sector-heat'),
  });
  const hotSectors = useDataset<HotSectorsPayload>(data, CARD_SCENES['a-share.hot-sectors'][0], HOT_SECTORS_PARAMS, nonce, { enabled: sectors && sectorPrefs.enabled('a-share.hot-sectors') });
  const valuationEnabled = overview && marketPrefs.enabled('a-share.valuation');
  const valuation300 = useDataset<IndexFundamentalPayload>(
    data, CARD_SCENES['a-share.valuation'][0], { market: 'cn', index: '000300' }, nonce, { enabled: valuationEnabled, visible: secondaryVisible },
  );
  const valuation50 = useDataset<IndexFundamentalPayload>(
    data, CARD_SCENES['a-share.valuation'][0], { market: 'cn', index: '000016' }, nonce, { enabled: valuationEnabled, visible: secondaryVisible },
  );
  const valuation500 = useDataset<IndexFundamentalPayload>(
    data, CARD_SCENES['a-share.valuation'][0], { market: 'cn', index: '000905' }, nonce, { enabled: valuationEnabled, visible: secondaryVisible },
  );

  const states: readonly DatasetState<unknown>[] = overview
    ? [indices, trends, timeline, hotspots, breadth, turnover, capital, sentiment, distribution, sizeStyle, limitReview,
      lockup, margin, valuation300, valuation50, valuation500]
    : stocks ? [limitUp, lhb, movers]
    : sectors ? [hotspots, hotSectors, boardFlow]
    : segment === 'lhb' ? [lhb] : [];
  useReportDataTime(states, props.onDataTime);

  const reported = indices.status === 'ready' ? indices.value.marketStatus : undefined;
  const phase = resolveMarketPhase(isMarketStatus(reported) ? reported : undefined, now());
  const quiet = isQuietPhase(phase);
  const quietChip = phaseChip(t, phase);
  const allEmpty = (overview || stocks) && states.every(one => one.status === 'empty');
  // 仅缺源或未配置时隐藏；临时失败保留切换指数和重试入口。
  const valuationStates = [valuation300, valuation50, valuation500];
  const showValuation = valuationStates.some(state =>
    state.status === 'ready' || (state.status === 'error' && !hiddenByConfiguration(state)));

  /** 一个分区的数据态条。 */
  const chipsFor = <T,>(state: DatasetState<T>): readonly ChipSpec[] => {
    const chips = maybeChip(dataChip(t, state, locale));
    if (state.status !== 'ready') return chips;
    if (state.source === 'tushare:limit-pools') {
      return [...chips, { tone: 'closed', label: t('state.dailyLimits') }];
    }
    if (state.source === 'baostock:market-breadth') {
      return [...chips, { tone: 'closed', label: t('state.shSzSnapshot') }];
    }
    if (state.source === 'tushare:market-breadth') {
      return [...chips, { tone: 'closed', label: t('state.dailySnapshot') }];
    }
    return chips;
  };

  /** 分时失败时指数区仍要能重试它自己那一条：两条 dataset 各自独立。 */
  const trendRetry = trends.status === 'error'
    ? { label: t('state.retry'), onClick: trends.retry }
    : undefined;
  const indexChips: readonly ChipSpec[] = trends.status === 'error'
    ? [...chipsFor(indices), { tone: 'error', label: t('trends.unavailable') }]
    : chipsFor(indices);

  const openStock = props.onOpenInstrument === undefined
    ? {}
    : { onOpenInstrument: props.onOpenInstrument };

  const activity = useMemo(() => limitEvents(sentiment.status === 'ready' ? sentiment.value : undefined,
    timeline.status === 'ready' ? timeline.value : undefined), [sentiment, timeline]);
  // 同日参与合并的旧帧也要标旧，只有汇总时不能掩盖另一条明细的加载或错误。
  const matching = [timeline, sentiment].filter(s => s.status === 'ready' && s.value.date === activity.date);
  const pending = [timeline, sentiment].find(s => s.status === 'loading' || (s.status === 'error' && !hiddenByConfiguration(s)));
  const activityState = (!activity.events.length && pending)
    || matching.find(s => s.status === 'ready' && (s.cached || s.stale))
    || matching[0] || (hiddenByConfiguration(timeline) ? sentiment : timeline);
  const activityProps = { t, locale, closed: quiet, ...openStock, ...activity, state: activityState };

  const signalTile = (kind: typeof signals[number]) => (
    <ModuleTile prefs={marketPrefs} id={`a-share.${kind}` as const}>
      <SignalSection page={props} kind={kind} />
    </ModuleTile>
  );

  const billboard = (
    <Section kind="lhb" title={t('section.lhb')} chips={chipsFor(lhb)} retry={retryActionOf(t, lhb)}>
      <SectionBody state={lhb} t={t} closed={quiet} skeleton={<SkeletonRows rows={4} />}>
        {value => <LhbBoard value={value} t={t} locale={locale} closed={quiet} {...openStock} />}
      </SectionBody>
    </Section>
  );

  return (
    <div className="dsh-invest-market-page">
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

      <div className="dsh-invest-market-segments" role="group" aria-label={t('aShare.segments')}>
        {SEGMENTS.map((one) => (
          <button
            key={one.id}
            type="button"
            className="dsh-invest-market-segment"
            data-segment={one.id}
            aria-pressed={segment === one.id}
            onClick={() => { setSegment(one.id); }}
          >
            {t(one.titleKey)}
          </button>
        ))}
      </div>

      {segment === 'review' && <Review ctx={props} />}
      {segment === 'ipo' && <IpoCalendar ctx={props} />}
      {segment === 'lhb' && <ScenePanel scene={CARD_SCENES['a-share.billboard'][0]}>{billboard}</ScenePanel>}
      {segment === 'market' ? (
        <ModuleGrid localeSource={localeSource}>
          <ModuleTile prefs={marketPrefs} id="a-share.indices" wide>
          <Section
            kind="indices"
            title={t('section.indices')}
            chips={indexChips}
            retry={retryActionOf(t, indices) ?? trendRetry}
          >
            <SectionBody state={indices} t={t} closed={quiet} skeleton={<SkeletonRows rows={2} />}>
              {(value) => {
                const quotes = Array.isArray(value.quotes) ? value.quotes : [];
                // 整份载荷没有一条指数时是空态；四个「不可用」卡片只会让人以为缺了四行。
                if (quotes.length === 0) return <EmptyState t={t} closed={quiet} />;
                return (
                  <IndexBoard
                    quotes={quotes}
                    unavailable={Array.isArray(value.unavailable) ? value.unavailable : []}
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
                            // 腾讯的指数 K 线（fqkline）对 sh000001 / sz399001 都可用；
                            // 东财 push2his 在部分网络下会 socket hang up，指数页就没图。
                            venue: 'tencent.index',
                            ticker,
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
            <PeriodReturns page={props} kind="index" t={t} instruments={INDEX_IDS.map(id => ({
              ticker: INDEX_TICKERS[id].slice(2), name: t(`index.${id}`),
            }))} />
          </Section>
          </ModuleTile>

          <ModuleTile prefs={marketPrefs} id="a-share.pulse" wide>
          <Section kind="pulse" title={t('section.pulse')}>
            <div className="dsh-invest-market-pulse">
              <Card
                module="breadth"
                title={t('breadth.label')}
                t={t}
                chips={chipsFor(breadth)}
                retry={breadth.status === 'ready' && (breadth.cached || breadth.stale) ? breadth.retry : undefined}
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
                retry={turnover.status === 'ready' && (turnover.cached || turnover.stale) ? turnover.retry : undefined}
              >
                <SectionBody state={turnover} t={t} closed={quiet}>
                  {(value) => <TurnoverBody value={value} t={t} locale={locale} closed={quiet} />}
                </SectionBody>
              </Card>
            </div>
          </Section>
          </ModuleTile>

          {hiddenByConfiguration(distribution) ? null : (
          <ModuleTile prefs={marketPrefs} id="a-share.distribution">
          <Section
            kind="distribution"
            title={t('section.distribution')}
            chips={chipsFor(distribution)}
            retry={retryActionOf(t, distribution)}
          >
            <SectionBody state={distribution} t={t} closed={quiet} skeleton={<SkeletonRows rows={2} />}>
              {(value) => (
                <DistributionBoard value={value} t={t} locale={locale} closed={quiet} />
              )}
            </SectionBody>
          </Section>
          </ModuleTile>
          )}

          {hiddenByConfiguration(sizeStyle) ? null : (
          <ModuleTile prefs={marketPrefs} id="a-share.size-style">
          <Section
            kind="size-style"
            title={t('section.sizeStyle')}
            chips={chipsFor(sizeStyle)}
            retry={retryActionOf(t, sizeStyle)}
          >
            <SectionBody state={sizeStyle} t={t} closed={quiet} skeleton={<SkeletonRows rows={1} />}>
              {(value) => (
                <SizeStyleBoard value={value} t={t} locale={locale} closed={quiet} />
              )}
            </SectionBody>
          </Section>
          </ModuleTile>
          )}

          <ModuleTile prefs={marketPrefs} id="a-share.leaders">
            <SectorLeaders {...openStock} t={t} locale={locale} closed={quiet} state={hotspots} more={() => setSegment('sectors')} />
          </ModuleTile>
          <ModuleTile prefs={marketPrefs} id="a-share.heat" wide>
            <StockHeat {...props} />
          </ModuleTile>
          <ModuleTile prefs={marketPrefs} id="a-share.timeline">
            <LimitTimeline {...activityProps} trends={trends} />
          </ModuleTile>
          <ModuleTile prefs={marketPrefs} id="a-share.activity">
            <StockActivity {...activityProps} page={props} />
          </ModuleTile>

          {hiddenByConfiguration(sentiment) ? null : (
          <ModuleTile prefs={marketPrefs} id="a-share.sentiment">
          <Section
            kind="sentiment"
            title={t('section.sentiment')}
            chips={chipsFor(sentiment)}
            retry={retryActionOf(t, sentiment)}
          >
            <SectionBody state={sentiment} t={t} closed={quiet} skeleton={<SkeletonRows rows={2} />}>
              {(value) => (
                <LimitSentimentBoard value={value} t={t} locale={locale} closed={quiet} />
              )}
            </SectionBody>
          </Section>
          </ModuleTile>
          )}

          {hiddenByConfiguration(limitReview) ? null : (
          <ModuleTile prefs={marketPrefs} id="a-share.limit-review">
          <Section
            kind="limit-review"
            title={t('section.limitReview')}
            chips={chipsFor(limitReview)}
            retry={retryActionOf(t, limitReview)}
          >
            <SectionBody state={limitReview} t={t} closed={quiet} skeleton={<SkeletonRows rows={2} />}>
              {(value) => (
                <LimitReviewBoard value={value} t={t} locale={locale} closed={quiet} />
              )}
            </SectionBody>
          </Section>
          </ModuleTile>
          )}

          <MarketVisibilityContext.Provider value={visible && secondaryVisible}>
            {signalTile('mood')}
            {signalTile('flows')}
          </MarketVisibilityContext.Provider>

          <ModuleTile prefs={marketPrefs} id="a-share.capital">
          <Section
            kind="capital-flow"
            title={t(capital.status === 'ready' && capital.value.basis === 'net' ? 'section.capitalFlowNet' : 'section.capitalFlow')}
            chips={chipsFor(capital)}
            retry={retryActionOf(t, capital)}
          >
            <SectionBody state={capital} t={t} closed={quiet} skeleton={<SkeletonRows rows={4} />}>
              {(value) => (
                <CapitalFlowList value={value} t={t} locale={locale} closed={quiet} {...openStock} />
              )}
            </SectionBody>
          </Section>
          </ModuleTile>

          <ModuleTile prefs={marketPrefs} id="a-share.margin">
          <Section
            kind="margin"
            title={t('section.margin')}
            chips={chipsFor(margin)}
            retry={retryActionOf(t, margin)}
          >
            <SectionBody state={margin} t={t} closed={quiet} skeleton={<SkeletonRows rows={4} />}>
              {(value) => (
                <MarginBoard value={value} t={t} locale={locale} closed={quiet} {...openStock} />
              )}
            </SectionBody>
          </Section>
          </ModuleTile>

          <ModuleTile prefs={marketPrefs} id="a-share.lockup">
          <Section
            kind="lockup"
            title={t('section.lockup')}
            chips={chipsFor(lockup)}
            retry={retryActionOf(t, lockup)}
          >
            <SectionBody state={lockup} t={t} closed={quiet} skeleton={<SkeletonRows rows={4} />}>
              {(value) => (
                <LockupBoard
                  value={value}
                  t={t}
                  locale={locale}
                  closed={quiet}
                  days={lockupDays}
                  onDaysChange={setLockupDays}
                  {...openStock}
                />
              )}
            </SectionBody>
          </Section>
          </ModuleTile>

          <MarketVisibilityContext.Provider value={visible && secondaryVisible}>
            <ModuleTile prefs={marketPrefs} id="a-share.valuation">
              {showValuation && <MarketValuation page={props} t={t}
                sources={valuationStates.flatMap(s => s.status === 'ready' && s.source ? [s.source] : [])}>
                <ValuationSection
                  title={t('section.valuation')}
                  cards={VALUATIONS.map((spec, i) => ({ spec, state: valuationStates[i]! }))}
                  t={t}
                  locale={locale}
                />
              </MarketValuation>}
            </ModuleTile>
            {signalTile('linkage')}
            {signalTile('money')}
            {signalTile('bonds')}
          </MarketVisibilityContext.Provider>
        </ModuleGrid>
      ) : null}

      {segment === 'sectors' ? (
        <>
          <ModuleGrid localeSource={localeSource}>
          {hiddenByConfiguration(boardFlow) ? null : (
          <ModuleTile prefs={sectorPrefs} id="a-share.sector-heat" wide={boardFlow.status === 'ready'}>
          <Section
            kind="sector-heat"
            more={<More {...props} mode="boards" />}
            title={t('section.sectorHeat')}
            chips={chipsFor(boardFlow)}
            retry={retryActionOf(t, boardFlow)}
          >
            <SectionBody state={boardFlow} t={t} closed={quiet} skeleton={<SkeletonRows rows={4} />}>
              {(value) => (
                <SectorHeatmap preview={!!props.onHeat} value={value} t={t} locale={locale} closed={quiet} {...openStock} />
              )}
            </SectionBody>
          </Section>
          </ModuleTile>
          )}

          <ModuleTile prefs={sectorPrefs} id="a-share.hotspots" wide>
          <Section
            kind="hotspots"
            title={t('section.hotspots')}
            chips={chipsFor(hotspots)}
            retry={retryActionOf(t, hotspots)}
          >
            <SectionBody state={hotspots} t={t} closed={quiet} skeleton={<SkeletonRows rows={3} />}>
              {(value) => <HotspotsGrid locale={locale} value={value} t={t} retry={hotspots.retry} closed={quiet} {...openStock} />}
            </SectionBody>
          </Section>
          </ModuleTile>

          <ModuleTile prefs={sectorPrefs} id="a-share.hot-sectors">
          <Section
            kind="hot-sectors"
            title={t('section.hotSectors')}
            chips={chipsFor(hotSectors)}
            retry={retryActionOf(t, hotSectors)}
          >
            <SectionBody state={hotSectors} t={t} closed={quiet} skeleton={<SkeletonRows rows={4} />}>
              {(value) => (
                <HotSectorList value={value} t={t} locale={locale} closed={quiet} {...openStock} />
              )}
            </SectionBody>
          </Section>
          </ModuleTile>
          </ModuleGrid>
          <SectorDirectory ctx={props} />
        </>
      ) : null}

      {segment === 'stocks' ? (
        <ModuleGrid localeSource={localeSource}>
          <ModuleTile prefs={stockPrefs} id="a-share.limit-up">
          <Section
            kind="limit-up"
            title={t('section.limitUp')}
            chips={limitUp.status === 'ready' && limitUp.value.date
              ? [...chipsFor(limitUp), { tone: 'closed', label: limitUp.value.date }]
              : chipsFor(limitUp)}
            retry={retryActionOf(t, limitUp)}
          >
            <SectionBody state={limitUp} t={t} closed={quiet} skeleton={<SkeletonRows rows={4} />}>
              {(value) => (
                <LimitUpBoard value={value} t={t} locale={locale} closed={quiet} {...openStock} />
              )}
            </SectionBody>
          </Section>
          </ModuleTile>

          <ModuleTile prefs={stockPrefs} id="a-share.billboard">
            {billboard}
          </ModuleTile>

          <ModuleTile prefs={stockPrefs} id="a-share.movers" wide>
          <Section
            kind="movers"
            title={t('section.movers')}
            chips={chipsFor(movers)}
            retry={retryActionOf(t, movers)}
          >
            <SectionBody state={movers} t={t} closed={quiet} skeleton={<SkeletonRows rows={4} />}>
              {(value) => (
                <MoversGrid value={value} t={t} locale={locale} retry={movers.retry} closed={quiet} {...openStock} />
              )}
            </SectionBody>
          </Section>
          </ModuleTile>
        </ModuleGrid>
      ) : null}

      {(segment === 'market' || segment === 'sectors' || segment === 'stocks') &&
        <LayoutFooter pageKey={A_SHARE_PAGE_KEYS[segment]} localeSource={localeSource} />}
    </div>
  );
}
