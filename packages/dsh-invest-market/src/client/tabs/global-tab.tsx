/**
 * 全球分类页：全球指数（按三个区域）+ 股指期货 + 要闻 + 快讯。
 *
 * 参考图的全球页就是这三块：九格指数、九格股指期货、财经资讯。九格指数的资产表
 * 是 `sina:world-indices`（与首页「全球机会」卡的 `sina:global` 分开：那张卡只画
 * 七个资产，改它会把首页一起改掉）；股指期货走 `sina:futures`（与期货页同一份，
 * 只是这里只取指数那八条）。
 *
 * 异动外盘股票需要美股全市场榜单（FMP / 长桥），现在没有，页脚说清而不是编一条。
 *
 * @module dsh-invest-market/client/tabs/global-tab
 */

import type { ReactNode } from 'react';
import { FLASH_PARAMS, HEADLINES_PARAMS } from '../dataset-params.ts';
import { useDataset, type DatasetState } from '../use-dataset.ts';
import { useModulePrefs } from '../module-prefs.ts';
import { TENCENT_GLOBAL_INDEX } from '../instrument-link.ts';
import { ModuleSlot } from '../components/module-slot.tsx';
import type { DictKey } from '../i18n.ts';
import type { NewsPayload, OverseasPayload } from '../market-data.ts';
import type { MarketTabProps } from '../types.ts';
import { QuoteBoard, type QuoteBoardGroup } from '../components/modules/quote-board.tsx';
import { NewsList } from '../components/modules/news.tsx';
import {
  Card,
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
  const { data, cache, nonce, localeSource } = props;
  const { t, locale } = useLocale(localeSource);
  const prefs = useModulePrefs('global');

  const world = useDataset<OverseasPayload>(data, 'sina:world-indices', undefined, nonce, cache, { enabled: prefs.enabled('g.indices') });
  const futures = useDataset<OverseasPayload>(data, 'sina:futures', undefined, nonce, cache, { enabled: prefs.enabled('g.futures') });
  const headlines = useDataset<NewsPayload>(data, 'eastmoney:headlines', HEADLINES_PARAMS, nonce, cache, { enabled: prefs.enabled('g.news') });
  const flash = useDataset<NewsPayload>(data, 'eastmoney:flash', FLASH_PARAMS, nonce, cache, { enabled: prefs.enabled('g.news') });

  const states = [world, futures, headlines, flash] as const;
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

      <ModuleSlot prefs={prefs} id="g.indices">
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
              t={t}
              locale={locale}
              {...(open === undefined
                ? {}
                : {
                  onOpen: (id, quote) => {
                    const indexCode = TENCENT_GLOBAL_INDEX[id];
                    open({
                      instrumentId: indexCode === undefined ? `sina:world-indices:${id}` : `tencent.index:${indexCode}`,
                      template: indexCode === undefined ? 'market:quote' : 'market:index',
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

      <ModuleSlot prefs={prefs} id="g.futures">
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
                      instrumentId: `sina:futures:${id}`,
                      template: 'market:quote',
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

      <ModuleSlot prefs={prefs} id="g.news">
      <Section kind="news" title={t('section.news')}>
        <div className="dsh-invest-market-news-grid">
          <Card
            module="headlines"
            title={t('news.headlines')}
            className="dsh-invest-market-news-card"
            t={t}
            chips={maybeChip(dataChip(t, headlines, locale))}
            retry={headlines.status === 'ready' && (headlines.cached || headlines.stale) ? headlines.retry : undefined}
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
            retry={flash.status === 'ready' && (flash.cached || flash.stale) ? flash.retry : undefined}
          >
            <SectionBody state={flash} t={t} closed={false}>
              {(value) => <NewsList value={value} t={t} closed={false} variant="wire" />}
            </SectionBody>
          </Card>
        </div>
      </Section>
      </ModuleSlot>

      <section className="dsh-invest-market-provider-note" aria-label={t('category.provider.title')}>
        <h3 className="dsh-invest-market-provider-note-title">{t('category.provider.title')}</h3>
        <p className="dsh-invest-market-provider-note-body">{t('global.note')}</p>
      </section>
    </div>
  );
}
