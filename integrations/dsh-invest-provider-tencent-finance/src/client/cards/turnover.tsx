/**
 * 「成交趋势」卡与详情：近 N 个交易日两市成交额。
 *
 * 卡片画一段紧凑的柱状走势 + 最新成交额/日期 + 相对前一交易日的变化；详情是同一份
 * 数据的放大图与逐日列表。整卡点击交给首页外框（本组件不为整卡挂 onClick）。
 *
 * 载荷来自 `tencent:turnover`（`{ points: [{ date, amount }] }`），解析规则只在
 * `pointsOf` 一处：缺日期或金额不是有限非负数的点丢掉，而不是用 0 顶替 —— 那会把
 * 「没有这一格」画成「成交额是 0」。金额单位是元，展示时按语言缩写成亿/万或 B/M/K。
 *
 * @module dsh-invest-provider-tencent-finance/client/cards/turnover
 */

import type { ReactElement } from 'react';
import type {
  HomeCardData,
  HomeCardDetailProps,
  HomeCardProps,
} from 'dsh-invest-home/client/service';
import type { TurnoverPoint } from '../../shared/datasets.ts';
import { DICT_EN } from '../i18nEn.ts';
import { DICT_ZH, type DictKey } from '../i18nZh.ts';

/** 文案函数（与首页外框一样只认 `en`，否则 `en-US` 下会出现英文 body + 中文标题）。 */
type Translate = (key: DictKey, params?: Readonly<Record<string, string | number>>) => string;

/**
 * 按语言取文案函数，并展开 `{name}` 占位符。
 * @param locale - 宿主语言；缺省中文。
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

/** 是否英文界面。 */
function isEnglish(locale: string | undefined): boolean {
  return locale === 'en';
}

/**
 * 金额缩写：中文用亿/万，英文用 B/M/K；两位小数。
 * @param value - 元。
 * @param locale - 宿主语言。
 * @returns 紧凑金额文本。
 */
export function formatAmount(value: number, locale: string | undefined): string {
  const abs = Math.abs(value);
  if (isEnglish(locale)) {
    if (abs >= 1e9) return `${(value / 1e9).toFixed(2)}B`;
    if (abs >= 1e6) return `${(value / 1e6).toFixed(2)}M`;
    if (abs >= 1e3) return `${(value / 1e3).toFixed(2)}K`;
    return value.toFixed(2);
  }
  if (abs >= 1e8) return `${(value / 1e8).toFixed(2)}亿`;
  if (abs >= 1e4) return `${(value / 1e4).toFixed(2)}万`;
  return value.toFixed(2);
}

/** 涨跌幅：正数带 `+`，负数自带 `-`。 */
export function formatPct(value: number): string {
  const text = `${value.toFixed(2)}%`;
  return value > 0 ? `+${text}` : text;
}

/** 涨跌颜色类名。 */
function toneClass(value: number): string {
  if (value > 0) return 'dsh-invest-tencent-up';
  if (value < 0) return 'dsh-invest-tencent-down';
  return '';
}

/** 相对前一交易日的变化（百分数）；缺前一日或前值为 0 时为 null。 */
function changeOf(current: TurnoverPoint, previous: TurnoverPoint | undefined): number | null {
  if (previous === undefined || previous.amount <= 0) return null;
  return (current.amount - previous.amount) / previous.amount * 100;
}

/**
 * 把 `ready.value` 收窄成逐日点；形状不对时 undefined（按空态画，不编造数据）。
 * @param value - dataset 载荷。
 * @returns 可用点；形状不对时 undefined。
 */
export function pointsOf(value: unknown): readonly TurnoverPoint[] | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const points = (value as { points?: unknown }).points;
  if (!Array.isArray(points)) return undefined;
  const parsed: TurnoverPoint[] = [];
  for (const point of points) {
    if (typeof point !== 'object' || point === null || Array.isArray(point)) continue;
    const record = point as Record<string, unknown>;
    const date = record['date'];
    const amount = record['amount'];
    if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    if (typeof amount !== 'number' || !Number.isFinite(amount) || amount < 0) continue;
    parsed.push({ date, amount });
  }
  return parsed;
}

