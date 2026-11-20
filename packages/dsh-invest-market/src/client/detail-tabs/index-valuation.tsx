/**
 * 指数「估值」tab：中证官方 PE/股息率 → 理杏仁估值与 10 年分位（回退）。
 *
 * 权重不在这里重复画——成分股 tab 已有权重列；这个 tab 只回答「贵不贵」。
 *
 * 两个来源回答的问题不同，所以渲染也分两套：
 *  · 中证官方文件只有**当前值**（PE1/PE2、股息率1/2），只覆盖中证指数；
 *  · 理杏仁给的是 PE-TTM/PB/PS-TTM/股息率 + **10 年分位**——官方文件没有的那一半。
 * 前一个源失败（或没有这个指数）才回退，且回退只发生在同一个指数上。
 *
 * @module dsh-invest-market/client/detail-tabs/index-valuation
 */

import { useMemo, type ReactNode } from 'react';
import type { DetailContext } from 'dsh-invest/client/service';
import { DetailTabFrame } from './frame.tsx';
import { useDetailLocale } from './locale.ts';
import { useDetailSources } from './use-detail-sources.ts';
import type { DetailSource } from './use-detail-dataset.ts';
import type { DetailTabDeps } from './types.ts';
import { indexCodeOfInstrument } from '../instrument-link.ts';
import { formatAmount } from '../format.ts';
import type {
  IndexValuationPayload,
  LixingerIndexValuationPayload,
} from '../market-data.ts';
import type { Translate } from '../i18n.ts';

/** 两个来源的载荷并集；按 `state.sourceId` 收窄。 */
type ValuationValue = IndexValuationPayload | LixingerIndexValuationPayload;

/** 中证官方文件的那一套字段。 */
function OfficialFacts(props: { value: IndexValuationPayload; t: Translate }): ReactNode {
  const { value, t } = props;
  return (
    <dl className="dsh-invest-market-facts">
      <div><dt>{t('valuation.peTotal')}</dt><dd>{value.peTotal?.toFixed(2) ?? '—'}</dd></div>
      <div><dt>{t('valuation.peCalc')}</dt><dd>{value.peCalculation?.toFixed(2) ?? '—'}</dd></div>
      <div><dt>{t('valuation.dividendTotal')}</dt><dd>{value.dividendYieldTotalPercent?.toFixed(2) ?? '—'}%</dd></div>
      <div><dt>{t('valuation.dividendCalc')}</dt><dd>{value.dividendYieldCalculationPercent?.toFixed(2) ?? '—'}%</dd></div>
      <div><dt>{t('valuation.asOf')}</dt><dd>{value.asOf}</dd></div>
    </dl>
  );
}

/** 百分数；缺值就是「—」，不补 0。 */
function pct(value: number | undefined): string {
  return value === undefined ? '—' : `${value.toFixed(2)}%`;
}

/** 理杏仁的那一套字段（估值 + 10 年分位）。 */
function LixingerFacts(props: {
  value: LixingerIndexValuationPayload;
  t: Translate;
  locale: string;
}): ReactNode {
  const { value, t, locale } = props;
  return (
    <dl className="dsh-invest-market-facts">
      <div><dt>{t('valuation.peTtm')}</dt><dd>{value.peTtm?.toFixed(2) ?? '—'}</dd></div>
      <div><dt>{t('valuation.pePercentile')}</dt><dd>{pct(value.peTtmPercentile10y)}</dd></div>
      <div><dt>{t('valuation.pb')}</dt><dd>{value.pb?.toFixed(2) ?? '—'}</dd></div>
      <div><dt>{t('valuation.pbPercentile')}</dt><dd>{pct(value.pbPercentile10y)}</dd></div>
      <div><dt>{t('valuation.dividend')}</dt><dd>{pct(value.dividendYieldPercent)}</dd></div>
      <div><dt>{t('valuation.dividendPercentile')}</dt><dd>{pct(value.dividendYieldPercentile10y)}</dd></div>
      {value.marketCap === undefined
        ? null
        : <div><dt>{t('valuation.marketCap')}</dt><dd>{formatAmount(value.marketCap, locale)}</dd></div>}
      {value.asOf === undefined
        ? null
        : <div><dt>{t('valuation.asOf')}</dt><dd>{value.asOf}</dd></div>}
    </dl>
  );
}

/** 有代码后的主体。 */
function ValuationBody(props: {
  deps: DetailTabDeps;
  index: string;
  t: Translate;
  locale: string;
}): ReactNode {
  const { t, index, locale } = props;
  const sources = useMemo<readonly [DetailSource, ...DetailSource[]]>(() => [
    { id: 'cnindex:index-valuation', params: { index } },
    { id: 'lixinger:index-fundamental', params: { index } },
  ], [index]);
  const state = useDetailSources<ValuationValue>(props.deps.data, props.deps.cache, sources);
  const fromLixinger = state.sourceId === 'lixinger:index-fundamental';
  return (
    <DetailTabFrame
      state={state}
      t={t}
      onRetry={state.retry}
      testId="market-index-valuation"
      emptyHint={fromLixinger ? t('valuation.lixingerEmpty') : t('valuation.emptyHint')}
      errorHint={t('valuation.errorHint')}
    >
      {state.status === 'ready' ? (
        fromLixinger
          ? <LixingerFacts value={state.value as LixingerIndexValuationPayload} t={t} locale={locale} />
          : <OfficialFacts value={state.value as IndexValuationPayload} t={t} />
      ) : null}
    </DetailTabFrame>
  );
}

/**
 * 渲染 tab。
 * @param props - 详情 context 与数据依赖。
 * @returns React 节点。
 */
export function IndexValuationTab(props: { ctx: DetailContext; deps: DetailTabDeps }): ReactNode {
  const { t, locale } = useDetailLocale(props.deps.localeSource);
  const index = indexCodeOfInstrument(props.ctx.target.instrumentId);
  if (index === undefined) {
    return <p className="dsh-invest-market-empty">{t('valuation.notIndex')}</p>;
  }
  return <ValuationBody deps={props.deps} index={index} t={t} locale={locale} />;
}
