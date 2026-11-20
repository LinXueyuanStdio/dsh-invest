/**
 * 全球资产的 quote-only tab：只读 `sina:global` 的一条快照，不画 K 线。
 *
 * @module dsh-invest-market/client/detail-tabs/global-quote
 */

import type { ReactNode } from 'react';
import type { DetailContext } from 'dsh-invest/client/service';
import { DetailTabFrame } from './frame.tsx';
import { useDetailLocale } from './locale.ts';
import { useDetailDataset } from './use-detail-dataset.ts';
import type { DetailTabDeps } from './types.ts';
import { globalIdOf } from '../instrument-link.ts';
import type { GlobalPayload } from '../market-data.ts';

function value(value: number | null | undefined, digits = 2): string {
  return value === null || value === undefined || !Number.isFinite(value)
    ? '—'
    : value.toLocaleString('en-US', { maximumFractionDigits: digits });
}

/** 有 id 后的主体。 */
function GlobalBody(props: {
  deps: DetailTabDeps;
  id: string;
  t: ReturnType<typeof useDetailLocale>['t'];
}): ReactNode {
  const { t, id } = props;
  const state = useDetailDataset<GlobalPayload>(
    props.deps.data,
    props.deps.cache,
    { id: 'sina:global', params: {} },
  );
  const quote = state.status === 'ready'
    ? state.value.quotes.find((one) => one.id === id)
    : undefined;
  return (
    <DetailTabFrame
      state={state}
      t={t}
      testId="market-global-quote"
      emptyHint={t('globalQuote.emptyHint')}
      errorHint={t('globalQuote.errorHint')}
    >
      {quote === undefined ? (
        <p className="dsh-invest-market-empty">
          <strong className="dsh-invest-market-empty-title">{t('state.empty')}</strong>
          <span className="dsh-invest-market-empty-detail">{t('globalQuote.emptyHint')}</span>
        </p>
      ) : (
        <dl className="dsh-invest-market-facts">
          <div><dt>{t('globalQuote.last')}</dt><dd>{value(quote.price)}</dd></div>
          <div><dt>{t('globalQuote.change')}</dt><dd>{value(quote.change)}</dd></div>
          <div><dt>{t('globalQuote.pct')}</dt><dd>{value(quote.changePct)}%</dd></div>
          <div><dt>{t('globalQuote.prevClose')}</dt><dd>{value(quote.previousClose)}</dd></div>
        </dl>
      )}
    </DetailTabFrame>
  );
}

/**
 * 渲染 tab。
 * @param props - 详情 context 与数据依赖。
 * @returns React 节点。
 */
export function GlobalQuoteTab(props: { ctx: DetailContext; deps: DetailTabDeps }): ReactNode {
  const { t } = useDetailLocale(props.deps.localeSource);
  const id = globalIdOf(props.ctx.target.instrumentId);
  if (id === undefined) {
    return <p className="dsh-invest-market-empty">{t('globalQuote.notGlobal')}</p>;
  }
  return <GlobalBody deps={props.deps} id={id} t={t} />;
}
