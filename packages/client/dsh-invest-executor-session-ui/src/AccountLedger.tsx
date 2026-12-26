import { useState, type ReactElement } from 'react';
import { Menu } from '@deepseek-ai/dsh-client-ui-primitives';
import type { ExecutorSessionView, PortfolioSlice } from 'dsh-invest-executor-api';
import {
  LEDGER_GROUP_OPTIONS,
  buildLedgerRows,
  defaultLedgerSortDir,
  groupLedgerRows,
  ledgerColumnsOf,
  sortLedgerRows,
  type LedgerColumn,
  type LedgerField,
  type LedgerGroupBy,
  type LedgerRow,
  type LedgerSort,
  type LedgerSortKey,
  type TradeAccountStat,
} from './account-ledger.ts';
import type { Translate } from './i18n.ts';
import { money } from './i18n.ts';

/** 分组选项 → 文案 key。 */
const GROUP_LABEL_KEYS: Readonly<Record<LedgerGroupBy, string>> = {
  none: 'executor.trade.ledgerGroup.none',
  executor: 'executor.trade.ledgerGroup.executor',
  kind: 'executor.trade.ledgerGroup.kind',
  venue: 'executor.trade.ledgerGroup.venue',
  currency: 'executor.trade.ledgerGroup.currency',
  mode: 'executor.trade.ledgerGroup.mode',
};

/** 指标列的数据钩子；沿用旧账本行上的 `data-account-*` 名字。 */
const CELL_DATA_ATTR: Readonly<Record<LedgerField, string>> = {
  equity: 'data-account-equity',
  cash: 'data-account-cash',
  available: 'data-account-available',
  buyingPower: 'data-account-buying-power',
  frozen: 'data-account-frozen',
  positions: 'data-account-positions',
  pnl: 'data-account-pnl',
  dayPnl: 'data-account-day-pnl',
  realized: 'data-account-realized',
  margin: 'data-account-margin',
  maintenance: 'data-account-maintenance',
  riskRatio: 'data-account-risk-ratio',
};

type AriaSort = 'none' | 'ascending' | 'descending';

type Tone = 'up' | 'down';

function signedAmount(t: Translate, value: number): string {
  return `${value > 0 ? '+' : ''}${money(t, value)}`;
}

function cellText(t: Translate, row: LedgerRow, column: LedgerColumn): string {
  const value = row.values[column.field];
  switch (column.field) {
    case 'pnl':
    case 'dayPnl':
    case 'realized':
      return value === undefined ? t('executor.dash') : signedAmount(t, value);
    case 'riskRatio':
      return value === undefined ? t('executor.dash') : String(value);
    default:
      return money(t, value);
  }
}

function toneOf(field: LedgerField, value: number | undefined): Tone | undefined {
  if (field !== 'pnl' && field !== 'dayPnl' && field !== 'realized') return undefined;
  if (value === undefined || value === 0) return undefined;
  return value < 0 ? 'down' : 'up';
}

function sortKeyOf(ariaSort: AriaSort, direction: LedgerSort['dir'] | undefined): ReactElement | null {
  if (ariaSort === 'none' || direction === undefined) return <span className="dsh-invest-executor-session-ledger-sort-arrow" aria-hidden="true" />;
  return (
    <span className="dsh-invest-executor-session-ledger-sort-arrow" data-dir={direction} aria-hidden="true">
      {direction === 'asc' ? '▲' : '▼'}
    </span>
  );
}

export interface AccountLedgerProps {
  readonly t: Translate;
  readonly view: ExecutorSessionView;
  readonly slices: readonly PortfolioSlice[];
  readonly tradeStats?: Readonly<Record<string, TradeAccountStat>>;
  onDownloadTransactions?(): void;
  onDownloadPositions?(): void;
}

/**
 * 交易详情的账户权益表。
 *
 * 列头点击排序；分组只是把同一张表按维度切开。横滑区域自己有横向滚动，
 * 首列账户固定，窄面板里不会把列压碎。
 */
