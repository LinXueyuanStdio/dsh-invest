/**
 * 三张名单卡：风险警示、解禁日历、全市场龙虎榜。
 *
 * 三张卡是同一套排版（「共 N 条」+ 若干行），差别只在每行有几格、每格怎么格式化；
 * 所以共用 {@link ListTable}（`./list-body`），各卡只提供 `cells`。行可点击进标的详情 —— 名单里
 * 的代码都是沪深京个股（上游已滤掉可转债/B 股/场内基金）。
 *
 * @module dsh-invest-provider-eastmoney/client/cards/name-lists
 */

import type { ReactElement } from 'react';
import type { HomeCardDetailProps, HomeCardProps } from 'dsh-invest-home/client/service';
import {
  CardBody,
  DASH,
  formatAmount,
  formatPct,
  numberOf,
  rowsOf,
  staleBlock,
  stateBlock,
  textOf,
  toneClass,
  translator,
} from './common.tsx';
import { CARD_ROWS, CountLine, DETAIL_ROWS, ListTable, type ListRow } from './list-body.tsx';

/* ── 风险警示 ───────────────────────────────────────────── */

/** 收窄 `eastmoney:st-risk` 的载荷；形状不对时 undefined（按空态画）。 */
function stRiskOf(value: unknown): { count: number; rows: readonly ListRow[] } | undefined {
  const rawRows = rowsOf(value);
  if (rawRows === undefined) return undefined;
  const count = numberOf((value as { count?: unknown }).count) ?? rawRows.length;
  const rows: ListRow[] = [];
  for (const raw of rawRows) {
    const ticker = textOf(raw['ticker']);
    const name = textOf(raw['name']);
    if (ticker === undefined || name === undefined) continue;
    const price = numberOf(raw['price']);
    const changePct = numberOf(raw['changePct']);
    rows.push({
      key: ticker,
      ticker,
      title: name,
      ...(price === undefined ? {} : { meta: price.toFixed(2) }),
      cells: [changePct === undefined ? DASH : formatPct(changePct)],
      tones: [changePct === undefined ? '' : toneClass(changePct)],
    });
  }
  return { count, rows };
}

/** 风险警示卡与详情共用的一份渲染。 */
function StRiskBody(props: {
  readonly locale?: string;
  readonly data: HomeCardProps['data'];
  readonly limit: number;
  readonly headers?: readonly string[];
  readonly detail: boolean;
  readonly openInstrument: HomeCardProps['openInstrument'];
}): ReactElement {
  const t = translator(props.locale);
  return (
    <CardBody
      locale={props.locale}
      data={props.data}
      ready={(value, stale) => {
        const view = stRiskOf(value);
        if (view === undefined || view.rows.length === 0) return stateBlock(t, 'state.empty');
        return (
          <>
            {props.detail ? staleBlock(t, stale) : null}
            <CountLine t={t} label={t('stRisk.count')} count={view.count} />
            <ListTable rows={view.rows.slice(0, props.limit)} table="st-risk"
              {...(props.headers === undefined ? {} : { headers: props.headers })}
              openInstrument={props.openInstrument} />
          </>
        );
      }}
    />
  );
}

export function StRiskCard(props: HomeCardProps): ReactElement {
  return (
    <StRiskBody locale={props.locale} data={props.data} limit={CARD_ROWS} detail={false}
      openInstrument={props.openInstrument} />
  );
}

export function StRiskDetail(props: HomeCardDetailProps): ReactElement {
  const t = translator(props.locale);
  return (
    <StRiskBody locale={props.locale} data={props.data} limit={DETAIL_ROWS} detail={true}
      headers={[t('stRisk.name'), t('stRisk.change')]}
      openInstrument={props.openInstrument} />
  );
}

/* ── 解禁日历 ───────────────────────────────────────────── */

function lockupOf(
  value: unknown,
  locale: string | undefined,
): { from: string; count: number; rows: readonly ListRow[] } | undefined {
  const rawRows = rowsOf(value);
  if (rawRows === undefined) return undefined;
  const count = numberOf((value as { count?: unknown }).count) ?? rawRows.length;
  const from = textOf((value as { from?: unknown }).from) ?? '';
  const rows: ListRow[] = [];
  for (const raw of rawRows) {
    const ticker = textOf(raw['ticker']);
    const name = textOf(raw['name']);
    const date = textOf(raw['date']);
    if (ticker === undefined || name === undefined || date === undefined) continue;
    const shares = numberOf(raw['shares']);
    const ratioPct = numberOf(raw['ratioPct']);
    const type = textOf(raw['type']);
    rows.push({
      key: `${ticker}:${date}:${type ?? ''}`,
      ticker,
      title: name,
      ...(type === undefined ? {} : { meta: type }),
      cells: [
        date.slice(5),
        shares === undefined ? DASH : formatAmount(shares, locale),
        ratioPct === undefined ? DASH : `${ratioPct.toFixed(2)}%`,
      ],
    });
  }
  return { from, count, rows };
}

