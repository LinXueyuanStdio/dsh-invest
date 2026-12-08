/**
 * 「全球机会」卡与详情：七个全球资产的最新快照。
 *
 * 数据来自 `sina:global`（新浪财经），**不是腾讯** —— 卡片 id 沿用 seed 的
 * `tencent:global`（改 id 会把默认布局里的位置变成残留行），dataset 由注册元数据
 * 指向新浪。载荷里没有中文名（上游是 GBK），所以七个标签全部按 id 由 i18n 给。
 *
 * 卡片是一张**分组行情台账**（全球指数 / 商品），每行画「名称 + 零轴发散条 +
 * 最新价 + 涨跌额/涨跌幅」；详情是同一份数据的放大表（多出今开/最高/最低/行情
 * 时间）。分组与条形都来自真实载荷，不是装饰。整卡点击交给首页外框，本组件**没有
 * 标的行**、不调 `openInstrument`，行内也没有按钮。
 *
 * 解析规则只在 `snapshotOf` 一处：只认七个固定 id 与有限数；未知 id、坏行丢掉，
 * 缺失的可选字段保持 `null`，不用 0 顶替。`unavailable` 里的资产照画灰行 ——
 * 部分资产没有行情不是整张卡的故障。
 *
 * @module dsh-invest-provider-tencent-finance/client/cards/global
 */

import type { ReactElement } from 'react';
import type { HomeCardDetailProps, HomeCardProps } from 'dsh-invest-home/client/service';
import type { DictKey } from '../i18nZh.ts';
import {
  GLOBAL_ASSET_IDS,
  type GlobalAssetId,
  type GlobalQuote,
  type GlobalSnapshot,
} from '../../shared/datasets.ts';
import {
  CardBody,
  DASH,
  formatPct,
  stateBlock,
  toneClass,
  translator,
  type Translate,
} from './common.tsx';

/** 资产 id → 文案 key；类型保证七个 id 一个不少。 */
const ASSET_LABEL_KEYS: Readonly<Record<GlobalAssetId, DictKey>> = {
  sse: 'global.asset.sse',
  hangSeng: 'global.asset.hangSeng',
  nasdaq: 'global.asset.nasdaq',
  kospi: 'global.asset.kospi',
  nikkei: 'global.asset.nikkei',
  brent: 'global.asset.brent',
  newYorkGold: 'global.asset.newYorkGold',
};

/** 指数与商品分两组读;DOM 顺序仍是全局固定顺序,分组只改变视觉层级。 */
const GLOBAL_INDEX_IDS: readonly GlobalAssetId[] = ['sse', 'hangSeng', 'nasdaq', 'kospi', 'nikkei'];
const GLOBAL_COMMODITY_IDS: readonly GlobalAssetId[] = ['brent', 'newYorkGold'];

/** 有限数。 */
function numberOf(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

/** 可选数值：缺失/非数一律 `null`（不是 0）。 */
function nullableNumberOf(value: unknown): number | null {
  return numberOf(value) ?? null;
}

/** 已知资产 id。 */
function isAssetId(value: unknown): value is GlobalAssetId {
  return typeof value === 'string' && (GLOBAL_ASSET_IDS as readonly string[]).includes(value);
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
  if (!isAssetId(id)) return undefined;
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
      if (!isAssetId(id) || seen.has(id)) continue;
      seen.add(id);
      unavailable.push(id);
    }
  }
  return { quotes, unavailable };
}

/**
 * 价格：两位小数 + 千分位。
 *
 * 不用 `toLocaleString`：不同运行时的 ICU 会给不同的分隔符与小空格，卡片是纯
 * 视觉展示，格式稳定比本地化更重要。
 * @param value - 最新价。
 * @returns 价格文本。
 */
export function formatPrice(value: number): string {
  const [whole = '0', fraction = '00'] = value.toFixed(2).split('.');
  return `${whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}.${fraction}`;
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
  const key = props.source === 'tencent:global'
    ? 'global.source.tencent'
    : props.source === 'sina:global'
      ? 'global.source.sina'
      : undefined;
  if (key === undefined) return null;
  return (
    <span className="dsh-invest-tencent-source" data-global-source={props.source}>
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
    'dsh-invest-tencent-global-cell',
    props.numeric === true ? 'dsh-invest-tencent-num' : '',
    props.change === true ? 'dsh-invest-tencent-global-change-col' : '',
  ].filter((one) => one !== '').join(' ');
  return <span className={className}>{props.children}</span>;
}

