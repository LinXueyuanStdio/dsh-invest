/**
 * 加密货币分类页：市场总览 + 市值 / 成交额 / 24h 涨幅 / 24h 跌幅 四张榜。
 *
 * CoinGecko 的 markets 端点不按涨跌幅排序，所以涨跌榜是「先扫市值前 100，再在
 * provider 里按 24h 涨跌排序后取前 N」；成交额榜走上游的 `order=volume_desc`。
 * 四张榜是同一场景的四种 `sort`，总览是另一条 dataset（`coingecko:global-stats`）。
 *
 * @module dsh-invest-market/client/tabs/crypto-tab
 */

import { CARD_SCENES, type CardId } from '../card-scenes.ts';
import { useState, type ReactNode } from 'react';
import { CoinBars } from '../components/rank-bars.tsx';
import { useDataset, type DatasetState } from '../use-dataset.ts';
import { useModulePrefs } from '../module-prefs.ts';
import { LayoutFooter } from '../components/layout-footer.tsx';
import { CryptoDerivatives } from '../components/modules/crypto-derivatives.tsx';
import { RankingLanes } from '../components/ranking-lanes.tsx';
import { ModuleGrid, ModuleTile } from '../components/module-slot.tsx';
import {
  COIN_GAINERS_PARAMS,
  COIN_LOSERS_PARAMS,
  COIN_MARKET_CAP_PARAMS,
  COIN_VOLUME_PARAMS,
} from '../dataset-params.ts';
import { formatAmount, formatCount, formatPct, formatPrice, toneOf } from '../format.ts';
import type { GlobalStatsPayload, TopCoinRow, TopCoinsPayload } from '../market-data.ts';
import type { Translate } from '../i18n.ts';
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
  readonly benchmark: number | undefined;
  readonly ranking: string;
  readonly rows: readonly TopCoinRow[];
  readonly t: Translate;
  readonly locale: string;
  readonly onOpenInstrument?: (target: OpenInstrumentTarget) => void;
}): ReactNode {
  const { rows, t, locale, onOpenInstrument } = props;
  const viewRows = rows.map((row) => {
    const symbol = row.symbol.toUpperCase();
    return {
      ...row,
      symbol,
      target: {
        // 榜单只有币种符号；K 线 / 盘口由 Binance 现货 venue 提供，ticker 要写成交价对。
        venue: 'binance',
        market: 'spot',
        ticker: `${symbol}/USDT`,
        template: 'stock',
        name: row.name,
        price: row.price,
        changePct: row.changePct24h,
      } satisfies OpenInstrumentTarget,
    };
  });
  if (viewRows.length === 0) return <EmptyState t={t} closed={false} />;
  return (
    <>
      <CoinBars rows={rows} t={t} locale={locale} benchmark={props.benchmark} ranking={props.ranking} />
      <ul className="dsh-invest-market-rows">
        {viewRows.map((row, index) => {
          const symbol = row.symbol;
          const metric = props.ranking === 'coin-volume' ? row.volume24h : row.marketCap;
          const price = row.price > 0 && row.price < 1
            ? row.price.toLocaleString(locale, { maximumSignificantDigits: 5 })
            : formatPrice(row.price, locale);
          return (
            <Row
              key={row.id}
              rank={props.ranking === 'coin-cap' && Number.isFinite(row.rank) && row.rank > 0 ? row.rank : index + 1}
              name={row.name}
              code={metric === undefined ? symbol : `${symbol} · ${formatAmount(metric, locale)}`}
              tone={toneOf(row.changePct24h)}
              primary={price}
              secondary={formatPct(row.changePct24h)}
              secondaryTone={toneOf(row.changePct24h)}
              {...(onOpenInstrument === undefined
                ? {}
                : {
                  openLabel: t('instrument.open', { name: row.name }),
                  onOpen: () => { onOpenInstrument(row.target); },
                })}
            />
          );
        })}
      </ul>
    </>
  );
}

/** 一格总览数字。 */
function StatTile(props: {
  readonly label: string;
  readonly value: string;
  readonly tone?: 'up' | 'down' | 'flat';
}): ReactNode {
  return (
    <div className="dsh-invest-market-stat">
      <span className="dsh-invest-market-stat-label">{props.label}</span>
      <span className={`dsh-invest-market-stat-value${props.tone === undefined ? '' : ` is-${props.tone}`}`}>
        {props.value}
      </span>
    </div>
  );
}

