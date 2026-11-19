/**
 * 首页两张卡共用的 body 原语：五态、文案选择、涨跌格式化。
 *
 * 放在卡片目录里而不是 `src/client/` 顶层：只有卡片消费它们，且它们不是对外契约。
 * 这里不碰任何宿主值；`HomeCardData` 只是类型。
 *
 * @module dsh-invest-provider-tencent-finance/client/cards/common
 */

import type { ReactElement } from 'react';
import type { HomeCardData } from 'dsh-invest-home/client/service';
import { DICT_EN } from '../i18nEn.ts';
import { DICT_ZH, type DictKey } from '../i18nZh.ts';

/** 缺字段时的占位：数据里没有这一格，就不画一个像是值的 0。 */
export const DASH = '—';

/**
 * 是否英文界面。
 *
 * 与首页的 `CardFrame` / `DetailStack` 逐字一致（只认 `en`）：标题由它们画，若这里
 * 用 `startsWith('en')`，`en-US` 下会出现英文 body + 中文标题的撕裂。
 * @param locale - 宿主语言。
 * @returns 英文时为 true。
 */
export function isEnglish(locale: string | undefined): boolean {
  return locale === 'en';
}

/** 文案函数。 */
export type Translate = (key: DictKey, params?: Readonly<Record<string, string | number>>) => string;

/**
 * 按语言取文案函数，并展开 `{name}` 占位符。
 * @param locale - 宿主语言；缺省中文。
 * @returns 文案函数。
 */
export function translator(locale: string | undefined): Translate {
  const dictionary: Readonly<Record<DictKey, string>> = isEnglish(locale) ? DICT_EN : DICT_ZH;
  return (key, params) => {
    const template = dictionary[key];
    if (params === undefined) return template;
    return template.replace(/\{(\w+)\}/g, (match, name: string) => {
      const value = params[name];
      return value === undefined ? match : String(value);
    });
  };
}

/** 加载态的几行占位;可读文本仍然在(视觉上隐藏),骨架只是视觉。 */
function LoadingSkeleton(props: { readonly label: string }): ReactElement {
  return (
    <div className="dsh-invest-tencent-state dsh-invest-tencent-state-loading" role="status">
      <span className="dsh-invest-tencent-visually-hidden">{props.label}</span>
      <span className="dsh-invest-tencent-skeleton-line is-wide" aria-hidden="true" />
      <span className="dsh-invest-tencent-skeleton-line is-mid" aria-hidden="true" />
      <span className="dsh-invest-tencent-skeleton-line is-short" aria-hidden="true" />
    </div>
  );
}

/** 一个没有行的状态行（loading / empty / static 共用排版）；空态另给一句下一步。 */
export function stateBlock(t: Translate, key: 'state.loading' | 'state.empty'): ReactElement {
  if (key === 'state.loading') return <LoadingSkeleton label={t(key)} />;
  return (
    <div className="dsh-invest-tencent-state" role="status">
      <span>{t(key)}</span>
      <span className="dsh-invest-tencent-state-hint">{t('state.emptyHint')}</span>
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

/**
 * 卡片/详情共用的五态分派。
 *
 * `ready` 拿到帧的 `asOf`：有的卡画自己的行情时间，有的卡需要把「这份快照是什么
 * 时候到的」写出来；五态分派不该逼每张卡各自 switch 一遍。
 */
export function CardBody(props: {
  readonly locale?: string;
  readonly data: HomeCardData;
  readonly ready: (value: unknown, stale: boolean, asOf: number) => ReactElement;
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
      return props.ready(data.value, data.stale === true, data.asOf);
  }
}

/** 过期的旧值提示；不是错误，数据照画。 */
export function staleBlock(t: Translate, stale: boolean): ReactElement | null {
  return stale ? <div className="dsh-invest-tencent-stale" role="status">{t('state.stale')}</div> : null;
}

/** 涨跌幅：正数带 `+`，负数自带 `-`，零不带符号。 */
export function formatPct(value: number): string {
  const text = `${value.toFixed(2)}%`;
  return value > 0 ? `+${text}` : text;
}

/** 涨跌颜色类名。 */
export function toneClass(value: number): string {
  if (value > 0) return 'dsh-invest-tencent-up';
  if (value < 0) return 'dsh-invest-tencent-down';
  return '';
}
