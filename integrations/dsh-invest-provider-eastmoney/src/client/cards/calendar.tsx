/**
 * 财经日历卡与详情。
 *
 * 卡片画 6 个**即将发布**的事件（日期+时间 / 事件 / 重要度 / 地区 / 公布值/预期/前值），
 * **没有标的行** —— 点卡片任何位置都由首页外框打开详情，所以这里一行按钮都不挂。
 * 详情是更大的事件表：日期/时间/事件/重要度/地区/前值/预期/实际，最多 20 行（与
 * dataset 的默认 `limit` 一致，不再声称「全部」）；底部标注数据来源（华尔街见闻）。
 *
 * 载荷的解析规则只在 `eventsOf` 一处：缺日期/事件的行丢掉，`importance` 只认 1–4；
 * 缺失的可选字段不编造（详情用 `—` 占位，卡片直接不画）。
 *
 * @module dsh-invest-provider-eastmoney/client/cards/calendar
 */

import type { ReactElement } from 'react';
import type { HomeCardDetailProps, HomeCardProps } from 'dsh-invest-home/client/service';
import {
  CardBody,
  DASH,
  numberOf,
  rowsOf,
  staleBlock,
  stateBlock,
  textOf,
  translator,
  type Translate,
} from './common.tsx';

/** 卡片最多画 6 行；再多留给详情。 */
const CARD_ROWS = 6;

/** 详情最多画 20 行：与宿主卡片订阅的 `{ limit: 20 }` 一致（不是 dataset 上限 100）。 */
const DETAIL_ROWS = 20;

/** 校验后的一行。 */
interface EventRow {
  readonly date: string;
  readonly time?: string;
  readonly event: string;
  readonly importance?: number;
  readonly country?: string;
  readonly previous?: string;
  readonly forecast?: string;
  readonly actual?: string;
}

/**
 * 把 `ready.value` 收窄成日历行。
 * @param value - dataset 载荷。
 * @returns 可用行；形状不对时 undefined。
 */
function eventsOf(value: unknown): readonly EventRow[] | undefined {
  const rows = rowsOf(value);
  if (rows === undefined) return undefined;
  const parsed: EventRow[] = [];
  for (const row of rows) {
    const date = textOf(row['date']);
    const event = textOf(row['event']);
    if (date === undefined || event === undefined) continue;
    const time = textOf(row['time']);
    const importance = numberOf(row['importance']);
    const country = textOf(row['country']);
    const previous = textOf(row['previous']);
    const forecast = textOf(row['forecast']);
    const actual = textOf(row['actual']);
    parsed.push({
      date,
      event,
      ...(time === undefined ? {} : { time }),
      ...(importance !== undefined && Number.isInteger(importance) && importance >= 1 && importance <= 4
        ? { importance }
        : {}),
      ...(country === undefined ? {} : { country }),
      ...(previous === undefined ? {} : { previous }),
      ...(forecast === undefined ? {} : { forecast }),
      ...(actual === undefined ? {} : { actual }),
    });
  }
  return parsed;
}

/**
 * 重要度文案：4 高、3 中、1–2 低（上游口径，数字越大越重要）。
 * @param t - 文案函数。
 * @param importance - 1–4；缺失时 undefined。
 * @returns 可读文案。
 */
function importanceLabel(t: Translate, importance: number | undefined): string | undefined {
  if (importance === undefined) return undefined;
  if (importance >= 4) return t('calendar.high');
  if (importance === 3) return t('calendar.medium');
  return t('calendar.low');
}

/**
 * 重要度的颜色类。
 * @param importance - 1–4。
 * @returns 命名空间里的类名。
 */
function importanceClass(importance: number): string {
  if (importance >= 4) return 'dsh-invest-eastmoney-calendar-importance-high';
  if (importance === 3) return 'dsh-invest-eastmoney-calendar-importance-medium';
  return 'dsh-invest-eastmoney-calendar-importance-low';
}

/** `YYYY-MM-DD` → 月/日;别的形状返回 undefined(原样显示,不猜)。 */
function datePartsOf(date: string): { readonly month: string; readonly day: string } | undefined {
  const match = /^\d{4}-(\d{2})-(\d{2})$/.exec(date);
  if (match === null) return undefined;
  return { month: match[1] ?? '', day: match[2] ?? '' };
}

/** 卡片里的一行事件（不是按钮：整卡点击归首页外框）。 */
function CalendarLine(props: {
  readonly row: EventRow;
  readonly index: number;
  readonly locale?: string;
}): ReactElement {
  const t = translator(props.locale);
  const { row } = props;
  const importance = importanceLabel(t, row.importance);
  const parts = datePartsOf(row.date);
  return (
    <div
      className="dsh-invest-eastmoney-calendar-row"
      data-calendar-index={props.index}
      data-calendar-date={row.date}
    >
      <span className="dsh-invest-eastmoney-calendar-when">
        {parts === undefined ? (
          <span className="dsh-invest-eastmoney-calendar-date">{row.date}</span>
        ) : (
          <span className="dsh-invest-eastmoney-calendar-tile" aria-label={row.date}>
            <span className="dsh-invest-eastmoney-visually-hidden">{row.date}</span>
            <span className="dsh-invest-eastmoney-calendar-tile-month">{parts.month}</span>
            <span className="dsh-invest-eastmoney-calendar-tile-day">{parts.day}</span>
          </span>
        )}
        {row.time === undefined ? null : <span className="dsh-invest-eastmoney-calendar-time">{row.time}</span>}
      </span>
      <span className="dsh-invest-eastmoney-calendar-main">
        <span className="dsh-invest-eastmoney-calendar-event" title={row.event}>{row.event}</span>
        <span className="dsh-invest-eastmoney-calendar-meta">
          {row.country === undefined ? null : (
            <span className="dsh-invest-eastmoney-calendar-country">{row.country}</span>
          )}
          {row.importance === undefined || importance === undefined ? null : (
            <span
              className={`dsh-invest-eastmoney-calendar-importance ${importanceClass(row.importance)}`}
              data-importance={row.importance}
            >
              {importance}
            </span>
          )}
          {row.actual === undefined ? null : (
            <span className="dsh-invest-eastmoney-calendar-value">{t('calendar.actual')} {row.actual}</span>
          )}
          {row.forecast === undefined ? null : (
            <span className="dsh-invest-eastmoney-calendar-value">{t('calendar.forecast')} {row.forecast}</span>
          )}
          {row.previous === undefined ? null : (
            <span className="dsh-invest-eastmoney-calendar-value">{t('calendar.previous')} {row.previous}</span>
          )}
        </span>
      </span>
    </div>
  );
}

