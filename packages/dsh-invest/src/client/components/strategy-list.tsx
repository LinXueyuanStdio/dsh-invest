/**
 * 策略树列表。
 *
 * 父行是 Portfolio 投影出的策略,子行是它名下的 Run。搜索只过滤**可见行**,
 * 不改变数据;因此命中 Run 时父行仍然出现,用户不会看到一条没有归属的 Run。
 *
 * @module dsh-invest/client/components/strategy-list
 */

import { useMemo, useState, type ReactElement } from 'react';
import { ChevronRight, Play, Search } from 'lucide-react';
import type { Translate } from '../i18n.ts';
import type { StrategyView } from '../trading-workspace.ts';

/** 列表入参。 */
export interface StrategyListProps {
  readonly t: Translate;
  readonly strategies: readonly StrategyView[];
  readonly onOpenStrategy: (strategyId: string) => void;
  readonly onOpenRun: (strategyId: string, runId: string) => void;
  readonly onRunStrategy: (strategyId: string) => void;
  readonly onNewStrategy: () => void;
  readonly onManage?: () => void;
}

/** 风险模式文案。 */
function riskLabel(t: Translate, mode: string): string {
  return t(mode === 'human-approval' ? 'trading.risk.human' : 'trading.risk.autonomous');
}

/** 日期只到天:列表里不需要制造「刚刚」这种无法复核的说法。 */
function dateOf(value: number): string {
  return new Date(value).toISOString().slice(0, 10);
}

/**
 * 策略列表。
 * @param props - 见 {@link StrategyListProps}。
 * @returns 树形表格。
 */
export function StrategyList({ t, strategies, onOpenStrategy, onOpenRun, onRunStrategy, onNewStrategy, onManage }: StrategyListProps): ReactElement {
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const [query, setQuery] = useState('');
  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (needle === '') return strategies;
    return strategies.filter((strategy) => strategy.name.toLowerCase().includes(needle)
      || strategy.slug.toLowerCase().includes(needle)
      || strategy.runs.some((run) => run.name.toLowerCase().includes(needle) || run.slug.toLowerCase().includes(needle)));
  }, [query, strategies]);
  const runCount = strategies.reduce((total, strategy) => total + strategy.runs.length, 0);
  return (
    <section className="dsh-invest-strategy-list">
      <header className="dsh-invest-strategy-list-head">
        <span className="dsh-invest-strategy-list-title">{t('trading.strategies.title')}</span>
        <span className="dsh-invest-strategy-list-count">{t('trading.strategies.count', { count: strategies.length, runs: runCount })}</span>
        <div className="dsh-invest-strategy-list-tools">
          <label className="dsh-invest-strategy-search">
            <Search size={12} aria-hidden="true" />
            <input aria-label={t('trading.strategies.search')} placeholder={t('trading.strategies.search')} value={query} onChange={(event) => { setQuery(event.target.value); }} />
          </label>
          <button type="button" className="dsh-invest-strategy-tool" aria-disabled="true">{t('trading.strategies.filter')}</button>
          <button type="button" className="dsh-invest-strategy-tool" aria-disabled="true">{t('trading.strategies.sort')}</button>
          <button type="button" className="dsh-invest-strategy-tool" aria-disabled="true">{t('trading.strategies.columns')}</button>
          {onManage === undefined ? null : <button type="button" className="dsh-invest-strategy-tool" data-testid="trading-manage-workspace" onClick={onManage}>{t('trading.workspace.manage')}</button>}
          <button type="button" className="dsh-invest-strategy-primary" data-testid="trading-list-new-strategy" onClick={onNewStrategy}>{t('trading.workspace.newStrategy')}</button>
        </div>
      </header>
      <div className="dsh-invest-strategy-table-wrap">
        <table className="dsh-invest-strategy-table">
          <thead>
            <tr>
              <th>Strategy / Run</th>
              <th>{t('trading.strategies.dataSources')}</th>
              <th>{t('trading.strategies.accounts')}</th>
              <th>Risk</th>
              <th>Runs</th>
              <th>{t('trading.strategies.last')}</th>
              <th aria-label="Actions" />
            </tr>
          </thead>
          <tbody>
            {visible.map((strategy) => {
              const isOpen = expanded.has(strategy.id);
              const riskModes = [...new Set(strategy.runs.map((run) => run.riskMode))];
              return (
                <FragmentRow
                  key={strategy.id}
                  strategy={strategy}
                  isOpen={isOpen}
                  riskLabel={riskModes.length === 0 ? '—' : riskModes.map((mode) => riskLabel(t, mode)).join(' / ')}
                  t={t}
                  onToggle={() => {
                    setExpanded((current) => {
                      const next = new Set(current);
                      if (next.has(strategy.id)) next.delete(strategy.id);
                      else next.add(strategy.id);
                      return next;
                    });
                  }}
                  onOpenStrategy={onOpenStrategy}
                  onOpenRun={onOpenRun}
                  onRunStrategy={onRunStrategy}
                />
              );
            })}
          </tbody>
        </table>
        {visible.length === 0 ? <p className="dsh-invest-strategy-empty">{t('trading.strategies.empty')}</p> : null}
      </div>
    </section>
  );
}

