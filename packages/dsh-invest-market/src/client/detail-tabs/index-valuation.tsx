/**
 * 指数「估值」tab：中证官方 PE1/PE2 + 股息率。
 *
 * 权重不在这里重复画——成分股 tab 已有权重列；这个 tab 只回答「贵不贵」。
 *
 * @module dsh-invest-market/client/detail-tabs/index-valuation
 */

import type { ReactNode } from 'react';
import type { DetailContext } from 'dsh-invest/client/service';
import { DetailTabFrame } from './frame.tsx';
import { useDetailLocale } from './locale.ts';
import { useDetailDataset } from './use-detail-dataset.ts';
import type { DetailTabDeps } from './types.ts';
import { indexCodeOfInstrument } from '../instrument-link.ts';
import type { IndexValuationPayload } from '../market-data.ts';

/** 有代码后的主体。 */
function ValuationBody(props: {
  deps: DetailTabDeps;
  index: string;
  t: ReturnType<typeof useDetailLocale>['t'];
}): ReactNode {
  const { t, index } = props;
  const state = useDetailDataset<IndexValuationPayload>(
    props.deps.data,
    props.deps.cache,
    { id: 'cnindex:index-valuation', params: { index } },
  );
  return (
    <DetailTabFrame
      state={state}
      t={t}
      testId="market-index-valuation"
      emptyHint={t('valuation.emptyHint')}
      errorHint={t('valuation.errorHint')}
    >
      {state.status === 'ready' ? (
        <dl className="dsh-invest-market-facts">
          <div><dt>{t('valuation.peTotal')}</dt><dd>{state.value.peTotal?.toFixed(2) ?? '—'}</dd></div>
          <div><dt>{t('valuation.peCalc')}</dt><dd>{state.value.peCalculation?.toFixed(2) ?? '—'}</dd></div>
          <div><dt>{t('valuation.dividendTotal')}</dt><dd>{state.value.dividendYieldTotalPercent?.toFixed(2) ?? '—'}%</dd></div>
          <div><dt>{t('valuation.dividendCalc')}</dt><dd>{state.value.dividendYieldCalculationPercent?.toFixed(2) ?? '—'}%</dd></div>
          <div><dt>{t('valuation.asOf')}</dt><dd>{state.value.asOf}</dd></div>
        </dl>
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
  const { t } = useDetailLocale(props.deps.localeSource);
  const index = indexCodeOfInstrument(props.ctx.target.instrumentId);
  if (index === undefined) {
    return <p className="dsh-invest-market-empty">{t('valuation.notIndex')}</p>;
  }
  return <ValuationBody deps={props.deps} index={index} t={t} />;
}
