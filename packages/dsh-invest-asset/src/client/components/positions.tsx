/**
 * 持仓账目。
 *
 * 四列:标的(含方向与数量/均价/现价副行)、市值、权重、未实现。数量与价格从列里
 * 降到副行,是为了在约 600px 的面板里保住可读性;窄档整行改成卡片式排布,字段一个不少。
 *
 * @module dsh-invest-asset/client/components/positions
 */

import type { ReactElement } from 'react';
import type { AssetPortfolio } from '../api.ts';
import {
  formatMoney,
  formatPct,
  formatPrice,
  formatQty,
  formatShare,
  formatSignedMoney,
} from '../format.ts';
import type { Translate } from '../i18n.ts';
import {
  positionRowsOf,
  visiblePositionRows,
  type AssetPositionRow,
  type PositionSide,
  type PositionSort,
} from '../model.ts';
import { toneClass } from './shared.tsx';

/** 持仓表 props。 */
export interface PositionsTableProps {
  readonly view: AssetPortfolio;
  readonly t: Translate;
  readonly sort: PositionSort;
  readonly side: PositionSide;
  readonly onSort: (sort: PositionSort) => void;
  readonly onSide: (side: PositionSide) => void;
  readonly onOpenInstrument?: (instrumentId: string) => void;
}

/** 排序/筛选的一组。 */
interface ToolbarProps {
  readonly t: Translate;
  readonly total: number;
  readonly visible: number;
  readonly sort: PositionSort;
  readonly side: PositionSide;
  readonly onSort: (sort: PositionSort) => void;
  readonly onSide: (side: PositionSide) => void;
}

/**
 * 持仓工具条:排序两档、方向三档。
 *
 * 筛选只作用于这张表 —— hero 与构成带始终是整本账,不该被一个表格镜头改写。
 * @param props - 见 {@link ToolbarProps}。
 * @returns 工具条。
 */
