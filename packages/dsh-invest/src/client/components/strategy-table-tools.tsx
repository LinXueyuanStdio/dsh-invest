import { useState, type Dispatch, type ReactElement, type SetStateAction } from 'react';
import { Button, Menu, Tooltip } from '@deepseek-ai/dsh-client-ui-primitives';
import { ArrowUpDown, CalendarDays, ChevronDown, Columns3, Download, RefreshCw, Search, SlidersHorizontal } from 'lucide-react';
import type { ExecutorSessionStatus } from '../../shared/trading/index.ts';
import type { Translate } from '../i18n.ts';
import { RANGES, STATUSES, type RangeId } from './table-kit.ts';

interface StrategyTableToolsProps<Column extends string> {
  readonly t: Translate;
  readonly table: 'trading' | 'detail';
  readonly query: string;
  readonly onQuery: (query: string) => void;
  readonly status: ExecutorSessionStatus | 'all';
  readonly onStatus: (status: ExecutorSessionStatus | 'all') => void;
  readonly range: RangeId;
  readonly onRange: (range: RangeId) => void;
  readonly sorted: boolean;
  readonly onSort: () => void;
  readonly columns: readonly Column[];
  readonly columnLabel: (column: Column) => string;
  readonly hidden: ReadonlySet<Column>;
  readonly setHidden: Dispatch<SetStateAction<ReadonlySet<Column>>>;
  readonly onRefresh: (() => void) | undefined;
  readonly onExport: () => void;
}

export function StrategyTableTools<Column extends string>(props: StrategyTableToolsProps<Column>): ReactElement {
  const { t, table, columns, hidden } = props;
  const [open, setOpen] = useState<'filter' | 'range' | 'columns'>();
  const detail = table === 'detail';
  const prefix = detail ? 'detail-session' : 'trading';
  const search = t(detail ? 'trading.sessions.search' : 'trading.strategies.search');
  const sort = t(detail ? 'trading.sessions.sort' : 'trading.strategies.sort');
  const close = (): void => { setOpen(undefined); };
  const filterItems = [
    { id: 'all' as const, label: t('trading.strategies.filter.all') },
    ...STATUSES.map((id) => ({ id, label: t(`trading.session.status.${id}`) })),
  ];
  const rangeItems = RANGES.map(({ id }) => ({ id, label: t(`trading.strategies.range.${id}`) }));

  function choice<Value extends string>(
    kind: 'filter' | 'range', label: string, items: readonly { id: Value; label: string }[],
    value: Value, select: (id: Value) => void,
  ): ReactElement {
    const Icon = kind === 'filter' ? SlidersHorizontal : CalendarDays;
    const current = items.find((item) => item.id === value)?.label;
    return (
      <Menu
        portal align="end" open={open === kind} items={items} selectedId={value}
        onClose={close}
        onSelect={(id) => {
          close();
          const item = items.find((option) => option.id === id);
          if (item) select(item.id);
        }}
        anchor={(
          <Button
            type="button" variant="outline" size="sm" className="dsh-invest-strategy-tool"
            data-testid={`${prefix}-${kind}`}
            aria-label={`${label}: ${current}`} aria-expanded={open === kind} aria-haspopup="menu"
            onClick={() => { setOpen(open === kind ? undefined : kind); }}
          >
            <Icon size={12} aria-hidden="true" />{current}<ChevronDown size={10} aria-hidden="true" />
          </Button>
        )}
      />
    );
  }

  return (
    <div className="dsh-invest-strategy-list-tools">
      <label className="dsh-invest-strategy-search">
        <Search size={12} aria-hidden="true" />
        <input
          data-testid={detail ? 'detail-session-search' : undefined}
          aria-label={search} placeholder={search} value={props.query}
          onChange={(event) => { props.onQuery(event.target.value); }}
        />
      </label>
      {choice('filter', t('trading.strategies.filter'), filterItems, props.status, props.onStatus)}
      <Tooltip label={sort}>
        <Button
          type="button" variant="outline" size="sm" className="dsh-invest-strategy-tool is-labeled"
          data-testid={detail ? 'detail-session-sort' : 'trading-sort-activity'}
          aria-label={sort} aria-pressed={props.sorted} onClick={props.onSort}
        >
          <ArrowUpDown size={12} aria-hidden="true" /><span className="dsh-invest-strategy-label">{sort}</span>
        </Button>
      </Tooltip>
      {choice('range', t('trading.strategies.range'), rangeItems, props.range, props.onRange)}
      <Menu
        open={open === 'columns'} portal align="end" onClose={close}
        selectedIds={columns.filter((id) => !hidden.has(id))}
        items={columns.map((id) => ({
          id,
          label: <span data-testid={`${table}-column-${id}`}>{props.columnLabel(id)}</span>,
        }))}
        onSelect={(key) => {
          const id = columns.find((column) => column === key);
          if (id === undefined) return;
          props.setHidden((current) => {
            const next = new Set(current);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
          });
        }}
        anchor={(
          <Tooltip label={t('trading.strategies.columns')}>
            <Button
              type="button" variant="outline" size="sm" className="dsh-invest-strategy-tool is-labeled"
              data-testid={`${table}-columns`} aria-label={t('trading.strategies.columns')}
              aria-haspopup="menu" aria-expanded={open === 'columns'}
              onClick={() => { setOpen(open === 'columns' ? undefined : 'columns'); }}
            >
              <Columns3 size={12} aria-hidden="true" />
              <span className="dsh-invest-strategy-label">{t('trading.strategies.columns')}</span>
            </Button>
          </Tooltip>
        )}
      />
      {props.onRefresh === undefined ? null : (
        <Tooltip label={t('trading.refresh')}>
          <Button type="button" variant="outline" size="sm" className="dsh-invest-strategy-tool is-icon"
            data-testid={`${table}-refresh`} aria-label={t('trading.refresh')} onClick={props.onRefresh}>
            <RefreshCw size={12} aria-hidden="true" />
          </Button>
        </Tooltip>
      )}
      <Tooltip label={t('trading.strategies.export')}>
        <Button type="button" variant="outline" size="sm" className="dsh-invest-strategy-tool is-icon"
          data-testid={`${table}-export`} aria-label={t('trading.strategies.export')} onClick={props.onExport}>
          <Download size={12} aria-hidden="true" />
        </Button>
      </Tooltip>
    </div>
  );
}