function LockupBody(props: {
  readonly locale?: string;
  readonly data: HomeCardProps['data'];
  readonly limit: number;
  readonly headers?: readonly string[];
  readonly detail: boolean;
  readonly openInstrument: HomeCardProps['openInstrument'];
}): ReactElement {
  const t = translator(props.locale);
  return (
    <CardBody
      locale={props.locale}
      data={props.data}
      ready={(value, stale) => {
        const view = lockupOf(value, props.locale);
        if (view === undefined || view.rows.length === 0) {
          return stateBlock(t, 'state.empty');
        }
        return (
          <>
            {props.detail ? staleBlock(t, stale) : null}
            <CountLine t={t} label={t('lockup.count')} count={view.count} />
            <ListTable rows={view.rows.slice(0, props.limit)} table="lockup"
              {...(props.headers === undefined ? {} : { headers: props.headers })}
              openInstrument={props.openInstrument} />
          </>
        );
      }}
    />
  );
}

export function LockupCard(props: HomeCardProps): ReactElement {
  return (
    <LockupBody locale={props.locale} data={props.data} limit={CARD_ROWS} detail={false}
      openInstrument={props.openInstrument} />
  );
}

export function LockupDetail(props: HomeCardDetailProps): ReactElement {
  const t = translator(props.locale);
  return (
    <LockupBody locale={props.locale} data={props.data} limit={DETAIL_ROWS} detail={true}
      headers={[t('lockup.name'), t('lockup.date'), t('lockup.shares'), t('lockup.ratio')]}
      openInstrument={props.openInstrument} />
  );
}

/* ── 全市场龙虎榜 ───────────────────────────────────────── */

function lhbOf(
  value: unknown,
  locale: string | undefined,
): { date: string; count: number; rows: readonly ListRow[] } | undefined {
  const rawRows = rowsOf(value);
  if (rawRows === undefined) return undefined;
  const count = numberOf((value as { count?: unknown }).count) ?? rawRows.length;
  const date = textOf((value as { date?: unknown }).date) ?? '';
  const rows: ListRow[] = [];
  for (const raw of rawRows) {
    const ticker = textOf(raw['ticker']);
    const name = textOf(raw['name']);
    const netBuy = numberOf(raw['netBuy']);
    if (ticker === undefined || name === undefined || netBuy === undefined) continue;
    const reason = textOf(raw['reason']);
    const changePct = numberOf(raw['changePct']);
    rows.push({
      key: `${ticker}:${reason ?? ''}`,
      ticker,
      title: name,
      ...(reason === undefined ? {} : { meta: reason }),
      cells: [
        formatAmount(netBuy, locale),
        changePct === undefined ? DASH : formatPct(changePct),
      ],
      tones: [toneClass(netBuy), changePct === undefined ? '' : toneClass(changePct)],
    });
  }
  return { date, count, rows };
}

function LhbBody(props: {
  readonly locale?: string;
  readonly data: HomeCardProps['data'];
  readonly limit: number;
  readonly headers?: readonly string[];
  readonly detail: boolean;
  readonly openInstrument: HomeCardProps['openInstrument'];
}): ReactElement {
  const t = translator(props.locale);
  return (
    <CardBody
      locale={props.locale}
      data={props.data}
      ready={(value, stale) => {
        const view = lhbOf(value, props.locale);
        if (view === undefined || view.rows.length === 0) {
          return stateBlock(t, 'state.empty');
        }
        return (
          <>
            {props.detail ? staleBlock(t, stale) : null}
            <div className="dsh-invest-eastmoney-count">
              <span className="dsh-invest-eastmoney-count-label">{t('lhb.date')}</span>
              <span className="dsh-invest-eastmoney-count-value">{view.date}</span>
            </div>
            <CountLine t={t} label={t('lhb.count')} count={view.count} />
            <ListTable rows={view.rows.slice(0, props.limit)} table="lhb"
              {...(props.headers === undefined ? {} : { headers: props.headers })}
              openInstrument={props.openInstrument} />
          </>
        );
      }}
    />
  );
}

export function LhbCard(props: HomeCardProps): ReactElement {
  return (
    <LhbBody locale={props.locale} data={props.data} limit={CARD_ROWS} detail={false}
      openInstrument={props.openInstrument} />
  );
}

export function LhbDetail(props: HomeCardDetailProps): ReactElement {
  const t = translator(props.locale);
  return (
    <LhbBody locale={props.locale} data={props.data} limit={DETAIL_ROWS} detail={true}
      headers={[t('lhb.name'), t('lhb.netBuy'), t('lhb.change')]}
      openInstrument={props.openInstrument} />
  );
}

