/**
 * 加密货币页的「加密衍生品」卡片区。
 *
 * 每张卡订阅一个场景；场景没有候选（`not-covered`）或全部未配置时整张卡不画。
 * 卡片里的内容只消费场景载荷，不直接认 CoinGlass 的 dataset id。
 *
 * @module dsh-invest-market/client/components/modules/crypto-derivatives
 */

import { CARD_SCENES, type CardId } from '../../card-scenes.ts';
import type { ReactNode } from 'react';
import type { InvestDataApi } from 'dsh-invest/client/service';
import type { LocaleSource, Translate } from '../../i18n.ts';
import { formatAmount, formatPct, formatSigned, toneOf, type Tone } from '../../format.ts';
import { hiddenByConfiguration, useDataset, type DatasetState } from '../../use-dataset.ts';
import { useModulePrefs } from '../../module-prefs.ts';
import { ModuleGrid, ModuleTile } from '../module-slot.tsx';
import { Sparkline } from '../sparkline.tsx';
import {
  type CryptoBasisPayload,
  type CryptoEtfFlowsPayload,
  type CryptoExchangeBalancePayload,
  type CryptoExchangeRankPayload,
  type CryptoLiquidationPayload,
  type CryptoLongShortPayload,
  type CryptoMaxPainPayload,
  type CryptoPerpPairsPayload,
} from '../../../shared/crypto-derivative-scenes.ts';
import {
  Card,
  EmptyState,
  Section,
  SectionBody,
  SkeletonRows,
  dataChip,
  maybeChip,
  retryActionOf,
  useLocale,
  useReportDataTime,
} from './shared.tsx';

/** 衍生品卡片区的入参。 */
export interface CryptoDerivativesProps {
  readonly data: InvestDataApi;
  readonly localeSource: LocaleSource;
  readonly nonce: number;
  readonly onDataTime?: (asOf: number | undefined) => void;
}

interface Column<T> {
  readonly key: string;
  readonly label: string;
  readonly value: (row: T) => ReactNode;
  readonly tone?: (row: T) => Tone;
}

