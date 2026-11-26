import { Menu } from '@deepseek-ai/dsh-client-ui-primitives';
import type { ExecutorSessionView, FillView, OrderView } from 'dsh-invest-executor-api';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactElement, type UIEvent } from 'react';
import { dateLocale, LOCAL_TRANSLATE, type Translate } from './i18n.ts';
import { executorLabel, executorName, fillSourceLabel, modeLabel, orderStatusLabel } from './labels.ts';
import { executorOrderCard } from './executor-order-card.tsx';

export type RecordKind = 'orders' | 'fills';
export interface RecordFilters {
  readonly status?: string;
  readonly side?: string;
  readonly symbol?: string;
  readonly date?: string;
  readonly liquidity?: string;
  readonly executor?: string;
}

/** 一页多少笔。首屏就是这一页 —— 进 tab 不点任何按钮也有记录看（自动加载）。 */
export const RECORD_PAGE_SIZE = 20;
/** 离底部还有这么多像素就开始追加下一页，用户不会看到「空了才加载」（预加载）。 */
export const RECORD_PREFETCH_PX = 240;

const ORDER_FILTERS = ['status', 'side', 'symbol', 'date', 'executor'] as const;
const FILL_FILTERS = ['liquidity', 'side', 'symbol', 'date', 'executor'] as const;

const FILTER_LABEL: Readonly<Record<string, string>> = {
  status: 'executor.records.filter.status',
  side: 'executor.records.filter.side',
  symbol: 'executor.records.filter.symbol',
  date: 'executor.records.filter.date',
  liquidity: 'executor.records.filter.liquidity',
  executor: 'executor.records.filter.executor',
};

const SIDE_LABEL: Readonly<Record<string, string>> = {
  buy: 'executor.records.side.buy',
  sell: 'executor.records.side.sell',
};

function sideLabel(t: Translate, side: string | undefined): string {
  if (side === undefined || side === '') return '';
  const key = SIDE_LABEL[side];
  return key === undefined ? side : t(key);
}

