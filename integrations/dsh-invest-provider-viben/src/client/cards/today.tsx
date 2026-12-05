/**
 * 「今天炒什么」卡片与详情。
 *
 * 卡片画最多 8 条社区动态(标题 / 作者 / 热度 / 代码 chip),整卡点击交给首页外框
 * (本组件不为整卡挂 onClick);详情是同一份 dataset 的完整列表,多一行 summary 与
 * 「打开原文」。
 *
 * 载荷来自 `viben:today`(上游是 Viben 的 `latest` 动态流),解析规则只在 `rowsOf`
 * 一处:缺标题的行丢掉(没有正文也没有附件标题时没什么可画),但**不**用 0 或
 * 占位符顶替缺失的作者/热度 —— 那会把「没有这一格」画成一个像是值的数。
 *
 * @module dsh-invest-provider-viben/client/cards/today
 */

import type { ReactElement } from 'react';
import type {
  HomeCardData,
  HomeCardDetailProps,
  HomeCardProps,
} from 'dsh-invest-home/client/service';
import { TODAY_DEFAULT_LIMIT, type TodayRow } from '../../shared/datasets.ts';
import { DICT_EN } from '../i18nEn.ts';
import { DICT_ZH, type DictKey } from '../i18nZh.ts';
import { timeAgo } from '../time.ts';

/** 卡片最多画 8 条(6–8 条即可读完);再多留给详情。 */
const CARD_ROWS = 8;

/** 详情最多画 20 条:即卡片声明的 dataset 缺省 `limit`,数据面不会给得更多。 */
const DETAIL_ROWS = TODAY_DEFAULT_LIMIT;

/** 一条动态最多画 3 个代码 chip;再多会把一行挤成两行。 */
const MAX_TICKERS = 3;

/**
 * 代码 chip 打开的 venue。
 *
 * 6 位 A 股代码归东财的 A 股目录(与 `dsh-invest-provider-eastmoney` 的 venue id
 * 一致);本包不 value-import 东财,所以这里写死一次。
 */
/**
 * 代码 → eastmoney 的 instrument id（venue 按市场拆分后）。
 *
 * 与 provider 的 `instrumentIdOf` 同一套代码段：沪 5/6/9/11/12、北 4/8、其余深市。
 * @param code - 裸 6 位 A 股代码。
 * @returns 结构化目标（`instrumentId` + `venue` + `ticker`）。
 */
function aShareInstrumentOf(code: string): {
  readonly instrumentId: string;
  readonly venue: string;
  readonly ticker: string;
} {
  if (/^(5|15|16|18)/.test(code)) {
    const venue = `eastmoney.${/^5/.test(code) ? 'sh' : 'sz'}.etf`;
    return { instrumentId: `${venue}:${code}`, venue, ticker: code };
  }
  const venue = /^(92)/.test(code) ? 'eastmoney.bj.stock' : /^(6|11|12)/.test(code)
    ? 'eastmoney.sh.stock'
    : /^(4|8)/.test(code)
      ? 'eastmoney.bj.stock'
      : 'eastmoney.sz.stock';
  return { instrumentId: `${venue}:${code}`, venue, ticker: code };
}

/** 文案函数(与首页外框一样只认 `en`,否则 `en-US` 下会出现英文 body + 中文标题)。 */
type Translate = (key: DictKey, params?: Readonly<Record<string, string | number>>) => string;

/**
 * 按语言取文案函数,并展开 `{name}` 占位符。
 * @param locale - 宿主语言;缺省中文。
 * @returns 文案函数。
 */
function translator(locale: string | undefined): Translate {
  const dictionary: Readonly<Record<DictKey, string>> = locale === 'en' ? DICT_EN : DICT_ZH;
  return (key, params) => {
    const template = dictionary[key];
    if (params === undefined) return template;
    return template.replace(/\{(\w+)\}/g, (match, name: string) => {
      const value = params[name];
      return value === undefined ? match : String(value);
    });
  };
}

/** 非空字符串。 */
function textOf(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() !== '' ? value : undefined;
}

/** 有限非负数字。 */
function countOf(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined;
}

/** 一行代码 chip 的 6 位 A 股代码。 */
function tickersOf(value: unknown): readonly string[] {
  if (!Array.isArray(value)) return [];
  const codes: string[] = [];
  for (const entry of value) {
    if (typeof entry === 'string' && /^\d{6}$/.test(entry) && !codes.includes(entry)) codes.push(entry);
  }
  return codes;
}