/** 一张小表：第一列是名称 + 副标题，后面是右对齐的数值列。 */
function MiniTable<T>(props: {
  readonly t: Translate;
  readonly rows: readonly T[];
  readonly rowKey: (row: T) => string;
  readonly nameLabel: string;
  readonly titleOf: (row: T) => string;
  readonly subtitleOf?: (row: T) => string;
  readonly columns: readonly Column<T>[];
}): ReactNode {
  const { t, rows, columns } = props;
  if (rows.length === 0) return <EmptyState t={t} closed={false} />;
  return (
    <div className="dsh-invest-market-table-wrap">
      <table className="dsh-invest-market-table">
        <thead>
          <tr>
            <th scope="col">{props.nameLabel}</th>
            {columns.map((column) => <th key={column.key} scope="col">{column.label}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={props.rowKey(row)}>
              <td className="dsh-invest-market-table-name">
                <span className="dsh-invest-market-table-title">{props.titleOf(row)}</span>
                {props.subtitleOf === undefined ? null : (
                  <span className="dsh-invest-market-table-sub">{props.subtitleOf(row)}</span>
                )}
              </td>
              {columns.map((column) => (
                <td
                  key={column.key}
                  className={column.tone === undefined ? undefined : `is-${column.tone(row)}`}
                >
                  {column.value(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** 价格：大数两位，小数按量级给 4–8 位。 */
function priceText(value: number, locale: string): string {
  const abs = Math.abs(value);
  const digits = abs >= 1 ? 2 : abs >= 0.01 ? 4 : 8;
  return new Intl.NumberFormat(locale.startsWith('en') ? 'en-US' : 'zh-CN', {
    maximumFractionDigits: digits,
  }).format(value);
}

/** 资金费率：百分数（0.01 = 0.01%），缺失时不补 0。 */
function fundingText(value: number | undefined): string {
  return value === undefined ? '—' : `${value.toFixed(4)}%`;
}

/** 毫秒 UTC → `YYYY-MM-DD`。 */
function utcDay(time: number): string {
  return new Date(time).toISOString().slice(0, 10);
}

/** `YYMMDD` → `20YY-MM-DD`。 */
function expiryDay(date: string): string {
  return `20${date.slice(0, 2)}-${date.slice(2, 4)}-${date.slice(4, 6)}`;
}

/** 清算榜表。 */
function LiquidationTable(props: {
  readonly value: CryptoLiquidationPayload;
  readonly t: Translate;
  readonly locale: string;
}): ReactNode {
  const { value, t, locale } = props;
  const long = value.rows.reduce((sum, r) => sum + r.longLiquidationUsd24h, 0);
  const short = value.rows.reduce((sum, r) => sum + r.shortLiquidationUsd24h, 0);
  const share = long + short > 0 ? long * 100 / (long + short) : undefined;
  return (
    <>
      {share != null && <div className="dsh-invest-market-depth">
        <b>{t('depth.liquidations')}</b>
        <svg width="100%" height="8" aria-hidden="true">
          <rect width="100%" height="8" rx="4" fill="var(--market-down)" />
          <rect width={share + '%'} height="8" rx="4" fill="var(--market-up)" />
        </svg>
        <div className="dsh-invest-market-depth-title">
          <span>{t('crypto.col.long')} {share.toFixed(1)}%</span>
          <span>{t('crypto.col.short')} {(100 - share).toFixed(1)}%</span>
        </div>
      </div>}
      <MiniTable
        t={t}
        rows={value.rows}
        rowKey={(row) => row.symbol}
        nameLabel={t('crypto.col.symbol')}
        titleOf={(row) => row.symbol}
        columns={[
          { key: 'total', label: t('crypto.col.liquidation24h'), value: (row) => formatAmount(row.liquidationUsd24h, locale) },
          { key: 'long', label: t('crypto.col.long'), value: (row) => formatAmount(row.longLiquidationUsd24h, locale) },
          { key: 'short', label: t('crypto.col.short'), value: (row) => formatAmount(row.shortLiquidationUsd24h, locale) },
        ]}
      />
    </>
  );
}

/** 交易所排行表。 */
function ExchangeRankTable(props: {
  readonly value: CryptoExchangeRankPayload;
  readonly t: Translate;
  readonly locale: string;
}): ReactNode {
  const { value, t, locale } = props;
  return (
    <MiniTable
      t={t}
      rows={value.rows}
      rowKey={(row) => row.exchange}
      nameLabel={t('crypto.col.exchange')}
      titleOf={(row) => row.exchange}
      columns={[
        { key: 'oi', label: t('crypto.col.openInterest'), value: (row) => (row.openInterestUsd === undefined ? '—' : formatAmount(row.openInterestUsd, locale)) },
        { key: 'volume', label: t('crypto.col.volume24h'), value: (row) => (row.volumeUsd === undefined ? '—' : formatAmount(row.volumeUsd, locale)) },
        { key: 'liq', label: t('crypto.col.liquidation24h'), value: (row) => (row.liquidationUsd24h === undefined ? '—' : formatAmount(row.liquidationUsd24h, locale)) },
      ]}
    />
  );
}

/** BTC 永续合约表。 */
function PerpPairsTable(props: {
  readonly value: CryptoPerpPairsPayload;
  readonly t: Translate;
  readonly locale: string;
}): ReactNode {
  const { value, t, locale } = props;
  return (
    <MiniTable
      t={t}
      rows={value.rows}
      rowKey={(row) => `${row.exchange}:${row.instrumentId}`}
      nameLabel={t('crypto.col.exchange')}
      titleOf={(row) => row.exchange}
      subtitleOf={(row) => row.instrumentId}
      columns={[
        { key: 'price', label: t('crypto.col.price'), value: (row) => priceText(row.price, locale) },
        {
          key: 'change',
          label: t('crypto.col.change24h'),
          value: (row) => formatPct(row.priceChangePct24h),
          tone: (row) => toneOf(row.priceChangePct24h),
        },
        { key: 'oi', label: t('crypto.col.openInterest'), value: (row) => formatAmount(row.openInterestUsd, locale) },
        { key: 'funding', label: t('crypto.col.funding'), value: (row) => fundingText(row.fundingRate) },
      ]}
    />
  );
}

/** 期权最大痛点表。 */
function MaxPainTable(props: {
  readonly value: CryptoMaxPainPayload;
  readonly t: Translate;
  readonly locale: string;
}): ReactNode {
  const { value, t, locale } = props;
  return (
    <MiniTable
      t={t}
      rows={value.rows}
      rowKey={(row) => row.date}
      nameLabel={t('crypto.col.expiry')}
      titleOf={(row) => expiryDay(row.date)}
      columns={[
        { key: 'maxPain', label: t('crypto.col.maxPainPrice'), value: (row) => priceText(row.maxPainPrice, locale) },
        { key: 'call', label: t('crypto.col.callNotional'), value: (row) => formatAmount(row.callOpenInterestNotional, locale) },
        { key: 'put', label: t('crypto.col.putNotional'), value: (row) => formatAmount(row.putOpenInterestNotional, locale) },
      ]}
    />
  );
}

/** 交易所余额表。 */
function ExchangeBalanceTable(props: {
  readonly value: CryptoExchangeBalancePayload;
  readonly t: Translate;
  readonly locale: string;
}): ReactNode {
  const { value, t, locale } = props;
  return (
    <MiniTable
      t={t}
      rows={value.rows}
      rowKey={(row) => row.exchange}
      nameLabel={t('crypto.col.exchange')}
      titleOf={(row) => row.exchange}
      columns={[
        { key: 'balance', label: t('crypto.col.balance'), value: (row) => formatAmount(row.totalBalance, locale) },
        {
          key: 'change',
          label: t('crypto.col.change1d'),
          value: (row) => (row.balanceChangePercent1d === undefined ? '—' : formatPct(row.balanceChangePercent1d)),
          tone: (row) => toneOf(row.balanceChangePercent1d),
        },
      ]}
    />
  );
}

/** 一行大数字 + 说明 + 微型折线。 */
function Metric(props: {
  readonly value: string;
  readonly caption: string;
  readonly series: readonly number[];
  readonly tone: Tone;
  readonly label: string;
}): ReactNode {
  return (
    <div className="dsh-invest-market-crypto-metric">
      <span className="dsh-invest-market-crypto-metric-value">{props.value}</span>
      <span className="dsh-invest-market-crypto-metric-caption">{props.caption}</span>
      <Sparkline points={props.series} tone={props.tone} label={props.label} />
    </div>
  );
}

/** 多空比卡：最新 ratio + 多空占比 + ratio 折线。 */
function LongShortBody(props: {
  readonly value: CryptoLongShortPayload;
  readonly t: Translate;
}): ReactNode {
  const { value, t } = props;
  const last = value.points[value.points.length - 1];
  if (last === undefined) return <EmptyState t={t} closed={false} />;
  return (
    <Metric
      value={last.ratio.toFixed(2)}
      caption={`${t('crypto.col.long')} ${last.longPercent.toFixed(1)}% · ${t('crypto.col.short')} ${last.shortPercent.toFixed(1)}%`}
      series={value.points.map((point) => point.ratio)}
      tone={toneOf(last.ratio - 1)}
      label={t('crypto.longShort.ratio')}
    />
  );
}

/** ETF 流量卡：最近 8 个日点的净流入与资产价格。 */
function EtfFlowsBody(props: {
  readonly value: CryptoEtfFlowsPayload;
  readonly t: Translate;
  readonly locale: string;
}): ReactNode {
  const { value, t, locale } = props;
  const recent = [...value.points].slice(-8).reverse();
  const net = recent.reduce((sum, r) => sum + r.flowUsd, 0);
  const peak = Math.max(...recent.map(r => Math.abs(r.flowUsd)));
  return (
    <>
      {peak > 0 && <div className="dsh-invest-market-depth">
        <div className="dsh-invest-market-depth-title">
          <span>{t('depth.netDays', { n: recent.length })} <b data-tone={toneOf(net)}>${formatAmount(net, locale)}</b></span>
          <span>{t('depth.inDays', { n: recent.filter(r => r.flowUsd > 0).length })}</span>
        </div>
        <svg width="100%" height="54" aria-hidden="true">
          <line x2="100%" y1="27" y2="27" stroke="var(--market-muted)" />
          {[...recent].reverse().map(({ time, flowUsd }, i) => {
            const h = Math.abs(flowUsd) * 26 / peak;
            return <rect key={time} x={(i + .12) * 100 / recent.length + '%'} width={76 / recent.length + '%'}
              rx="2" y={flowUsd > 0 ? 27 - h : 27} height={h} fill={flowUsd > 0 ? 'var(--market-up)' : 'var(--market-down)'} />;
          })}
        </svg>
        <div className="dsh-invest-market-depth-title">{utcDay(recent[recent.length - 1]!.time)}<span>{utcDay(recent[0]!.time)}</span></div>
      </div>}
      <MiniTable
        t={t}
        rows={recent}
        rowKey={(row) => String(row.time)}
        nameLabel={t('crypto.col.date')}
        titleOf={(row) => utcDay(row.time)}
        columns={[
          {
            key: 'flow',
            label: t('crypto.etf.flow'),
            value: (row) => formatAmount(row.flowUsd, locale),
            tone: (row) => toneOf(row.flowUsd),
          },
          { key: 'price', label: t('crypto.col.price'), value: (row) => priceText(row.priceUsd, locale) },
        ]}
      />
    </>
  );
}

/** 基差卡：最新 close 基差 + 折线。 */
function BasisBody(props: {
  readonly value: CryptoBasisPayload;
  readonly t: Translate;
  readonly locale: string;
}): ReactNode {
  const { value, t, locale } = props;
  const last = value.points[value.points.length - 1];
  if (last === undefined) return <EmptyState t={t} closed={false} />;
  return (
    <Metric
      value={`${last.closeBasis.toFixed(4)}%`}
      caption={`${t('crypto.basis.change')} ${formatSigned(last.closeChange, locale)}`}
      series={value.points.map((point) => point.closeBasis)}
      tone={toneOf(last.closeBasis)}
      label={t('crypto.basis.latest')}
    />
  );
}

/** 卡片外壳：ModuleTile + Card + 数据态。 */
function Board<T>(props: {
  readonly prefs: ReturnType<typeof useModulePrefs>;
  readonly id: CardId;
  readonly module: string;
  readonly title: string;
  readonly state: DatasetState<T>;
  readonly t: Translate;
  readonly locale: string;
  readonly rows: number;
  readonly children: (value: T) => ReactNode;
}): ReactNode {
  const { state, t } = props;
  return (
    <ModuleTile prefs={props.prefs} id={props.id}>
      <Card
        module={props.module}
        title={props.title}
        t={t}
        chips={maybeChip(dataChip(t, state, props.locale))}
        retry={retryActionOf(t, state)?.onClick}
      >
        <SectionBody state={state} t={t} closed={false} skeleton={<SkeletonRows rows={props.rows} />}>
          {props.children}
        </SectionBody>
      </Card>
    </ModuleTile>
  );
}

/**
 * 加密衍生品卡片区。
 * @param props - 数据面、nonce 与语言面。
 * @returns 一张分区 + 八张卡。
 */
export function CryptoDerivatives(props: CryptoDerivativesProps): ReactNode {
  const { data, nonce, localeSource, onDataTime } = props;
  const { t, locale } = useLocale(localeSource);
  const prefs = useModulePrefs('crypto');

  const liquidation = useDataset<CryptoLiquidationPayload>(
    data, CARD_SCENES['crypto.liquidation-rank'][0], { limit: 12 }, nonce,
    { enabled: prefs.enabled('crypto.liquidation-rank') },
  );
  const exchangeRank = useDataset<CryptoExchangeRankPayload>(
    data, CARD_SCENES['crypto.exchange-rank'][0], { limit: 8 }, nonce,
    { enabled: prefs.enabled('crypto.exchange-rank') },
  );
  const perpPairs = useDataset<CryptoPerpPairsPayload>(
    data, CARD_SCENES['crypto.perp-pairs'][0], { coin: 'BTC', limit: 8 }, nonce,
    { enabled: prefs.enabled('crypto.perp-pairs') },
  );
  const longShort = useDataset<CryptoLongShortPayload>(
    data, CARD_SCENES['crypto.long-short'][0],
    { kind: 'global-account', exchange: 'Binance', symbol: 'BTCUSDT', interval: '1d', limit: 30 },
    nonce,
    { enabled: prefs.enabled('crypto.long-short') },
  );
  const etfFlows = useDataset<CryptoEtfFlowsPayload>(
    data, CARD_SCENES['crypto.etf-flows'][0], { asset: 'bitcoin', days: 30 }, nonce,
    { enabled: prefs.enabled('crypto.etf-flows') },
  );
  const maxPain = useDataset<CryptoMaxPainPayload>(
    data, CARD_SCENES['crypto.max-pain'][0], { coin: 'BTC', exchange: 'Deribit' }, nonce,
    { enabled: prefs.enabled('crypto.max-pain') },
  );
  const balance = useDataset<CryptoExchangeBalancePayload>(
    data, CARD_SCENES['crypto.exchange-balance'][0], { coin: 'BTC', limit: 10 }, nonce,
    { enabled: prefs.enabled('crypto.exchange-balance') },
  );
  const basis = useDataset<CryptoBasisPayload>(
    data, CARD_SCENES['crypto.basis'][0],
    { exchange: 'Binance', symbol: 'BTCUSDT', interval: '1d', limit: 30 },
    nonce,
    { enabled: prefs.enabled('crypto.basis') },
  );

  const states = [liquidation, exchangeRank, perpPairs, longShort, etfFlows, maxPain, balance, basis] as const;
  useReportDataTime(states as readonly DatasetState<unknown>[], onDataTime);

  if (states.every((state) => state.status === 'loading' || hiddenByConfiguration(state))) return null;

  return (
    <Section kind="crypto-derivatives" title={t('section.cryptoDerivatives')}>
      <p className="dsh-invest-market-section-note">
        {states.some(s => s.status === 'ready' && s.source !== 'binance:long-short') && t('crypto.coinglassNote')}
        {longShort.status === 'ready' && longShort.source === 'binance:long-short' && ' ' + t('crypto.binanceRatio')}
      </p>
      <ModuleGrid columns={states.filter(s => !hiddenByConfiguration(s)).length} localeSource={localeSource}>
        {hiddenByConfiguration(liquidation) ? null : (
          <Board prefs={prefs} id="crypto.liquidation-rank" module="crypto-liquidation-rank"
            title={t('crypto.liquidationRank')} state={liquidation} t={t} locale={locale} rows={4}>
            {(value) => <LiquidationTable value={value} t={t} locale={locale} />}
          </Board>
        )}
        {hiddenByConfiguration(exchangeRank) ? null : (
          <Board prefs={prefs} id="crypto.exchange-rank" module="crypto-exchange-rank"
            title={t('crypto.exchangeRank')} state={exchangeRank} t={t} locale={locale} rows={4}>
            {(value) => <ExchangeRankTable value={value} t={t} locale={locale} />}
          </Board>
        )}
        {hiddenByConfiguration(perpPairs) ? null : (
          <Board prefs={prefs} id="crypto.perp-pairs" module="crypto-perp-pairs"
            title={t('crypto.perpPairs')} state={perpPairs} t={t} locale={locale} rows={4}>
            {(value) => <PerpPairsTable value={value} t={t} locale={locale} />}
          </Board>
        )}
        {hiddenByConfiguration(longShort) ? null : (
          <Board prefs={prefs} id="crypto.long-short" module="crypto-long-short"
            title={t('crypto.longShort')} state={longShort} t={t} locale={locale} rows={2}>
            {(value) => <LongShortBody value={value} t={t} />}
          </Board>
        )}
        {hiddenByConfiguration(etfFlows) ? null : (
          <Board prefs={prefs} id="crypto.etf-flows" module="crypto-etf-flows"
            title={t('crypto.etfFlows')} state={etfFlows} t={t} locale={locale} rows={4}>
            {(value) => <EtfFlowsBody value={value} t={t} locale={locale} />}
          </Board>
        )}
        {hiddenByConfiguration(maxPain) ? null : (
          <Board prefs={prefs} id="crypto.max-pain" module="crypto-max-pain"
            title={t('crypto.maxPain')} state={maxPain} t={t} locale={locale} rows={4}>
            {(value) => <MaxPainTable value={value} t={t} locale={locale} />}
          </Board>
        )}
        {hiddenByConfiguration(balance) ? null : (
          <Board prefs={prefs} id="crypto.exchange-balance" module="crypto-exchange-balance"
            title={t('crypto.exchangeBalance')} state={balance} t={t} locale={locale} rows={4}>
            {(value) => <ExchangeBalanceTable value={value} t={t} locale={locale} />}
          </Board>
        )}
        {hiddenByConfiguration(basis) ? null : (
          <Board prefs={prefs} id="crypto.basis" module="crypto-basis"
            title={t('crypto.basis')} state={basis} t={t} locale={locale} rows={2}>
            {(value) => <BasisBody value={value} t={t} locale={locale} />}
          </Board>
        )}
      </ModuleGrid>
    </Section>
  );
}
