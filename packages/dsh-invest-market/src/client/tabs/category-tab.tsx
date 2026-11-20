/**
 * 部分覆盖的分类页：港股 / 美股 / 黄金 / 期货。
 *
 * 这几类目前只有 `sina:global` 里的那一两条资产（恒生、纳斯达克、纽约金、布伦特），
 * 所以页面就画那一两张卡 + **说清还差什么**。把半页数据说成整页，比留白更糟：
 * 用户会以为「这个分类就这几只」。
 *
 * @module dsh-invest-market/client/tabs/category-tab
 */

import type { ReactNode } from 'react';
import { useDataset, type DatasetState } from '../use-dataset.ts';
import type { GlobalPayload } from '../market-data.ts';
import type { MarketTabProps } from '../types.ts';
import { GlobalQuoteCell, quoteFromToday } from '../components/modules/global-indices.tsx';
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

/**
 * 部分覆盖分类页。
 * @param props - 数据面、语言面、刷新 nonce 与打开动作。
 * @returns 页面内容。
 */
export function CategoryTab(props: MarketTabProps): ReactNode {
  const { data, cache, nonce, localeSource } = props;
  const { t, locale } = useLocale(localeSource);
  const now = props.now ?? (() => Date.now());
  const meta = props.categories.find((one) => one.id === props.activeId);
  const assets = meta?.assets ?? [];

  const global = useDataset<GlobalPayload>(data, 'sina:global', undefined, nonce, cache);
  const states = [global] as const;
  useReportDataTime(states as readonly DatasetState<unknown>[], props.onDataTime);

  const hasQuotes = global.status === 'ready'
    && Array.isArray(global.value.quotes)
    && global.value.quotes.length > 0;
  const allEmpty = assets.length === 0
    || global.status === 'empty'
    || (global.status === 'ready' && !hasQuotes);

  return (
    <div className="dsh-invest-market-page">
      {allEmpty ? (
        <EmptyCard
          title={t('category.placeholder.title')}
          body={t('category.placeholder.body')}
          actionLabel={t('emptyCard.action')}
          {...(props.onRestartGuide === undefined ? {} : { onAction: props.onRestartGuide })}
        />
      ) : null}

      <Section
        kind="category-quotes"
        title={t('section.categoryQuotes')}
        chips={maybeChip(dataChip(t, global, locale))}
        retry={retryActionOf(t, global)}
      >
        <SectionBody state={global} t={t} closed={false} skeleton={<SkeletonRows rows={2} />}>
          {(value) => {
            const quotes = Array.isArray(value.quotes) ? value.quotes : [];
            const unavailable = Array.isArray(value.unavailable) ? value.unavailable : [];
            return (
              <div className="dsh-invest-market-global">
                <div className="dsh-invest-market-global-grid is-flat">
                  {assets.map((id) => {
                    const quote = quotes.find((one) => one.id === id);
                    return (
                      <GlobalQuoteCell
                        key={id}
                        id={id}
                        quote={quote}
                        missing={quote === undefined || unavailable.includes(id)}
                        closed={quote !== undefined && quoteFromToday(quote, now()) === false}
                        t={t}
                        locale={locale}
                        {...(props.onOpenInstrument === undefined ? {} : { onOpen: props.onOpenInstrument })}
                      />
                    );
                  })}
                </div>
              </div>
            );
          }}
        </SectionBody>
      </Section>

      <section className="dsh-invest-market-provider-note" aria-label={t('category.provider.title')}>
        <h3 className="dsh-invest-market-provider-note-title">{t('category.provider.title')}</h3>
        <p className="dsh-invest-market-provider-note-body">
          {meta?.providerKey === undefined ? t('category.placeholder.body') : t(meta.providerKey)}
        </p>
      </section>
    </div>
  );
}