/**
 * 把 `ready.value` 收窄成行;不是 `{rows}` 时返回 undefined(卡片按空态画,不编造行)。
 * @param value - dataset 载荷。
 * @returns 可用行;形状不对时 undefined。
 */
function rowsOf(value: unknown): readonly TodayRow[] | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const rows = (value as { rows?: unknown }).rows;
  if (!Array.isArray(rows)) return undefined;
  const parsed: TodayRow[] = [];
  for (const row of rows) {
    if (typeof row !== 'object' || row === null || Array.isArray(row)) continue;
    const record = row as Record<string, unknown>;
    const id = textOf(record['id']);
    const title = textOf(record['title']);
    if (id === undefined || title === undefined) continue;
    const summary = textOf(record['summary']);
    const tickers = tickersOf(record['tickers']);
    const tickerTargets = tickers.map(aShareInstrumentOf);
    const author = textOf(record['author']);
    const heat = countOf(record['heat']);
    const createdAt = textOf(record['createdAt']);
    const href = textOf(record['href']);
    parsed.push({
      id,
      title,
      ...(summary === undefined ? {} : { summary }),
      ...(tickers.length === 0 ? {} : { tickers }),
      ...(tickerTargets.length === 0 ? {} : { tickerTargets }),
      ...(author === undefined ? {} : { author }),
      ...(heat === undefined ? {} : { heat }),
      ...(createdAt === undefined ? {} : { createdAt }),
      ...(href === undefined ? {} : { href }),
    });
  }
  return parsed;
}

/** 一个没有行的状态行(loading / empty / static 共用排版)。 */
function stateBlock(t: Translate, key: 'feed.loading' | 'today.empty'): ReactElement {
  if (key === 'feed.loading') {
    return (
      <div className="dsh-invest-viben-today-state dsh-invest-viben-today-state-loading" role="status">
        <span className="dsh-invest-viben-visually-hidden">{t(key)}</span>
        <span className="dsh-invest-viben-today-skeleton-line is-wide" aria-hidden="true" />
        <span className="dsh-invest-viben-today-skeleton-line is-mid" aria-hidden="true" />
        <span className="dsh-invest-viben-today-skeleton-line is-short" aria-hidden="true" />
      </div>
    );
  }
  return <div className="dsh-invest-viben-today-state" role="status">{t(key)}</div>;
}

/**
 * 失败态:原因(两行以内)+ 重试;重试走同一条 dataset 订阅,不新开请求。
 *
 * 状态词归卡片外框的状态章,这里只答「为什么没有数据」。
 */
function errorBlock(t: Translate, data: Extract<HomeCardData, { status: 'error' }>): ReactElement {
  const message = data.message.trim() === '' ? t('feed.error') : data.message.trim();
  return (
    <div className="dsh-invest-viben-today-state-error" role="status">
      <p className="dsh-invest-viben-today-error-message" title={message}>{message}</p>
      <button
        type="button"
        className="dsh-invest-viben-today-retry"
        data-card-interactive="true"
        onClick={() => { data.retry(); }}
      >{t('feed.retry')}</button>
    </div>
  );
}

/** 卡片/详情共用的五态分派;`ready` 只负责把载荷画成列表或空态。 */
function CardBody(props: {
  readonly locale?: string;
  readonly data: HomeCardData;
  readonly ready: (value: unknown, stale: boolean) => ReactElement;
}): ReactElement {
  const { data } = props;
  const t = translator(props.locale);
  switch (data.status) {
    case 'static':
    case 'empty':
      return stateBlock(t, 'today.empty');
    case 'loading':
      return stateBlock(t, 'feed.loading');
    case 'error':
      return errorBlock(t, data);
    case 'ready':
      return props.ready(data.value, data.stale === true);
  }
}

/** 过期的旧值提示;不是错误,数据照画。 */
function staleBlock(t: Translate, stale: boolean): ReactElement | null {
  return stale ? <div className="dsh-invest-viben-today-stale" role="status">{t('today.stale')}</div> : null;
}

