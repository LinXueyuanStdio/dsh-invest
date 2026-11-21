import { Menu } from '@deepseek-ai/dsh-client-ui-primitives';
import type { ExecutorSessionView, FillView, OrderView } from 'dsh-invest-executor-api';
import { useState, type ReactElement } from 'react';
import { executorLabel, executorName, fillSourceLabel, modeLabel, orderStatusLabel } from './labels.ts';

export type RecordKind = 'orders' | 'fills';
export interface RecordFilters {
  readonly status?: string;
  readonly side?: string;
  readonly symbol?: string;
  readonly date?: string;
  readonly liquidity?: string;
  readonly executor?: string;
}

function matchesCommon(
  value: { readonly instrument?: string; readonly accountId: string; readonly executorId: string; readonly time?: number },
  filters: RecordFilters,
  accounts?: readonly string[],
): boolean {
  if (accounts !== undefined && accounts.length > 0 && !accounts.includes(value.accountId)) return false;
  if (filters.executor !== undefined && filters.executor !== '' && value.executorId !== filters.executor) return false;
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
  return rows.filter((row) => matchesCommon(row, filters, visibleAccountIds)
    && (filters.liquidity === undefined || filters.liquidity === '' || row.source === filters.liquidity));
}

export interface RecordsViewProps {
  readonly view: ExecutorSessionView;
  readonly kind: RecordKind;
  readonly filters: RecordFilters;
  onFilters(filters: RecordFilters): void;
  readonly visibleAccountIds?: readonly string[];
}

const ORDER_FILTERS = ['status', 'symbol', 'executor', 'date'] as const;
const FILL_FILTERS = ['liquidity', 'symbol', 'executor', 'date'] as const;

const FILTER_LABEL: Readonly<Record<string, string>> = {
  status: '状态', side: '方向', symbol: '标的', date: '日期', liquidity: '来源', executor: '执行器',
};

function dateOf(time: number | undefined): string | undefined {
  return time === undefined ? undefined : new Date(time).toISOString().slice(0, 10);
}

function displayValue(key: string, value: string | undefined, view: ExecutorSessionView): string {
  if (value === undefined || value === '') return '全部';
  if (key === 'status') return orderStatusLabel(value);
  if (key === 'liquidity') return fillSourceLabel(value);
  if (key === 'executor') {
    const executor = view.executors.find((entry) => entry.executorId === value);
    return executor === undefined ? executorName(value) : executorLabel(executor);
  }
  return value;
}

