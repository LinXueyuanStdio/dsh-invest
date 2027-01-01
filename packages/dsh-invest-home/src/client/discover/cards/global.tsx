/**
 * 「全球机会」卡与详情：七个全球资产的最新快照。
 *
 * 快照的来源可切换，也可能缺少部分报价。跳转沿用行情页的标的身份，
 * 只依赖固定资产 id，避免换源或缺报价时改变点击行为。
 *
 * 解析规则只在 `snapshotOf` 一处：只认七个固定 id 与有限数；未知 id、坏行丢掉，
 * 缺失的可选字段保持 `null`，不用 0 顶替。`unavailable` 里的资产照画灰行 ——
 * 部分资产没有行情不是整张卡的故障。
 *
 * @module dsh-invest-home/client/discover/cards/global
 */

import type { ReactElement } from 'react';
import type { HomeCardProps } from '../../../shared/cards.ts';
import type { HomeCardDetailProps } from '../detail-props.ts';
import type { DictKey } from '../../i18nZh.ts';
import {
  GLOBAL_ASSET_IDS,
  GLOBAL_COMMODITY_IDS,
  GLOBAL_INDEX_IDS,
  isGlobalAssetId,
  type GlobalAssetId,
  type GlobalQuote,
  type GlobalSnapshot,
} from './global-assets.ts';
import {
  CardBody,
  DASH,
  formatGrouped,
  formatPct,
  stateBlock,
  toneClass,
  translator,
  type Translate,
} from './common.tsx';

const ASSET_TARGETS: Readonly<Record<GlobalAssetId, { venue: string; ticker: string; template: string }>> = {
  sse: { venue: 'tencent.index', ticker: 'sh000001', template: 'index' },
  hangSeng: { venue: 'tencent.index.world', ticker: 'hkHSI', template: 'market:index' },
  nasdaq: { venue: 'tencent.index.world', ticker: 'usIXIC', template: 'market:index' },
  kospi: { venue: 'market.world-extra', ticker: 'kospi', template: 'market:quote' },
  nikkei: { venue: 'eastmoney.index.world', ticker: 'N225', template: 'market:index' },
  brent: { venue: 'sina.futures', ticker: 'oil', template: 'market:index' },
  newYorkGold: { venue: 'sina.futures', ticker: 'gc', template: 'market:index' },
};

/** 有限数。 */
function numberOf(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

/** 可选数值：缺失/非数一律 `null`（不是 0）。 */
function nullableNumberOf(value: unknown): number | null {
  return numberOf(value) ?? null;
}

/**
 * 把 `ready.value` 收窄成一条行情。
 * @param value - 载荷里的一项。
 * @returns 合法行情；关键字段缺失/非数/未知 id 时 undefined。
 */
function quoteOf(value: unknown): GlobalQuote | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined;
  const record = value as Record<string, unknown>;
  const id = record['id'];
  if (!isGlobalAssetId(id)) return undefined;
  const price = numberOf(record['price']);
  const change = numberOf(record['change']);
  const changePct = numberOf(record['changePct']);
  if (price === undefined || price <= 0 || change === undefined || changePct === undefined) return undefined;
  const marketTime = typeof record['marketTime'] === 'string' && record['marketTime'].trim() !== ''
    ? record['marketTime'].trim()
    : undefined;
  return {
    id,
    price,
    previousClose: nullableNumberOf(record['previousClose']),
    open: nullableNumberOf(record['open']),
    high: nullableNumberOf(record['high']),
    low: nullableNumberOf(record['low']),
    change,
    changePct,
    ...(marketTime === undefined ? {} : { marketTime }),
  };
}

/**
 * 把 `ready.value` 收窄成一份全球快照。
 * @param value - dataset 载荷。
 * @returns 可用快照；形状不对或一行都认不出时 undefined（按空态画，不编造数据）。
 */
export function snapshotOf(value: unknown): GlobalSnapshot | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined;
  const record = value as Record<string, unknown>;
  const rows = record['quotes'];
  if (!Array.isArray(rows)) return undefined;
  const quotes: GlobalQuote[] = [];
  for (const row of rows) {
    const quote = quoteOf(row);
    if (quote !== undefined) quotes.push(quote);
  }
  if (quotes.length === 0) return undefined;
  const unavailable: GlobalAssetId[] = [];
  const seen = new Set<GlobalAssetId>();
  const rawUnavailable = record['unavailable'];
  if (Array.isArray(rawUnavailable)) {
    for (const id of rawUnavailable) {
      if (!isGlobalAssetId(id) || seen.has(id)) continue;
      seen.add(id);
      unavailable.push(id);
    }
  }
  return { quotes, unavailable };
}

