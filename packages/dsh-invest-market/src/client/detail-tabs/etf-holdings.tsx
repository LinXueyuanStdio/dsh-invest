/**
 * ETF「持仓」tab：A 股走天天基金 F10，美股走 FMP。
 *
 * @module dsh-invest-market/client/detail-tabs/etf-holdings
 */

import type { ReactNode } from 'react';
import type { DetailContext } from 'dsh-invest/client/service';
import { DetailTabFrame } from './frame.tsx';
import { useDetailLocale } from './locale.ts';
import { useDetailDataset } from './use-detail-dataset.ts';
import type { DetailTabDeps } from './types.ts';
import { etfHoldingsOf, tencentTickerOfConstituent } from '../instrument-link.ts';
import type { EtfHoldingsPayload } from '../market-data.ts';

/** 有 ref 后的主体。 */
function EtfHoldingsBody(props: {
  ctx: DetailContext;
  deps: DetailTabDeps;
  holding: NonNullable<ReturnType<typeof etfHoldingsOf>>;
  t: ReturnType<typeof useDetailLocale>['t'];
}): ReactNode {
  const { t, holding } = props;
  const state = useDetailDataset<EtfHoldingsPayload>(
    props.deps.data,
    props.deps.cache,
    { id: holding.id, params: holding.id === 'fmp:etf-holdings' ? { ticker: holding.ticker } : { venue: holding.venue, ticker: holding.ticker } },
  );
  const rows = state.status === 'ready' ? state.value.rows : [];
  const showWeight = rows.some((row) => row.weightPercent !== undefined);
  return (
    <DetailTabFrame
      state={state}
      t={t}
      testId="market-etf-holdings"
      emptyHint={t('etfHoldings.emptyHint')}
      errorHint={t('etfHoldings.errorHint')}
    >
      {state.status === 'ready' && rows.length === 0 ? (
        <p className="dsh-invest-market-empty">
          <strong className="dsh-invest-market-empty-title">{t('state.empty')}</strong>
          <span className="dsh-invest-market-empty-detail">{t('etfHoldings.emptyHint')}</span>
        </p>
      ) : null}
      {rows.length > 0 ? (
        <div>
          <div className="dsh-invest-market-constituent-head">
            <span className="dsh-invest-market-constituent-index">{holding.ticker}</span>
            <span className="dsh-invest-market-constituent-count">
              {t('etfHoldings.count', { count: rows.length })}
              {state.status === 'ready' && state.value.asOf !== undefined ? ` · ${state.value.asOf}` : ''}
            </span>
          </div>
          <ol className="dsh-invest-market-constituent-list">
            {rows.map((row, at) => {
              const ticker = /^\d{6}$/.test(row.code)
                ? tencentTickerOfConstituent(row.code, row.market ?? (row.code.startsWith('6') ? 1 : 0))
                : undefined;
              const content = (
                <>
                  <span className="dsh-invest-market-constituent-rank">{at + 1}</span>
                  <span className="dsh-invest-market-constituent-name">{row.name}</span>
                  <span className="dsh-invest-market-constituent-code">{row.code}</span>
                  {showWeight ? (
                    <span className="dsh-invest-market-constituent-weight">
                      {row.weightPercent === undefined ? '—' : `${row.weightPercent.toFixed(2)}%`}
                    </span>
                  ) : null}
                </>
              );
              return (
                <li key={`${row.code}:${at}`}>
                  {ticker === undefined ? (
                    <div className="dsh-invest-market-constituent-row is-static">{content}</div>
                  ) : (
                    <button
                      type="button"
                      className="dsh-invest-market-constituent-row"
                      data-testid="market-constituent"
                      aria-label={t('constituents.open', { name: row.name })}
                      onClick={() => { props.ctx.openSymbol(`tencent:${ticker}`); }}
                    >
                      {content}
                    </button>
                  )}
                </li>
              );
            })}
          </ol>
        </div>
      ) : null}
    </DetailTabFrame>
  );
}

/**
 * 渲染 tab。
 * @param props - 详情 context 与数据依赖。
 * @returns React 节点。
 */
export function EtfHoldingsTab(props: { ctx: DetailContext; deps: DetailTabDeps }): ReactNode {
  const { t } = useDetailLocale(props.deps.localeSource);
  const ref = etfHoldingsOf(props.ctx.target.instrumentId);
  if (ref === undefined) {
    return <p className="dsh-invest-market-empty">{t('etfHoldings.notEtf')}</p>;
  }
  return <EtfHoldingsBody ctx={props.ctx} deps={props.deps} holding={ref} t={t} />;
}
