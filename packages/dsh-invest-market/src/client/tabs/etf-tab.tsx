/**
 * ETF 分类页：成交额 / 涨幅 / 跌幅三张榜单。
 *
 * 同一个 dataset 用不同 `sort` 订阅三次：上游 `clist` 本来就支持按成交额（f6）或
 * 涨跌幅（f3，po 反向即跌幅）排序，页面只是把三种口径并排画出来。三张卡各自有
 * 自己的数据态与重试，一张失败不影响另外两张。
 *
 * @module dsh-invest-market/client/tabs/etf-tab
 */

import type { ReactNode } from 'react';
import { useDataset, type DatasetState } from '../use-dataset.ts';
import {
  ETF_AMOUNT_PARAMS,
  ETF_GAINERS_PARAMS,
  ETF_LOSERS_PARAMS,
} from '../dataset-params.ts';
import { formatAmount, formatPct, toneOf } from '../format.ts';
import type { Translate } from '../i18n.ts';
import type { EtfQuoteRow, EtfQuotesPayload } from '../market-data.ts';
import type { MarketTabProps, OpenInstrumentTarget } from '../types.ts';
import {
  Card,
  EmptyState,
  Row,
  Section,
  SectionBody,
  SkeletonRows,
  dataChip,
  listOf,
  maybeChip,
  retryActionOf,
  useLocale,
  useReportDataTime,
} from '../components/modules/shared.tsx';

/** 一张榜单里的行。 */
function EtfRows(props: {
  readonly rows: readonly EtfQuoteRow[];
  readonly t: Translate;
  readonly locale: string;
  readonly onOpenInstrument?: (target: OpenInstrumentTarget) => void;
}): ReactNode {
  const { rows, t, locale, onOpenInstrument } = props;
  if (rows.length === 0) return <EmptyState t={t} closed={false} />;
  return (
    <ul className="dsh-invest-market-rows">
      {rows.map((row, index) => (
        <Row
          key={row.code}
          rank={index + 1}
          name={row.name}
          code={row.code}
          tone={toneOf(row.changePct)}
          primary={formatPct(row.changePct)}
          secondary={row.amount === undefined ? undefined : formatAmount(row.amount, locale)}
          {...(onOpenInstrument === undefined
            ? {}
            : {
              openLabel: t('instrument.open', { name: row.name }),
              onOpen: () => {
                onOpenInstrument({
                  instrumentId: `eastmoney:${row.code}`,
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

/**
 * ETF 页。
 * @param props - 页面 props。
 * @returns 页面内容。
 */
export function EtfTab(props: MarketTabProps): ReactNode {
  const { data, cache, nonce, localeSource } = props;
  const { t, locale } = useLocale(localeSource);
  const amount = useDataset<EtfQuotesPayload>(data, 'eastmoney:etf-quotes', ETF_AMOUNT_PARAMS, nonce, cache);
  const gainers = useDataset<EtfQuotesPayload>(data, 'eastmoney:etf-quotes', ETF_GAINERS_PARAMS, nonce, cache);
  const losers = useDataset<EtfQuotesPayload>(data, 'eastmoney:etf-quotes', ETF_LOSERS_PARAMS, nonce, cache);
  const states = [amount, gainers, losers] as const;
  useReportDataTime(states as readonly DatasetState<unknown>[], props.onDataTime);

  const open = props.onOpenInstrument;
  const board = (title: string, module: string, state: DatasetState<EtfQuotesPayload>): ReactNode => (
    <Card
      module={module}
      title={title}
      t={t}
      chips={maybeChip(dataChip(t, state, locale))}
      retry={retryActionOf(t, state)?.onClick}
    >
      <SectionBody state={state} t={t} closed={false} skeleton={<SkeletonRows rows={5} />}>
        {(value) => (
          <EtfRows rows={listOf(value.rows)} t={t} locale={locale} {...(open === undefined ? {} : { onOpenInstrument: open })} />
        )}
      </SectionBody>
    </Card>
  );

  return (
    <div className="dsh-invest-market-page">
      <Section kind="etf" title={t('section.etf')}>
        <div className="dsh-invest-market-lists">
          {board(t('etf.byAmount'), 'etf-amount', amount)}
          {board(t('etf.gainers'), 'etf-gainers', gainers)}
          {board(t('etf.losers'), 'etf-losers', losers)}
        </div>
      </Section>

      <section className="dsh-invest-market-provider-note" aria-label={t('category.provider.title')}>
        <h3 className="dsh-invest-market-provider-note-title">{t('category.provider.title')}</h3>
        <p className="dsh-invest-market-provider-note-body">{t('etf.note')}</p>
      </section>
    </div>
  );
}