/** 价格：两位小数 + 千分位（与详情表同一套写法，不用 `toLocaleString`）。 */
function formatPrice(value: number): string {
  return formatGrouped(value);
}

/** 涨跌额：正数带 `+`，负数自带 `-`，零不带符号。 */
export function formatChange(value: number): string {
  const text = value.toFixed(2);
  return value > 0 ? `+${text}` : text;
}

/**
 * 帧的到达时间（`asOf`）→ `HH:MM:SS`。
 *
 * 统一按上海时间（UTC+8，无夏令时）：与国内行情时间的展示口径一致，也不依赖
 * 运行环境的本地时区（测试与 CI 不该因机器时区变红）。
 * @param asOf - 帧时间（epoch ms）。
 * @returns 时间文本；非法值给占位。
 */
export function formatAsOf(asOf: number): string {
  if (!Number.isFinite(asOf)) return DASH;
  return new Date(asOf + 8 * 3_600_000).toISOString().slice(11, 19);
}

/**
 * 详情里的行情时间：上游是 `YYYY-MM-DD HH:MM:SS`，列里收成 `MM-DD HH:MM`。
 *
 * 详情面板只有半栏宽，19 个字符会把这一列挤成省略号；完整值仍进单元格的
 * `title`，想核对秒级时间时悬停即可。不是这个形状的值原样返回。
 * @param value - 上游的行情时间。
 * @returns 收窄后的时间，或 undefined。
 */
export function formatMarketTime(value: string | undefined): string | undefined {
  if (value === undefined) return undefined;
  const match = /^\d{4}-(\d{2}-\d{2} \d{2}:\d{2}):\d{2}$/.exec(value);
  return match?.[1] ?? value;
}

/** 按 id 找行情；没解析出来的资产没有这一行。 */
function findQuote(quotes: readonly GlobalQuote[], id: GlobalAssetId): GlobalQuote | undefined {
  return quotes.find((one) => one.id === id);
}

/**
 * 数据来源标注：场景会在两个源之间切换，固定写「新浪」会在换源后说错。
 * 认不出源就不画。
 */
function SourceNote(props: { readonly locale?: string; readonly source?: string }): ReactElement | null {
  const key: DictKey | undefined = props.source === 'tencent:global'
    ? 'card.global.source.tencent'
    : props.source === 'sina:global'
      ? 'card.global.source.sina'
      : undefined;
  if (key === undefined) return null;
  return (
    <span className="dsh-invest-home-tencent-source" data-global-source={props.source}>
      {translator(props.locale)(key)}
    </span>
  );
}

/** 涨/跌/平家数只用作一句概览;缺失的资产不参与统计。 */
function breadthOf(quotes: readonly GlobalQuote[]): { readonly up: number; readonly down: number; readonly flat: number } {
  let up = 0;
  let down = 0;
  let flat = 0;
  for (const quote of quotes) {
    if (quote.changePct > 0) up += 1;
    else if (quote.changePct < 0) down += 1;
    else flat += 1;
  }
  return { up, down, flat };
}

/** 卡片表头的一格：列名与数据行共用 subgrid，宽度由同一套轨道算。 */
function LedgerCell(props: {
  readonly children?: string;
  readonly numeric?: boolean;
  readonly change?: boolean;
}): ReactElement {
  const className = [
    'dsh-invest-home-tencent-global-cell',
    props.numeric === true ? 'dsh-invest-home-tencent-num' : '',
    props.change === true ? 'dsh-invest-home-tencent-global-change-col' : '',
  ].filter((one) => one !== '').join(' ');
  return <span className={className}>{props.children}</span>;
}

interface AssetLineProps {
  readonly id: GlobalAssetId;
  readonly quote: GlobalQuote | undefined;
  readonly locale?: string;
  readonly openInstrument: HomeCardProps['openInstrument'];
}

function assetAction({ id, openInstrument }: AssetLineProps, t: Translate) {
  const name = t(`card.global.asset.${id}`);
  const { venue, ticker, template } = ASSET_TARGETS[id];
  return { name, onClick: () => openInstrument({ venue, ticker }, template, name) };
}

