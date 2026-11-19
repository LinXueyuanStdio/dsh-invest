/**
 * 暗盘资金卡与详情。
 *
 * 卡片画 6 行主力净流入榜（名称+代码 / 涨跌幅 / 主力净流入 / 主力净占比），行点击
 * 进标的详情，整卡点击交给首页外框（本组件不为整卡挂 onClick）。详情是同一份
 * dataset 的完整列表，多出排名、代码与价格三列。
 *
 * 载荷来自 `eastmoney:capital-flow`，解析规则只在 `flowsOf` 一处：缺任一必需数值
 * 字段的行丢掉，而不是用 0 顶替 —— 那会把「没有这一格」画成「净流入是 0」。
 *
 * @module dsh-invest-provider-eastmoney/client/cards/capital-flow
 */

import type { ReactElement } from 'react';
import type { HomeCardDetailProps, HomeCardProps } from 'dsh-invest-home/client/service';
import { SOURCE_ID, instrumentIdOf } from '../../shared/descriptor.ts';
import {
  CardBody,
  formatPct,
  formatPrice,
  formatSignedAmount,
  numberOf,
  rowsOf,
  staleBlock,
  stateBlock,
  textOf,
  toneClass,
  translator,
} from './common.tsx';

/** 卡片最多画 6 行;再多留给详情。 */
const CARD_ROWS = 6;

/** 详情最多画 100 行(与 dataset 的 limit 上限一致)。 */
const DETAIL_ROWS = 100;

/** 校验后的一行。 */
interface FlowRow {
  readonly ticker: string;
  readonly name: string;
  readonly price: number;
  readonly changePct: number;
  readonly mainNet: number;
  readonly mainPct: number;
}

/**
 * 把 `ready.value` 收窄成资金榜行。
 * @param value - dataset 载荷。
 * @returns 可用行;形状不对时 undefined。
 */
function flowsOf(value: unknown): readonly FlowRow[] | undefined {
  const rows = rowsOf(value);
  if (rows === undefined) return undefined;
  const parsed: FlowRow[] = [];
  for (const row of rows) {
    const ticker = textOf(row['ticker']);
    const name = textOf(row['name']);
    const price = numberOf(row['price']);
    const changePct = numberOf(row['changePct']);
    const mainNet = numberOf(row['mainNet']);
    const mainPct = numberOf(row['mainPct']);
    if (ticker === undefined || name === undefined) continue;
    if (price === undefined || changePct === undefined) continue;
    if (mainNet === undefined || mainPct === undefined) continue;
    parsed.push({ ticker, name, price, changePct, mainNet, mainPct });
  }
  return parsed;
}

/** 一列资金榜。 */
function FlowTable(props: {
  readonly rows: readonly FlowRow[];
  readonly locale?: string;
  readonly detail: boolean;
  openInstrument(instrumentId: string, template?: string): void;
}): ReactElement {
  const t = translator(props.locale);
  const detail = props.detail;
  const rowClass = detail
    ? 'dsh-invest-eastmoney-row-capital-flow-detail'
    : 'dsh-invest-eastmoney-row-capital-flow';
  return (
    <div className="dsh-invest-eastmoney-table" data-table={detail ? 'capital-flow-detail' : 'capital-flow'}>
      <div className={`dsh-invest-eastmoney-head ${rowClass}`}>
        {detail ? <span className="dsh-invest-eastmoney-rank">{t('stock.rank')}</span> : null}
        <span>{t('stock.name')}</span>
        {detail ? <span className="dsh-invest-eastmoney-num">{t('stock.code')}</span> : null}
        {detail ? <span className="dsh-invest-eastmoney-num">{t('stock.price')}</span> : null}
        <span className="dsh-invest-eastmoney-num">{t('stock.change')}</span>
        <span className="dsh-invest-eastmoney-num">{t('flow.mainNet')}</span>
        <span className="dsh-invest-eastmoney-num">{t('flow.mainPct')}</span>
      </div>
      {props.rows.map((row, index) => (
        <button
          key={row.ticker}
          type="button"
          className={`dsh-invest-eastmoney-row ${rowClass}`}
          data-card-interactive="true"
          data-capital-flow-ticker={row.ticker}
          data-rank={index + 1}
          onClick={() => { props.openInstrument(instrumentIdOf(row.ticker), undefined); }}
        >
          {detail ? <span className="dsh-invest-eastmoney-rank">{index + 1}</span> : null}
          <span className="dsh-invest-eastmoney-name" title={row.name}>
            {row.name}
            {detail ? null : <span className="dsh-invest-eastmoney-ticker">{row.ticker}</span>}
          </span>
          {detail ? <span className="dsh-invest-eastmoney-num">{row.ticker}</span> : null}
          {detail ? <span className="dsh-invest-eastmoney-num">{formatPrice(row.price)}</span> : null}
          <span className={`dsh-invest-eastmoney-num dsh-invest-eastmoney-pct ${toneClass(row.changePct)}`}>{formatPct(row.changePct)}</span>
          <span className={`dsh-invest-eastmoney-num ${toneClass(row.mainNet)}`}>
            {formatSignedAmount(row.mainNet, props.locale)}
          </span>
          <span className={`dsh-invest-eastmoney-num ${toneClass(row.mainPct)}`}>{formatPct(row.mainPct)}</span>
        </button>
      ))}
    </div>
  );
}

