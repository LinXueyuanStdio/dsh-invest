/**
 * 详情页「成分股」tab：指数多来源回退 + 板块成员。
 *
 * 数据来源按 target 选：
 *  · `eastmoney.index:<code>` / `tencent:sh...` → 东财 → 中证 → 国证 → 理杏仁 → 新浪；
 *  · `eastmoney.board:<BK>` → 东财板块成员（单源）。
 *
 * 所有来源都只服务**同一个代码**；`empty` 是合法终态，不前进。
 *
 * @module dsh-invest-market/client/detail-tabs/index-constituents
 */

import { useMemo, type ReactNode } from 'react';
import type { DetailContext } from 'dsh-invest/client/service';
import { DetailTabFrame } from './frame.tsx';
import { useDetailLocale } from './locale.ts';
import { openConstituent, ConstituentList, marketLabelOfConstituent, type ConstituentListRow } from './constituent-list.tsx';
import { useConstituentQuotes } from './constituent-quotes.tsx';
import {
  useDetailSources,
} from './use-detail-sources.ts';
import type { DetailSource } from './use-detail-dataset.ts';
import type { DetailTabDeps } from './types.ts';
import type { Translate } from '../i18n.ts';
import { boardCodeOfInstrument, indexCodeOfInstrument, tickerOfConstituent } from '../instrument-link.ts';
import type {
  BoardMembersPayload,
  IndexConstituent,
  IndexConstituentsPayload,
} from '../market-data.ts';

/** 两个载荷的并集。 */
type ConstituentsValue = IndexConstituentsPayload | BoardMembersPayload;

/** 来源列表（按优先级）。 */
function sourcesOf(index: string | undefined, board: string | undefined): readonly [DetailSource, ...DetailSource[]] {
  if (board !== undefined) {
    return [{ id: 'eastmoney:board-members', params: { board } }];
  }
  const code = index ?? '';
  return [
    { id: 'eastmoney:index-constituents', params: { index: code } },
    { id: 'cnindex:csi-constituents', params: { index: code } },
    { id: 'cnindex:cni-constituents', params: { index: code } },
    { id: 'lixinger:index-constituents', params: { index: code } },
    { id: 'sina:index-constituents', params: { index: code } },
  ];
}

/** 交易所/市场 → 能否用 `tencent:` 打开。 */
function tickerOf(row: IndexConstituent): string | undefined {
  return tickerOfConstituent(row);
}

/** 把载荷行映射成列表行。 */
function listRowsOf(rows: readonly IndexConstituent[], t: Translate): ConstituentListRow[] {
  return rows.map((row, at) => {
    const ticker = tickerOf(row);
    return {
      id: `${row.code}:${at}`,
      name: row.name,
      code: row.code,
      market: marketLabelOfConstituent(row, t),
      weightPercent: row.weightPercent,
      instrumentId: ticker === undefined ? undefined : `tencent:${ticker}`,
    };
  });
}

/** tab 主体（hooks 只在有 code 后挂载）。 */
function ConstituentsBody(props: {
  index: string | undefined;
  board: string | undefined;
  ctx: DetailContext;
  deps: DetailTabDeps;
  t: Translate;
  locale: string;
}): ReactNode {
  const { index, board, ctx, deps, t, locale } = props;
  const sources = useMemo(() => sourcesOf(index, board), [index, board]);
  const state = useDetailSources<ConstituentsValue>(deps.data, deps.cache, sources);
  const { quotes, onSymbolsChange, feed } = useConstituentQuotes(deps.data);

  const rows = state.status === 'ready' && Array.isArray(state.value.rows)
    ? state.value.rows
    : [];
  const listRows = useMemo(() => listRowsOf(rows, t), [rows, t]);

  return (
    <DetailTabFrame
      state={state}
      t={t}
      onRetry={state.retry}
      testId="market-constituents"
      emptyHint={t('constituents.emptyHint')}
      errorHint={t('constituents.errorHint')}
      skeletonRows={5}
    >
      <div className="dsh-invest-market-constituents">
        <div className="dsh-invest-market-constituent-head">
          <span className="dsh-invest-market-constituent-index">{board ?? index}</span>
          <span className="dsh-invest-market-constituent-count">
            {t('constituents.count', { count: rows.length })}
            {state.sourceId.startsWith('cnindex:') ? ` · ${t('constituents.official')}` : ''}
          </span>
        </div>
        <ConstituentList
          key={`${state.sourceId}:${index ?? board}`}
          rows={listRows}
          t={t}
          locale={locale}
          quotes={quotes}
          onSymbolsChange={onSymbolsChange}
          onOpen={(row) => { openConstituent(ctx, deps, row); }}
        />
        {feed}
      </div>
    </DetailTabFrame>
  );
}

/**
 * 渲染 tab。
 * @param props - 详情 context 与数据依赖。
 * @returns React 节点。
 */
export function ConstituentsTab(props: { ctx: DetailContext; deps: DetailTabDeps }): ReactNode {
  const { t, locale } = useDetailLocale(props.deps.localeSource);
  const index = indexCodeOfInstrument(props.ctx.target.instrumentId);
  const board = boardCodeOfInstrument(props.ctx.target.instrumentId);
  if (index === undefined && board === undefined) {
    return <p className="dsh-invest-market-empty">{t('constituents.notIndex')}</p>;
  }
  return <ConstituentsBody index={index} board={board} ctx={props.ctx} deps={props.deps} t={t} locale={locale} />;
}