function Toolbar(props: ToolbarProps): ReactElement {
  const { t, total, visible, sort, side, onSort, onSide } = props;
  const filtered = side !== 'all';
  const sides: readonly PositionSide[] = ['all', 'long', 'short'];
  const sideLabel: Record<PositionSide, string> = {
    all: t('asset.positions.sideAll'),
    long: t('asset.side.long'),
    short: t('asset.side.short'),
  };
  return (
    <div className="dsh-invest-asset-positions-head">
      <span className="dsh-invest-asset-positions-title">
        {t('asset.positions.title')}
        <span className="dsh-invest-asset-positions-count">
          {filtered ? t('asset.positions.countFiltered', { n: visible, total }) : total}
        </span>
      </span>
      <div className="dsh-invest-asset-positions-tools">
        <span className="dsh-invest-asset-positions-label">{t('asset.positions.sort')}</span>
        <div className="dsh-invest-asset-segment" role="group" aria-label={t('asset.positions.sortBy')}>
          <button
            type="button"
            className="dsh-invest-asset-segment-btn"
            aria-pressed={sort === 'exposure'}
            onClick={() => { onSort('exposure'); }}
          >
            {t('asset.positions.sortExposure')}
          </button>
          <button
            type="button"
            className="dsh-invest-asset-segment-btn"
            aria-pressed={sort === 'pnl'}
            onClick={() => { onSort('pnl'); }}
          >
            {t('asset.positions.sortPnl')}
          </button>
        </div>
        <div className="dsh-invest-asset-segment" role="group" aria-label={t('asset.positions.sideBy')}>
          {sides.map((one) => (
            <button
              key={one}
              type="button"
              className="dsh-invest-asset-segment-btn"
              aria-pressed={side === one}
              onClick={() => { onSide(one); }}
            >
              {sideLabel[one]}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

/** 方向标签。 */
function sideOf(row: AssetPositionRow, t: Translate): string {
  if (row.side === 'long') return t('asset.side.long');
  if (row.side === 'short') return t('asset.side.short');
  return t('asset.side.flat');
}

/** 权重条宽度:按权益计价时权重会超过 1,条子只画到 100%。 */
function barWidth(weight: number): string {
  const pct = Math.min(Math.abs(weight) * 100, 100);
  return `${Math.max(0, pct)}%`;
}

/** 权重的百分数:小于 10% 时留一位小数,否则四舍五入到整数。 */
function weightText(weight: number): string {
  return formatShare(weight, Math.abs(weight) < 0.1 ? 1 : 0);
}

/**
 * 持仓表。
 * @param props - 见 {@link PositionsTableProps}。
 * @returns 表格。
 */
export function PositionsTable(props: PositionsTableProps): ReactElement {
  const { view, t, sort, side, onSort, onSide, onOpenInstrument } = props;
  const total = positionRowsOf(view).length;
  const rows = visiblePositionRows(view, sort, side);
  return (
    <>
      {total === 0 ? null : (
        <Toolbar
          t={t}
          total={total}
          visible={rows.length}
          sort={sort}
          side={side}
          onSort={onSort}
          onSide={onSide}
        />
      )}
      <div className="dsh-invest-asset-table-wrap">
        <table className="dsh-invest-asset-table">
          <thead>
            <tr>
              <th>{t('asset.col.instrument')}</th>
              <th className="dsh-invest-asset-num">{t('asset.col.notional')}</th>
              <th className="dsh-invest-asset-num">{t('asset.col.weight')}</th>
              <th className="dsh-invest-asset-num">{t('asset.col.unrealized')}</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td className="dsh-invest-asset-empty-row" colSpan={4}>
                  {total === 0 ? t('asset.positions.empty') : t('asset.positions.filteredEmpty')}
                </td>
              </tr>
            ) : rows.map((row) => (
              <tr className="dsh-invest-asset-position" key={row.instrumentId}>
                <td className="dsh-invest-asset-cell-symbol">
                  <span className="dsh-invest-asset-symbol-line">
                    {onOpenInstrument === undefined ? (
                      <span className="dsh-invest-asset-symbol">{row.instrumentId}</span>
                    ) : (
                      <button
                        type="button"
                        className="dsh-invest-asset-symbol dsh-invest-asset-symbol-button"
                        title={t('asset.col.instrument')}
                        onClick={() => { onOpenInstrument(row.instrumentId); }}
                      >
                        {row.instrumentId}
                      </button>
                    )}
                    <span className={`dsh-invest-asset-side is-${row.side}`}>{sideOf(row, t)}</span>
                  </span>
                  <span className="dsh-invest-asset-position-meta">
                    {t('asset.positions.qtyAvg', { qty: formatQty(row.qty), avg: formatPrice(row.avgPrice) })}
                    <span className="dsh-invest-asset-position-mark">
                      {t('asset.positions.mark', { price: formatPrice(row.markPrice) })}
                    </span>
                  </span>
                </td>
                <td className="dsh-invest-asset-num" data-label={t('asset.col.notional')}>
                  {formatMoney(row.notional)}
                </td>
                <td className="dsh-invest-asset-num dsh-invest-asset-cell-weight" data-label={t('asset.col.weight')}>
                  <span className="dsh-invest-asset-weight-bar" aria-hidden="true">
                    <span
                      className={`dsh-invest-asset-weight-fill is-${row.side}`}
                      style={{ width: barWidth(row.weight) }}
                    />
                  </span>
                  <span className="dsh-invest-asset-weight-value">{weightText(row.weight)}</span>
                </td>
                <td
                  className={`dsh-invest-asset-num ${toneClass(row.unrealizedPnl)}`}
                  data-label={t('asset.col.unrealized')}
                >
                  {formatSignedMoney(row.unrealizedPnl)}
                  {row.pnlPct === undefined ? null : (
                    <span className="dsh-invest-asset-position-pct">{formatPct(row.pnlPct)}</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
