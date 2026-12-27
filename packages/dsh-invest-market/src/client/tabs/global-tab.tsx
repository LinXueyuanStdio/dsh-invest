/** 全球指数、股指期货与外盘异动。 */

import { More, WorldHeat } from '../pages/heat.tsx';
import type { ReactNode } from 'react';
import {
  HK_MOVERS_PARAMS,
  US_MOVERS_PARAMS,
} from '../dataset-params.ts';
import { useDataset, type DatasetState } from '../use-dataset.ts';
import { SCENE_WORLD_INDICES } from '../../shared/board-scenes.ts';
import { SCENE_FUTURES, SCENE_HK_MOVERS, SCENE_US_MOVERS } from '../../shared/surface-scenes.ts';
import { useModulePrefs } from '../module-prefs.ts';
import { LayoutFooter } from '../components/layout-footer.tsx';
import { futuresInstrumentOf, worldIndexTargetOf } from '../instrument-link.ts';
import { ModuleSlot } from '../components/module-slot.tsx';
import type { DictKey } from '../i18n.ts';
import type { OverseasPayload } from '../market-data.ts';
import type { MarketTabProps } from '../types.ts';
import { QuoteBoard, type QuoteBoardGroup } from '../components/modules/quote-board.tsx';
import { CrossAssetStrip } from '../components/modules/cross-asset.tsx';
import { OverseasMoversBoard } from '../components/modules/overseas-movers.tsx';
import {
  EmptyCard,
  Section,
  SectionBody,
  SkeletonRows,
  dataChip,
  maybeChip,
  retryActionOf,
  useLocale,
  useReportDataTime,
} from '../components/modules/shared.tsx';

/** 三个交易时段的九格指数。 */
const WORLD_GROUPS: readonly QuoteBoardGroup[] = [
  { id: 'asiaPacific', titleKey: 'region.asiaPacific', ids: ['hsi', 'hscei', 'nikkei'] },
  { id: 'europe', titleKey: 'region.europe', ids: ['ftse', 'dax', 'cac'] },
  { id: 'americas', titleKey: 'region.americas', ids: ['dji', 'nasdaq', 'sp500'] },
];

/** 股指期货：中金所四个 + 外盘四个。 */
const INDEX_FUTURES_GROUP: readonly QuoteBoardGroup[] = [
  { id: 'indexFutures', ids: ['a50', 'hsiF', 'ym', 'nkF', 'if', 'ic', 'ih', 'im'] },
];

/**
 * 全球页。
 * @param props - 数据面、语言面、刷新 nonce 与打开动作。
 * @returns 页面内容。
 */
export function GlobalTab(props: MarketTabProps): ReactNode {
  const { data, nonce, localeSource } = props;
  const { t, locale } = useLocale(localeSource);
  const prefs = useModulePrefs('global');

  const world = useDataset<OverseasPayload>(data, SCENE_WORLD_INDICES, undefined, nonce, { enabled: prefs.enabled('global.indices') || prefs.enabled('global.heat') });
  const futures = useDataset<OverseasPayload>(data, SCENE_FUTURES, undefined, nonce, { enabled: prefs.enabled('global.futures') });

  const states = [world, futures] as const;
  useReportDataTime(states as readonly DatasetState<unknown>[], props.onDataTime);

  const allEmpty = states.every((one) => one.status === 'empty');
  const open = props.onOpenInstrument;

  return (
    <div className="dsh-invest-market-page">
      {allEmpty ? (
        <EmptyCard
          title={t('emptyCard.title')}
          body={t('emptyCard.body')}
          actionLabel={t('emptyCard.action')}
          {...(props.onRestartGuide === undefined ? {} : { onAction: props.onRestartGuide })}
        />
      ) : null}

      <ModuleSlot prefs={prefs} id="global.cross-asset">
      <Section kind="cross-asset" title={t('section.crossAsset')}>
        <CrossAssetStrip data={data} nonce={nonce} localeSource={localeSource} />
      </Section>
      </ModuleSlot>

      <ModuleSlot prefs={prefs} id="global.heat">
        <Section kind="world-heat" title={t('heat.world')} more={<More {...props} mode="world" />}
          chips={maybeChip(dataChip(t, world, locale))} retry={retryActionOf(t, world)}>
          <SectionBody state={world} t={t} closed={false} skeleton={<SkeletonRows rows={3} />}>
            {value => <WorldHeat {...props} value={value} />}
          </SectionBody>
        </Section>
      </ModuleSlot>

      <ModuleSlot prefs={prefs} id="global.indices">
      <Section
        kind="global-indices"
        title={t('section.globalIndices')}
        chips={maybeChip(dataChip(t, world, locale))}
        retry={retryActionOf(t, world)}
      >
        <SectionBody state={world} t={t} closed={false} skeleton={<SkeletonRows rows={3} />}>
          {(value) => (
            <QuoteBoard
              value={value}
              groups={WORLD_GROUPS}
              layout="regions"
              t={t}
              locale={locale}
              {...(open === undefined
                ? {}
                : {
                  onOpen: (id, quote) => {
                    open({
                      ...worldIndexTargetOf(id),
                      name: t(`quote.${id}` as DictKey),
                      price: quote.price,
                      changePct: quote.changePct,
                    });
                  },
                })}
            />
          )}
        </SectionBody>
      </Section>
      </ModuleSlot>

      <ModuleSlot prefs={prefs} id="global.futures">
      <Section
        kind="index-futures"
        title={t('section.indexFutures')}
        chips={maybeChip(dataChip(t, futures, locale))}
        retry={retryActionOf(t, futures)}
      >
        <SectionBody state={futures} t={t} closed={false} skeleton={<SkeletonRows rows={3} />}>
          {(value) => (
            <QuoteBoard
              value={value}
              groups={INDEX_FUTURES_GROUP}
              t={t}
              locale={locale}
              {...(open === undefined
                ? {}
                : {
                  onOpen: (id, quote) => {
                    open({
                      ...futuresInstrumentOf(id),
                      template: 'market:index',
                      name: t(`quote.${id}` as DictKey),
                      price: quote.price,
                      changePct: quote.changePct,
                    });
                  },
                })}
            />
          )}
        </SectionBody>
      </Section>
      </ModuleSlot>

      <ModuleSlot prefs={prefs} id="global.movers">
        <OverseasMoversBoard
          sceneId={SCENE_US_MOVERS}
          params={US_MOVERS_PARAMS}
          titleKey="section.usMovers"
          kind="us-movers"
          emptyHintKey="movers.usEmpty"
          data={data}
          nonce={nonce}
          localeSource={localeSource}
          {...(open === undefined ? {} : { onOpenInstrument: open })}
          targetOf={(row) => ({ venue: 'eastmoney.us.stock', ticker: row.code.toUpperCase() })}
          template="market:index"
        />
        <OverseasMoversBoard
          sceneId={SCENE_HK_MOVERS}
          params={HK_MOVERS_PARAMS}
          titleKey="section.hkMovers"
          kind="hk-movers"
          emptyHintKey="movers.hkEmpty"
          data={data}
          nonce={nonce}
          localeSource={localeSource}
          {...(open === undefined ? {} : { onOpenInstrument: open })}
          targetOf={(row) => ({ venue: 'eastmoney.hk.stock', ticker: row.code })}
          template="market:index"
        />
      </ModuleSlot>

      <LayoutFooter pageKey="global" localeSource={localeSource} />
    </div>
  );
}
