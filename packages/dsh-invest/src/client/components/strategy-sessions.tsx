import { useEffect, useMemo, useState, type ReactElement } from 'react';
import { accountIdsOfExecutorSession, type ExecutorSessionStatus } from '../../shared/trading/index.ts';
import type { Translate } from '../i18n.ts';
import { getOpenSession } from '../navigation.ts';
import { durationOf, formatDateTime, formatSignedMoney, formatPct, pnlTone } from '../trading-format.ts';
import type { StrategyView } from '../trading-workspace.ts';
import { StatusPill } from './status-pill.tsx';
import { StrategyTableTools } from './strategy-table-tools.tsx';
import { csvField, rangeSince, type RangeId } from './table-kit.ts';

const MISSING = '—';

/**
 * 可隐藏的 Executor Session 列。
 *
 * 名字与状态不在里面:藏掉它们等于把表格变成「看不出这是哪条 Executor Session」的数字块。
 * 顺序与表头一致。
 */
const RUN_COLUMNS = ['type', 'accounts', 'risk', 'started', 'duration', 'pnl', 'orders', 'trades', 'session'] as const;

/** Executor Session 列 id。 */
type ExecutorSessionColumn = typeof RUN_COLUMNS[number];

/** 列设置里的文案:直接复用表头,少一份会漂移的翻译。 */
const RUN_COLUMN_LABELS: Readonly<Record<ExecutorSessionColumn, string>> = {
  type: 'trading.sessions.type',
  accounts: 'trading.sessions.account',
  risk: 'trading.strategies.risk',
  started: 'trading.sessions.started',
  duration: 'trading.sessions.duration',
  pnl: 'trading.metric.pnl',
  orders: 'trading.sessions.orders',
  trades: 'trading.sessions.trades',
  session: 'trading.sessions.session',
};

/** 风险模式文案。 */
export function riskLabel(t: Translate, ruleId: string): string {
  if (ruleId === 'human-approval') return t('trading.risk.human');
  if (ruleId === 'full-access') return t('trading.risk.fullAccess');
  return ruleId || MISSING;
}

interface Props {
  readonly t: Translate;
  readonly strategies: readonly StrategyView[];
  readonly onOpen: (strategyId: string, id: string, title: string) => void;
  readonly onOpenStrategy?: (id: string) => void;
  readonly locale?: string;
  readonly onRefresh?: () => void;
}

type Session = StrategyView['executorSessions'][number];

function valuesOf(session: Session, strategy: StrategyView, t: Translate, now: number, locale?: string) {
  const { metrics, startedAt, stoppedAt, execution } = session;
  const end = session.status === 'running' ? now : stoppedAt;
  const accounts = (session.accountIds ?? accountIdsOfExecutorSession(session)).filter(Boolean).map(id =>
    strategy.accounts.find(account => account.id === id)?.label || session.accountLabels?.[id] || id);
  const currency = metrics?.currency;
  const prefix = currency && currency !== 'USD' && currency !== 'USDT' ? currency + ' ' : '$';
  const pnl = metrics?.pnl;
  const amount = pnl === undefined ? MISSING : formatSignedMoney(pnl, prefix);
  const percent = metrics?.pnlPct === undefined ? '' : formatPct(metrics.pnlPct);
  const cells: Record<ExecutorSessionColumn, string> = {
    type: t(`trading.mode.${execution.kind}`),
    accounts: accounts.join(', ') || MISSING,
    risk: riskLabel(t, session.riskRuleId),
    started: startedAt === undefined ? MISSING : formatDateTime(startedAt, locale),
    duration: startedAt === undefined || end === undefined ? MISSING : durationOf(Math.max(0, end - startedAt)),
    pnl: percent ? amount + ' ' + percent : amount,
    orders: metrics === undefined ? MISSING : String(metrics.orders),
    trades: metrics === undefined ? MISSING : String(metrics.trades),
    session: session.sessionId ? t('trading.agent.attached') : MISSING,
  };
  return { cells, amount, percent };
}

