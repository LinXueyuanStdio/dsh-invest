/**
 * 并购重组卡与详情。
 *
 * 卡片画 6 个**最近披露**的事件（日期 / 交易标的 / 买方 / 进展 / 金额），**没有标的
 * 行** —— 并购标的未必是上市公司，点卡片任何位置都由首页外框打开详情，所以这里一行
 * 按钮都不挂。详情是更大的事件表：日期 / 交易标的 / 股票代码 / 买方 / 进展 / 金额
 * （股票代码属于事件所属的上市公司，卡片的交易标的栏里不放它，避免被读成标的代码）；
 * 最多 20 行（与 dataset 的默认 `limit` 一致，不再声称「全部」）。
 *
 * 载荷的解析规则只在 `eventsOf` 一处：缺日期/标的/进展的行丢掉；代码、买方、金额
 * 缺失就不出现（详情用 `—` 占位，卡片不画「买方 —」）。`amount` 已是人民币元（host
 * 把上游 `JYJE` 的万元乘了 10^4），卡片只做亿/万缩写；外币交易上游不输出 `amount`，
 * 这里也不会把它标成元。
 *
 * 数据来源是东财自己的数据中心 `data.eastmoney.com/bgcz`，所以不另挂来源脚注
 * （日历那张是第三方数据，才需要标注）。
 *
 * @module dsh-invest-provider-eastmoney/client/cards/ma
 */

import type { ReactElement } from 'react';
import type { HomeCardDetailProps, HomeCardProps } from 'dsh-invest-home/client/service';
import {
  CardBody,
  DASH,
  formatAmount,
  numberOf,
  rowsOf,
  staleBlock,
  stateBlock,
  textOf,
  translator,
} from './common.tsx';

/** 卡片最多画 6 行；再多留给详情。 */
const CARD_ROWS = 6;

/** 详情最多画 20 行：与宿主卡片订阅的 `{ limit: 20 }` 一致（不是 dataset 上限 100）。 */
const DETAIL_ROWS = 20;

/** 校验后的一行。 */
interface EventRow {
  readonly date: string;
  readonly code?: string;
  readonly name: string;
  readonly acquirer?: string;
  readonly progress: string;
  readonly amount?: number;
}

/**
 * 把 `ready.value` 收窄成并购重组行。
 * @param value - dataset 载荷。
 * @returns 可用行；形状不对时 undefined。
 */
function eventsOf(value: unknown): readonly EventRow[] | undefined {
  const rows = rowsOf(value);
  if (rows === undefined) return undefined;
  const parsed: EventRow[] = [];
  for (const row of rows) {
    const date = textOf(row['date']);
    const name = textOf(row['name']);
    const progress = textOf(row['progress']);
    if (date === undefined || name === undefined || progress === undefined) continue;
    const code = textOf(row['code']);
    const acquirer = textOf(row['acquirer']);
    const amount = numberOf(row['amount']);
    parsed.push({
      date,
      name,
      progress,
      ...(code === undefined ? {} : { code }),
      ...(acquirer === undefined ? {} : { acquirer }),
      ...(amount === undefined ? {} : { amount }),
    });
  }
  return parsed;
}

/** `2026-11-20` → `11-20`;卡片与详情的日期列只有 6.6em,全年份会把日期截断。 */
function shortDateOf(date: string): string {
  const match = /^\d{4}-(\d{2})-(\d{2})$/.exec(date);
  return match === null ? date : `${match[1]}-${match[2]}`;
}

