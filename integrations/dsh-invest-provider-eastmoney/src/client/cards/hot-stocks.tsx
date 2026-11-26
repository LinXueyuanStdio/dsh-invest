/**
 * 热门股票卡与详情。
 *
 * 卡片画 8–10 行(排名 / 名称+代码 / 价格 / 涨跌幅 / 成交额),行点击进标的详情,
 * 整卡点击交给首页外框(本组件不为整卡挂 onClick)。详情是同一份 dataset 的完整
 * 列表;代码在详情里也压在名称下面 —— 它和名称是同一件事,单占一列只会在宽面板里
 * 留下一段空白,还让「名称 → 代码 → 价格」的扫读多拐一次弯。
 *
 * 载荷来自 `eastmoney:hot-stocks`,解析规则只在 `stocksOf` 一处:缺任一必需数值
 * 字段的行丢掉,而不是用 0 顶替 —— 那会把「没有这一格」画成「价格是 0」。
 *
 * @module dsh-invest-provider-eastmoney/client/cards/hot-stocks
 */

import type { ReactElement } from 'react';
import type { HomeCardDetailProps, HomeCardProps } from 'dsh-invest-home/client/service';
import type { UseQuoteBatch, WatchlistQuote } from 'dsh-invest/client/service';
import { SOURCE_ID, instrumentIdOf } from '../../shared/descriptor.ts';
import {
  CardBody,
  DASH,
  formatAmount,
  formatPct,
  formatPrice,
  numberOf,
  rowsOf,
  staleBlock,
  stateBlock,
  textOf,
  toneClass,
  translator,
} from './common.tsx';

/** 卡片最多画 10 行;再多留给详情。 */
const CARD_ROWS = 10;

/** 详情最多画 100 行(与 dataset 的 limit 上限一致)。 */
const DETAIL_ROWS = 100;

/** 校验后的一行。 */
interface StockRow {
  readonly ticker: string;
  readonly name: string;
  readonly price: number;
  readonly changePct: number;
  readonly turnover: number;
}

/**
 * 把 `ready.value` 收窄成行;不是 `{rows}` 时返回 undefined。
 * @param value - dataset 载荷。
 * @returns 可用行;形状不对时 undefined。
 */
function stocksOf(value: unknown): readonly StockRow[] | undefined {
  const rows = rowsOf(value);
  if (rows === undefined) return undefined;
  const parsed: StockRow[] = [];
  for (const row of rows) {
    const ticker = textOf(row['ticker']);
    const name = textOf(row['name']);
    const price = numberOf(row['price']);
    const changePct = numberOf(row['changePct']);
    const turnover = numberOf(row['turnover']);
    if (ticker === undefined || name === undefined) continue;
    if (price === undefined || changePct === undefined || turnover === undefined) continue;
    parsed.push({ ticker, name, price, changePct, turnover });
  }
  return parsed;
}

/** 一列股票。 */
function StocksTable(props: {
  readonly rows: readonly StockRow[];
  readonly locale?: string;
  readonly detail: boolean;
  openInstrument(instrumentId: string, template?: string): void;
}): ReactElement {
  const t = translator(props.locale);
  const detail = props.detail;
  return (
    <div className="dsh-invest-eastmoney-table" data-table={detail ? 'stocks-detail' : 'stocks'}>
      <div className={`dsh-invest-eastmoney-head ${detail ? 'dsh-invest-eastmoney-row-stocks-detail' : 'dsh-invest-eastmoney-row-stocks'}`}>
        <span className="dsh-invest-eastmoney-rank">{t('stock.rank')}</span>
        <span>{t('stock.name')}</span>
        <span className="dsh-invest-eastmoney-num">{t('stock.price')}</span>
        <span className="dsh-invest-eastmoney-num">{t('stock.change')}</span>
        <span className={`dsh-invest-eastmoney-num ${detail ? '' : 'dsh-invest-eastmoney-hide-narrow'}`}>{t('stock.turnover')}</span>
      </div>
      {props.rows.map((row, index) => (
        <button
          key={row.ticker}
          type="button"
          className={`dsh-invest-eastmoney-row ${detail ? 'dsh-invest-eastmoney-row-stocks-detail' : 'dsh-invest-eastmoney-row-stocks'}`}
          data-card-interactive="true"
          data-stock-ticker={row.ticker}
          data-rank={index + 1}
          onClick={() => { props.openInstrument(instrumentIdOf(row.ticker), undefined); }}
        >
          <span className="dsh-invest-eastmoney-rank">{index + 1}</span>
          <span className="dsh-invest-eastmoney-name" title={row.name}>
            {row.name}
            <span className="dsh-invest-eastmoney-ticker">{row.ticker}</span>
          </span>
          <span className="dsh-invest-eastmoney-num">{formatPrice(row.price)}</span>
          <span className={`dsh-invest-eastmoney-num dsh-invest-eastmoney-pct ${toneClass(row.changePct)}`}>{formatPct(row.changePct)}</span>
          <span className={`dsh-invest-eastmoney-num ${detail ? '' : 'dsh-invest-eastmoney-hide-narrow'}`}>
            {formatAmount(row.turnover, props.locale)}
          </span>
        </button>
      ))}
    </div>
  );
}