/** 卡片里的一行（不是按钮：整卡点击归首页外框）。 */
function AssetLine(props: {
  readonly id: GlobalAssetId;
  readonly quote: GlobalQuote | undefined;
  readonly locale?: string;
}): ReactElement {
  const t: Translate = translator(props.locale);
  const { quote } = props;
  const tone = quote === undefined
    ? 'missing'
    : quote.changePct > 0
      ? 'up'
      : quote.changePct < 0
        ? 'down'
        : 'flat';
  return (
    <div className="dsh-invest-tencent-global-quote" data-global-asset={props.id} data-tone={tone}>
      <span className="dsh-invest-tencent-global-quote-name">{t(ASSET_LABEL_KEYS[props.id])}</span>
      {quote === undefined ? (
        <span className="dsh-invest-tencent-global-quote-missing">{t('global.unavailable')}</span>
      ) : (
        <>
          <span className="dsh-invest-tencent-global-quote-price">{formatPrice(quote.price)}</span>
          <span className={`dsh-invest-tencent-global-quote-change dsh-invest-tencent-global-change-col ${toneClass(quote.change)}`}>
            {formatChange(quote.change)}
          </span>
          <span className={`dsh-invest-tencent-global-quote-pct ${toneClass(quote.changePct)}`}>
            {formatPct(quote.changePct)}
          </span>
        </>
      )}
    </div>
  );
}

/** 一组资产:组头是结构性信息(指数/商品),不是装饰。 */
function QuoteGroup(props: {
  readonly title: string;
  readonly count: number;
  readonly ids: readonly GlobalAssetId[];
  readonly quotes: readonly GlobalQuote[];
  readonly locale?: string;
}): ReactElement {
  return (
    <>
      <div className="dsh-invest-tencent-global-group-head">
        <span className="dsh-invest-tencent-global-group-title">{props.title}</span>
        <span className="dsh-invest-tencent-global-group-count">{props.count}</span>
      </div>
      {props.ids.map((id) => (
        <AssetLine
          key={id}
          id={id}
          quote={findQuote(props.quotes, id)}
          locale={props.locale}
        />
      ))}
    </>
  );
}

/** 详情里的一行：与卡片同一批资产，多出今开/最高/最低/行情时间。 */
function DetailLine(props: {
  readonly id: GlobalAssetId;
  readonly quote: GlobalQuote | undefined;
  readonly index: number;
  readonly locale?: string;
}): ReactElement {
  const t = translator(props.locale);
  const { quote } = props;
  /** 缺格的收盘价类字段画占位，不补 0。 */
  const priceCell = (value: number | null | undefined): string =>
    value === null || value === undefined ? DASH : formatPrice(value);
  return (
    <div
      className="dsh-invest-tencent-global-table-row"
      data-global-detail-index={props.index}
      data-global-asset={props.id}
    >
      <span className="dsh-invest-tencent-global-cell">{t(ASSET_LABEL_KEYS[props.id])}</span>
      <span className="dsh-invest-tencent-num">{quote === undefined ? DASH : formatPrice(quote.price)}</span>
      <span className={`dsh-invest-tencent-num ${quote === undefined ? '' : toneClass(quote.change)}`}>
        {quote === undefined ? DASH : formatChange(quote.change)}
      </span>
      <span className={`dsh-invest-tencent-num ${quote === undefined ? '' : toneClass(quote.changePct)}`}>
        {quote === undefined ? DASH : formatPct(quote.changePct)}
      </span>
      <span className="dsh-invest-tencent-num">
        {quote === undefined ? DASH : priceCell(quote.open)}
      </span>
      <span className="dsh-invest-tencent-num">
        {quote === undefined ? DASH : priceCell(quote.high)}
      </span>
      <span className="dsh-invest-tencent-num">
        {quote === undefined ? DASH : priceCell(quote.low)}
      </span>
      <span className="dsh-invest-tencent-global-cell dsh-invest-tencent-global-time" title={quote?.marketTime}>
        {quote === undefined ? DASH : (formatMarketTime(quote.marketTime) ?? DASH)}
      </span>
    </div>
  );
}