/** 一个没有行的状态行（loading / empty / static 共用排版）；空态另给一句下一步。 */
function stateBlock(t: Translate, key: 'state.loading' | 'state.empty'): ReactElement {
  return (
    <div className="dsh-invest-tencent-state" role="status">
      <span>{t(key)}</span>
      {key === 'state.empty' ? (
        <span className="dsh-invest-tencent-state-hint">{t('state.emptyHint')}</span>
      ) : null}
    </div>
  );
}

/** 失败态：说明 + 重试；重试走同一条 dataset 订阅，不新开请求。 */
function errorBlock(t: Translate, data: Extract<HomeCardData, { status: 'error' }>): ReactElement {
  return (
    <div className="dsh-invest-tencent-state dsh-invest-tencent-state-error" role="alert">
      <span>{t('state.error')}</span>
      <span className="dsh-invest-tencent-error-message">{data.message}</span>
      <button
        type="button"
        className="dsh-invest-tencent-retry"
        data-card-interactive="true"
        onClick={() => { data.retry(); }}
      >{t('state.retry')}</button>
    </div>
  );
}

/** 卡片/详情共用的五态分派；`ready` 只负责把载荷画成走势或空态。 */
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
      return stateBlock(t, 'state.empty');
    case 'loading':
      return stateBlock(t, 'state.loading');
    case 'error':
      return errorBlock(t, data);
    case 'ready':
      return props.ready(data.value, data.stale === true);
  }
}

/** 过期的旧值提示；不是错误，数据照画。 */
function staleBlock(t: Translate, stale: boolean): ReactElement | null {
  return stale ? <div className="dsh-invest-tencent-stale" role="status">{t('state.stale')}</div> : null;
}

/**
 * 日频数据的口径提示。
 *
 * 卡片与详情都拿「最后两根日线」算变化：收盘后是全天 vs 全天，盘中最后一根只是
 * 当日累计到此刻，所以百分比会偏低。宁可把它写出来，也不要让用户以为这是同比。
 */
function caveatBlock(t: Translate): ReactElement {
  return <p className="dsh-invest-tencent-caveat">{t('turnover.caveat')}</p>;
}

/**
 * 成交额的柱状走势。
 *
 * 用 `viewBox` 固定坐标、由 CSS 决定实际宽高：不测布局、不依赖 ResizeObserver，
 * 卡片在 masonry 里被拉宽/压窄时柱子跟着缩放。最后一根（最新交易日）用高亮色。
 * @param props - 点、语言与尺寸档。
 * @returns SVG。
 */
function TurnoverChart(props: {
  readonly points: readonly TurnoverPoint[];
  readonly locale?: string;
  readonly large: boolean;
}): ReactElement {
  const t = translator(props.locale);
  const height = props.large ? 100 : 34;
  const width = 100;
  const max = props.points.reduce((top, point) => Math.max(top, point.amount), 0);
  const step = width / Math.max(1, props.points.length);
  const barWidth = Math.max(0.35, step * 0.72);
  return (
    <svg
      className={`dsh-invest-tencent-chart${props.large ? ' dsh-invest-tencent-chart-detail' : ''}`}
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="none"
      role="img"
      aria-label={t('turnover.chartAria', { count: props.points.length })}
      data-turnover-chart={props.large ? 'detail' : 'card'}
    >
      {props.points.map((point, index) => {
        const ratio = max > 0 ? point.amount / max : 0;
        const barHeight = max > 0 ? Math.max(0.8, ratio * (height - 2)) : 0.8;
        const latest = index === props.points.length - 1;
        return (
          <rect
            key={point.date}
            className={`dsh-invest-tencent-bar${latest ? ' dsh-invest-tencent-bar-latest' : ''}`}
            x={index * step + (step - barWidth) / 2}
            y={height - barHeight}
            width={barWidth}
            height={barHeight}
            data-turnover-bar={index}
          />
        );
      })}
    </svg>
  );
}