export function RecordsView({ view, kind, filters, onFilters, visibleAccountIds }: RecordsViewProps): ReactElement {
  const keys = kind === 'orders' ? ORDER_FILTERS : FILL_FILTERS;
  const rows = kind === 'orders' ? filterOrders(view.orders, filters, visibleAccountIds) : filterFills(view.fills, filters, visibleAccountIds);
  const [open, setOpen] = useState<string | undefined>(undefined);
  const optionsOf = (key: string): readonly string[] => {
    const values = new Set<string>();
    const push = (value: string | undefined): void => { if (value !== undefined && value !== '') values.add(value); };
    if (kind === 'orders') {
      for (const row of view.orders) {
        if (key === 'status') push(row.status);
        if (key === 'symbol') push(row.instrument);
        if (key === 'executor') push(row.executorId);
        if (key === 'date') push(dateOf(row.time));
      }
    } else {
      for (const row of view.fills) {
        if (key === 'symbol') push(row.orderId);
        if (key === 'liquidity') push(row.source);
        if (key === 'executor') push(row.executorId);
        if (key === 'date') push(dateOf(row.time));
      }
    }
    return [...values];
  };
  return (
    <section className="dsh-invest-executor-session-pane dsh-invest-executor-session-records" data-records={kind}>
      <div className="dsh-invest-executor-session-record-head">
        <h2>{kind === 'orders' ? '订单历史' : '成交历史'}</h2>
        <span>{rows.length} 笔</span>
        <div className="dsh-invest-executor-session-filters">
          {keys.map((key) => (
            <Menu
              key={key}
              open={open === key}
              portal
              align="end"
              listClassName="dsh-invest-executor-session-filter-menu"
              anchor={(
                <button
                  className="dsh-invest-executor-session-filter"
                  type="button"
                  data-filter={key}
                  aria-expanded={open === key}
                  aria-haspopup="menu"
                  onClick={() => setOpen(open === key ? undefined : key)}
                >
                  <span>{FILTER_LABEL[key] ?? key}</span>
                  <b>{displayValue(key, filters[key], view)}</b>
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
                </button>
              )}
              onClose={() => setOpen(undefined)}
            >
              <div className="dsh-invest-executor-session-menu-body" role="group" aria-label={`筛选${FILTER_LABEL[key] ?? key}`}>
                <div className="dsh-invest-executor-session-menu-title">
                  <span>{FILTER_LABEL[key] ?? key}</span>
                  <small>{kind === 'orders' ? '订单历史' : '成交历史'}</small>
                </div>
                <button className="dsh-invest-executor-session-filter-option" type="button" data-filter-option="" onClick={() => { onFilters({ ...filters, [key]: '' }); setOpen(undefined); }}>全部</button>
                {optionsOf(key).map((value) => (
                  <button
                    key={value}
                    className="dsh-invest-executor-session-filter-option"
                    type="button"
                    data-filter-option={value}
                    onClick={() => { onFilters({ ...filters, [key]: value }); setOpen(undefined); }}
                  >
                    {displayValue(key, value, view)}
                  </button>
                ))}
              </div>
            </Menu>
          ))}
        </div>
      </div>
      {rows.length === 0 ? (
        <div className="dsh-invest-executor-session-record-empty" data-record-empty>
          <b>没有匹配的{kind === 'orders' ? '订单' : '成交'}</b>
          <span>换个筛选条件，或者在右下角切换执行器。</span>
        </div>
      ) : null}
      <div className="dsh-invest-executor-session-record-list">
        {rows.map((row) => {
          const executor = view.executors.find((entry) => entry.executorId === row.executorId);
          if ('clientOrderId' in row) {
            return (
              <div key={row.clientOrderId} className="dsh-invest-executor-session-record-row" data-record-row>
                <span className="dsh-invest-executor-session-venue" aria-hidden="true">{(executor === undefined ? executorName(row.executorId) : executorName(executor.pluginId)).slice(0, 1)}</span>
                <span className="dsh-invest-executor-session-record-main">
                  <b>{row.instrument ?? '委托'} · {row.qty} @ {row.price}</b>
                  <span>{row.clientOrderId} · {executor === undefined ? row.executorId : executorLabel(executor)} · {row.accountId} · {modeLabel(row.mode)}</span>
                </span>
                <span className="dsh-invest-executor-session-record-status" data-order-status={row.status}>{orderStatusLabel(row.status)}</span>
              </div>
            );
          }
          return (
            <div key={row.fillId} className="dsh-invest-executor-session-record-row" data-record-row>
              <span className="dsh-invest-executor-session-venue" aria-hidden="true">{(executor === undefined ? executorName(row.executorId) : executorName(executor.pluginId)).slice(0, 1)}</span>
              <span className="dsh-invest-executor-session-record-main">
                <b>{row.orderId ?? row.fillId} · {row.qty} @ {row.price}</b>
                <span>{fillSourceLabel(row.source)} · 手续费 {row.fee ?? '—'} · {executor === undefined ? row.executorId : executorLabel(executor)} · {row.accountId}</span>
              </span>
              <span className="dsh-invest-executor-session-record-status">{row.time === undefined ? '—' : new Date(row.time).toLocaleTimeString('zh-CN', { hour12: false })}</span>
            </div>
          );
        })}
      </div>
    </section>
  );
}