interface RowProps {
  readonly t: Translate;
  readonly strategy: StrategyView;
  readonly isOpen: boolean;
  readonly riskLabel: string;
  readonly onToggle: () => void;
  readonly onOpenStrategy: (strategyId: string) => void;
  readonly onOpenRun: (strategyId: string, runId: string) => void;
  readonly onRunStrategy: (strategyId: string) => void;
}

/** 父行 + 可展开子行。 */
function FragmentRow({ t, strategy, isOpen, riskLabel: risk, onToggle, onOpenStrategy, onOpenRun, onRunStrategy }: RowProps): ReactElement {
  return (
    <>
      <tr className="dsh-invest-strategy-row" data-testid={`strategy-row-${strategy.id}`}>
        <td>
          <div className="dsh-invest-strategy-name">
            <button type="button" className="dsh-invest-strategy-expand" aria-label={t(isOpen ? 'trading.strategies.collapse' : 'trading.strategies.expand')} aria-expanded={isOpen} onClick={onToggle}>
              <ChevronRight size={11} aria-hidden="true" data-open={isOpen ? 'true' : 'false'} />
            </button>
            <span>
              <button type="button" className="dsh-invest-strategy-link" data-testid={`strategy-open-${strategy.id}`} onClick={() => { onOpenStrategy(strategy.id); }}>{strategy.name}</button>
              <small>{strategy.slug} · {strategy.runs.length} runs</small>
            </span>
          </div>
        </td>
        <td><span className="dsh-invest-strategy-chips">{strategy.dataProviderIds.length === 0 ? '—' : strategy.dataProviderIds.map((provider) => <span key={provider}>{provider}</span>)}</span></td>
        <td><span className="dsh-invest-strategy-chips">{strategy.accounts.length === 0 ? '—' : strategy.accounts.map((account) => <span key={account.id}>{account.label}</span>)}</span></td>
        <td>{risk}</td>
        <td>{strategy.runs.length}</td>
        <td>{dateOf(strategy.portfolio.updatedAt)}</td>
        <td><button type="button" className="dsh-invest-strategy-run" data-testid={`strategy-run-${strategy.id}`} onClick={() => { onRunStrategy(strategy.id); }}><Play size={10} aria-hidden="true" />Run</button></td>
      </tr>
      {isOpen ? strategy.runs.map((run) => (
        <tr key={run.id} className="dsh-invest-strategy-row is-run" data-testid={`run-row-${run.id}`}>
          <td>
            <div className="dsh-invest-strategy-name is-child">
              <span aria-hidden="true">↳</span>
              <span>
                <button type="button" className="dsh-invest-strategy-link" data-testid={`run-open-${run.id}`} onClick={() => { onOpenRun(strategy.id, run.id); }}>{run.name}</button>
                <small>{run.slug} · {t(`trading.run.status.${run.status}`)}</small>
              </span>
            </div>
          </td>
          <td>—</td>
          <td>—</td>
          <td>{riskLabel(t, run.riskMode)}</td>
          <td>—</td>
          <td>{dateOf(run.createdAt)}</td>
          <td />
        </tr>
      )) : null}
    </>
  );
}