/** 详情页和策略页使用同一份会话投影。汇总表的策略列可直接进入所属策略。 */
export function StrategySessions({ t, strategies, onOpen, onOpenStrategy, locale, onRefresh }: Props): ReactElement {
  const aggregate = onOpenStrategy !== undefined;
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState<'all' | ExecutorSessionStatus>('all');
  const [range, setRange] = useState<RangeId>('all');
  const [sorted, setSorted] = useState(aggregate);
  const [hidden, setHidden] = useState<ReadonlySet<ExecutorSessionColumn>>(new Set());
  const columns = RUN_COLUMNS.filter(id => !hidden.has(id));
  const header = [
    t('trading.sessions.name'), ...(aggregate ? [t('trading.strategies.name')] : []),
    t('trading.session.status'), ...columns.map(id => t(RUN_COLUMN_LABELS[id])),
  ];
  const rows = useMemo(() => strategies.flatMap(strategy =>
    strategy.executorSessions.map(session => ({ strategy, session }))), [strategies]);
  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const since = rangeSince(range);
    const matches = rows.filter(({ strategy, session }) =>
      (status === 'all' || session.status === status) && session.createdAt >= since
      && (!needle || [session.name, session.slug, ...(aggregate ? [strategy.name, strategy.slug] : [])]
        .some(value => value.toLowerCase().includes(needle))));
    return sorted ? matches.sort((a, b) => b.session.createdAt - a.session.createdAt) : matches;
  }, [rows, query, status, range, sorted, aggregate]);

  const [now, setNow] = useState(Date.now);
  const ticking = !hidden.has('duration') && visible.some(({ session }) => session.status === 'running' && session.startedAt !== undefined);
  useEffect(() => {
    if (!ticking) return;
    setNow(Date.now());
    const timer = window.setInterval(() => { setNow(Date.now()); }, 1000);
    return () => { window.clearInterval(timer); };
  }, [ticking]);

  function exportCsv(): void {
    const records = visible.map(({ strategy, session }) => {
      const { cells } = valuesOf(session, strategy, t, now, locale);
      return [session.name, ...(aggregate ? [strategy.name] : []), t(`trading.session.status.${session.status}`),
        ...columns.map(id => cells[id])];
    });
    const csv = [header, ...records].map(row => row.map(csvField).join(',')).join('\n');
    const anchor = document.createElement('a');
    anchor.href = `data:text/csv;charset=utf-8,${encodeURIComponent(csv)}`;
    anchor.download = 'executorSessions.csv';
    anchor.click();
  }

  return (
    <section className="dsh-invest-strategy-sessions-card" data-aggregate={aggregate || undefined}>
      <header className="dsh-invest-strategy-list-head">
        <span className="dsh-invest-strategy-list-title">
          {t('trading.sessions')} <span className="dsh-invest-strategy-card-count">{rows.length}</span>
        </span>
        <StrategyTableTools
          table="detail" t={t} query={query} onQuery={setQuery}
          status={status} onStatus={setStatus} range={range} onRange={setRange}
          sorted={sorted} onSort={() => { setSorted(current => !current); }}
          columns={RUN_COLUMNS} columnLabel={id => t(RUN_COLUMN_LABELS[id])}
          hidden={hidden} setHidden={setHidden} onRefresh={onRefresh} onExport={exportCsv}
        />
      </header>
      <div className="dsh-invest-strategy-table-wrap">
        <table className="dsh-invest-strategy-table" aria-label={t('trading.sessions')}>
          <thead>
            <tr>
              <th data-col="name">{t('trading.sessions.name')}</th>
              {aggregate && <th data-col="strategy">{t('trading.strategies.name')}</th>}
              <th data-col="status">{t('trading.session.status')}</th>
              {columns.map(id => <th key={id} data-col={id}>{t(RUN_COLUMN_LABELS[id])}</th>)}
            </tr>
          </thead>
          <tbody>
            {visible.length === 0 ? (
              <tr><td colSpan={header.length} className="dsh-invest-strategy-empty">
                {t(rows.length === 0 ? 'trading.sessions.empty' : 'trading.sessions.noMatch')}
              </td></tr>
            ) : visible.map(({ strategy, session }) => {
              const { cells, amount, percent } = valuesOf(session, strategy, t, now, locale);
              const open = () => { onOpen(strategy.id, session.id, session.name); };
              return (
                <tr key={strategy.id + ':' + session.id} className="dsh-invest-strategy-row is-clickable"
                  data-testid={aggregate ? `session-row-${session.id}` : `detail-session-row-${session.id}`} onClick={open}>
                  <td data-col="name">
                    <button type="button" className="dsh-invest-strategy-link" title={session.name}
                      data-testid={aggregate ? `session-open-${session.id}` : `detail-session-${session.id}`}
                      onClick={event => { event.stopPropagation(); open(); }}>{session.name}</button>
                  </td>
                  {onOpenStrategy && (
                    <td data-col="strategy">
                      <button type="button" className="dsh-invest-strategy-link" title={strategy.name}
                        onClick={event => { event.stopPropagation(); onOpenStrategy(strategy.id); }}>{strategy.name}</button>
                    </td>
                  )}
                  <td data-col="status"><StatusPill status={session.status} label={t(`trading.session.status.${session.status}`)} /></td>
                  {columns.map(id => {
                    let content: ReactElement | string = cells[id];
                    if (id === 'pnl' && session.metrics?.pnl !== undefined) {
                      content = (
                        <span className="dsh-invest-strategy-pnl" data-tone={pnlTone(session.metrics.pnl)}>
                          {amount}{percent && <span className="dsh-invest-strategy-pnl-pct">{percent}</span>}
                        </span>
                      );
                    } else if (id === 'session' && session.sessionId) {
                      content = (
                        <button type="button" className="dsh-invest-strategy-link"
                          data-testid={`detail-session-agent-${session.id}`} title={t('trading.agent.otherHint')}
                          onClick={event => { event.stopPropagation(); getOpenSession()?.(session.sessionId); }}>
                          {cells[id]}
                        </button>
                      );
                    }
                    return <td key={id} data-col={id}>{content}</td>;
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