/** 行渲染:有实时 quote 就用它覆盖 dataset 自带的价格/涨跌。 */
function StockRows(props: {
  readonly rows: readonly StockRow[];
  readonly maxAbs: number;
  readonly locale?: string;
  readonly quotes?: ReadonlyMap<string, WatchlistQuote>;
  openInstrument(instrumentId: string, template?: string): void;
}): ReactElement {
  const t = translator(props.locale);
  return (
    <div className="dsh-invest-eastmoney-stock-list">
      {props.rows.map((row, index) => {
        const quote = props.quotes?.get(instrumentIdOf(row.ticker));
        const price = quote?.price ?? row.price;
        const changePct = quote?.pct ?? row.changePct;
        const tone = changePct > 0 ? 'up' : changePct < 0 ? 'down' : 'flat';
        const ratio = props.maxAbs > 0 ? Math.min(1, Math.abs(changePct) / props.maxAbs) : 0;
        return (
          <button
            key={row.ticker}
            type="button"
            className="dsh-invest-eastmoney-stock-row"
            data-card-interactive="true"
            data-stock-ticker={row.ticker}
            data-rank={index + 1}
            onClick={() => { props.openInstrument(instrumentIdOf(row.ticker), undefined); }}
          >
            <span className="dsh-invest-eastmoney-stock-rank">{index + 1}</span>
            <span className="dsh-invest-eastmoney-stock-id">
              <span className="dsh-invest-eastmoney-stock-name" title={row.name}>{row.name}</span>
              <span className="dsh-invest-eastmoney-stock-meta">
                {row.ticker} · {formatAmount(row.turnover, props.locale)}
              </span>
            </span>
            <span className="dsh-invest-eastmoney-stock-bar" aria-hidden="true">
              <span
                className="dsh-invest-eastmoney-stock-bar-fill"
                data-tone={tone}
                style={{ width: `${ratio * 50}%` }}
              />
            </span>
            <span className="dsh-invest-eastmoney-stock-price">{formatPrice(price)}</span>
            <span className={`dsh-invest-eastmoney-stock-pct ${toneClass(changePct)}`}>
              {formatPct(changePct)}
            </span>
          </button>
        );
      })}
    </div>
  );
}

/** 带页面级组合订阅的行;同页其它卡要同一只票时由 NeedBus 合并。 */
function StocksWithQuotes({
  rows, maxAbs, locale, active, useQuoteBatch, openInstrument,
}: {
  readonly rows: readonly StockRow[];
  readonly maxAbs: number;
  readonly locale?: string;
  readonly active: boolean;
  readonly useQuoteBatch: UseQuoteBatch;
  openInstrument(instrumentId: string, template?: string): void;
}): ReactElement {
  const quotes = useQuoteBatch(
    rows.map((row) => instrumentIdOf(row.ticker)),
    { refreshSec: 5, active },
  );
  return (
    <StockRows
      rows={rows}
      maxAbs={maxAbs}
      {...(locale === undefined ? {} : { locale })}
      {...(quotes.status === 'ready' ? { quotes: quotes.byId } : {})}
      openInstrument={openInstrument}
    />
  );
}

/** 卡片 body:热度榜做成带涨跌条的自解释数据行,不再套一张表头。 */
export function HotStocksCard({ useQuoteBatch, ...props }: HomeCardProps): ReactElement {
  const t = translator(props.locale);
  return (
    <div className="dsh-invest-eastmoney-card" data-eastmoney-card="hot-stocks">
      <CardBody
        locale={props.locale}
        data={props.data}
        ready={(value, stale) => {
          const all = stocksOf(value);
          if (all === undefined || all.length === 0) return stateBlock(t, 'state.empty');
          const rows = all.slice(0, CARD_ROWS);
          const up = rows.filter((row) => row.changePct > 0).length;
          const down = rows.filter((row) => row.changePct < 0).length;
          const turnover = rows.reduce((sum, row) => sum + row.turnover, 0);
          const maxAbs = rows.reduce((top, row) => Math.max(top, Math.abs(row.changePct)), 0);
          return (
            <>
              {staleBlock(t, stale)}
              <div className="dsh-invest-eastmoney-stock-summary">
                <span className="dsh-invest-eastmoney-stock-summary-count">
                  {t('stock.summary.count', { count: rows.length })}
                </span>
                <span className="dsh-invest-eastmoney-up">{t('stock.summary.up', { count: up })}</span>
                <span className="dsh-invest-eastmoney-down">{t('stock.summary.down', { count: down })}</span>
                <span className="dsh-invest-eastmoney-stock-summary-turnover">
                  {t('stock.summary.turnover', { amount: formatAmount(turnover, props.locale) })}
                </span>
              </div>
              <StocksWithQuotes
                rows={rows}
                maxAbs={maxAbs}
                active={props.active}
                useQuoteBatch={useQuoteBatch}
                {...(props.locale === undefined ? {} : { locale: props.locale })}
                openInstrument={props.openInstrument}
              />
            </>
          );
        }}
      />
    </div>
  );
}

/** 详情 body;`DetailStack` 已经画了返回按钮与标题。 */
export function HotStocksDetail(props: HomeCardDetailProps): ReactElement {
  const t = translator(props.locale);
  return (
    <div className="dsh-invest-eastmoney-detail" data-eastmoney-detail="hot-stocks">
      <CardBody
        locale={props.locale}
        data={props.data}
        ready={(value, stale) => {
          const rows = stocksOf(value);
          if (rows === undefined || rows.length === 0) return stateBlock(t, 'state.empty');
          return (
            <>
              <p className="dsh-invest-eastmoney-caption">{t('detail.stocks')}</p>
              {staleBlock(t, stale)}
              <StocksTable
                rows={rows.slice(0, DETAIL_ROWS)}
                locale={props.locale}
                detail
                openInstrument={props.openInstrument}
              />
            </>
          );
        }}
      />
    </div>
  );
}
