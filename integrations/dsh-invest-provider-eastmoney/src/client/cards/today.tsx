/**
 * 「今天炒什么」:东财要闻头条的导语 + 快读列表。
 *
 * 数据是 `eastmoney:headlines`(要闻头条),不是 Viben 的社区动态;卡片 id 用
 * `eastmoney:today`,与 dataset 分开,和「数据中心」同一种卡/数据不同名的写法。
 *
 * @module dsh-invest-provider-eastmoney/client/cards/today
 */

import type { ReactElement } from 'react';
import type { HomeCardDetailProps, HomeCardProps } from 'dsh-invest-home/client/service';
import type { NewsItem } from '../../shared/datasets.ts';
import { CardBody, stateBlock, staleBlock, translator, type Translate } from './common.tsx';

/** 卡片画几条;再多留给详情。 */
const CARD_ROWS = 6;
/** 详情画几条(与 dataset 的 limit 上限一致)。 */
const DETAIL_ROWS = 20;

/** 只收 json 里的 `{ items: NewsItem[] }`;坏行丢掉,不编造标题。 */
function itemsOf(value: unknown): readonly NewsItem[] | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const raw = (value as { items?: unknown }).items;
  if (!Array.isArray(raw)) return undefined;
  const items: NewsItem[] = [];
  for (const entry of raw) {
    if (typeof entry !== 'object' || entry === null) continue;
    const record = entry as Record<string, unknown>;
    const id = typeof record['id'] === 'string' ? record['id'] : '';
    const title = typeof record['title'] === 'string' ? record['title'].trim() : '';
    if (id === '' || title === '') continue;
    const time = typeof record['time'] === 'string' ? record['time'] : '';
    const summary = typeof record['summary'] === 'string' ? record['summary'].trim() : '';
    const url = typeof record['url'] === 'string' && /^https?:\/\//.test(record['url']) ? record['url'] : undefined;
    items.push({ id, title, time, summary, ...(url === undefined ? {} : { url }) });
  }
  return items;
}

/** 时间 `YYYY-MM-DD HH:MM:SS` → `HH:MM`;不认的形状原样给。 */
function clockOf(time: string): string {
  const match = /^\d{4}-\d{2}-\d{2} (\d{2}:\d{2})/.exec(time);
  return match?.[1] ?? time;
}

/** 详情的时间列:`11-20` + `22:40` 两行;不认的形状整体放第一行。 */
function dayOf(time: string): { readonly date: string; readonly clock: string } {
  const match = /^\d{4}-(\d{2}-\d{2}) (\d{2}:\d{2})/.exec(time);
  return match === null ? { date: time, clock: '' } : { date: match[1] ?? '', clock: match[2] ?? '' };
}

