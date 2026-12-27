/** A 股分段共用行情页的布局偏好，只订阅当前分段需要的数据。 */
import { More, StockHeat } from '../pages/heat.tsx';
import { useState, type ReactNode } from 'react';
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
import { ModuleGrid, ModuleTile } from '../components/module-slot.tsx';
import { SCENE_A_SHARE_INDICES, SCENE_BREADTH, SCENE_INDEX_VALUATION } from '../../shared/scenes.ts';
import { SCENE_LHB } from '../../shared/lhb-scene.ts';
import { SCENE_LIMIT_UP } from '../../shared/limit-up-scene.ts';
import { SCENE_MARGIN, type MarginPayload } from '../../shared/margin-scene.ts';
import { SCENE_LOCKUP, type LockupPayload } from '../../shared/lockup-scene.ts';
import {
  SCENE_MARKET_CAPITAL_FLOW,
  SCENE_MARKET_HOT_SECTORS,
  SCENE_MARKET_HOTSPOTS,
  SCENE_MARKET_TURNOVER,
} from '../../shared/live-scenes.ts';
import { SCENE_A_SHARE_MOVERS } from '../../shared/movers-scene.ts';
import {
  SCENE_INTRADAY_TRENDS,
  SCENE_LIMIT_POOLS,
  SCENE_SECTOR_FLOW,
} from '../../shared/surface-scenes.ts';
import { SCENE_DISTRIBUTION } from '../../shared/distribution-scene.ts';
import { SCENE_SIZE_STYLE } from '../../shared/size-scene.ts';
import { SCENE_LIMIT_UP_REVIEW } from '../../shared/limit-up-review-scene.ts';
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
  ConfiguredGate,
  type ChipSpec,
} from '../components/modules/shared.tsx';
import { TurnoverBody } from '../components/modules/turnover.tsx';
import { ValuationSection, type ValuationSpec } from '../components/modules/valuation.tsx';

/** A 股页内导航。 */
export type AShareSegment = 'market' | 'sectors' | 'stocks' | 'review' | 'lhb' | 'ipo';

