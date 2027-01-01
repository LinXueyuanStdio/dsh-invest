/**
 * 指数与板块的成分股各走一个场景，板块代码由所属来源处理。
 *
 * @module dsh-invest-market/client/detail-tabs/index-constituents
 */

import { useMemo, type ReactNode } from 'react';
import type { DetailContext } from 'dsh-invest/client/service';
import { DetailTabFrame } from './frame.tsx';
import { useDetailLocale } from './locale.ts';
import { openConstituent, ConstituentList, marketLabelOfConstituent, type ConstituentListRow } from './constituent-list.tsx';
import { useConstituentQuotes } from './constituent-quotes.tsx';
import { useDetailDataset, type DetailSource } from './use-detail-dataset.ts';
import type { DetailTabDeps } from './types.ts';
import type { Translate } from '../i18n.ts';
import { SCENE_BOARD_MEMBERS, SCENE_INDEX_CONSTITUENTS } from '../../shared/instrument-scenes.ts';
import { boardCodeOfInstrument, indexCodeOfInstrument, tickerOfConstituent } from '../instrument-link.ts';
import type {
  BoardMembersPayload,
  IndexConstituent,
  IndexConstituentsPayload,
} from '../market-data.ts';

/** 两个载荷的并集。 */
type ConstituentsValue = IndexConstituentsPayload | BoardMembersPayload;

function sourceOf(index: string | undefined, board: string | undefined): DetailSource {
  if (board !== undefined) {
    return { id: SCENE_BOARD_MEMBERS, params: { board } };
  }
  return { id: SCENE_INDEX_CONSTITUENTS, params: { index: index ?? '' } };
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
      ...(ticker === undefined ? {} : { venue: 'tencent', ticker }),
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
  const source = useMemo(() => sourceOf(index, board), [index, board]);
  const state = useDetailDataset<ConstituentsValue>(deps.data, source);
  const { quotes, onSymbolsChange, feed } = useConstituentQuotes(deps.data, ctx.warm !== true);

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
            {(state.status === 'ready' ? state.source ?? '' : '').startsWith('cnindex:')
              ? ` · ${t('constituents.official')}`
              : ''}
          </span>
        </div>
        <ConstituentList
          key={`${source.id}:${state.status === 'ready' ? state.source ?? '' : ''}:${index ?? board}`}
          reportData={ctx.warm ? undefined : deps.data}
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
  const index = indexCodeOfInstrument(props.ctx.target);
  const board = boardCodeOfInstrument(props.ctx.target);
  if (index === undefined && board === undefined) {
    return <p className="dsh-invest-market-empty">{t('constituents.notIndex')}</p>;
  }
  return <ConstituentsBody index={index} board={board} ctx={props.ctx} deps={props.deps} t={t} locale={locale} />;
}