/** 去掉摘要开头与标题重复的【…】段;整段就是标题时返回空串。 */
function summaryOf(title: string, summary: string): string {
  const trimmed = summary.trim();
  if (trimmed === '') return '';
  const normalize = (text: string): string =>
    text.replace(/[\s，。、；：！？,.;:!?「」『』【】()（）"'“”‘’]/g, '');
  const bracket = /^【([^】]+)】/.exec(trimmed);
  if (bracket !== null) {
    const head = normalize(bracket[1] ?? '');
    const normalizedTitle = normalize(title);
    if (head !== '' && (normalizedTitle.startsWith(head.slice(0, 16)) || head.startsWith(normalizedTitle.slice(0, 16)))) {
      return trimmed.slice(bracket[0].length).trim();
    }
  }
  return normalize(trimmed) === normalize(title) ? '' : trimmed;
}

/**
 * 一条要闻;导语显示摘要,其余只留标题。
 *
 * 标题有原文地址时就是链接:卡片上直接点标题跳原文,不必先进详情。链接天然命中
 * 卡片外框的 `INTERACTIVE_SELECTOR`,所以整卡点击不会同时打开详情栈。
 */
function NewsRow(props: {
  readonly item: NewsItem;
  readonly index: number;
  readonly lead: boolean;
  readonly t: Translate;
}): ReactElement {
  return (
    <li className="dsh-invest-eastmoney-today-row" data-today-index={props.index} data-lead={props.lead ? 'true' : 'false'}>
      <time className="dsh-invest-eastmoney-today-time" dateTime={props.item.time}>{clockOf(props.item.time)}</time>
      <div className="dsh-invest-eastmoney-today-main">
        <h3 className="dsh-invest-eastmoney-today-title">
          {props.item.url === undefined
            ? props.item.title
            : (
              <a href={props.item.url} target="_blank" rel="noreferrer noopener">
                {props.item.title}
              </a>
            )}
        </h3>
        {props.lead && props.item.summary !== '' ? (
          <p className="dsh-invest-eastmoney-today-summary">{props.item.summary}</p>
        ) : null}
      </div>
    </li>
  );
}

/** 卡片 body。 */
export function TodayCard(props: HomeCardProps): ReactElement {
  const t = translator(props.locale);
  return (
    <div className="dsh-invest-eastmoney-card" data-eastmoney-card="today">
      <CardBody
        locale={props.locale}
        data={props.data}
        ready={(value, stale) => {
          const items = itemsOf(value);
          if (items === undefined || items.length === 0) return stateBlock(t, 'state.empty');
          const visible = items.slice(0, CARD_ROWS);
          const latest = visible[0];
          return (
            <>
              {staleBlock(t, stale)}
              <div className="dsh-invest-eastmoney-today-summary-bar">
                <span className="dsh-invest-eastmoney-today-count">
                  {t('today.count', { count: visible.length })}
                </span>
                {latest === undefined ? null : (
                  <span className="dsh-invest-eastmoney-today-latest">{t('today.latest', { time: clockOf(latest.time) })}</span>
                )}
              </div>
              <ol className="dsh-invest-eastmoney-today-list" data-today-list>
                {visible.map((item, index) => (
                  <NewsRow key={item.id} item={item} index={index} lead={index === 0} t={t} />
                ))}
              </ol>
            </>
          );
        }}
      />
    </div>
  );
}

/** 详情 body:完整要闻 + 原文链接。 */
export function TodayDetail(props: HomeCardDetailProps): ReactElement {
  const t = translator(props.locale);
  return (
    <div className="dsh-invest-eastmoney-detail" data-eastmoney-detail="today">
      <CardBody
        locale={props.locale}
        data={props.data}
        ready={(value, stale) => {
          const items = itemsOf(value);
          if (items === undefined || items.length === 0) return stateBlock(t, 'state.empty');
          return (
            <>
              <p className="dsh-invest-eastmoney-caption">{t('detail.today')}</p>
              {staleBlock(t, stale)}
              <div className="dsh-invest-eastmoney-today-detail-list">
                {items.slice(0, DETAIL_ROWS).map((item, index) => {
                  const when = dayOf(item.time);
                  const summary = summaryOf(item.title, item.summary);
                  return (
                    <article className="dsh-invest-eastmoney-today-detail-row" key={item.id} data-today-index={index}>
                      <span className="dsh-invest-eastmoney-today-detail-time" title={item.time}>
                        <span className="dsh-invest-eastmoney-today-detail-date">{when.date}</span>
                        {when.clock === '' ? null : (
                          <span className="dsh-invest-eastmoney-today-detail-clock">{when.clock}</span>
                        )}
                      </span>
                      <div className="dsh-invest-eastmoney-today-detail-main">
                        <h3 className="dsh-invest-eastmoney-today-title">
                          {item.url === undefined
                            ? item.title
                            : (
                              <a href={item.url} target="_blank" rel="noreferrer noopener">
                                {item.title}
                              </a>
                            )}
                        </h3>
                        {summary === '' ? null : <p className="dsh-invest-eastmoney-today-summary">{summary}</p>}
                      </div>
                    </article>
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