function AssetLine(props: AssetLineProps): ReactElement {
  const t: Translate = translator(props.locale);
  const { name, onClick } = assetAction(props, t);
  const { quote } = props;
  const tone = quote === undefined
    ? 'missing'
    : quote.changePct > 0
      ? 'up'
      : quote.changePct < 0
        ? 'down'
        : 'flat';
  return (
    <button
      type="button"
      className="dsh-invest-home-tencent-global-quote"
      data-global-asset={props.id}
      data-tone={tone}
      onClick={onClick}
    >
      <span className="dsh-invest-home-tencent-global-quote-name">{name}</span>
      {quote === undefined ? (
        <span className="dsh-invest-home-tencent-global-quote-missing">{t('card.global.unavailable')}</span>
      ) : (
        <>
          <span className="dsh-invest-home-tencent-global-quote-price">{formatPrice(quote.price)}</span>
          <span className={`dsh-invest-home-tencent-global-quote-change dsh-invest-home-tencent-global-change-col ${toneClass(quote.change)}`}>
            {formatChange(quote.change)}
          </span>
          <span className={`dsh-invest-home-tencent-global-quote-pct ${toneClass(quote.changePct)}`}>
            {formatPct(quote.changePct)}
          </span>
        </>
      )}
    </button>
  );
}

/** 一组资产:组头是结构性信息(指数/商品),不是装饰。 */
function QuoteGroup(props: {
  readonly title: string;
  readonly count: number;
  readonly ids: readonly GlobalAssetId[];
  readonly quotes: readonly GlobalQuote[];
  readonly locale?: string;
  readonly openInstrument: HomeCardProps['openInstrument'];
}): ReactElement {
  return (
    <>
      <div className="dsh-invest-home-tencent-global-group-head">
        <span className="dsh-invest-home-tencent-global-group-title">{props.title}</span>
        <span className="dsh-invest-home-tencent-global-group-count">{props.count}</span>
      </div>
      {props.ids.map((id) => (
        <AssetLine
          key={id}
          id={id}
          quote={findQuote(props.quotes, id)}
          locale={props.locale}
          openInstrument={props.openInstrument}
        />
      ))}
    </>
  );
}

/** 详情里的一行：与卡片同一批资产，多出今开/最高/最低/行情时间。 */
function DetailLine(props: AssetLineProps & { readonly index: number }): ReactElement {
  const { name, onClick } = assetAction(props, translator(props.locale));
  const { quote } = props;
  /** 缺格的收盘价类字段画占位，不补 0。 */
  const priceCell = (value: number | null | undefined): string =>
    value === null || value === undefined ? DASH : formatPrice(value);
  return (
    <button
      type="button"
      onClick={onClick}
      className="dsh-invest-home-tencent-global-table-row"
      data-global-detail-index={props.index}
      data-global-asset={props.id}
    >
      <span className="dsh-invest-home-tencent-global-cell">{name}</span>
      <span className="dsh-invest-home-tencent-num">{quote === undefined ? DASH : formatPrice(quote.price)}</span>
      <span className={`dsh-invest-home-tencent-num ${quote === undefined ? '' : toneClass(quote.change)}`}>
        {quote === undefined ? DASH : formatChange(quote.change)}
      </span>
      <span className={`dsh-invest-home-tencent-num ${quote === undefined ? '' : toneClass(quote.changePct)}`}>
        {quote === undefined ? DASH : formatPct(quote.changePct)}
      </span>
      <span className="dsh-invest-home-tencent-num">
        {quote === undefined ? DASH : priceCell(quote.open)}
      </span>
      <span className="dsh-invest-home-tencent-num">
        {quote === undefined ? DASH : priceCell(quote.high)}
      </span>
      <span className="dsh-invest-home-tencent-num">
        {quote === undefined ? DASH : priceCell(quote.low)}
      </span>
      <span className="dsh-invest-home-tencent-global-cell dsh-invest-home-tencent-global-time" title={quote?.marketTime}>
        {quote === undefined ? DASH : (formatMarketTime(quote.marketTime) ?? DASH)}
      </span>
    </button>
  );
}

