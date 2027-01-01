/** 策略列表和跨策略执行会话表各自筛选、排序和导出。 */
import { useMemo, useState, type ReactElement } from 'react';
import { Play } from 'lucide-react';
import { StrategyTableTools } from './strategy-table-tools.tsx';
import type { ExecutorSessionStatus } from '../../shared/trading/index.ts';
import type { Translate } from '../i18n.ts';
import { currentInvestService } from '../invest/current.ts';
import { formatDate, strategySourceLabels } from '../trading-format.ts';
import { strategyAccountLabels, type StrategyView } from '../trading-workspace.ts';
import { StrategySessions, riskLabel } from './strategy-sessions.tsx';
import { StatusPill } from './status-pill.tsx';
import { csvField, rangeSince, type RangeId } from './table-kit.ts';

/** 缺失数据的占位符(设计稿用破折号,不用 0)。 */
const MISSING = '—';

/** 可隐藏的列;顺序与表头一致。 */
const COLUMNS = ['slug', 'sources', 'accounts', 'risk', 'last'] as const;

/** 列 id。 */
type ColumnId = typeof COLUMNS[number];

/** 列表入参。 */
export interface StrategyListProps {
  readonly t: Translate;
  readonly strategies: readonly StrategyView[];
  readonly onOpenStrategy: (strategyId: string) => void;
  readonly onOpenExecutorSession: (strategyId: string, executorSessionId: string) => void;
  readonly onRunStrategy: (strategyId: string) => void;
  readonly onNewStrategy: () => void;
  /**
   * 日期渲染用的语言标签;缺省时用 ISO 日期。
   *
   * 时区固定 UTC:交易时间戳是绝对时刻,不该随渲染它的机器所在的时区换一天。
   */
  readonly locale?: string;
  /** 工具栏的 Refresh;缺省不画(没有刷新入口比画一个死按钮诚实)。 */
  readonly onRefresh?: () => void;
  /** 源 id → 当前语言的 label（来自 `/sources`）；缺省时显示 id。 */
  readonly sourceLabels?: Readonly<Record<string, string>>;
}

/** Executor Session 自身名字/别名的命中。 */
function sessionMatches(executorSession: StrategyView['executorSessions'][number], needle: string): boolean {
  return executorSession.name.toLowerCase().includes(needle) || executorSession.slug.toLowerCase().includes(needle);
}

/** 策略名字/别名/任一 Executor Session 的命中。 */
function matches(strategy: StrategyView, needle: string): boolean {
  return strategy.name.toLowerCase().includes(needle)
    || strategy.slug.toLowerCase().includes(needle)
    || strategy.executorSessions.some((executorSession) => sessionMatches(executorSession, needle));
}

/** 策略级风控模式:有 Executor Session 时取 Executor Session 的冻结值,否则取 Strategy 自己声明的模式。 */
function riskModesOf(strategy: StrategyView): readonly string[] {
  return strategy.executorSessions.length > 0
    ? [...new Set(strategy.executorSessions.map((executorSession) => executorSession.riskRuleId).filter(Boolean))]
    : (strategy.strategy.riskRuleId === undefined ? [] : [strategy.strategy.riskRuleId]);
}

/** 风险模式胶囊:一个策略下可能冻结了多种模式,逐个列而不是拼成一串。 */
function RiskTags({ t, modes }: { readonly t: Translate; readonly modes: readonly string[] }): ReactElement {
  if (modes.length === 0) return <>{MISSING}</>;
  return (
    <span className="dsh-invest-strategy-risk-tags">
      {modes.map((mode) => (
        <span key={mode} className="dsh-invest-strategy-risk-tag" data-risk={mode}>{riskLabel(t, mode)}</span>
      ))}
    </span>
  );
}

/**
 * 策略列表。
 * @param props - 见 {@link StrategyListProps}。
 * @returns 策略与执行会话两张表。
 */
