/**
 * 覆盖面板:按市场分组列出每条序列的覆盖情况,点一行开这条序列的覆盖详情。
 *
 * ### 数据来自页面,不自己再读一遍
 *
 * 页面为了让任务卡片算得出进度,已经把每条 Intent 的序列行按 cursor 翻完并合并过
 * (`mergeSeriesRows`)。覆盖面板要的正是同一批行 —— 再按 `intentId` 读一遍会让同一份
 * 事实有两个快照(用户点开面板的瞬间可能已经变了),也会把 533 个标的的翻页做两次。
 * 所以这里只接 `series`,不接 api。
 *
 * ### 分组口径
 *
 * 按 `venue + marketType` 分市场,市场内按 `symbol` 再按 `(kind, tf)` 排序:同一条序列
 * 的 `(kind, tf)` 行必须挨在一起,否则「这个标的到底下过什么」要跨半个列表找。
 *
 * ### 覆盖条
 *
 * 段按**时长**分配宽度,状态用 `data-status` 暴露(颜色只是同一事实的视觉形式)。
 * 五种状态的颜色来自宿主的状态令牌:核对过的空档(`verified-empty` / `closed`)不是
 * 缺口,不能和 `missing` 画成一种颜色。
 *
 * ### 弹窗而不是抽屉
 *
 * 交易页根带 `container-type`,尺寸 containment 会让 `position: fixed` 的后代以那个
 * 容器为包含块 —— 抽屉会被面板裁掉。弹窗 portal 到 `document.body`(AGENTS「样式」)。
 *
 * @module dsh-invest/client/components/downloads/coverage-panel
 */

import { useRef, useState, type ReactElement, type Ref } from 'react';
import { createPortal } from 'react-dom';
import { Button, useModalLayer } from '@deepseek-ai/dsh-client-ui-primitives';
import type { CoverageSegmentView, CoverageStatus, DataKind, SeriesView, Timeframe } from '../../downloads-api.ts';
import { displaySymbol } from '../../downloads-workspace.ts';
import type { Translate } from '../../i18n.ts';
import { formatDay } from './date-picker-dialog.tsx';

/** 数据族的中文标签;覆盖行不能把内部枚举 `trade` 直接摆给用户。 */
function kindLabel(t: Translate, kind: DataKind): string {
  return t(`downloads.kind.${kind}`);
}

/** 周期的中文标签;与数据族同样的理由。 */
function tfLabel(t: Translate, tf: Timeframe): string {
  return t(`downloads.tf.${tf}`);
}

/** 一条序列有没有需要用户看的缺陷:全 covered / verified-empty / closed 都不算。 */
function hasDefect(row: SeriesView): boolean {
  if ((row.blockedBy?.length ?? 0) > 0) return true;
  if (row.segments.length === 0) return true;
  return row.segments.some((segment) => segment.status === 'missing' || segment.status === 'unknown');
}

/** 画图例与段色用的状态顺序(与 spec §4.3 的优先级同序)。 */
const STATUSES: readonly CoverageStatus[] = ['covered', 'verified-empty', 'closed', 'missing', 'unknown'];

/** 覆盖条入参。 */
export interface SegmentsBarProps {
  readonly t: Translate;
  readonly segments: readonly CoverageSegmentView[];
}

/**
 * 一条序列的覆盖条。
 *
 * 宽度按时长,而不是按段数:一段十年的 `missing` 与一段一小时的 `covered` 等宽的话,
 * 条子看起来「覆盖了一半」而事实不是。零长段给一个最小宽度,否则它整段消失。
 * @param props - 见 {@link SegmentsBarProps}。
 * @returns 覆盖条。
 */
export function SegmentsBar({ t, segments }: SegmentsBarProps): ReactElement {
  const ordered = [...segments].sort((left, right) => left.from - right.from);
  return (
    <span
      className="dsh-invest-downloads-segbar"
      data-testid="downloads-segbar"
      role="img"
      aria-label={t('downloads.coverage.bar', { count: ordered.length })}
    >
      {ordered.map((segment) => {
        const span = Math.max(0, segment.to - segment.from);
        return (
          <span
            key={`${segment.from}-${segment.to}-${segment.status}`}
            className="dsh-invest-downloads-seg"
            data-status={segment.status}
            data-testid="downloads-seg"
            title={`${t(`downloads.coverage.status.${segment.status}`)} ${formatDay(segment.from)} – ${formatDay(segment.to)}`}
            // flexGrow 按时长:零长段仍占一个最小宽度(见 CSS 的 min-width)。
            style={{ flexGrow: span }}
          />
        );
      })}
    </span>
  );
}

