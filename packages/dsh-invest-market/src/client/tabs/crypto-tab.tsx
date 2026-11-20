/**
 * 加密货币分类页：市值 / 24h 涨幅 / 24h 跌幅三张榜。
 *
 * CoinGecko 的 markets 端点不按涨跌幅排序，所以涨跌榜是「先扫市值前 100，再在
 * provider 里按 24h 涨跌排序后取前 N」—— 三张榜是同一 dataset 的三种 `sort`。
 * 名次仍取上游的 `market_cap_rank`，不是扫描页里的位置。
 *
 * @module dsh-invest-market/client/tabs/crypto-tab
 */

import type { ReactNode } from 'react';
import { useDataset, type DatasetState } from '../use-dataset.ts';
import {
  COIN_GAINERS_PARAMS,
  COIN_LOSERS_PARAMS,
  COIN_MARKET_CAP_PARAMS,
} from '../dataset-params.ts';
import { formatAmount, formatPct, formatPrice, toneOf } from '../format.ts';
import type { Translate } from '../i18n.ts';
import type { TopCoinRow, TopCoinsPayload } from '../market-data.ts';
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

/** 一张榜里的行。 */
function CoinRows(props: {
  readonly rows: readonly TopCoinRow[];
  readonly t: Translate;
  readonly locale: string;
  readonly onOpenInstrument?: (target: OpenInstrumentTarget) => void;
}): ReactNode {
  const { rows, t, locale, onOpenInstrument } = props;
  if (rows.length === 0) return <EmptyState t={t} closed={false} />;
  return (
    <ul className="dsh-invest-market-rows">
      {rows.map((row, index) => {
        const symbol = row.symbol.toUpperCase();
        return (
          <Row
            key={row.id}
            rank={Number.isFinite(row.rank) && row.rank > 0 ? row.rank : index + 1}
            name={row.name}
            code={row.marketCap === undefined ? symbol : `${symbol} · ${formatAmount(row.marketCap, locale)}`}
            tone={toneOf(row.changePct24h)}
            primary={formatPrice(row.price, locale)}
            secondary={formatPct(row.changePct24h)}
            secondaryTone={toneOf(row.changePct24h)}
            {...(onOpenInstrument === undefined
              ? {}
              : {
                openLabel: t('instrument.open', { name: row.name }),
                onOpen: () => {
                  onOpenInstrument({
                    instrumentId: `binance:${symbol}USDT`,
                    template: 'market:quote',
                    name: row.name,
                    price: row.price,
                    changePct: row.changePct24h,
                  });
                },
              })}
          />
        );
      })}
    </ul>
  );
}

/**
 * 加密货币页。
 * @param props - 页面 props。
 * @returns 页面内容。
 */
export function CryptoTab(props: MarketTabProps): ReactNode {
  const { data, cache, nonce, localeSource } = props;
  const { t, locale } = useLocale(localeSource);
  const cap = useDataset<TopCoinsPayload>(data, 'coingecko:top-coins', COIN_MARKET_CAP_PARAMS, nonce, cache);
  const gainers = useDataset<TopCoinsPayload>(data, 'coingecko:top-coins', COIN_GAINERS_PARAMS, nonce, cache);
  const losers = useDataset<TopCoinsPayload>(data, 'coingecko:top-coins', COIN_LOSERS_PARAMS, nonce, cache);
  const states = [cap, gainers, losers] as const;
  useReportDataTime(states as readonly DatasetState<unknown>[], props.onDataTime);

  const open = props.onOpenInstrument;
  const board = (title: string, module: string, state: DatasetState<TopCoinsPayload>): ReactNode => (
    <Card
      module={module}
      title={title}
      t={t}
      chips={maybeChip(dataChip(t, state, locale))}
      retry={retryActionOf(t, state)?.onClick}
    >
      <SectionBody state={state} t={t} closed={false} skeleton={<SkeletonRows rows={5} />}>
        {(value) => (
          <CoinRows rows={listOf(value.rows)} t={t} locale={locale} {...(open === undefined ? {} : { onOpenInstrument: open })} />
        )}
      </SectionBody>
    </Card>
  );

  return (
    <div className="dsh-invest-market-page">
      <Section kind="crypto" title={t('section.crypto')}>
        <div className="dsh-invest-market-lists">
          {board(t('crypto.byMarketCap'), 'coin-cap', cap)}
          {board(t('crypto.gainers'), 'coin-gainers', gainers)}
          {board(t('crypto.losers'), 'coin-losers', losers)}
        </div>
      </Section>

      <section className="dsh-invest-market-provider-note" aria-label={t('category.provider.title')}>
        <h3 className="dsh-invest-market-provider-note-title">{t('category.provider.title')}</h3>
        <p className="dsh-invest-market-provider-note-body">{t('crypto.note')}</p>
      </section>
    </div>
  );
}
