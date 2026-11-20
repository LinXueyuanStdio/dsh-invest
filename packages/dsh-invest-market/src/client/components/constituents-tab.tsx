/**
 * 指数详情页的「成分股」tab。
 *
 * 它不是第二个详情页：tab 由核心的 `instrumentDetail.slots` 挂进模板，数据仍然
 * 走 `ctx.invest.data` 的 dataset 推送（`eastmoney:index-constituents`），所以
 * 限速、缓存、重试与页面其余部分同一条链。点一行会调用 `ctx.openSymbol`，在**同一个**
 * 详情实例里切到那只股票。
 *
 * @module dsh-invest-market/client/components/constituents-tab
 */

import { useMemo, useSyncExternalStore, type ReactNode } from 'react';
import type { InvestDataApi } from 'dsh-invest/client/service';
import {
  boundTranslate,
  DEFAULT_LOCALE,
  NAMESPACE,
  type LocaleSource,
  type Translate,
} from '../i18n.ts';
import type { DatasetCache } from '../dataset-cache.ts';
import { useDataset, type DatasetState } from '../use-dataset.ts';
import { indexCodeOfInstrument, tencentTickerOfConstituent } from '../instrument-link.ts';
import type { IndexConstituentsPayload } from '../market-data.ts';

/** tab 的入参。 */
export interface ConstituentsTabProps {
  readonly data: InvestDataApi;
  readonly cache: DatasetCache;
  readonly localeSource: LocaleSource;
  /** 详情页当前标的（`venue:ticker`）。 */
  readonly instrumentId: string;
  /** 点一行时切到那只股票（核心的 `DetailContext.openSymbol`）。 */
  readonly onOpenSymbol: (instrumentId: string) => void;
}

/** 当前语言 + 翻译函数。 */
function useLocale(source: LocaleSource): { t: Translate; locale: string } {
  const face = useSyncExternalStore(source.subscribe, source.getSnapshot, source.getSnapshot);
  const active = face?.getSnapshot().active ?? DEFAULT_LOCALE;
  return { t: boundTranslate(face, NAMESPACE), locale: active };
}

/** 失败说明 + 重试。 */
function ErrorState({ t, state }: { t: Translate; state: DatasetState<IndexConstituentsPayload> }): ReactNode {
  return (
    <div className="dsh-invest-market-notice" role="alert" title={state.status === 'error' ? state.message : undefined}>
      <span className="dsh-invest-market-notice-text">{t('state.error')}</span>
      <span className="dsh-invest-market-notice-detail">{t('constituents.errorHint')}</span>
      <button type="button" className="dsh-invest-market-text-button" onClick={state.retry}>
        {t('state.retry')}
      </button>
    </div>
  );
}

/** tab 本体。 */
export function ConstituentsTab(props: ConstituentsTabProps): ReactNode {
  const { t } = useLocale(props.localeSource);
  const code = indexCodeOfInstrument(props.instrumentId);
  const params = useMemo(() => ({ index: code ?? '' }), [code]);
  const state = useDataset<IndexConstituentsPayload>(
    props.data,
    'eastmoney:index-constituents',
    params,
    0,
    props.cache,
  );

  // `when` 已经把非指数挡掉了；这里保留一条可断言的说明，方便旧宿主/直接挂载。
  if (code === undefined) {
    return <p className="dsh-invest-market-empty">{t('constituents.notIndex')}</p>;
  }
  if (state.status === 'loading') {
    return (
      <div className="dsh-invest-market-constituents" data-testid="market-constituents" aria-busy="true">
        <span className="dsh-invest-market-sr-only">{t('state.loading')}</span>
        <div className="dsh-invest-market-skeleton-rows" aria-hidden="true">
          {Array.from({ length: 5 }, (_, index) => (
            <span key={index} className="dsh-invest-market-skeleton-row" />
          ))}
        </div>
      </div>
    );
  }
  if (state.status === 'error') {
    return (
      <div className="dsh-invest-market-constituents" data-testid="market-constituents">
        <ErrorState t={t} state={state} />
      </div>
    );
  }
  if (state.status === 'empty') {
    return (
      <p className="dsh-invest-market-empty" data-testid="market-constituents">
        <strong className="dsh-invest-market-empty-title">{t('state.empty')}</strong>
        <span className="dsh-invest-market-empty-detail">{t('constituents.emptyHint')}</span>
      </p>
    );
  }

  const rows = Array.isArray(state.value.rows) ? state.value.rows : [];
  if (rows.length === 0) {
    return (
      <p className="dsh-invest-market-empty" data-testid="market-constituents">
        <strong className="dsh-invest-market-empty-title">{t('state.empty')}</strong>
        <span className="dsh-invest-market-empty-detail">{t('constituents.emptyHint')}</span>
      </p>
    );
  }

  return (
    <div className="dsh-invest-market-constituents" data-testid="market-constituents">
      <div className="dsh-invest-market-constituent-head">
        <span className="dsh-invest-market-constituent-index">{code}</span>
        <span className="dsh-invest-market-constituent-count">
          {t('constituents.count', { count: rows.length })}
        </span>
      </div>
      <ol className="dsh-invest-market-constituent-list">
        {rows.map((row, index) => {
          const ticker = tencentTickerOfConstituent(row.code, row.market);
          return (
            <li key={`${row.code}:${index}`}>
              <button
                type="button"
                className="dsh-invest-market-constituent-row"
                data-testid="market-constituent"
                aria-label={t('constituents.open', { name: row.name })}
                onClick={() => { props.onOpenSymbol(`tencent:${ticker}`); }}
              >
                <span className="dsh-invest-market-constituent-rank">{index + 1}</span>
                <span className="dsh-invest-market-constituent-name">{row.name}</span>
                <span className="dsh-invest-market-constituent-code">{row.code}</span>
                <span className="dsh-invest-market-constituent-market">
                  {row.market === 1 ? t('constituents.sh') : row.market === 0 ? t('constituents.sz') : ''}
                </span>
              </button>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