/** 卡片 body。 */
export function GlobalCard(props: HomeCardProps): ReactElement {
  const t = translator(props.locale);
  return (
    <div className="dsh-invest-home-tencent-card" data-home-card="global">
      <CardBody
        locale={props.locale}
        data={props.data}
        ready={(value, _stale, asOf) => {
          const snapshot = snapshotOf(value);
          if (snapshot === undefined) return stateBlock(t, 'card.empty');
          const source = props.data.status === 'ready' ? props.data.source : undefined;
          const breadth = breadthOf(snapshot.quotes);
          return (
            <>
              <p className="dsh-invest-home-tencent-global-summary">
                <span className="dsh-invest-home-tencent-global-summary-title">
                  {t('card.global.caption', { count: GLOBAL_ASSET_IDS.length })}
                </span>
                <span className="dsh-invest-home-tencent-global-breadth" data-global-breadth>
                  {breadth.up > 0 ? (
                    <span className="dsh-invest-home-tencent-up">{t('card.global.breadth.up', { count: breadth.up })}</span>
                  ) : null}
                  {breadth.down > 0 ? (
                    <span className="dsh-invest-home-tencent-down">{t('card.global.breadth.down', { count: breadth.down })}</span>
                  ) : null}
                  {breadth.flat > 0 ? (
                    <span className="dsh-invest-home-tencent-global-breadth-flat">
                      {t('card.global.breadth.flat', { count: breadth.flat })}
                    </span>
                  ) : null}
                </span>
              </p>
              <div className="dsh-invest-home-tencent-global-ledger">
                <div className="dsh-invest-home-tencent-global-head" data-global-head>
                  <LedgerCell>{t('card.global.asset')}</LedgerCell>
                  <LedgerCell numeric>{t('card.global.price')}</LedgerCell>
                  <LedgerCell numeric change>{t('card.global.change')}</LedgerCell>
                  <LedgerCell numeric>{t('card.global.changePct')}</LedgerCell>
                </div>
                <QuoteGroup
                  title={t('card.global.group.indices')}
                  count={GLOBAL_INDEX_IDS.length}
                  ids={GLOBAL_INDEX_IDS}
                  openInstrument={props.openInstrument}
                  quotes={snapshot.quotes}
                  locale={props.locale}
                />
                <QuoteGroup
                  title={t('card.global.group.commodities')}
                  count={GLOBAL_COMMODITY_IDS.length}
                  ids={GLOBAL_COMMODITY_IDS}
                  openInstrument={props.openInstrument}
                  quotes={snapshot.quotes}
                  locale={props.locale}
                />
              </div>
              <p className="dsh-invest-home-tencent-global-footer">
                <span className="dsh-invest-home-tencent-asof" data-global-asof>
                  {t('card.global.asOf', { time: formatAsOf(asOf) })}
                </span>
                <SourceNote locale={props.locale} {...(source === undefined ? {} : { source })} />
              </p>
            </>
          );
        }}
      />
    </div>
  );
}

/** 详情 body；`DetailStack` 已经画了返回按钮与标题。 */
export function GlobalDetail(props: HomeCardDetailProps): ReactElement {
  const t = translator(props.locale);
  return (
    <div className="dsh-invest-home-tencent-detail" data-home-card-detail="global">
      <CardBody
        locale={props.locale}
        data={props.data}
        ready={(value, _stale, asOf) => {
          const snapshot = snapshotOf(value);
          if (snapshot === undefined) return stateBlock(t, 'card.empty');
          const source = props.data.status === 'ready' ? props.data.source : undefined;
          return (
            <>
              <p className="dsh-invest-home-tencent-caption">
                {t('card.global.detailCaption', { count: GLOBAL_ASSET_IDS.length })}
              </p>
              <div className="dsh-invest-home-tencent-global-table">
                <div className="dsh-invest-home-tencent-global-table-row dsh-invest-home-tencent-global-table-head">
                  <span className="dsh-invest-home-tencent-global-cell">{t('card.global.asset')}</span>
                  <span className="dsh-invest-home-tencent-num">{t('card.global.price')}</span>
                  <span className="dsh-invest-home-tencent-num">{t('card.global.change')}</span>
                  <span className="dsh-invest-home-tencent-num">{t('card.global.changePct')}</span>
                  <span className="dsh-invest-home-tencent-num">{t('card.global.open')}</span>
                  <span className="dsh-invest-home-tencent-num">{t('card.global.high')}</span>
                  <span className="dsh-invest-home-tencent-num">{t('card.global.low')}</span>
                  <span className="dsh-invest-home-tencent-global-cell dsh-invest-home-tencent-global-time">{t('card.global.marketTime')}</span>
                </div>
                {GLOBAL_ASSET_IDS.map((id, index) => (
                  <DetailLine
                    key={id}
                    openInstrument={props.openInstrument}
                    id={id}
                    index={index}
                    quote={findQuote(snapshot.quotes, id)}
                    locale={props.locale}
                  />
                ))}
              </div>
              <p className="dsh-invest-home-tencent-global-footer">
                <span className="dsh-invest-home-tencent-asof" data-global-asof>
                  {t('card.global.asOf', { time: formatAsOf(asOf) })}
                </span>
                <SourceNote locale={props.locale} {...(source === undefined ? {} : { source })} />
              </p>
            </>
          );
        }}
      />
    </div>
  );
}