/** 大盘段里的三个估值指数（理杏仁日频数据，需要 Token）。 */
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
  const stocks = segment === 'stocks';
  const sectors = segment === 'sectors';
  const indices = useDataset<IndexQuotesPayload>(data, SCENE_A_SHARE_INDICES, undefined, nonce, { enabled: overview && marketPrefs.enabled('a-share.indices') });
  const trends = useDataset<TrendsPayload>(data, SCENE_INTRADAY_TRENDS, undefined, nonce, {
    enabled: overview && marketPrefs.enabled('a-share.indices'),
    history: TRENDS_HISTORY,
  });
  const breadth = useDataset<MarketBreadth>(data, SCENE_BREADTH, undefined, nonce, { enabled: overview && marketPrefs.enabled('a-share.pulse') });
  const turnover = useDataset<TurnoverPayload>(data, SCENE_MARKET_TURNOVER, TURNOVER_PARAMS, nonce, { enabled: overview && marketPrefs.enabled('a-share.pulse') });
  const capital = useDataset<CapitalFlowPayload>(data, SCENE_MARKET_CAPITAL_FLOW, CAPITAL_FLOW_PARAMS, nonce, { enabled: overview && marketPrefs.enabled('a-share.capital') });
  const sentiment = useDataset<LimitPoolsPayload>(data, SCENE_LIMIT_POOLS, LIMIT_POOLS_PARAMS, nonce, {
    enabled: overview && marketPrefs.enabled('a-share.sentiment'),
  });
  const distribution = useDataset<DistributionPayload>(data, SCENE_DISTRIBUTION, undefined, nonce, {
    enabled: overview && marketPrefs.enabled('a-share.distribution'),
  });
  const sizeStyle = useDataset<SizeStylePayload>(data, SCENE_SIZE_STYLE, undefined, nonce, {
    enabled: overview && marketPrefs.enabled('a-share.size-style'),
  });
  // 与「涨跌停情绪」共用同一次涨停四池读取（同 dataset + 同参数由宿主去重）。
  const limitReview = useDataset<LimitUpReviewPayload>(data, SCENE_LIMIT_UP_REVIEW, LIMIT_POOLS_PARAMS, nonce, {
    enabled: overview && marketPrefs.enabled('a-share.limit-review'),
  });
  const margin = useDataset<MarginPayload>(data, SCENE_MARGIN, MARGIN_PARAMS, nonce, { enabled: overview && marketPrefs.enabled('a-share.margin') });
  const lockup = useDataset<LockupPayload>(data, SCENE_LOCKUP, LOCKUP_PARAMS_BY_DAYS[lockupDays], nonce, { enabled: overview && marketPrefs.enabled('a-share.lockup') });
  const limitUp = useDataset<LimitUpPayload>(data, SCENE_LIMIT_UP, LIMIT_UP_PARAMS, nonce, { enabled: stocks && stockPrefs.enabled('a-share.limit-up') });
  const lhb = useDataset<LhbPayload>(data, SCENE_LHB, LHB_PARAMS, nonce, { enabled: segment === 'lhb' || (stocks && stockPrefs.enabled('a-share.billboard')) });
  const movers = useDataset<MoversPayload>(data, SCENE_A_SHARE_MOVERS, MOVERS_PARAMS, nonce, { enabled: stocks && stockPrefs.enabled('a-share.movers') });
  const hotspots = useDataset<HotspotsPayload>(data, SCENE_MARKET_HOTSPOTS, HOTSPOTS_PARAMS, nonce, { enabled: sectors && sectorPrefs.enabled('a-share.hotspots') });
  /*
   * 板块热力是 48 行的横截面，只在「板块」段真的被打开时才订阅：它是 push2 上最重
   * 的一条，和指数 / 脉搏 / 资金 / 热点排在同一条配额上，提前订阅会让最后一条排到
   * 8 秒的排队上限之外。切段时先出骨架，比首屏少一块数据更划算。
   */
  const boardFlow = useDataset<BoardFlowPayload>(data, SCENE_SECTOR_FLOW, BOARD_FLOW_PARAMS, nonce, {
    enabled: sectors && sectorPrefs.enabled('a-share.sector-heat'),
  });
  const hotSectors = useDataset<HotSectorsPayload>(data, SCENE_MARKET_HOT_SECTORS, HOT_SECTORS_PARAMS, nonce, { enabled: sectors && sectorPrefs.enabled('a-share.hot-sectors') });
  const valuationEnabled = overview && marketPrefs.enabled('a-share.valuation');
  const valuation300 = useDataset<IndexFundamentalPayload>(
    data, SCENE_INDEX_VALUATION, { market: 'cn', index: '000300' }, nonce, { enabled: valuationEnabled },
  );
  const valuation50 = useDataset<IndexFundamentalPayload>(
    data, SCENE_INDEX_VALUATION, { market: 'cn', index: '000016' }, nonce, { enabled: valuationEnabled },
  );
  const valuation500 = useDataset<IndexFundamentalPayload>(
    data, SCENE_INDEX_VALUATION, { market: 'cn', index: '000905' }, nonce, { enabled: valuationEnabled },
  );

  const states: readonly DatasetState<unknown>[] = overview
    ? [indices, trends, breadth, turnover, capital, sentiment, distribution, sizeStyle, limitReview,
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
  /*
   * 估值是可选增强：没配理杏仁 Token 时三条都会失败，这时整段隐藏，而不是在 A 股页
   * 上摆三张「数据源暂时不可用」。有 Token 时先进 loading（骨架），再出数。
   */
  const valuationStates = [valuation300, valuation50, valuation500];
  // 估值是可选增强：只在至少一条 ready 时画，未配置/空/失败都不先摆骨架。

  /** 一个分区的数据态条。 */
  const chipsFor = <T,>(state: DatasetState<T>): readonly ChipSpec[] => maybeChip(dataChip(t, state, locale));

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
      {segment === 'lhb' && billboard}
      {segment === 'market' ? (
        <ModuleGrid>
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
                chips={maybeChip(dataChip(t, breadth, locale))}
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

          <ModuleTile prefs={marketPrefs} id="a-share.heat" wide>
            <StockHeat {...props} />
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

          <ModuleTile prefs={marketPrefs} id="a-share.valuation">
          <ConfiguredGate states={valuationStates}>
            <Section
              kind="valuation"
              title={t('section.valuation')}
            >
              <ValuationSection
                title={t('section.valuation')}
                cards={[
                  { spec: VALUATIONS[0]!, state: valuation300 },
                  { spec: VALUATIONS[1]!, state: valuation50 },
                  { spec: VALUATIONS[2]!, state: valuation500 },
                ]}
                t={t}
                locale={locale}
              />
            </Section>
          </ConfiguredGate>
          </ModuleTile>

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
        </ModuleGrid>
      ) : null}

      {segment === 'sectors' ? (
        <>
          <ModuleGrid>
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
                <>
                  <small>{t('heat.sample', { n: value.rows.length })}</small>
                  <SectorHeatmap preview={!!props.onHeat} value={value} t={t} locale={locale} closed={quiet} {...openStock} />
                </>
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
        <ModuleGrid>
          <ModuleTile prefs={stockPrefs} id="a-share.limit-up">
          <Section
            kind="limit-up"
            title={t('section.limitUp')}
            chips={chipsFor(limitUp)}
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