/** 本地日期键（不是 UTC）：日期过滤器要和用户看到的本地时间一致。 */
export function recordDateKey(time: number): string {
  const date = new Date(time);
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${String(date.getFullYear())}-${month}-${day}`;
}

function dateLabel(t: Translate, key: string): string {
  const today = recordDateKey(Date.now());
  return key === today ? t('executor.records.today', { date: key.slice(5) }) : key;
}

function timeText(t: Translate, time: number | undefined): string {
  return time === undefined
    ? t('executor.dash')
    : new Date(time).toLocaleString(dateLocale(t), {
      month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false,
    });
}

interface RecordCommon {
  readonly instrument?: string;
  readonly side?: string;
  readonly accountId: string;
  readonly executorId: string;
  readonly time?: number;
}

function matchesCommon(value: RecordCommon, filters: RecordFilters, accounts?: readonly string[]): boolean {
  if (accounts !== undefined && accounts.length > 0 && !accounts.includes(value.accountId)) return false;
  if (filters.executor !== undefined && filters.executor !== '' && value.executorId !== filters.executor) return false;
  if (filters.side !== undefined && filters.side !== '' && value.side !== filters.side) return false;
  if (filters.symbol !== undefined && filters.symbol !== '' && value.instrument !== filters.symbol) return false;
  // 选了日期就不放没有时间的行进来：把「不知道哪天」混进某一天，比少一行更误导。
  if (filters.date !== undefined && filters.date !== ''
    && (value.time === undefined || recordDateKey(value.time) !== filters.date)) return false;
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

/** 新到旧。没有时间的行排在后面，同秒按 id 稳定排序。 */
function compareRecords(left: { readonly time?: number }, right: { readonly time?: number }, leftId: string, rightId: string): number {
  const leftTime = left.time;
  const rightTime = right.time;
  if (leftTime !== undefined && rightTime !== undefined && leftTime !== rightTime) return rightTime - leftTime;
  if (leftTime !== undefined && rightTime === undefined) return -1;
  if (leftTime === undefined && rightTime !== undefined) return 1;
  return leftId < rightId ? -1 : leftId > rightId ? 1 : 0;
}

export function sortOrders(rows: readonly OrderView[]): readonly OrderView[] {
  return [...rows].sort((left, right) => compareRecords(left, right, left.clientOrderId, right.clientOrderId));
}

export function sortFills(rows: readonly FillView[]): readonly FillView[] {
  return [...rows].sort((left, right) => compareRecords(left, right, left.fillId, right.fillId));
}

export interface RecordFilterOption {
  readonly value: string;
  readonly label: string;
}

function pushUnique(set: Set<string>, value: string | undefined): void {
  if (value !== undefined && value !== '') set.add(value);
}

function optionValueOf(key: string, row: OrderView | FillView): string | undefined {
  if (key === 'status') return 'clientOrderId' in row ? row.status : undefined;
  if (key === 'liquidity') return 'fillId' in row ? row.source : undefined;
  if (key === 'side') return row.side;
  if (key === 'symbol') return row.instrument;
  if (key === 'date') return row.time === undefined ? undefined : recordDateKey(row.time);
  if (key === 'executor') return row.executorId;
  return undefined;
}

/**
 * 过滤器的候选值来自**账户作用域内的全部记录**，不是当前页或当前过滤结果：
 * 选了「已成交」之后，状态菜单里仍要有「已撤销」可换回去。
 */
function filterOptionsOf(
  t: Translate,
  key: string,
  rows: readonly (OrderView | FillView)[],
  view: ExecutorSessionView,
): readonly RecordFilterOption[] {
  const values = new Set<string>();
  for (const row of rows) pushUnique(values, optionValueOf(key, row));
  const list = [...values];
  if (key === 'date') list.sort((left, right) => right.localeCompare(left));
  if (key === 'symbol') list.sort((left, right) => left.localeCompare(right));
  return list.map((value) => ({ value, label: displayValue(t, key, value, view) }));
}

function displayValue(t: Translate, key: string, value: string | undefined, view: ExecutorSessionView): string {
  if (value === undefined || value === '') return t('executor.records.all');
  if (key === 'status') return orderStatusLabel(t, value);
  if (key === 'liquidity') return fillSourceLabel(t, value);
  if (key === 'side') return sideLabel(t, value);
  if (key === 'date') return dateLabel(t, value);
  if (key === 'executor') {
    const executor = view.executors.find((entry) => entry.executorId === value);
    return executor === undefined ? executorName(value) : executorLabel(t, executor);
  }
  return value;
}

function recordTitleOf(t: Translate, row: OrderView | FillView): string {
  const parts = [row.instrument ?? ('clientOrderId' in row ? t('executor.records.orderFallback') : row.orderId ?? row.fillId)];
  const side = sideLabel(t, row.side);
  if (side !== '') parts.push(side);
  parts.push(`${row.qty} @ ${row.price}`);
  return parts.join(' · ');
}

const ORDER_TYPE_KEYS: Readonly<Record<string, string>> = {
  market: 'market',
  limit: 'limit',
  'stop-limit': 'stopLimit',
  'stop-market': 'stopMarket',
  'take-profit-limit': 'takeProfitLimit',
  'take-profit-market': 'takeProfitMarket',
  'trailing-stop': 'trailingStop',
};

function rowDetailOf(t: Translate, row: OrderView | FillView, view: ExecutorSessionView): string {
  const executor = view.executors.find((entry) => entry.executorId === row.executorId);
  const executorText = executor === undefined ? row.executorId : executorLabel(t, executor);
  if ('clientOrderId' in row) {
    const parts = [row.clientOrderId, executorText, row.accountId, modeLabel(t, row.mode), timeText(t, row.time)];
    const orderTypeKey = row.orderType === undefined ? undefined : ORDER_TYPE_KEYS[row.orderType];
    if (orderTypeKey !== undefined) parts.push(t(`executor.records.orderType.${orderTypeKey}`));
    if (row.reduceOnly === true) parts.push(t('executor.records.reduceOnly'));
    if (row.leverage !== undefined) parts.push(t('executor.records.leverage', { value: row.leverage }));
    if (row.filledQty !== undefined && row.filledQty !== '' && row.filledQty !== '0') {
      parts.push(t('executor.records.filled', { qty: row.filledQty }));
    }
    return parts.join(' · ');
  }
  return `${fillSourceLabel(t, row.source)} · ${t('executor.records.fee', { fee: row.fee ?? t('executor.dash') })} · ${executorText} · ${row.accountId} · ${timeText(t, row.time)}`;
}

export interface RecordsViewProps {
  readonly t?: Translate;
  readonly view: ExecutorSessionView;
  readonly kind: RecordKind;
  readonly filters: RecordFilters;
  onFilters(filters: RecordFilters): void;
  readonly visibleAccountIds?: readonly string[];
  readonly pageSize?: number;
}

export function RecordsView({ t = LOCAL_TRANSLATE, view, kind, filters, onFilters, visibleAccountIds, pageSize: requestedPageSize = RECORD_PAGE_SIZE }: RecordsViewProps): ReactElement {
  const keys = kind === 'orders' ? ORDER_FILTERS : FILL_FILTERS;
  // 0/负数/NaN 会让 loadMore 永远不前进，自动加载 effect 就会空转；折回默认页大小。
  const pageSize = Number.isFinite(requestedPageSize) && requestedPageSize > 0 ? Math.trunc(requestedPageSize) : RECORD_PAGE_SIZE;
  const scroll = useRef<HTMLElement>(null);
  const [open, setOpen] = useState<string | undefined>(undefined);

  /*
   * 账户作用域先算一遍：过滤器候选值用这份（不随其它过滤器缩水），
   * 过滤后的 rows 再排序交给渲染。
   */
  const scopedRows = useMemo(
    () => kind === 'orders'
      ? filterOrders(view.orders, {}, visibleAccountIds)
      : filterFills(view.fills, {}, visibleAccountIds),
    [kind, view.orders, view.fills, visibleAccountIds],
  );
  const rows = useMemo(
    () => kind === 'orders'
      ? sortOrders(filterOrders(view.orders, filters, visibleAccountIds))
      : sortFills(filterFills(view.fills, filters, visibleAccountIds)),
    [kind, view.orders, view.fills, filters, visibleAccountIds],
  );

  const [visibleCount, setVisibleCount] = useState(pageSize);
  const hasMore = visibleCount < rows.length;
  const visible = rows.slice(0, visibleCount);

  const scopeKey = (visibleAccountIds ?? []).join('\u0001');
  const filterKey = [filters.status, filters.side, filters.symbol, filters.date, filters.liquidity, filters.executor]
    .map((value) => value ?? '').join('\u0001');

  // 切 tab / 改过滤器 / 改账户都回到最新一页的顶部，不继承上一份数据的滚动位置。
  useEffect(() => {
    setVisibleCount(pageSize);
    if (scroll.current !== null) scroll.current.scrollTop = 0;
  }, [kind, pageSize, filterKey, scopeKey]);

  const loadMore = useCallback(() => {
    setVisibleCount((current) => (current >= rows.length ? current : Math.min(rows.length, current + pageSize)));
  }, [rows.length, pageSize]);

  /*
   * 自动加载：首屏一页若还没填满可视区（或只差一个预加载区），主动再放一页进去。
   * 只认「容器真的有高度」；jsdom / 隐藏 tab 的 clientHeight 是 0，不能在那里把全部行展开。
   */
  useEffect(() => {
    const element = scroll.current;
    if (element === null || !hasMore || element.clientHeight === 0) return;
    if (element.scrollHeight - element.clientHeight > RECORD_PREFETCH_PX) return;
    loadMore();
  }, [hasMore, loadMore, rows.length, visibleCount]);

  const onScroll = (event: UIEvent<HTMLElement>): void => {
    if (!hasMore) return;
    const element = event.currentTarget;
    if (element.scrollHeight - element.scrollTop - element.clientHeight > RECORD_PREFETCH_PX) return;
    // 无限加载：每次进入预加载区再放一页；到末尾后 hasMore 为 false，事件不再有副作用。
    loadMore();
  };

  const clearFilters = (): void => { onFilters({}); };
  const activeFilters = keys.some((key) => filters[key] !== undefined && filters[key] !== '');
  const scopedEmpty = scopedRows.length === 0;
  const filteredEmpty = !scopedEmpty && rows.length === 0;

  return (
    <section
      ref={scroll}
      className="dsh-invest-executor-session-pane dsh-invest-executor-session-records"
      data-records={kind}
      data-page-size={pageSize}
      onScroll={onScroll}
    >
      <div className="dsh-invest-executor-session-record-head">
        <h2>{kind === 'orders' ? t('executor.records.title.orders') : t('executor.records.title.fills')}</h2>
        <span data-record-count>{t('executor.records.count', { count: rows.length })}</span>
        {hasMore ? <span className="dsh-invest-executor-session-record-progress" data-record-progress>{t('executor.records.progress', { count: visible.length })}</span> : null}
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
                  data-filter-active={filters[key] !== undefined && filters[key] !== '' ? 'true' : undefined}
                  aria-expanded={open === key}
                  aria-haspopup="menu"
                  onClick={() => setOpen(open === key ? undefined : key)}
                >
                  <span>{FILTER_LABEL[key] === undefined ? key : t(FILTER_LABEL[key])}</span>
                  <b>{displayValue(t, key, filters[key], view)}</b>
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
                </button>
              )}
              onClose={() => setOpen(undefined)}
            >
              <div className="dsh-invest-executor-session-menu-body" role="group" aria-label={t('executor.records.filter.menu', { label: FILTER_LABEL[key] === undefined ? key : t(FILTER_LABEL[key]) })}>
                <div className="dsh-invest-executor-session-menu-title">
                  <span>{FILTER_LABEL[key] === undefined ? key : t(FILTER_LABEL[key])}</span>
                  <small>{kind === 'orders' ? t('executor.records.title.orders') : t('executor.records.title.fills')}</small>
                </div>
                <button
                  className="dsh-invest-executor-session-filter-option"
                  type="button"
                  data-filter-option=""
                  data-selected={filters[key] === undefined || filters[key] === '' ? 'true' : undefined}
                  aria-pressed={filters[key] === undefined || filters[key] === ''}
                  onClick={() => { onFilters({ ...filters, [key]: '' }); setOpen(undefined); }}
                >
                  {t('executor.records.all')}
                </button>
                {filterOptionsOf(t, key, scopedRows, view).map((option) => (
                  <button
                    key={option.value}
                    className="dsh-invest-executor-session-filter-option"
                    type="button"
                    data-filter-option={option.value}
                    data-selected={filters[key] === option.value ? 'true' : undefined}
                    aria-pressed={filters[key] === option.value}
                    onClick={() => { onFilters({ ...filters, [key]: option.value }); setOpen(undefined); }}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            </Menu>
          ))}
          {activeFilters ? (
            <button className="dsh-invest-executor-session-filter-clear" type="button" data-filter-clear onClick={clearFilters}>{t('executor.records.clear')}</button>
          ) : null}
        </div>
      </div>
      {rows.length === 0 ? (
        <div className="dsh-invest-executor-session-record-empty" data-record-empty>
          <b>{scopedEmpty ? (kind === 'orders' ? t('executor.records.empty.orders') : t('executor.records.empty.fills')) : (kind === 'orders' ? t('executor.records.emptyFilter.orders') : t('executor.records.emptyFilter.fills'))}</b>
          <span>{scopedEmpty ? t('executor.records.emptyHint') : t('executor.records.emptyFilterHint')}</span>
          {filteredEmpty ? <button className="dsh-invest-executor-session-record-empty-action" type="button" data-record-clear onClick={clearFilters}>{t('executor.records.clearFilters')}</button> : null}
        </div>
      ) : null}
      <div className="dsh-invest-executor-session-record-list">
        {visible.map((row) => {
          const executor = view.executors.find((entry) => entry.executorId === row.executorId);
          const orderCard = 'clientOrderId' in row ? executorOrderCard({ t, view, order: row }) : undefined;
          return (
            <div
              key={'clientOrderId' in row ? `order:${row.clientOrderId}` : `fill:${row.fillId}`}
              className="dsh-invest-executor-session-record-row"
              data-record-row
              data-record-id={'clientOrderId' in row ? row.clientOrderId : row.fillId}
              data-record-custom={orderCard === undefined ? undefined : true}
            >
              {orderCard ?? (
                <>
                  <span className="dsh-invest-executor-session-venue" aria-hidden="true">{(executor === undefined ? executorName(row.executorId) : executorName(executor.pluginId)).slice(0, 1)}</span>
                  <span className="dsh-invest-executor-session-record-main">
                    <b>{recordTitleOf(t, row)}</b>
                    <span>{rowDetailOf(t, row, view)}</span>
                  </span>
                  {'clientOrderId' in row ? (
                    <span className="dsh-invest-executor-session-record-status" data-order-status={row.status}>{orderStatusLabel(t, row.status)}</span>
                  ) : (
                    <span className="dsh-invest-executor-session-record-status" data-fill-source={row.source}>{fillSourceLabel(t, row.source)}</span>
                  )}
                </>
              )}
            </div>
          );
        })}
      </div>
      {rows.length === 0 ? null : hasMore ? (
        <div className="dsh-invest-executor-session-record-more" data-record-more role="status">
          <span>{t('executor.records.more', { count: rows.length - visible.length })}</span>
          <button className="dsh-invest-executor-session-record-more-button" type="button" data-load-more onClick={loadMore}>{t('executor.records.loadMore')}</button>
        </div>
      ) : (
        <div className="dsh-invest-executor-session-record-end" data-record-end role="status">{t('executor.records.end', { count: rows.length })}</div>
      )}
    </section>
  );
}
