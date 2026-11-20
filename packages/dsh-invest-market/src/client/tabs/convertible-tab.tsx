/**
 * 可转债分类页：按成交额排序的可转债列表。
 *
 * 数据来自新浪的转债列表节点（`hskzz_z`，UTF-8 JSON，中文名可用）。点一行只有
 * 报价详情（`market:quote`）—— 转债的 K 线还没有 provider，页脚把这件事说清，
 * 而不是让用户点进去看见一张空图。
 *
 * @module dsh-invest-market/client/tabs/convertible-tab
 */

import type { ReactNode } from 'react';
import { useDataset } from '../use-dataset.ts';
import { CONVERTIBLES_PARAMS } from '../dataset-params.ts';
import { formatAmount, formatPct, toneOf } from '../format.ts';
import type { ConvertiblesPayload } from '../market-data.ts';
import type { MarketTabProps } from '../types.ts';
import {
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

/**
 * 可转债页。
 * @param props - 页面 props。
 * @returns 页面内容。
 */
export function ConvertibleTab(props: MarketTabProps): ReactNode {
  const { data, cache, nonce, localeSource } = props;
  const { t, locale } = useLocale(localeSource);
  const state = useDataset<ConvertiblesPayload>(data, 'sina:convertibles', CONVERTIBLES_PARAMS, nonce, cache);
  useReportDataTime([state], props.onDataTime);

  return (
    <div className="dsh-invest-market-page">
      <Section
        kind="convertibles"
        title={t('section.convertibles')}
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
                            instrumentId: `sina:cb:${row.code}`,
                            template: 'market:quote',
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
        <p className="dsh-invest-market-provider-note-body">{t('convertible.note')}</p>
      </section>
    </div>
  );
}