/** 卡片里的一行事件（不是按钮：整卡点击归首页外框）。 */
function MaLine(props: {
  readonly row: EventRow;
  readonly index: number;
  readonly locale?: string;
  /** 详情多给一行股票代码:它是事件所属上市公司,不是交易标的。 */
  readonly detail?: boolean;
}): ReactElement {
  const t = translator(props.locale);
  const { row } = props;
  return (
    <div
      className="dsh-invest-eastmoney-ma-row"
      data-ma-index={props.index}
      data-ma-date={row.date}
    >
      <span className="dsh-invest-eastmoney-ma-date" title={row.date}>{shortDateOf(row.date)}</span>
      <span className="dsh-invest-eastmoney-ma-main">
        <span className="dsh-invest-eastmoney-ma-name" title={row.name}>{row.name}</span>
        <span className="dsh-invest-eastmoney-ma-meta">
          {props.detail !== true || row.code === undefined ? null : (
            <span className="dsh-invest-eastmoney-ma-code">{row.code}</span>
          )}
          {row.acquirer === undefined ? null : (
            <span className="dsh-invest-eastmoney-ma-acquirer" title={row.acquirer}>
              {t('ma.acquirer')} {row.acquirer}
            </span>
          )}
        </span>
      </span>
      <span className="dsh-invest-eastmoney-ma-progress">{row.progress}</span>
      <span className="dsh-invest-eastmoney-ma-amount dsh-invest-eastmoney-num">
        {row.amount === undefined ? DASH : formatAmount(row.amount, props.locale)}
      </span>
    </div>
  );
}

/** 卡片 body。 */
export function MaCard(props: HomeCardProps): ReactElement {
  const t = translator(props.locale);
  return (
    <div className="dsh-invest-eastmoney-card" data-eastmoney-card="ma">
      <CardBody
        locale={props.locale}
        data={props.data}
        ready={(value, stale) => {
          const rows = eventsOf(value);
          if (rows === undefined || rows.length === 0) return stateBlock(t, 'state.empty');
          return (
            <>
              {staleBlock(t, stale)}
              <div className="dsh-invest-eastmoney-ma-list" data-table="ma">
                <div className="dsh-invest-eastmoney-ma-head">
                  <span className="dsh-invest-eastmoney-ma-date">{t('ma.date')}</span>
                  <span>{t('ma.name')}</span>
                  <span>{t('ma.progress')}</span>
                  <span className="dsh-invest-eastmoney-num">{t('ma.amount')}</span>
                </div>
                {rows.slice(0, CARD_ROWS).map((row, index) => (
                  <MaLine
                    key={`${row.date}-${row.name}-${index}`}
                    row={row}
                    index={index}
                    locale={props.locale}
                  />
                ))}
              </div>
            </>
          );
        }}
      />
    </div>
  );
}

/** 详情 body；`DetailStack` 已经画了返回按钮与标题。 */
export function MaDetail(props: HomeCardDetailProps): ReactElement {
  const t = translator(props.locale);
  return (
    <div className="dsh-invest-eastmoney-detail" data-eastmoney-detail="ma">
      <CardBody
        locale={props.locale}
        data={props.data}
        ready={(value, stale) => {
          const rows = eventsOf(value);
          if (rows === undefined || rows.length === 0) return stateBlock(t, 'state.empty');
          return (
            <>
              <p className="dsh-invest-eastmoney-caption">{t('detail.ma')}</p>
              {staleBlock(t, stale)}
              {/*
               * 详情复用卡片的日期时间轴:六列桌面表格把「标的/代码/买方」拆成三列,
               * 标的被挤到省略号、买方也只剩半截。名称 + 代码 + 买方是一件事,该
               * 读成两行(标的名 + 元信息),不是三列。
               */}
              <div className="dsh-invest-eastmoney-ma-list is-detail">
                <div className="dsh-invest-eastmoney-ma-head">
                  <span className="dsh-invest-eastmoney-ma-date">{t('ma.date')}</span>
                  <span>{t('ma.name')}</span>
                  <span>{t('ma.progress')}</span>
                  <span className="dsh-invest-eastmoney-num">{t('ma.amount')}</span>
                </div>
                {rows.slice(0, DETAIL_ROWS).map((row, index) => (
                  <MaLine
                    key={`${row.date}-${row.name}-${index}`}
                    row={row}
                    index={index}
                    locale={props.locale}
                    detail
                  />
                ))}
              </div>
            </>
          );
        }}
      />
    </div>
  );
}