/** 数据来源标注：日历不是东财的数据，卡片与详情都要写清。 */
function SourceNote(props: { readonly locale?: string }): ReactElement {
  const t = translator(props.locale);
  return (
    <p className="dsh-invest-eastmoney-calendar-source" data-calendar-source="wallstreetcn">
      {t('calendar.source')}
    </p>
  );
}

/** 卡片 body。 */
export function CalendarCard(props: HomeCardProps): ReactElement {
  const t = translator(props.locale);
  return (
    <div className="dsh-invest-eastmoney-card" data-eastmoney-card="calendar">
      <CardBody
        locale={props.locale}
        data={props.data}
        ready={(value, stale) => {
          const rows = eventsOf(value);
          if (rows === undefined || rows.length === 0) return stateBlock(t, 'state.empty');
          return (
            <>
              {staleBlock(t, stale)}
              <div className="dsh-invest-eastmoney-calendar-list">
                {rows.slice(0, CARD_ROWS).map((row, index) => (
                  <CalendarLine
                    key={`${row.date}-${row.time ?? ''}-${row.event}-${index}`}
                    row={row}
                    index={index}
                    locale={props.locale}
                  />
                ))}
              </div>
              <SourceNote locale={props.locale} />
            </>
          );
        }}
      />
    </div>
  );
}

/** 详情里的一行（同样不是按钮：日历没有标的可打开）。 */
function CalendarTableRow(props: {
  readonly row: EventRow;
  readonly index: number;
  readonly locale?: string;
}): ReactElement {
  const t = translator(props.locale);
  const { row } = props;
  const importance = importanceLabel(t, row.importance);
  return (
    <div className="dsh-invest-eastmoney-calendar-table-row" data-calendar-index={props.index}>
      <span className="dsh-invest-eastmoney-calendar-cell">{row.date}</span>
      <span className="dsh-invest-eastmoney-calendar-cell">{row.time ?? DASH}</span>
      <span className="dsh-invest-eastmoney-calendar-event" title={row.event}>{row.event}</span>
      <span className="dsh-invest-eastmoney-calendar-cell">{importance ?? DASH}</span>
      <span className="dsh-invest-eastmoney-calendar-cell">{row.country ?? DASH}</span>
      <span className="dsh-invest-eastmoney-calendar-cell dsh-invest-eastmoney-num">{row.previous ?? DASH}</span>
      <span className="dsh-invest-eastmoney-calendar-cell dsh-invest-eastmoney-num">{row.forecast ?? DASH}</span>
      <span className="dsh-invest-eastmoney-calendar-cell dsh-invest-eastmoney-num">{row.actual ?? DASH}</span>
    </div>
  );
}

/** 详情 body；`DetailStack` 已经画了返回按钮与标题。 */
export function CalendarDetail(props: HomeCardDetailProps): ReactElement {
  const t = translator(props.locale);
  return (
    <div className="dsh-invest-eastmoney-detail" data-eastmoney-detail="calendar">
      <CardBody
        locale={props.locale}
        data={props.data}
        ready={(value, stale) => {
          const rows = eventsOf(value);
          if (rows === undefined || rows.length === 0) return stateBlock(t, 'state.empty');
          return (
            <>
              <p className="dsh-invest-eastmoney-caption">{t('detail.calendar')}</p>
              {staleBlock(t, stale)}
              <div className="dsh-invest-eastmoney-calendar-table">
                <div className="dsh-invest-eastmoney-calendar-table-head">
                  <span>{t('calendar.date')}</span>
                  <span>{t('calendar.time')}</span>
                  <span>{t('calendar.event')}</span>
                  <span>{t('calendar.importance')}</span>
                  <span>{t('calendar.country')}</span>
                  <span className="dsh-invest-eastmoney-num">{t('calendar.previous')}</span>
                  <span className="dsh-invest-eastmoney-num">{t('calendar.forecast')}</span>
                  <span className="dsh-invest-eastmoney-num">{t('calendar.actual')}</span>
                </div>
                {rows.slice(0, DETAIL_ROWS).map((row, index) => (
                  <CalendarTableRow
                    key={`${row.date}-${row.time ?? ''}-${row.event}-${index}`}
                    row={row}
                    index={index}
                    locale={props.locale}
                  />
                ))}
              </div>
              <SourceNote locale={props.locale} />
            </>
          );
        }}
      />
    </div>
  );
}
