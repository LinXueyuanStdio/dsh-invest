/**
 * 「账户权益」表的行模型：字段取值、分组与排序。
 *
 * 只消费会话视图与宿主账户汇总里已有的字段；快照没报的字段留成 undefined，
 * 不补 0 —— 缺失的保证金/风险率不等于 0。
 */
import type { ExecutorSessionView, ExecutorView, PortfolioSlice } from 'dsh-invest-executor-api';
import type { Translate } from './i18n.ts';
import { executorLabel, executorName, kindLabel, modeLabel } from './labels.ts';

/** 每个账户由宿主读到的账户汇总；缺失时回退到 view 里的投影。 */
export interface TradeAccountStat {
  readonly equity: number;
  readonly pnl: number;
  readonly dayPnl?: number;
  readonly positionsValue: number;
  readonly cash?: number;
  readonly availableCash?: number;
  readonly buyingPower?: number;
  readonly frozenCash?: number;
  readonly realizedPnl?: number;
  readonly margin?: number;
  readonly maintenanceMargin?: number;
  readonly riskRatio?: number;
  readonly startingEquity?: number;
}

export type LedgerField =
  | 'equity'
  | 'cash'
  | 'available'
  | 'buyingPower'
  | 'frozen'
  | 'positions'
  | 'pnl'
  | 'dayPnl'
  | 'realized'
  | 'margin'
  | 'maintenance'
  | 'riskRatio';

export type LedgerSortKey = 'account' | LedgerField;
export type LedgerGroupBy = 'none' | 'executor' | 'kind' | 'venue' | 'currency' | 'mode';
export type LedgerSortDir = 'asc' | 'desc';

export interface LedgerSort {
  readonly key: LedgerSortKey;
  readonly dir: LedgerSortDir;
}

export interface LedgerColumn {
  readonly field: LedgerField;
  readonly labelKey: string;
}

/** 列的顺序即表头顺序；分组菜单的顺序即这里的顺序。 */
export const LEDGER_COLUMNS: readonly LedgerColumn[] = [
  { field: 'equity', labelKey: 'executor.trade.accountEquity' },
  { field: 'cash', labelKey: 'executor.trade.accountCash' },
  { field: 'available', labelKey: 'executor.trade.accountAvailable' },
  { field: 'buyingPower', labelKey: 'executor.trade.accountBuyingPower' },
  { field: 'frozen', labelKey: 'executor.trade.accountFrozen' },
  { field: 'positions', labelKey: 'executor.trade.accountPositions' },
  { field: 'pnl', labelKey: 'executor.trade.accountPnl' },
  { field: 'dayPnl', labelKey: 'executor.trade.accountDayPnl' },
  { field: 'realized', labelKey: 'executor.trade.accountRealized' },
  { field: 'margin', labelKey: 'executor.trade.accountMargin' },
  { field: 'maintenance', labelKey: 'executor.trade.accountMaintenance' },
  { field: 'riskRatio', labelKey: 'executor.trade.accountRiskRatio' },
];

export const LEDGER_GROUP_OPTIONS: readonly LedgerGroupBy[] = ['none', 'executor', 'kind', 'venue', 'currency', 'mode'];

export interface LedgerRow {
  readonly key: string;
  readonly slice: PortfolioSlice;
  readonly executor: ExecutorView | undefined;
  /** 执行器名（按品种翻译）。 */
  readonly label: string;
  /** 账户副标题：模拟盘名或账户 id，加币种。 */
  readonly sub: string;
  /** 点击账户列头时的排序键。 */
  readonly sortName: string;
  readonly values: Readonly<Record<LedgerField, number | undefined>>;
}

export interface LedgerGroup {
  readonly key: string;
  readonly label: string;
  readonly rows: readonly LedgerRow[];
  /** 同一币种且都报过权益的组才有合计值；混币种不求和。 */
  readonly totalEquity: number | undefined;
}