export function AccountLedger({
  t,
  view,
  slices,
  tradeStats,
  onDownloadTransactions,
  onDownloadPositions,
}: AccountLedgerProps): ReactElement {
  const [groupBy, setGroupBy] = useState<LedgerGroupBy>('none');
  const [groupOpen, setGroupOpen] = useState(false);
  const [sort, setSort] = useState<LedgerSort | undefined>(undefined);

  const rows = buildLedgerRows({ view, slices, tradeStats, t });
  const columns = ledgerColumnsOf(rows);
  const ordered = sortLedgerRows(rows, sort);
  const groups = groupLedgerRows(ordered, groupBy, t);
  const hasExports = onDownloadTransactions !== undefined || onDownloadPositions !== undefined;

  const ariaSortOf = (key: LedgerSortKey): AriaSort =>
    sort?.key === key ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none';

  const onSort = (key: LedgerSortKey): void => {
    setSort((current) => {
      if (current?.key !== key) return { key, dir: defaultLedgerSortDir(key) };
      return { key, dir: current.dir === 'asc' ? 'desc' : 'asc' };
    });
  };

  return (
    <section className="dsh-invest-executor-session-account-ledger" data-account-ledger>
      <div className="dsh-invest-executor-session-account-ledger-head">
        <h3>
          {t('executor.trade.accountLedger')}
          <span className="dsh-invest-executor-session-account-ledger-count" data-ledger-count>
            {t(slices.length === 1 ? 'executor.trade.ledgerGroupCountOne' : 'executor.trade.ledgerGroupCountOther', { count: slices.length })}
          </span>
        </h3>
        <span className="dsh-invest-executor-session-account-ledger-tools">
          {slices.length === 0 ? null : (
            <Menu
              open={groupOpen}
              portal
              align="end"
              listClassName="dsh-invest-executor-session-filter-menu"
              anchor={(
                <button
                  className="dsh-invest-executor-session-ledger-group-trigger"
                  type="button"
                  data-ledger-group-trigger
                  data-grouped={groupBy === 'none' ? undefined : 'true'}
                  aria-haspopup="menu"
                  aria-expanded={groupOpen}
                  onClick={() => setGroupOpen((open) => !open)}
                >
                  <span>{t('executor.trade.ledgerGroup')}</span>
                  <b>{t(GROUP_LABEL_KEYS[groupBy])}</b>
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                    <path d="m6 9 6 6 6-6" />
                  </svg>
                </button>
              )}
              onClose={() => setGroupOpen(false)}
            >
              <div className="dsh-invest-executor-session-menu-body" role="group" aria-label={t('executor.trade.ledgerGroupMenu')}>
                <div className="dsh-invest-executor-session-menu-title">
                  <span>{t('executor.trade.ledgerGroup')}</span>
                </div>
                {LEDGER_GROUP_OPTIONS.map((option) => (
                  <button
                    key={option}
                    className="dsh-invest-executor-session-filter-option"
                    type="button"
                    role="menuitem"
                    data-ledger-group-option={option}
                    data-selected={groupBy === option ? 'true' : undefined}
                    aria-pressed={groupBy === option}
                    onClick={() => { setGroupBy(option); setGroupOpen(false); }}
                  >
                    {t(GROUP_LABEL_KEYS[option])}
                  </button>
                ))}
              </div>
            </Menu>
          )}
          {hasExports ? (
            <span className="dsh-invest-executor-session-trade-exports" data-trade-exports>
              {onDownloadTransactions === undefined ? null : (
                <button type="button" data-trade-download="transactions" title={t('executor.trade.downloadTransactions')} onClick={onDownloadTransactions}>
                  {t('executor.trade.exportTransactions')}
                </button>
              )}
              {onDownloadPositions === undefined ? null : (
                <button type="button" data-trade-download="positions" title={t('executor.trade.downloadPositions')} onClick={onDownloadPositions}>
                  {t('executor.trade.exportPositions')}
                </button>
              )}
            </span>
          ) : null}
        </span>
      </div>
      {slices.length === 0 ? (
        <p className="dsh-invest-executor-session-account-empty">{t('executor.trade.accountEmpty')}</p>
      ) : (
        <div
          className="dsh-invest-executor-session-ledger-scroll"
          data-account-ledger-scroll
          role="region"
          aria-label={t('executor.trade.accountLedgerTable')}
          tabIndex={0}
        >
          <table className="dsh-invest-executor-session-ledger-table" data-account-ledger-table>
            <thead>
              <tr>
                <th scope="col" data-ledger-account-col aria-sort={ariaSortOf('account')}>
                  <button
                    className="dsh-invest-executor-session-ledger-sort"
                    type="button"
                    data-ledger-sort="account"
                    aria-label={t('executor.trade.ledgerSortBy', { label: t('executor.trade.accountColumn') })}
                    onClick={() => onSort('account')}
                  >
                    <span>{t('executor.trade.accountColumn')}</span>
                    {sortKeyOf(ariaSortOf('account'), sort?.key === 'account' ? sort.dir : undefined)}
                  </button>
                </th>
                {columns.map((column) => {
                  const ariaSort = ariaSortOf(column.field);
                  return (
                    <th key={column.field} scope="col" data-ledger-col={column.field} aria-sort={ariaSort}>
                      <button
                        className="dsh-invest-executor-session-ledger-sort"
                        type="button"
                        data-ledger-sort={column.field}
                        aria-label={t('executor.trade.ledgerSortBy', { label: t(column.labelKey) })}
                        onClick={() => onSort(column.field)}
                      >
                        <span>{t(column.labelKey)}</span>
                        {sortKeyOf(ariaSort, sort?.key === column.field ? sort.dir : undefined)}
                      </button>
                    </th>
                  );
                })}
              </tr>
            </thead>
            {groups.map((group) => (
              <tbody key={group.key}>
                {groupBy === 'none' ? null : (
                  <tr className="dsh-invest-executor-session-ledger-group-row" data-ledger-group-row={group.key}>
                    <th scope="colgroup" colSpan={columns.length + 1}>
                      <span className="dsh-invest-executor-session-ledger-group-label">{group.label}</span>
                      <span className="dsh-invest-executor-session-ledger-group-count">
                        {t(group.rows.length === 1 ? 'executor.trade.ledgerGroupCountOne' : 'executor.trade.ledgerGroupCountOther', { count: group.rows.length })}
                      </span>
                      {group.totalEquity === undefined ? null : (
                        <span className="dsh-invest-executor-session-ledger-group-total" data-ledger-group-total>
                          {t('executor.trade.accountEquity')} {money(t, group.totalEquity)}
                        </span>
                      )}
                    </th>
                  </tr>
                )}
                {group.rows.map((row) => (
                  <tr key={row.key} data-account-slice data-account-key={row.key}>
                    <th scope="row" data-ledger-account-col>
                      <span className="dsh-invest-executor-session-ledger-account-copy">
                        <b>{row.label}</b>
                        <span>{row.sub}</span>
                      </span>
                    </th>
                    {columns.map((column) => {
                      const value = row.values[column.field];
                      const tone = toneOf(column.field, value);
                      return (
                        <td
                          key={column.field}
                          className={tone === undefined
                            ? 'dsh-invest-executor-session-ledger-cell'
                            : `dsh-invest-executor-session-ledger-cell dsh-invest-executor-session-trade-${tone}`}
                          data-ledger-cell={column.field}
                          {...{ [CELL_DATA_ATTR[column.field]]: '' }}
                        >
                          {cellText(t, row, column)}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            ))}
          </table>
        </div>
      )}
    </section>
  );
}
