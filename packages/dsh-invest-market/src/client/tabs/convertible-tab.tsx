/**
 * 可转债分类页：成交额 / 涨幅 / 跌幅三张榜单。
 *
 * 新浪的转债列表在同一张表上换 `sort`/`asc` 就能给出三种口径，所以页面用同一
 * dataset 的三次订阅，而不是三条 dataset。点一行只有报价详情 —— 转债还没有
 * provider 提供 K 线，页脚把这件事说清。
 *
 * @module dsh-invest-market/client/tabs/convertible-tab
 */

import type { ReactNode } from 'react';
import { useDataset, type DatasetState } from '../use-dataset.ts';
import { useModulePrefs } from '../module-prefs.ts';
import { ModuleSlot } from '../components/module-slot.tsx';
import {
  CONVERTIBLE_AMOUNT_PARAMS,
  CONVERTIBLE_GAINERS_PARAMS,
  CONVERTIBLE_LOSERS_PARAMS,
} from '../dataset-params.ts';
import { formatAmount, formatPct, toneOf } from '../format.ts';
import type { Translate } from '../i18n.ts';
import type { ConvertibleRow, ConvertiblesPayload } from '../market-data.ts';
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
function ConvertibleRows(props: {
  readonly rows: readonly ConvertibleRow[];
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
}

/**
 * 可转债页。
 * @param props - 页面 props。
 * @returns 页面内容。
 */
export function ConvertibleTab(props: MarketTabProps): ReactNode {
  const { data, cache, nonce, localeSource } = props;
  const { t, locale } = useLocale(localeSource);
  const prefs = useModulePrefs('convertible');
  const amount = useDataset<ConvertiblesPayload>(data, 'sina:convertibles', CONVERTIBLE_AMOUNT_PARAMS, nonce, cache, { enabled: prefs.enabled('cb.amount') });
  const gainers = useDataset<ConvertiblesPayload>(data, 'sina:convertibles', CONVERTIBLE_GAINERS_PARAMS, nonce, cache, { enabled: prefs.enabled('cb.gainers') });
  const losers = useDataset<ConvertiblesPayload>(data, 'sina:convertibles', CONVERTIBLE_LOSERS_PARAMS, nonce, cache, { enabled: prefs.enabled('cb.losers') });
  const states = [amount, gainers, losers] as const;
  useReportDataTime(states as readonly DatasetState<unknown>[], props.onDataTime);

  const open = props.onOpenInstrument;
  const board = (title: string, module: string, state: DatasetState<ConvertiblesPayload>): ReactNode => (
    <Card
      module={module}
      title={title}
      t={t}
      chips={maybeChip(dataChip(t, state, locale))}
      retry={retryActionOf(t, state)?.onClick}
    >
      <SectionBody state={state} t={t} closed={false} skeleton={<SkeletonRows rows={5} />}>
        {(value) => (
          <ConvertibleRows rows={listOf(value.rows)} t={t} locale={locale} {...(open === undefined ? {} : { onOpenInstrument: open })} />
        )}
      </SectionBody>
    </Card>
  );

  return (
    <div className="dsh-invest-market-page">
      <Section kind="convertibles" title={t('section.convertibles')}>
        <div className="dsh-invest-market-lists">
          <ModuleSlot prefs={prefs} id="cb.amount">{board(t('convertible.byAmount'), 'cb-amount', amount)}</ModuleSlot>
          <ModuleSlot prefs={prefs} id="cb.gainers">{board(t('convertible.gainers'), 'cb-gainers', gainers)}</ModuleSlot>
          <ModuleSlot prefs={prefs} id="cb.losers">{board(t('convertible.losers'), 'cb-losers', losers)}</ModuleSlot>
        </div>
      </Section>

      <section className="dsh-invest-market-provider-note" aria-label={t('category.provider.title')}>
        <h3 className="dsh-invest-market-provider-note-title">{t('category.provider.title')}</h3>
        <p className="dsh-invest-market-provider-note-body">{t('convertible.note')}</p>
      </section>
    </div>
  );
}