/** 覆盖面板入参。 */
export interface CoveragePanelProps {
  readonly t: Translate;
  /** 页面已读回来的序列行(已跨 Intent 合并)。 */
  readonly series: readonly SeriesView[];
  /** 从存储/市场跳过来时的市场过滤。 */
  readonly focusMarket?: { readonly venue: string; readonly marketType: string };
  /** 从存储候选跳过来时的序列过滤。 */
  readonly focusSeriesId?: string;
  /** 点覆盖详情里的 Intent：切回任务并打开对应卡片详情。 */
  readonly onOpenIntent?: (intentId: string) => void;
  /** 点市场标题：切到存储并过滤该市场。 */
  readonly onOpenStorage?: (market: { readonly venue: string; readonly marketType: string }) => void;
  /** 清掉当前过滤。 */
  readonly onClearFocus?: () => void;
  /** 序列只加载了首屏时，允许继续按 cursor 读。 */
  readonly hasMore?: boolean;
  readonly loadingMore?: boolean;
  readonly onLoadMore?: () => void;
}

/** 一个市场分组。 */
interface Group {
  readonly key: string;
  readonly venue: string;
  readonly marketType: string;
  readonly rows: SeriesView[];
}

/** 市场内行的排序:先标的,再 `(kind, tf)`,同一份数据每次画成同一个顺序。 */
function compareRows(left: SeriesView, right: SeriesView): number {
  return compareText(left.symbol, right.symbol)
    || compareText(left.kind, right.kind)
    || compareText(left.tf, right.tf);
}

