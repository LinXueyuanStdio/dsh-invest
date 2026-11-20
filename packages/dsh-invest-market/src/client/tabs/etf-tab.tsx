/**
 * ETF 分类页：按成交额排序的场内 ETF。
 *
 * 载荷来自东财的场内基金列表（`b:MK0021,b:MK0023`）；点一行打开该 ETF 的详情
 * （东财 venue 有它的 K 线）。「活跃度」用成交额而不是名次表达 —— 榜单本来就是
 * 按成交额排的，名次只是位置。
 *
 * @module dsh-invest-market/client/tabs/etf-tab
 */

import type { ReactNode } from 'react';
import { useDataset } from '../use-dataset.ts';
import { ETF_QUOTES_PARAMS } from '../dataset-params.ts';
import { formatAmount, formatPct, toneOf } from '../format.ts';
import type { EtfQuotesPayload } from '../market-data.ts';
import type { MarketTabProps } from '../types.ts';
import {
  EmptyState,
  Row,
  Section,
  SectionBody,
  SkeletonRows,
  dataChip,
  maybeChip,
  retryActionOf,
  useLocale,
  useReportDataTime,
  listOf,
} from '../components/modules/shared.tsx';

/**
 * ETF 页。
 * @param props - 页面 props。
 * @returns 页面内容。
 */
export function EtfTab(props: MarketTabProps): ReactNode {
  const { data, cache, nonce, localeSource } = props;
  const { t, locale } = useLocale(localeSource);
  const state = useDataset<EtfQuotesPayload>(data, 'eastmoney:etf-quotes', ETF_QUOTES_PARAMS, nonce, cache);
  useReportDataTime([state], props.onDataTime);

  return (
    <div className="dsh-invest-market-page">
      <Section
        kind="etf"
        title={t('section.etf')}
        chips={maybeChip(dataChip(t, state, locale))}
        retry={retryActionOf(t, state)}
      >
        <SectionBody state={state} t={t} closed={false} skeleton={<SkeletonRows rows={6} />}>
          {(value) => {
            const rows = listOf(value.rows);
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
                    {...(props.onOpenInstrument === undefined
                      ? {}
                      : {
                        openLabel: t('instrument.open', { name: row.name }),
                        onOpen: () => {
                          props.onOpenInstrument?.({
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
          }}
        </SectionBody>
      </Section>

      <section className="dsh-invest-market-provider-note" aria-label={t('category.provider.title')}>
        <h3 className="dsh-invest-market-provider-note-title">{t('category.provider.title')}</h3>
        <p className="dsh-invest-market-provider-note-body">{t('etf.note')}</p>
      </section>
    </div>
  );
}