/** 一条动态。 */
function TopicRow(props: {
  readonly row: TodayRow;
  readonly index: number;
  readonly locale?: string;
  readonly detail: boolean;
  readonly lead?: boolean;
  openInstrument: HomeCardProps['openInstrument'];
}): ReactElement {
  const { row, index, locale, detail, lead = false } = props;
  const t = translator(locale);
  const time = row.createdAt === undefined ? '' : timeAgo(row.createdAt, locale ?? 'zh');
  const tickers = (row.tickers ?? []).slice(0, MAX_TICKERS);
  const tickerTargets = (row.tickerTargets ?? []).slice(0, MAX_TICKERS);
  return (
    <li
      className="dsh-invest-viben-today-row"
      data-viben-index={index}
      data-lead={lead ? 'true' : 'false'}
    >
      <span className="dsh-invest-viben-today-rank">{index + 1}</span>
      <div className="dsh-invest-viben-today-main">
        <p className="dsh-invest-viben-today-title" title={row.title}>{row.title}</p>
        {(detail || lead) && row.summary !== undefined
          ? <p className="dsh-invest-viben-today-summary">{row.summary}</p>
          : null}
        <div className="dsh-invest-viben-today-meta">
          {row.author === undefined ? null : <span className="dsh-invest-viben-today-author">{row.author}</span>}
          {row.heat === undefined ? null : (
            <span className="dsh-invest-viben-today-heat">{t('today.likes', { count: row.heat })}</span>
          )}
          {time === '' ? null : <time className="dsh-invest-viben-today-time" dateTime={row.createdAt}>{time}</time>}
        </div>
        {tickers.length === 0 ? null : (
          <div className="dsh-invest-viben-today-tickers">
            {tickers.map((code, at) => (
              <button
                key={code}
                type="button"
                className="dsh-invest-viben-today-ticker"
                data-card-interactive="true"
                data-viben-ticker={code}
                onClick={() => { const target = tickerTargets[at]; if (target !== undefined) props.openInstrument(target); }}
              >{code}</button>
            ))}
          </div>
        )}
        {detail && row.href !== undefined ? (
          <a
            className="dsh-invest-viben-today-link"
            href={row.href}
            target="_blank"
            rel="noreferrer noopener"
            data-card-interactive="true"
          >{t('today.open')}</a>
        ) : null}
      </div>
    </li>
  );
}

/** 话题列表(卡片与详情同一份;`detail` 决定多不多 summary 与原文入口)。 */
function TopicList(props: {
  readonly rows: readonly TodayRow[];
  readonly locale?: string;
  readonly detail: boolean;
  openInstrument: HomeCardProps['openInstrument'];
}): ReactElement {
  return (
    <ul className="dsh-invest-viben-today-list" role="list">
      {props.rows.map((row, index) => (
        <TopicRow
          key={row.id}
          row={row}
          index={index}
          locale={props.locale}
          detail={props.detail}
          lead={!props.detail && index === 0}
          openInstrument={props.openInstrument}
        />
      ))}
    </ul>
  );
}

/** 卡片 body。 */
export function TodayCard(props: HomeCardProps): ReactElement {
  const t = translator(props.locale);
  return (
    <div className="dsh-invest-viben-today" data-viben-card="today">
      <CardBody
        locale={props.locale}
        data={props.data}
        ready={(value, stale) => {
          const rows = rowsOf(value);
          if (rows === undefined || rows.length === 0) return stateBlock(t, 'today.empty');
          const visible = rows.slice(0, CARD_ROWS);
          const likes = visible.reduce((sum, row) => sum + (row.heat ?? 0), 0);
          return (
            <>
              {staleBlock(t, stale)}
              <div className="dsh-invest-viben-today-summary">
                <span className="dsh-invest-viben-today-summary-count">
                  {t('today.summary.count', { count: visible.length })}
                </span>
                <span className="dsh-invest-viben-today-summary-likes">
                  {t('today.summary.likes', { count: likes })}
                </span>
              </div>
              <TopicList
                rows={visible}
                locale={props.locale}
                detail={false}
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
export function TodayDetail(props: HomeCardDetailProps): ReactElement {
  const t = translator(props.locale);
  return (
    <div className="dsh-invest-viben-today-detail" data-viben-detail="today">
      <CardBody
        locale={props.locale}
        data={props.data}
        ready={(value, stale) => {
          const rows = rowsOf(value);
          if (rows === undefined || rows.length === 0) return stateBlock(t, 'today.empty');
          return (
            <>
              <p className="dsh-invest-viben-today-caption">{t('today.caption')}</p>
              {staleBlock(t, stale)}
              <TopicList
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
