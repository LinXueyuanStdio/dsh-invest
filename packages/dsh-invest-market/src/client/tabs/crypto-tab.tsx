/**
 * 加密货币分类页：按市值排序的前 N 个币种。
 *
 * 数据来自 CoinGecko 的公共 markets 端点（无 Key 也可用，额度低）。榜本身按市值排，
 * 所以名次取上游的 `market_cap_rank`，不是本次序号 —— 上游偶尔会漏 rank，那时才退
 * 到序号。点一行打开 quote-only 详情（`market:quote`）；K 线仍归 Binance 等 venue。
 *
 * @module dsh-invest-market/client/tabs/crypto-tab
 */

import type { ReactNode } from 'react';
import { useDataset } from '../use-dataset.ts';
import { TOP_COINS_PARAMS } from '../dataset-params.ts';
import { formatAmount, formatPct, formatPrice, toneOf } from '../format.ts';
import type { TopCoinsPayload } from '../market-data.ts';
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
 * 加密货币页。
 * @param props - 页面 props。
 * @returns 页面内容。
 */
export function CryptoTab(props: MarketTabProps): ReactNode {
  const { data, cache, nonce, localeSource } = props;
  const { t, locale } = useLocale(localeSource);
  const state = useDataset<TopCoinsPayload>(data, 'coingecko:top-coins', TOP_COINS_PARAMS, nonce, cache);
  useReportDataTime([state], props.onDataTime);

  return (
    <div className="dsh-invest-market-page">
      <Section
        kind="crypto"
        title={t('section.crypto')}
        chips={maybeChip(dataChip(t, state, locale))}
        retry={retryActionOf(t, state)}
      >
        <SectionBody state={state} t={t} closed={false} skeleton={<SkeletonRows rows={6} />}>
          {(value) => {
            const rows = listOf(value.rows);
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
                      {...(props.onOpenInstrument === undefined
                        ? {}
                        : {
                          openLabel: t('instrument.open', { name: row.name }),
                          onOpen: () => {
                            props.onOpenInstrument?.({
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
          }}
        </SectionBody>
      </Section>

      <section className="dsh-invest-market-provider-note" aria-label={t('category.provider.title')}>
        <h3 className="dsh-invest-market-provider-note-title">{t('category.provider.title')}</h3>
        <p className="dsh-invest-market-provider-note-body">{t('crypto.note')}</p>
      </section>
    </div>
  );
}