/** 卡片 body:主力净流入做成带发散条的榜单。 */
export function CapitalFlowCard(props: HomeCardProps): ReactElement {
  const t = translator(props.locale);
  return (
    <div className="dsh-invest-eastmoney-card" data-eastmoney-card="capital-flow">
      <CardBody
        locale={props.locale}
        data={props.data}
        ready={(value, stale) => {
          const all = flowsOf(value);
          if (all === undefined || all.length === 0) return stateBlock(t, 'state.empty');
          const rows = all.slice(0, CARD_ROWS);
          const inflow = rows.reduce((sum, row) => sum + Math.max(0, row.mainNet), 0);
          const outflow = rows.reduce((sum, row) => sum + Math.min(0, row.mainNet), 0);
          const maxAbs = rows.reduce((top, row) => Math.max(top, Math.abs(row.mainNet)), 0);
          return (
            <>
              {staleBlock(t, stale)}
              <div className="dsh-invest-eastmoney-flow-summary">
                <span className="dsh-invest-eastmoney-up">
                  {t('flow.summary.in', { amount: formatSignedAmount(inflow, props.locale) })}
                </span>
                <span className="dsh-invest-eastmoney-down">
                  {t('flow.summary.out', { amount: formatSignedAmount(outflow, props.locale) })}
                </span>
              </div>
              <div className="dsh-invest-eastmoney-flow-list">
                {rows.map((row, index) => {
                  const tone = row.mainNet > 0 ? 'up' : row.mainNet < 0 ? 'down' : 'flat';
                  const ratio = maxAbs > 0 ? Math.min(1, Math.abs(row.mainNet) / maxAbs) : 0;
                  return (
                    <button
                      key={row.ticker}
                      type="button"
                      className="dsh-invest-eastmoney-flow-row"
                      data-card-interactive="true"
                      data-capital-flow-ticker={row.ticker}
                      data-rank={index + 1}
                      onClick={() => { props.openInstrument(instrumentIdOf(row.ticker), undefined); }}
                    >
                      <span className="dsh-invest-eastmoney-flow-id">
                        <span className="dsh-invest-eastmoney-flow-name" title={row.name}>{row.name}</span>
                        <span className="dsh-invest-eastmoney-flow-meta">
                          {row.ticker} · {formatPrice(row.price)} · {formatPct(row.changePct)}
                        </span>
                      </span>
                      <span className="dsh-invest-eastmoney-flow-bar" aria-hidden="true">
                        <span
                          className="dsh-invest-eastmoney-flow-bar-fill"
                          data-tone={tone}
                          style={{ width: `${ratio * 50}%` }}
                        />
                      </span>
                      <span className={`dsh-invest-eastmoney-flow-net ${toneClass(row.mainNet)}`}>
                        {formatSignedAmount(row.mainNet, props.locale)}
                      </span>
                      <span className={`dsh-invest-eastmoney-flow-pct ${toneClass(row.mainPct)}`}>
                        {formatPct(row.mainPct)}
                      </span>
                    </button>
                  );
                })}
              </div>
            </>
          );
        }}
      />
    </div>
  );
}

/** 详情 body;`DetailStack` 已经画了返回按钮与标题。 */
export function CapitalFlowDetail(props: HomeCardDetailProps): ReactElement {
  const t = translator(props.locale);
  return (
    <div className="dsh-invest-eastmoney-detail" data-eastmoney-detail="capital-flow">
      <CardBody
        locale={props.locale}
        data={props.data}
        ready={(value, stale) => {
          const rows = flowsOf(value);
          if (rows === undefined || rows.length === 0) return stateBlock(t, 'state.empty');
          return (
            <>
              <p className="dsh-invest-eastmoney-caption">{t('detail.capitalFlow')}</p>
              {staleBlock(t, stale)}
              <FlowTable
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
