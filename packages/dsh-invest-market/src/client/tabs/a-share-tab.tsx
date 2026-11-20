/**
 * A 股分类页：指数（含分时）→ 市场脉搏 → 个股排行 → 板块热点。
 *
 * 六条 dataset 各自独立：一条失败只坏一个分区；分时失败只让指数卡少一条曲线，
 * 报价照常显示。休市是**整页的一件事**，只在页内说一次，不在四个分区各挂一条
 * —— 那正是上一版最吵的地方。
 *
 * @module dsh-invest-market/client/tabs/a-share-tab
 */

import type { ReactNode } from 'react';
import {
  CAPITAL_FLOW_PARAMS,
  HOTSPOTS_PARAMS,
  LIMIT_UP_PARAMS,
  MOVERS_PARAMS,
  TURNOVER_PARAMS,
} from '../dataset-params.ts';
import { useDataset, type DatasetState } from '../use-dataset.ts';
import { INDEX_TICKERS } from '../instrument-link.ts';
import { isMarketStatus, isQuietPhase, resolveMarketPhase } from '../market-phase.ts';
import type {
  CapitalFlowPayload,
  IndexId,
  IndexQuote,
  IndexQuotesPayload,
  LimitUpPayload,
  MarketBreadth,
  MoversPayload,
  HotspotsPayload,
  TrendsPayload,
  TurnoverPayload,
} from '../market-data.ts';
import type { MarketTabProps } from '../types.ts';
import { BreadthBody } from '../components/modules/breadth.tsx';
import { CapitalFlowList } from '../components/modules/capital-flow.tsx';
import { LimitUpBoard } from '../components/modules/limit-up.tsx';
import { HotspotsGrid } from '../components/modules/hotspots.tsx';
import { IndexBoard } from '../components/modules/index-board.tsx';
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

/**
 * A 股页。
 * @param props - 数据面、语言面、刷新 nonce 与打开动作。
 * @returns 页面内容。
 */
export function AShareTab(props: MarketTabProps): ReactNode {
  const { data, cache, nonce, localeSource } = props;
  const { t, locale } = useLocale(localeSource);
  const now = props.now ?? (() => Date.now());

  const indices = useDataset<IndexQuotesPayload>(data, 'tencent:index-quotes', undefined, nonce, cache);
  const trends = useDataset<TrendsPayload>(data, 'eastmoney:trends', undefined, nonce, cache);
  const breadth = useDataset<MarketBreadth>(data, 'eastmoney:breadth', undefined, nonce, cache);
  const turnover = useDataset<TurnoverPayload>(data, 'tencent:turnover', TURNOVER_PARAMS, nonce, cache);
  const capital = useDataset<CapitalFlowPayload>(data, 'eastmoney:capital-flow', CAPITAL_FLOW_PARAMS, nonce, cache);
  const limitUp = useDataset<LimitUpPayload>(data, 'eastmoney:limit-up', LIMIT_UP_PARAMS, nonce, cache);
  const movers = useDataset<MoversPayload>(data, 'eastmoney:movers', MOVERS_PARAMS, nonce, cache);
  const hotspots = useDataset<HotspotsPayload>(data, 'eastmoney:hotspots', HOTSPOTS_PARAMS, nonce, cache);

  const states = [indices, trends, breadth, turnover, capital, limitUp, movers, hotspots] as const;
  useReportDataTime(states as readonly DatasetState<unknown>[], props.onDataTime);

  const reported = indices.status === 'ready' ? indices.value.marketStatus : undefined;
  const phase = resolveMarketPhase(isMarketStatus(reported) ? reported : undefined, now());
  const quiet = isQuietPhase(phase);
  const quietChip = phaseChip(t, phase);
  const allEmpty = states.every((one) => one.status === 'empty');

  /** 一个分区的数据态条。 */
  const chipsFor = <T,>(state: DatasetState<T>): readonly ChipSpec[] => maybeChip(dataChip(t, state, locale));

  /** 分时失败时指数区仍要能重试它自己那一条：两条 dataset 各自独立。 */
  const trendRetry = trends.status === 'error'
    ? { label: t('state.retry'), onClick: trends.retry }
    : undefined;
  const indexChips: readonly ChipSpec[] = trends.status === 'error'
    ? [...chipsFor(indices), { tone: 'error', label: t('trends.unavailable') }]
    : chipsFor(indices);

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

      <Section
        kind="capital-flow"
        title={t('section.capitalFlow')}
        chips={chipsFor(capital)}
        retry={retryActionOf(t, capital)}
      >
        <SectionBody state={capital} t={t} closed={quiet} skeleton={<SkeletonRows rows={4} />}>
          {(value) => (
            <CapitalFlowList
              value={value}
              t={t}
              locale={locale}
              closed={quiet}
              {...(props.onOpenInstrument === undefined ? {} : { onOpenInstrument: props.onOpenInstrument })}
            />
          )}
        </SectionBody>
      </Section>

      <Section
        kind="limit-up"
        title={t('section.limitUp')}
        chips={chipsFor(limitUp)}
        retry={retryActionOf(t, limitUp)}
      >
        <SectionBody state={limitUp} t={t} closed={quiet} skeleton={<SkeletonRows rows={4} />}>
          {(value) => (
            <LimitUpBoard
              value={value}
              t={t}
              locale={locale}
              closed={quiet}
              {...(props.onOpenInstrument === undefined ? {} : { onOpenInstrument: props.onOpenInstrument })}
            />
          )}
        </SectionBody>
      </Section>

      <Section
        kind="movers"
        title={t('section.movers')}
        chips={chipsFor(movers)}
        retry={retryActionOf(t, movers)}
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
        retry={retryActionOf(t, hotspots)}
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
    </div>
  );
}