/** 十进制字符串转数字；空值与 NaN 都是缺席。 */
export function numeric(value: string | null | undefined): number | undefined {
  if (value === null || value === undefined || value === '') return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function executorOf(view: ExecutorSessionView, slice: PortfolioSlice): ExecutorView | undefined {
  return view.executors.find((entry) => entry.executorId === slice.executorId && entry.accountId === slice.accountId);
}

export function buildLedgerRows(args: {
  readonly view: ExecutorSessionView;
  readonly slices: readonly PortfolioSlice[];
  readonly tradeStats?: Readonly<Record<string, TradeAccountStat>>;
  readonly t: Translate;
}): LedgerRow[] {
  const { view, slices, tradeStats, t } = args;
  return slices.map((slice) => {
    const executor = executorOf(view, slice);
    const stat = tradeStats?.[slice.accountId];
    const label = executor === undefined ? executorName(slice.executorId) : executorLabel(t, executor);
    const sub = `${slice.mode === 'paper' ? t('executor.mode.paper') : slice.accountId} · ${slice.currency ?? t('executor.currency.unknown')}`;
    const values: Record<LedgerField, number | undefined> = {
      equity: stat?.equity ?? numeric(slice.equity),
      cash: stat?.cash,
      available: stat?.availableCash,
      buyingPower: stat?.buyingPower,
      frozen: stat?.frozenCash,
      positions: stat?.positionsValue ?? numeric(slice.exposure),
      pnl: stat === undefined ? numeric(slice.unrealizedPnl) : stat.pnl,
      dayPnl: stat?.dayPnl,
      realized: stat?.realizedPnl,
      margin: stat?.margin,
      maintenance: stat?.maintenanceMargin,
      riskRatio: stat?.riskRatio,
    };
    return {
      key: `${slice.executorId}-${slice.accountId}`,
      slice,
      executor,
      label,
      sub,
      sortName: `${label} ${sub}`,
      values,
    };
  });
}

/** 列只在至少一行有值时出现；权益列是这张表的主题，始终保留。 */
export function ledgerColumnsOf(rows: readonly LedgerRow[]): readonly LedgerColumn[] {
  return LEDGER_COLUMNS.filter((column) => column.field === 'equity' || rows.some((row) => row.values[column.field] !== undefined));
}

export function defaultLedgerSortDir(key: LedgerSortKey): LedgerSortDir {
  return key === 'account' ? 'asc' : 'desc';
}

function compareValues(left: number | string, right: number | string): number {
  if (typeof left === 'number' && typeof right === 'number') return left - right;
  return String(left).localeCompare(String(right));
}

export function sortLedgerRows(rows: readonly LedgerRow[], sort: LedgerSort | undefined): readonly LedgerRow[] {
  if (sort === undefined) return [...rows];
  const sign = sort.dir === 'asc' ? 1 : -1;
  return rows
    .map((row, index) => ({ row, index }))
    .sort((left, right) => {
      const leftValue = sort.key === 'account' ? left.row.sortName : left.row.values[sort.key];
      const rightValue = sort.key === 'account' ? right.row.sortName : right.row.values[sort.key];
      if (leftValue === undefined && rightValue === undefined) return left.index - right.index;
      if (leftValue === undefined) return 1;
      if (rightValue === undefined) return -1;
      return compareValues(leftValue, rightValue) * sign || left.index - right.index;
    })
    .map((entry) => entry.row);
}

function groupOf(row: LedgerRow, groupBy: Exclude<LedgerGroupBy, 'none'>, t: Translate): { key: string; label: string } {
  switch (groupBy) {
    case 'executor':
      return { key: `executor:${row.slice.executorId}`, label: row.label };
    case 'kind': {
      const kind = row.executor?.kind;
      return { key: `kind:${kind ?? ''}`, label: kind === undefined ? t('executor.dash') : kindLabel(t, kind) };
    }
    case 'venue': {
      const venue = row.executor?.venue;
      return { key: `venue:${venue ?? ''}`, label: venue === undefined || venue === '' ? t('executor.dash') : venue };
    }
    case 'currency':
      return { key: `currency:${row.slice.currency ?? ''}`, label: row.slice.currency ?? t('executor.currency.unknown') };
    case 'mode':
      return { key: `mode:${row.slice.mode}`, label: modeLabel(t, row.slice.mode) };
  }
}

function groupTotalOf(rows: readonly LedgerRow[]): number | undefined {
  const first = rows[0];
  if (first === undefined || rows.length < 2) return undefined;
  const currency = first.slice.currency;
  if (currency === null) return undefined;
  if (!rows.every((row) => row.slice.currency === currency)) return undefined;
  let total = 0;
  for (const row of rows) {
    const equity = row.values.equity;
    if (equity === undefined) return undefined;
    total += equity;
  }
  return total;
}

export function groupLedgerRows(
  rows: readonly LedgerRow[],
  groupBy: LedgerGroupBy,
  t: Translate,
): readonly LedgerGroup[] {
  if (groupBy === 'none') {
    return [{ key: 'all', label: '', rows, totalEquity: undefined }];
  }
  const groups = new Map<string, { key: string; label: string; rows: LedgerRow[] }>();
  for (const row of rows) {
    const group = groupOf(row, groupBy, t);
    const existing = groups.get(group.key);
    if (existing === undefined) groups.set(group.key, { ...group, rows: [row] });
    else existing.rows.push(row);
  }
  return [...groups.values()].map((group) => ({ ...group, totalEquity: groupTotalOf(group.rows) }));
}