function compareText(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

/**
 * 按市场分组;市场顺序按 `venue` / `marketType` 排,不按到达顺序 —— 不然每次刷新
 * 组的先后会跳。
 * @param series - 序列行。
 * @returns 排好序的分组。
 */
function groupByMarket(series: readonly SeriesView[]): readonly Group[] {
  const groups = new Map<string, Group>();
  for (const row of series) {
    const key = JSON.stringify([row.venue, row.marketType]);
    const group = groups.get(key);
    if (group === undefined) groups.set(key, { key, venue: row.venue, marketType: row.marketType, rows: [row] });
    else group.rows.push(row);
  }
  return [...groups.values()]
    .map((group) => ({ ...group, rows: [...group.rows].sort(compareRows) }))
    .sort((left, right) => compareText(left.venue, right.venue) || compareText(left.marketType, right.marketType));
}

/**
 * 覆盖面板。
 * @param props - 见 {@link CoveragePanelProps}。
 * @returns 图例 + 按市场分组的行为列表。
 */
export function CoveragePanel({
  t, series, focusMarket, focusSeriesId, onOpenIntent, onOpenStorage, onClearFocus,
  hasMore = false, loadingMore = false, onLoadMore,
}: CoveragePanelProps): ReactElement {
  const [issuesOnly, setIssuesOnly] = useState(true);
  const filtered = series.filter((row) =>
    (focusMarket === undefined || (row.venue === focusMarket.venue && row.marketType === focusMarket.marketType))
    && (focusSeriesId === undefined || row.seriesId === focusSeriesId));
  const defective = filtered.filter(hasDefect);
  const shown = issuesOnly ? defective : filtered;
  const groups = groupByMarket(shown);
  const focused = focusMarket !== undefined || focusSeriesId !== undefined;
  return (
    <section className="dsh-invest-downloads-coverage" data-testid="downloads-coverage">
      {/*
        * 图例是识字区:段色本身在测试里读不出来,而「黄色是缺口」这件事必须能被说出来。
        */}
      <div className="dsh-invest-downloads-coverage-legend" data-testid="downloads-coverage-legend">
        {STATUSES.map((status) => (
          <span key={status} className="dsh-invest-downloads-legend-item" data-status={status}>
            <span className="dsh-invest-downloads-legend-swatch" data-status={status} aria-hidden="true" />
            {t(`downloads.coverage.status.${status}`)}
          </span>
        ))}
      </div>
      <div className="dsh-invest-downloads-coverage-toolbar" data-testid="downloads-coverage-summary">
        <span>
          {t('downloads.coverage.summary', { total: filtered.length, defects: defective.length })}
        </span>
        <Button
          size="sm"
          variant={issuesOnly ? 'primary' : 'outline'}
          data-action="coverage-toggle-issues"
          aria-pressed={issuesOnly}
          onClick={() => { setIssuesOnly((value) => !value); }}
        >
          {issuesOnly ? t('downloads.coverage.showAll') : t('downloads.coverage.showIssues')}
        </Button>
      </div>
      {focused ? (
        <div className="dsh-invest-downloads-filter" data-testid="downloads-coverage-filter">
          <span>
            {focusSeriesId === undefined
              ? t('downloads.coverage.filter', { market: `${focusMarket?.venue ?? ''} · ${focusMarket?.marketType ?? ''}` })
              : t('downloads.coverage.filterSeries', { seriesId: focusSeriesId })}
          </span>
          {onClearFocus === undefined ? null : (
            <Button size="sm" variant="outline" data-action="coverage-clear-filter" onClick={onClearFocus}>
              {t('downloads.coverage.clearFilter')}
            </Button>
          )}
        </div>
      ) : null}
      {groups.length === 0 ? (
        filtered.length > 0 && issuesOnly ? (
          <p className="dsh-invest-downloads-coverage-empty" data-testid="downloads-coverage-all-green">
            {t('downloads.coverage.allGreen')}
          </p>
        ) : (
          <p className="dsh-invest-downloads-coverage-empty" data-testid="downloads-coverage-empty">
            {t('downloads.coverage.empty')}
          </p>
        )
      ) : (
        groups.map((group) => (
          <div key={group.key} className="dsh-invest-downloads-coverage-group" data-market={group.key}>
            <button
              type="button"
              className="dsh-invest-downloads-coverage-market"
              data-action="coverage-market"
              disabled={onOpenStorage === undefined}
              title={t('downloads.coverage.openStorage')}
              onClick={() => { onOpenStorage?.({ venue: group.venue, marketType: group.marketType }); }}
            >
              {group.venue} · {group.marketType}
              <span className="dsh-invest-downloads-coverage-market-count">{group.rows.length}</span>
            </button>
            <ul className="dsh-invest-downloads-coverage-rows">
              {group.rows.map((row) => (
                <li key={row.seriesId}>
                  <CoverageRow t={t} row={row} onOpenIntent={onOpenIntent} onOpenStorage={onOpenStorage} />
                </li>
              ))}
            </ul>
          </div>
        ))
      )}
      {hasMore && onLoadMore !== undefined ? (
        <Button
          variant="outline"
          size="sm"
          data-action="coverage-more"
          disabled={loadingMore}
          onClick={onLoadMore}
        >
          {loadingMore ? t('downloads.loading') : t('downloads.moreSeries')}
        </Button>
      ) : null}
    </section>
  );
}

/** 一行的开关;点开时把详情挂到 body 上,关掉就整体卸载。 */
function CoverageRow({ t, row, onOpenIntent, onOpenStorage }: {
  readonly t: Translate;
  readonly row: SeriesView;
  readonly onOpenIntent?: (intentId: string) => void;
  readonly onOpenStorage?: (market: { readonly venue: string; readonly marketType: string }) => void;
}): ReactElement {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const [open, setOpen] = useState(false);
  useModalLayer(dialogRef, open, () => { setOpen(false); });

  return (
    <>
      <button
        type="button"
        className="dsh-invest-downloads-coverage-row"
        data-testid="downloads-coverage-row"
        data-series-id={row.seriesId}
        data-symbol={row.symbol}
        data-defect={hasDefect(row) ? 'true' : 'false'}
        aria-label={t('downloads.coverage.open', { symbol: displaySymbol(row.symbol), kind: kindLabel(t, row.kind), tf: tfLabel(t, row.tf) })}
        onClick={() => { setOpen(true); }}
      >
        <span className="dsh-invest-downloads-coverage-symbol" title={displaySymbol(row.symbol)}>{displaySymbol(row.symbol)}</span>
        <span className="dsh-invest-downloads-coverage-kind">{kindLabel(t, row.kind)} · {tfLabel(t, row.tf)}</span>
        <SegmentsBar t={t} segments={row.segments} />
      </button>
      {open ? (
        <CoverageModal
          t={t}
          row={row}
          dialogRef={dialogRef}
          onClose={() => { setOpen(false); }}
          onOpenIntent={(intentId) => { setOpen(false); onOpenIntent?.(intentId); }}
          onOpenStorage={onOpenStorage}
        />
      ) : null}
    </>
  );
}

/** 覆盖详情弹窗入参。 */
interface CoverageModalProps {
  readonly t: Translate;
  readonly row: SeriesView;
  readonly dialogRef: Ref<HTMLDivElement>;
  readonly onClose: () => void;
  readonly onOpenIntent?: (intentId: string) => void;
  readonly onOpenStorage?: (market: { readonly venue: string; readonly marketType: string }) => void;
}

/**
 * 覆盖详情:一条序列的全部覆盖段与它的事实(分区/尾段/谁要它/谁被挡)。
 * @param props - 见 {@link CoverageModalProps}。
 * @returns 居中弹窗(portal 到 body)。
 */
function CoverageModal({ t, row, dialogRef, onClose, onOpenIntent, onOpenStorage }: CoverageModalProps): ReactElement {
  const ordered = [...row.segments].sort((left, right) => left.from - right.from);
  const wanted = row.wantedBy.length;
  const blocked = row.blockedBy?.length ?? 0;
  return createPortal(
    (
      <div className="dsh-invest-downloads-modal-backdrop">
        <div
          ref={dialogRef}
          className="dsh-invest-downloads-dialog is-wide"
          role="dialog"
          aria-modal="true"
          aria-label={t('downloads.coverage.detail', { symbol: displaySymbol(row.symbol), kind: kindLabel(t, row.kind), tf: tfLabel(t, row.tf) })}
          data-testid="downloads-coverage-dialog"
        >
          <div className="dsh-invest-downloads-dialog-head">
            <h3 className="dsh-invest-downloads-dialog-title">
              {t('downloads.coverage.detail', { symbol: displaySymbol(row.symbol), kind: kindLabel(t, row.kind), tf: tfLabel(t, row.tf) })}
            </h3>
          </div>
          <div className="dsh-invest-downloads-dialog-body">
            <SegmentsBar t={t} segments={row.segments} />
            <ul className="dsh-invest-downloads-segment-list">
              {ordered.length === 0 ? (
                <li className="dsh-invest-downloads-coverage-empty">{t('downloads.coverage.noSegments')}</li>
              ) : (
                ordered.map((segment) => (
                  <li
                    key={`${segment.from}-${segment.to}-${segment.status}`}
                    className="dsh-invest-downloads-segment-row"
                    data-status={segment.status}
                  >
                    <span className="dsh-invest-downloads-legend-swatch" data-status={segment.status} aria-hidden="true" />
                    <span className="dsh-invest-downloads-segment-range">
                      {formatDay(segment.from)} – {formatDay(segment.to)}
                    </span>
                    <span className="dsh-invest-downloads-segment-reason">
                      {t(`downloads.coverage.status.${segment.status}`)}
                      {segment.reason === undefined ? '' : ` · ${t('downloads.coverage.segment.reason', { reason: segment.reason })}`}
                    </span>
                  </li>
                ))
              )}
            </ul>
            <Button
              size="sm"
              variant="ghost"
              data-testid="downloads-coverage-facts"
              data-action="coverage-facts-storage"
              onClick={() => { onOpenStorage?.({ venue: row.venue, marketType: row.marketType }); }}
            >
              {t('downloads.coverage.parts', { parts: row.parts, tail: row.tailRows })}
            </Button>
            <p className="dsh-invest-downloads-dialog-hint">
              {t('downloads.coverage.wantedBy', { count: wanted })}
            </p>
            {wanted === 0 ? null : (
              <div className="dsh-invest-downloads-intent-links">
                {row.wantedBy.map((want) => (
                  <Button
                    key={want.intentId}
                    size="sm"
                    variant="outline"
                    data-action="coverage-intent"
                    data-intent-id={want.intentId}
                    title={t('downloads.coverage.openIntent', { intentId: want.intentId })}
                    onClick={() => { onOpenIntent?.(want.intentId); }}
                  >
                    {want.intentId}
                  </Button>
                ))}
              </div>
            )}
            {blocked === 0 ? null : (
              <p className="dsh-invest-downloads-dialog-hint" data-testid="downloads-coverage-blocked">
                {t('downloads.coverage.blockedBy', { count: blocked })}
              </p>
            )}
            {row.lastTs === undefined ? null : (
              <p className="dsh-invest-downloads-dialog-hint">{t('downloads.coverage.last', { date: formatDay(row.lastTs) })}</p>
            )}
          </div>
          <div className="dsh-invest-downloads-dialog-foot">
            <Button size="sm" variant="outline" data-action="coverage-close" onClick={onClose}>
              {t('downloads.coverage.close')}
            </Button>
          </div>
        </div>
      </div>
    ),
    document.body,
  );
}