/** 最新值 + 日期 + 相对前一交易日变化。 */
function LatestBlock(props: {
  readonly latest: TurnoverPoint;
  readonly previous: TurnoverPoint | undefined;
  readonly locale?: string;
  readonly detail: boolean;
}): ReactElement {
  const t = translator(props.locale);
  const change = changeOf(props.latest, props.previous);
  return (
    <div className={props.detail ? 'dsh-invest-tencent-latest is-detail' : 'dsh-invest-tencent-latest'}>
      <span className="dsh-invest-tencent-latest-label">{t('turnover.latest')}</span>
      <span className="dsh-invest-tencent-amount">{formatAmount(props.latest.amount, props.locale)}</span>
      <span className="dsh-invest-tencent-date">{props.latest.date}</span>
      {change === null ? null : (
        <span className={`dsh-invest-tencent-change ${toneClass(change)}`} title={t('turnover.change')}>
          {formatPct(change)}
        </span>
      )}
    </div>
  );
}

/** 卡片 body。 */
export function TurnoverCard(props: HomeCardProps): ReactElement {
  const t = translator(props.locale);
  return (
    <div className="dsh-invest-tencent-card" data-tencent-card="turnover">
      <CardBody
        locale={props.locale}
        data={props.data}
        ready={(value, stale) => {
          const points = pointsOf(value);
          if (points === undefined || points.length === 0) return stateBlock(t, 'state.empty');
          const latest = points[points.length - 1]!;
          const previous = points.length > 1 ? points[points.length - 2] : undefined;
          return (
            <>
              {staleBlock(t, stale)}
              <LatestBlock latest={latest} previous={previous} locale={props.locale} detail={false} />
              <TurnoverChart points={points} locale={props.locale} large={false} />
              <p className="dsh-invest-tencent-caption">{t('turnover.caption', { count: points.length })}</p>
              {caveatBlock(t)}
            </>
          );
        }}
      />
    </div>
  );
}

/** 详情 body；`DetailStack` 已经画了返回按钮与标题。 */
export function TurnoverDetail(props: HomeCardDetailProps): ReactElement {
  const t = translator(props.locale);
  return (
    <div className="dsh-invest-tencent-detail" data-tencent-detail="turnover">
      <CardBody
        locale={props.locale}
        data={props.data}
        ready={(value, stale) => {
          const points = pointsOf(value);
          if (points === undefined || points.length === 0) return stateBlock(t, 'state.empty');
          const latest = points[points.length - 1]!;
          const previous = points.length > 1 ? points[points.length - 2] : undefined;
          // 列表新在前：用户先看最近的，再往回读；走势图仍是左旧右新。
          const rows = points.map((point, index) => ({
            point,
            previous: index === 0 ? undefined : points[index - 1],
          })).reverse();
          return (
            <>
              <p className="dsh-invest-tencent-caption">{t('detail.turnover', { count: points.length })}</p>
              {staleBlock(t, stale)}
              <LatestBlock latest={latest} previous={previous} locale={props.locale} detail />
              <TurnoverChart points={points} locale={props.locale} large />
              {caveatBlock(t)}
              <div className="dsh-invest-tencent-table">
                <div className="dsh-invest-tencent-row dsh-invest-tencent-row-head">
                  <span>{t('turnover.date')}</span>
                  <span className="dsh-invest-tencent-num">{t('turnover.amount')}</span>
                  <span className="dsh-invest-tencent-num">{t('turnover.dayChange')}</span>
                </div>
                {rows.map(({ point, previous: prior }, index) => {
                  const change = changeOf(point, prior);
                  return (
                    <div className="dsh-invest-tencent-row" key={point.date} data-turnover-index={index}>
                      <span>{point.date}</span>
                      <span className="dsh-invest-tencent-num">{formatAmount(point.amount, props.locale)}</span>
                      <span className={`dsh-invest-tencent-num ${change === null ? '' : toneClass(change)}`}>
                        {change === null ? '—' : formatPct(change)}
                      </span>
                    </div>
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