/** 卡片 body。 */
export function GlobalCard(props: HomeCardProps): ReactElement {
  const t = translator(props.locale);
  return (
    <div className="dsh-invest-tencent-card" data-tencent-card="global">
      <CardBody
        locale={props.locale}
        data={props.data}
        ready={(value, _stale, asOf) => {
          const snapshot = snapshotOf(value);
          if (snapshot === undefined) return stateBlock(t, 'state.empty');
          const source = props.data.status === 'ready' ? props.data.source : undefined;
          const breadth = breadthOf(snapshot.quotes);
          return (
            <>
              <p className="dsh-invest-tencent-global-summary">
                <span className="dsh-invest-tencent-global-summary-title">
                  {t('global.caption', { count: GLOBAL_ASSET_IDS.length })}
                </span>
                <span className="dsh-invest-tencent-global-breadth" data-global-breadth>
                  {breadth.up > 0 ? (
                    <span className="dsh-invest-tencent-up">{t('global.breadth.up', { count: breadth.up })}</span>
                  ) : null}
                  {breadth.down > 0 ? (
                    <span className="dsh-invest-tencent-down">{t('global.breadth.down', { count: breadth.down })}</span>
                  ) : null}
                  {breadth.flat > 0 ? (
                    <span className="dsh-invest-tencent-global-breadth-flat">
                      {t('global.breadth.flat', { count: breadth.flat })}
                    </span>
                  ) : null}
                </span>
              </p>
              <div className="dsh-invest-tencent-global-ledger">
                <div className="dsh-invest-tencent-global-head" data-global-head>
                  <LedgerCell>{t('global.asset')}</LedgerCell>
                  <LedgerCell numeric>{t('global.price')}</LedgerCell>
                  <LedgerCell numeric change>{t('global.change')}</LedgerCell>
                  <LedgerCell numeric>{t('global.changePct')}</LedgerCell>
                </div>
                <QuoteGroup
                  title={t('global.group.indices')}
                  count={GLOBAL_INDEX_IDS.length}
                  ids={GLOBAL_INDEX_IDS}
                  quotes={snapshot.quotes}
                  locale={props.locale}
                />
                <QuoteGroup
                  title={t('global.group.commodities')}
                  count={GLOBAL_COMMODITY_IDS.length}
                  ids={GLOBAL_COMMODITY_IDS}
                  quotes={snapshot.quotes}
                  locale={props.locale}
                />
              </div>
              <p className="dsh-invest-tencent-global-footer">
                <span className="dsh-invest-tencent-asof" data-global-asof>
                  {t('global.asOf', { time: formatAsOf(asOf) })}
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
    <div className="dsh-invest-tencent-detail" data-tencent-detail="global">
      <CardBody
        locale={props.locale}
        data={props.data}
        ready={(value, _stale, asOf) => {
          const snapshot = snapshotOf(value);
          if (snapshot === undefined) return stateBlock(t, 'state.empty');
          const source = props.data.status === 'ready' ? props.data.source : undefined;
          return (
            <>
              <p className="dsh-invest-tencent-caption">
                {t('global.detailCaption', { count: GLOBAL_ASSET_IDS.length })}
              </p>
              <div className="dsh-invest-tencent-global-table">
                <div className="dsh-invest-tencent-global-table-row dsh-invest-tencent-global-table-head">
                  <span className="dsh-invest-tencent-global-cell">{t('global.asset')}</span>
                  <span className="dsh-invest-tencent-num">{t('global.price')}</span>
                  <span className="dsh-invest-tencent-num">{t('global.change')}</span>
                  <span className="dsh-invest-tencent-num">{t('global.changePct')}</span>
                  <span className="dsh-invest-tencent-num">{t('global.open')}</span>
                  <span className="dsh-invest-tencent-num">{t('global.high')}</span>
                  <span className="dsh-invest-tencent-num">{t('global.low')}</span>
                  <span className="dsh-invest-tencent-global-cell dsh-invest-tencent-global-time">{t('global.marketTime')}</span>
                </div>
                {GLOBAL_ASSET_IDS.map((id, index) => (
                  <DetailLine
                    key={id}
                    id={id}
                    index={index}
                    quote={findQuote(snapshot.quotes, id)}
                    locale={props.locale}
                  />
                ))}
              </div>
              <p className="dsh-invest-tencent-global-footer">
                <span className="dsh-invest-tencent-asof" data-global-asof>
                  {t('global.asOf', { time: formatAsOf(asOf) })}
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