export function StrategyList({
  t, strategies, onOpenStrategy, onOpenExecutorSession, onRunStrategy, locale, onRefresh,
  sourceLabels,
}: StrategyListProps): ReactElement {
  const [query, setQuery] = useState('');
  const [sortByActivity, setSortByActivity] = useState(false);
  const [statusFilter, setStatusFilter] = useState<'all' | ExecutorSessionStatus>('all');
  const [range, setRange] = useState<RangeId>('all');
  const [hidden, setHidden] = useState<ReadonlySet<ColumnId>>(new Set());
  const needle = query.trim().toLowerCase();

  const visible = useMemo(() => {
    const since = rangeSince(range);
    const rows = strategies.filter((strategy) => {
      if (statusFilter !== 'all' && strategy.status !== statusFilter) return false;
      if (since > 0 && strategy.lastActivityAt < since) return false;
      return needle === '' || matches(strategy, needle);
    });
    if (!sortByActivity) return rows;
    return [...rows].sort((left, right) => right.lastActivityAt - left.lastActivityAt);
  }, [needle, strategies, sortByActivity, statusFilter, range]);
  const columnOn = (id: ColumnId): boolean => !hidden.has(id);

  /** 把当前可见行导出成 CSV;文件名固定,内容就是屏幕上那批行。 */
  function exportCsv(): void {
    const header = [t('trading.strategies.name'), t('trading.strategies.column.slug'), t('trading.strategies.dataSources'), t('trading.strategies.accounts'), t('trading.strategies.risk'), t('trading.sessions'), t('trading.strategies.last')];
    const rows = visible.map((strategy) => [
      strategy.name,
      strategy.slug,
      strategySourceLabels(t, strategy).join(' '),
      strategyAccountLabels(strategy).join(' '),
      riskModesOf(strategy).map((mode) => riskLabel(t, mode)).join(' / '),
      String(strategy.executorSessions.length),
      formatDate(strategy.lastActivityAt, locale),
    ]);
    const csv = [header, ...rows].map((row) => row.map(csvField).join(',')).join('\n');
    const anchor = document.createElement('a');
    anchor.href = `data:text/csv;charset=utf-8,${encodeURIComponent(csv)}`;
    anchor.download = 'strategies.csv';
    anchor.click();
  }

  return (
    <>
      <section className="dsh-invest-strategy-list">
        <header className="dsh-invest-strategy-list-head">
          <span className="dsh-invest-strategy-list-title">{t('trading.strategies.title')}</span>
          <StrategyTableTools
            table="trading" t={t}
            query={query} onQuery={setQuery}
            status={statusFilter} onStatus={setStatusFilter}
            range={range} onRange={setRange}
            sorted={sortByActivity} onSort={() => { setSortByActivity((current) => !current); }}
            columns={COLUMNS} columnLabel={(id) => t(`trading.strategies.column.${id}`)}
            hidden={hidden} setHidden={setHidden}
            onRefresh={onRefresh} onExport={exportCsv}
          />
        </header>
        <div className="dsh-invest-strategy-table-wrap">
          <table className="dsh-invest-strategy-table" aria-label={t('trading.strategies.title')}>
            <thead>
              <tr>
                <th>{t('trading.strategies.name')}</th>
                {columnOn('slug') ? <th data-col="slug">{t('trading.strategies.column.slug')}</th> : null}
                {columnOn('sources') ? <th data-col="sources">{t('trading.strategies.dataSources')}</th> : null}
                {columnOn('accounts') ? <th data-col="accounts">{t('trading.strategies.accounts')}</th> : null}
                {columnOn('risk') ? <th data-col="risk">{t('trading.strategies.risk')}</th> : null}
                <th>{t('trading.sessions')}</th>
                {columnOn('last') ? <th data-col="last">{t('trading.strategies.last')}</th> : null}
                <th aria-label={t('trading.strategies.actions')} data-col="actions" />
              </tr>
            </thead>
            <tbody>
              {visible.map((strategy) => (
                <StrategyRow
                  key={strategy.id} t={t} strategy={strategy} locale={locale}
                  sourceLabels={sourceLabels} columns={columnOn}
                  onOpenStrategy={onOpenStrategy} onRunStrategy={onRunStrategy}
                />
              ))}
            </tbody>
          </table>
          {visible.length === 0 ? (
            <div className="dsh-invest-strategy-empty-wrap">
              <p className="dsh-invest-strategy-empty">{t(strategies.length === 0 ? 'trading.strategies.empty' : 'trading.strategies.noMatch')}</p>
              {strategies.length === 0 ? (
                <button
                  type="button"
                  className="dsh-invest-strategy-empty-action"
                  onClick={() => { currentInvestService()?.onboarding.request(); }}
                >
                  {t('trading.strategies.emptyAction')}
                </button>
              ) : null}
            </div>
          ) : null}
        </div>
      </section>
      <StrategySessions
        t={t} strategies={strategies} locale={locale} onRefresh={onRefresh}
        onOpenStrategy={onOpenStrategy} onOpen={(strategyId, id) => { onOpenExecutorSession(strategyId, id); }}
      />
    </>
  );
}

interface RowProps {
  readonly t: Translate;
  readonly strategy: StrategyView;
  readonly locale?: string;
  readonly sourceLabels?: Readonly<Record<string, string>>;
  readonly columns: (id: ColumnId) => boolean;
  readonly onOpenStrategy: (strategyId: string) => void;
  readonly onRunStrategy: (strategyId: string) => void;
}

function StrategyRow({ t, strategy, locale, sourceLabels, columns, onOpenStrategy, onRunStrategy }: RowProps): ReactElement {
  const accounts = strategyAccountLabels(strategy);
  return (
    <tr className="dsh-invest-strategy-row" data-testid={`strategy-row-${strategy.id}`}>
      <td>
        <div className="dsh-invest-strategy-name">
          <button type="button" className="dsh-invest-strategy-link" title={strategy.name} data-testid={`strategy-open-${strategy.id}`} onClick={() => { onOpenStrategy(strategy.id); }}>{strategy.name}</button>
          <StatusPill status={strategy.status} label={t(`trading.session.status.${strategy.status}`)} />
        </div>
      </td>
      {columns('slug') ? <td data-col="slug"><span title={strategy.slug}>{strategy.slug}</span></td> : null}
      {columns('sources') ? <td data-col="sources"><span className="dsh-invest-strategy-chips" data-kind="sources">{strategy.dataProviderIds.length === 0 ? MISSING : strategySourceLabels(t, strategy, sourceLabels).map((label, index) => <span key={index}>{label}</span>)}</span></td> : null}
      {columns('accounts') ? <td data-col="accounts"><span className="dsh-invest-strategy-chips" data-kind="accounts">{accounts.length === 0 ? MISSING : accounts.map(label => <span key={label}>{label}</span>)}</span></td> : null}
      {columns('risk') ? <td data-col="risk"><RiskTags t={t} modes={riskModesOf(strategy)} /></td> : null}
      <td className="dsh-invest-strategy-count">{strategy.executorSessions.length}</td>
      {columns('last') ? <td data-col="last">{formatDate(strategy.lastActivityAt, locale)}</td> : null}
      <td data-col="actions"><button type="button" className="dsh-invest-strategy-session" data-testid={`strategy-session-${strategy.id}`} onClick={() => { onRunStrategy(strategy.id); }}><Play size={10} aria-hidden="true" />{t('trading.strategies.executorSession')}</button></td>
    </tr>
  );
}
