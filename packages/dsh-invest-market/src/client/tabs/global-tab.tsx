/**
 * 全球分类页：全球指数（按区域）+ 要闻 + 快讯。
 *
 * 三条 dataset 各自独立：一条失败只坏一个分区。要闻与快讯是通用财经资讯，所以放
 * 在这一页而不是 A 股页 —— A 股页已经有指数/脉搏/排行/热点四块，再塞资讯会把它
 * 挤成一条长滚动。
 *
 * @module dsh-invest-market/client/tabs/global-tab
 */

import type { ReactNode } from 'react';
import { FLASH_PARAMS, HEADLINES_PARAMS } from '../dataset-params.ts';
import { useDataset, type DatasetState } from '../use-dataset.ts';
import type { GlobalPayload, NewsPayload } from '../market-data.ts';
import type { MarketTabProps } from '../types.ts';
import { GlobalIndices } from '../components/modules/global-indices.tsx';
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

/**
 * 全球页。
 * @param props - 数据面、语言面、刷新 nonce 与打开动作。
 * @returns 页面内容。
 */
export function GlobalTab(props: MarketTabProps): ReactNode {
  const { data, cache, nonce, localeSource } = props;
  const { t, locale } = useLocale(localeSource);
  const now = props.now ?? (() => Date.now());

  const global = useDataset<GlobalPayload>(data, 'sina:global', undefined, nonce, cache);
  const headlines = useDataset<NewsPayload>(data, 'eastmoney:headlines', HEADLINES_PARAMS, nonce, cache);
  const flash = useDataset<NewsPayload>(data, 'eastmoney:flash', FLASH_PARAMS, nonce, cache);

  const states = [global, headlines, flash] as const;
  useReportDataTime(states as readonly DatasetState<unknown>[], props.onDataTime);

  const allEmpty = states.every((one) => one.status === 'empty');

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

      <Section
        kind="global-indices"
        title={t('section.globalIndices')}
        chips={maybeChip(dataChip(t, global, locale))}
        retry={retryActionOf(t, global)}
      >
        <SectionBody state={global} t={t} closed={false} skeleton={<SkeletonRows rows={2} />}>
          {(value) => (
            <GlobalIndices
              value={value}
              t={t}
              locale={locale}
              now={now()}
              {...(props.onOpenInstrument === undefined ? {} : { onOpen: props.onOpenInstrument })}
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
    </div>
  );
}
