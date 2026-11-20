/**
 * 详情页「成分股」tab：指数多来源回退 + 板块成员。
 *
 * 数据来源按 target 选：
 *  · `eastmoney.index:<code>` / `tencent:sh...` → 东财 → 中证 → 国证 → 新浪；
 *  · `eastmoney.board:<BK>` → 东财板块成员（单源）。
 *
 * 所有来源都只服务**同一个代码**；`empty` 是合法终态，不前进。
 *
 * @module dsh-invest-market/client/detail-tabs/index-constituents
 */

import { useEffect, useMemo, useState, type ReactNode } from 'react';
import type { DetailContext } from 'dsh-invest/client/service';
import { DetailTabFrame } from './frame.tsx';
import { useDetailLocale } from './locale.ts';
import {
  useDetailSources,
  type DetailSourcesState,
} from './use-detail-sources.ts';
import type { DetailSource } from './use-detail-dataset.ts';
import type { DetailTabDeps } from './types.ts';
import type { Translate } from '../i18n.ts';
import { boardCodeOfInstrument, indexCodeOfInstrument, tencentTickerOfConstituent } from '../instrument-link.ts';
import type {
  BoardMembersPayload,
  IndexConstituent,
  IndexConstituentsPayload,
} from '../market-data.ts';

/** 默认一次渲染多少行（2233 只不允许一次进 DOM）。 */
export const CONSTITUENTS_PAGE_SIZE = 200;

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
    { id: 'sina:index-constituents', params: { index: code } },
  ];
}

/** 交易所/市场 → 能否用 `tencent:` 打开。 */
function tickerOf(row: IndexConstituent): string | undefined {
  if (!/^\d{6}$/.test(row.code)) return undefined;
  const exchange = row.exchange ?? '';
  if (exchange.includes('上海')) return `sh${row.code}`;
  if (exchange.includes('深圳')) return `sz${row.code}`;
  if (exchange.includes('北京')) return `bj${row.code}`;
  return tencentTickerOfConstituent(row.code, row.market);
}

/** 有权重的行才画权重列。 */
function hasWeights(rows: readonly IndexConstituent[]): boolean {
  return rows.some((row) => row.weightPercent !== undefined);
}

/** 一行。 */
function Row(props: {
  row: IndexConstituent;
  rank: number;
  t: Translate;
  showWeight: boolean;
  onOpen?: () => void;
}): ReactNode {
  const { row, rank, t, showWeight, onOpen } = props;
  const content = (
    <>
      <span className="dsh-invest-market-constituent-rank">{rank}</span>
      <span className="dsh-invest-market-constituent-name">{row.name}</span>
      <span className="dsh-invest-market-constituent-code">{row.code}</span>
      {showWeight ? (
        <span className="dsh-invest-market-constituent-weight">
          {row.weightPercent === undefined ? '—' : `${row.weightPercent.toFixed(2)}%`}
        </span>
      ) : null}
      <span className="dsh-invest-market-constituent-market">
        {row.market === 1 ? t('constituents.sh') : row.market === 0 ? t('constituents.sz') : ''}
      </span>
    </>
  );
  return (
    <li>
      {onOpen === undefined ? (
        <div className="dsh-invest-market-constituent-row is-static">{content}</div>
      ) : (
        <button
          type="button"
          className="dsh-invest-market-constituent-row"
          data-testid="market-constituent"
          aria-label={t('constituents.open', { name: row.name })}
          onClick={onOpen}
        >
          {content}
        </button>
      )}
    </li>
  );
}

/** tab 主体（hooks 只在有 code 后挂载）。 */
function ConstituentsBody(props: {
  index: string | undefined;
  board: string | undefined;
  ctx: DetailContext;
  deps: DetailTabDeps;
  t: Translate;
}): ReactNode {
  const { index, board, ctx, deps, t } = props;
  const sources = useMemo(() => sourcesOf(index, board), [index, board]);
  const state = useDetailSources<ConstituentsValue>(deps.data, deps.cache, sources);
  const [visible, setVisible] = useState(CONSTITUENTS_PAGE_SIZE);

  useEffect(() => {
    setVisible(CONSTITUENTS_PAGE_SIZE);
  }, [state.sourceId, index, board]);

  const rows = state.status === 'ready' && Array.isArray(state.value.rows)
    ? state.value.rows
    : [];
  const showWeight = hasWeights(rows);
  const shown = rows.slice(0, visible);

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
      <div className="dsh-invest-market-constituent-head">
        <span className="dsh-invest-market-constituent-index">{board ?? index}</span>
        <span className="dsh-invest-market-constituent-count">
          {t('constituents.count', { count: rows.length })}
          {state.sourceId.startsWith('cnindex:') ? ` · ${t('constituents.official')}` : ''}
        </span>
      </div>
      <ol className="dsh-invest-market-constituent-list">
        {shown.map((row, at) => {
          const ticker = tickerOf(row);
          return (
            <Row
              key={`${row.code}:${at}`}
              row={row}
              rank={at + 1}
              t={t}
              showWeight={showWeight}
              {...(ticker === undefined ? {} : {
                onOpen: () => { ctx.openSymbol(`tencent:${ticker}`); },
              })}
            />
          );
        })}
      </ol>
      {rows.length > shown.length ? (
        <button
          type="button"
          className="dsh-invest-market-text-button dsh-invest-market-constituent-more"
          onClick={() => { setVisible((one) => one + CONSTITUENTS_PAGE_SIZE); }}
        >
          {t('constituents.more', { count: rows.length - shown.length })}
        </button>
      ) : null}
    </DetailTabFrame>
  );
}

/**
 * 渲染 tab。
 * @param props - 详情 context 与数据依赖。
 * @returns React 节点。
 */
export function ConstituentsTab(props: { ctx: DetailContext; deps: DetailTabDeps }): ReactNode {
  const { t } = useDetailLocale(props.deps.localeSource);
  const index = indexCodeOfInstrument(props.ctx.target.instrumentId);
  const board = boardCodeOfInstrument(props.ctx.target.instrumentId);
  if (index === undefined && board === undefined) {
    return <p className="dsh-invest-market-empty">{t('constituents.notIndex')}</p>;
  }
  return <ConstituentsBody index={index} board={board} ctx={props.ctx} deps={props.deps} t={t} />;
}