/** 总览条。 */
function StatsStrip(props: {
  readonly value: GlobalStatsPayload;
  readonly t: Translate;
  readonly locale: string;
}): ReactNode {
  const { value, t, locale } = props;
  const tone = toneOf(value.marketCapChangePct24h);
  const [other, showOther] = useState(false);
  const share = other ? 100 - value.btcDominancePct : value.btcDominancePct;
  return (
    <div className="dsh-invest-market-stats">
      <StatTile label={t('crypto.stats.cap')} value={formatAmount(value.totalMarketCapUsd, locale)} />
      <StatTile label={t('crypto.stats.volume')} value={formatAmount(value.totalVolumeUsd, locale)} />
      <button type="button" className="dsh-invest-market-stat dsh-invest-market-dominance"
        aria-pressed={other} onClick={() => showOther(!other)} title={t('depth.btc') + ' / ' + t('depth.exBtc')}>
        <svg viewBox="0 0 40 40" width="34" height="34" aria-hidden="true">
          <circle cx="20" cy="20" r="16" fill="none" stroke="var(--market-divider)" strokeWidth="6" />
          <circle cx="20" cy="20" r="16" fill="none" stroke={other ? 'var(--market-accent)' : '#c38b24'}
            strokeWidth="6" pathLength="100" strokeDasharray={share + ' 100'} transform="rotate(-90 20 20)" />
        </svg>
        <span><span className="dsh-invest-market-stat-label">{t(other ? 'depth.exBtc' : 'crypto.stats.dominance')} ⇄</span>
          <span className="dsh-invest-market-stat-value">{share.toFixed(1)}%</span></span>
      </button>
      {value.totalMarketCapUsd > 0 && <StatTile label={t('depth.activityName')}
        value={(100 * value.totalVolumeUsd / value.totalMarketCapUsd).toFixed(2) + '%'} />}
      <StatTile label={t('crypto.stats.change')} value={formatPct(value.marketCapChangePct24h)} tone={tone} />
      {Number.isFinite(value.activeCoins) && <StatTile label={t('crypto.stats.coins')} value={formatCount(value.activeCoins, locale)} />}
    </div>
  );
}

/**
 * 加密货币页。
 * @param props - 页面 props。
 * @returns 页面内容。
 */
export function CryptoTab(props: MarketTabProps): ReactNode {
  const { data, nonce, localeSource } = props;
  const { t, locale } = useLocale(localeSource);
  const prefs = useModulePrefs('crypto');
  const stats = useDataset<GlobalStatsPayload>(data, CARD_SCENES['crypto.stats'][0], undefined, nonce, {
    enabled: prefs.enabled('crypto.stats'),
  });
  const cap = useDataset<TopCoinsPayload>(data, CARD_SCENES['crypto.market-cap'][0], COIN_MARKET_CAP_PARAMS, nonce, { enabled: prefs.enabled('crypto.market-cap') });
  const volume = useDataset<TopCoinsPayload>(data, CARD_SCENES['crypto.volume'][0], COIN_VOLUME_PARAMS, nonce, { enabled: prefs.enabled('crypto.volume') });
  const gainers = useDataset<TopCoinsPayload>(data, CARD_SCENES['crypto.gainers'][0], COIN_GAINERS_PARAMS, nonce, { enabled: prefs.enabled('crypto.gainers') });
  const losers = useDataset<TopCoinsPayload>(data, CARD_SCENES['crypto.losers'][0], COIN_LOSERS_PARAMS, nonce, { enabled: prefs.enabled('crypto.losers') });
  const states = [stats, cap, volume, gainers, losers] as const;
  useReportDataTime(states as readonly DatasetState<unknown>[], props.onDataTime);

  const open = props.onOpenInstrument;
  const board = (id: CardId, title: string, module: string, state: DatasetState<TopCoinsPayload>) => ({
    id, title, content: (
      <Card
        module={module}
        title={title}
        t={t}
        chips={maybeChip(dataChip(t, state, locale))}
        retry={retryActionOf(t, state)?.onClick}
      >
        {state.status === 'ready' && state.source === 'binance:top-tickers' && <small>{t('crypto.binanceRanking')}</small>}
        <SectionBody state={state} related={[stats]} t={t} closed={false} skeleton={<SkeletonRows rows={5} />}>
          {(value) => (
            <CoinRows benchmark={stats.status === 'ready' ? stats.value.marketCapChangePct24h : undefined} ranking={module} rows={listOf(value.rows)} t={t} locale={locale} {...(open === undefined ? {} : { onOpenInstrument: open })} />
          )}
        </SectionBody>
      </Card>
    ),
  });

  return (
    <div className="dsh-invest-market-page">
      <ModuleGrid columns={1}>
        <ModuleTile prefs={prefs} id="crypto.stats" full>
          <Section
            kind="crypto"
            title={t('section.crypto')}
            chips={maybeChip(dataChip(t, stats, locale))}
            retry={retryActionOf(t, stats)}
          >
            <SectionBody state={stats} t={t} closed={false} skeleton={<SkeletonRows rows={1} />}>
              {(value) => <StatsStrip value={value} t={t} locale={locale} />}
            </SectionBody>
          </Section>
        </ModuleTile>
      </ModuleGrid>
      <RankingLanes prefs={prefs} t={t} localeSource={localeSource} lanes={[
        board('crypto.market-cap', t('crypto.byMarketCap'), 'coin-cap', cap),
        board('crypto.volume', t('crypto.byVolume'), 'coin-volume', volume),
        board('crypto.gainers', t('crypto.gainers'), 'coin-gainers', gainers),
        board('crypto.losers', t('crypto.losers'), 'coin-losers', losers),
      ]} />
      <CryptoDerivatives
        data={data}
        localeSource={localeSource}
        nonce={nonce}
        {...(props.onDataTime === undefined ? {} : { onDataTime: props.onDataTime })}
      />
      <LayoutFooter pageKey="crypto" localeSource={localeSource} />
    </div>
  );
}
