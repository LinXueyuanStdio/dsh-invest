import type { ExecutorSessionView, FillView, OrderView } from 'dsh-invest-executor-api';
import type { ReactElement } from 'react';

export type RecordKind = 'orders' | 'fills';
export interface RecordFilters {
  readonly status?: string;
  readonly side?: string;
  readonly symbol?: string;
  readonly date?: string;
  readonly liquidity?: string;
}

function matchesCommon(value: { readonly instrument?: string; readonly accountId: string; readonly time?: number }, filters: RecordFilters, accounts?: readonly string[]): boolean {
  if (accounts !== undefined && accounts.length > 0 && !accounts.includes(value.accountId)) return false;
  if (filters.symbol !== undefined && filters.symbol !== '' && value.instrument !== filters.symbol) return false;
  if (filters.date !== undefined && filters.date !== '' && value.time !== undefined) {
    if (new Date(value.time).toISOString().slice(0, 10) !== filters.date) return false;
  }
  return true;
}

export function filterOrders(rows: readonly OrderView[], filters: RecordFilters, visibleAccountIds?: readonly string[]): readonly OrderView[] {
  return rows.filter((row) => matchesCommon(row, filters, visibleAccountIds)
    && (filters.status === undefined || filters.status === '' || row.status === filters.status));
}

export function filterFills(rows: readonly FillView[], filters: RecordFilters, visibleAccountIds?: readonly string[]): readonly FillView[] {
  return rows.filter((row) => matchesCommon(row, filters, visibleAccountIds));
}

export interface RecordsViewProps {
  readonly view: ExecutorSessionView;
  readonly kind: RecordKind;
  readonly filters: RecordFilters;
  onFilters(filters: RecordFilters): void;
  readonly visibleAccountIds?: readonly string[];
}

const ORDER_FILTERS = ['status', 'side', 'symbol', 'date'] as const;
const FILL_FILTERS = ['liquidity', 'side', 'symbol', 'date'] as const;

export function RecordsView({ view, kind, filters, onFilters, visibleAccountIds }: RecordsViewProps): ReactElement {
  const keys = kind === 'orders' ? ORDER_FILTERS : FILL_FILTERS;
  const rows = kind === 'orders' ? filterOrders(view.orders, filters, visibleAccountIds) : filterFills(view.fills, filters, visibleAccountIds);
  return (
    <section className="dsh-invest-executor-session-records" data-records={kind}>
      <div className="dsh-invest-executor-session-records-filters">
        {keys.map((key) => (
          <select key={key} data-filter={key} value={filters[key] ?? ''} onChange={(event) => onFilters({ ...filters, [key]: event.target.value })}>
            <option value="">全部</option>
          </select>
        ))}
      </div>
      <ul>
        {rows.map((row) => (
          <li key={'clientOrderId' in row ? row.clientOrderId : row.fillId} data-record-row>
            {'clientOrderId' in row ? (
              <>
                <span>{row.clientOrderId}</span><span>{row.instrument ?? '—'}</span><span>{row.qty} @ {row.price}</span><span>{row.status}</span>
              </>
            ) : (
              <>
                <span>{row.fillId}</span><span>{row.qty} @ {row.price}</span><span>{row.fee ?? '—'}</span><span>{row.source}</span>
              </>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
