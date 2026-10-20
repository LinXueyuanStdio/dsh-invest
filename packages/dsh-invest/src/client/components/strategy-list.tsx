/**
 * 策略树列表。
 *
 * 父行是 Portfolio 投影出的策略,子行是它名下的 Run。搜索只过滤**可见行**,
 * 不改变数据;因此命中 Run 时父行仍然出现,用户不会看到一条没有归属的 Run ——
 * 而且那一行会**自动展开**,否则「搜索命中了」与「界面上找不到」会同时发生。
 *
 * Run 的指标(Duration / PnL)来自外部传入的 `summaries`:读取由页面统一做一次,
 * 组件不自己发请求,也就不会退化成每行一条的 N+1。
 *
 * @module dsh-invest/client/components/strategy-list
 */

import { useMemo, useState, type ReactElement } from 'react';
import { ChevronRight, Play, RefreshCw, Search } from 'lucide-react';
import type { RunSummary } from '../../shared/trading/index.ts';
import type { Translate } from '../i18n.ts';
import { formatSignedMoney, pnlTone } from '../trading-format.ts';
import type { StrategyView } from '../trading-workspace.ts';
import { durationOf } from './strategy-detail.tsx';
import { StatusPill } from './status-pill.tsx';

/** 缺失数据的占位符(设计稿用破折号,不用 0)。 */
const MISSING = '—';

/** 列表入参。 */
export interface StrategyListProps {
  readonly t: Translate;
  readonly strategies: readonly StrategyView[];
  readonly onOpenStrategy: (strategyId: string) => void;
  readonly onOpenRun: (strategyId: string, runId: string) => void;
  readonly onRunStrategy: (strategyId: string) => void;
  readonly onNewStrategy: () => void;
  readonly onManage?: () => void;
  /**
   * Run 聚合指标,键是 runId(页面读一次,列表与详情共用)。
   *
   * 缺失时 Duration/PnL 写 `—`:0 是「没赚没亏」这个真实值,不能拿来冒充「读不到」。
   */
  readonly summaries?: Readonly<Record<string, RunSummary>>;
  /**
   * 日期渲染用的语言标签;缺省时用 ISO 日期。
   *
   * 时区固定 UTC:交易时间戳是绝对时刻,不该随渲染它的机器所在的时区换一天。
   */
  readonly locale?: string;
  /** 工具栏的 Refresh;缺省不画(没有刷新入口比画一个死按钮诚实)。 */
  readonly onRefresh?: () => void;
}

/** 风险模式文案。 */
function riskLabel(t: Translate, mode: string): string {
  return t(mode === 'human-approval' ? 'trading.risk.human' : 'trading.risk.autonomous');
}

/** 日期只到天:列表里不需要制造「刚刚」这种无法复核的说法。 */
function dateOf(value: number, locale?: string): string {
  if (!(value > 0)) return MISSING;
  const date = new Date(value);
  return locale === undefined
    ? date.toISOString().slice(0, 10)
    : new Intl.DateTimeFormat(locale, { timeZone: 'UTC', year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
}

/** Run 自身名字/别名的命中。 */
function runMatches(run: StrategyView['runs'][number], needle: string): boolean {
  return run.name.toLowerCase().includes(needle) || run.slug.toLowerCase().includes(needle);
}

/** 策略名字/别名/任一 Run 的命中。 */
function matches(strategy: StrategyView, needle: string): boolean {
  return strategy.name.toLowerCase().includes(needle)
    || strategy.slug.toLowerCase().includes(needle)
    || strategy.runs.some((run) => runMatches(run, needle));
}

/**
 * 策略列表。
 * @param props - 见 {@link StrategyListProps}。
 * @returns 树形表格。
 */
export function StrategyList({
  t, strategies, onOpenStrategy, onOpenRun, onRunStrategy, onNewStrategy, onManage, summaries, locale, onRefresh,
}: StrategyListProps): ReactElement {
  /*
   * 展开态是「用户显式点过的行」而不是「展开集合」:搜索命中的 Run 会自动展开,
   * 而那次自动展开不该把用户的折叠动作吃掉 —— 记下显式选择,搜索只是缺省值。
   */
  const [overrides, setOverrides] = useState<ReadonlyMap<string, boolean>>(new Map());
  const [query, setQuery] = useState('');
  const [sortByActivity, setSortByActivity] = useState(false);
  const needle = query.trim().toLowerCase();
  const visible = useMemo(() => {
    const rows = needle === '' ? strategies : strategies.filter((strategy) => matches(strategy, needle));
    if (!sortByActivity) return [...rows];
    return [...rows].sort((left, right) => right.lastActivityAt - left.lastActivityAt);
  }, [needle, strategies, sortByActivity]);
  const hitRun = useMemo(
    () => new Set(needle === '' ? [] : strategies.filter((strategy) => strategy.runs.some((run) => runMatches(run, needle))).map((strategy) => strategy.id)),
    [needle, strategies],
  );
  return (
    <section className="dsh-invest-strategy-list">
      <header className="dsh-invest-strategy-list-head">
        <span className="dsh-invest-strategy-list-title">{t('trading.strategies.all')}</span>
        <div className="dsh-invest-strategy-list-tools">
          <label className="dsh-invest-strategy-search">
            <Search size={12} aria-hidden="true" />
            <input aria-label={t('trading.strategies.search')} placeholder={t('trading.strategies.search')} value={query} onChange={(event) => { setQuery(event.target.value); }} />
          </label>
          <button type="button" className="dsh-invest-strategy-tool" aria-disabled="true">{t('trading.strategies.filter')}</button>
          <button type="button" className="dsh-invest-strategy-tool" data-testid="trading-sort-activity" aria-pressed={sortByActivity} onClick={() => { setSortByActivity((current) => !current); }}>{t('trading.strategies.sort')}</button>
          <button type="button" className="dsh-invest-strategy-tool" aria-disabled="true">{t('trading.strategies.columns')}</button>
          {onRefresh === undefined ? null : <button type="button" className="dsh-invest-strategy-tool" data-testid="trading-refresh" aria-label={t('trading.refresh')} title={t('trading.refresh')} onClick={onRefresh}><RefreshCw size={12} aria-hidden="true" /></button>}
          {onManage === undefined ? null : <button type="button" className="dsh-invest-strategy-tool" data-testid="trading-manage-workspace" onClick={onManage}>{t('trading.workspace.manage')}</button>}
        </div>
      </header>
      <div className="dsh-invest-strategy-table-wrap">
        <table className="dsh-invest-strategy-table">
          <thead>
            <tr>
              <th>Strategy / Run</th>
              <th data-col="sources">{t('trading.strategies.dataSources')}</th>
              <th data-col="accounts">{t('trading.strategies.accounts')}</th>
              <th data-col="risk">Risk</th>
              <th>{t('trading.runs')}</th>
              <th data-col="last">{t('trading.strategies.last')}</th>
              <th aria-label="Actions" data-col="actions" />
            </tr>
          </thead>
          <tbody>
            {visible.map((strategy) => {
              const isOpen = overrides.get(strategy.id) ?? hitRun.has(strategy.id);
              const riskModes = [...new Set(strategy.runs.map((run) => run.riskMode))];
              return (
                <FragmentRow
                  key={strategy.id}
                  strategy={strategy}
                  isOpen={isOpen}
                  locale={locale}
                  summaries={summaries}
                  riskLabel={riskModes.length === 0 ? MISSING : riskModes.map((mode) => riskLabel(t, mode)).join(' / ')}
                  t={t}
                  onToggle={() => {
                    setOverrides((current) => new Map(current).set(strategy.id, !isOpen));
                  }}
                  onOpenStrategy={onOpenStrategy}
                  onOpenRun={onOpenRun}
                  onRunStrategy={onRunStrategy}
                />
              );
            })}
          </tbody>
        </table>
        {visible.length === 0 ? (
          <p className="dsh-invest-strategy-empty">{t(strategies.length === 0 ? 'trading.strategies.empty' : 'trading.strategies.noMatch')}</p>
        ) : null}
      </div>
    </section>
  );
}

interface RowProps {
  readonly t: Translate;
  readonly strategy: StrategyView;
  readonly isOpen: boolean;
  readonly riskLabel: string;
  readonly locale?: string;
  readonly summaries?: Readonly<Record<string, RunSummary>>;
  readonly onToggle: () => void;
  readonly onOpenStrategy: (strategyId: string) => void;
  readonly onOpenRun: (strategyId: string, runId: string) => void;
  readonly onRunStrategy: (strategyId: string) => void;
}

/** 父行 + 可展开子行。 */
function FragmentRow({ t, strategy, isOpen, riskLabel: risk, locale, summaries, onToggle, onOpenStrategy, onOpenRun, onRunStrategy }: RowProps): ReactElement {
  return (
    <>
      <tr className="dsh-invest-strategy-row" data-testid={`strategy-row-${strategy.id}`}>
        <td>
          <div className="dsh-invest-strategy-name">
            <button type="button" className="dsh-invest-strategy-expand" aria-label={t(isOpen ? 'trading.strategies.collapse' : 'trading.strategies.expand')} aria-expanded={isOpen} onClick={onToggle}>
              <ChevronRight size={11} aria-hidden="true" data-open={isOpen ? 'true' : 'false'} />
            </button>
            <span>
              {/* 名字与状态同一行:状态胶囊是名字的注解,不是第二行标题。 */}
              <span>
                <button type="button" className="dsh-invest-strategy-link" data-testid={`strategy-open-${strategy.id}`} onClick={() => { onOpenStrategy(strategy.id); }}>{strategy.name}</button>
                <StatusPill status={strategy.status} label={t(`trading.run.status.${strategy.status}`)} />
              </span>
              <small>{strategy.slug} · {strategy.runs.length} runs</small>
            </span>
          </div>
        </td>
        <td data-col="sources"><span className="dsh-invest-strategy-chips">{strategy.dataProviderIds.length === 0 ? MISSING : strategy.dataProviderIds.map((provider) => <span key={provider}>{provider}</span>)}</span></td>
        <td data-col="accounts"><span className="dsh-invest-strategy-chips">{strategy.accounts.length === 0 ? MISSING : strategy.accounts.map((account) => <span key={account.id}>{account.label}</span>)}</span></td>
        <td data-col="risk">{risk}</td>
        <td>{strategy.runs.length}</td>
        <td data-col="last">{dateOf(strategy.lastActivityAt, locale)}</td>
        <td data-col="actions"><button type="button" className="dsh-invest-strategy-run" data-testid={`strategy-run-${strategy.id}`} onClick={() => { onRunStrategy(strategy.id); }}><Play size={10} aria-hidden="true" />Run</button></td>
      </tr>
      {isOpen ? strategy.runs.map((run) => {
        const summary = summaries?.[run.id];
        return (
          <tr key={run.id} className="dsh-invest-strategy-row is-run" data-testid={`run-row-${run.id}`}>
            <td>
              <div className="dsh-invest-strategy-name is-child">
                <span aria-hidden="true">↳</span>
                <span>
                  <span>
                    <button type="button" className="dsh-invest-strategy-link" data-testid={`run-open-${run.id}`} onClick={() => { onOpenRun(strategy.id, run.id); }}>{run.name}</button>
                    <StatusPill status={run.status} label={t(`trading.run.status.${run.status}`)} />
                  </span>
                  <small>strategies/{strategy.slug}/runs/{run.slug}</small>
                </span>
              </div>
            </td>
            <td data-col="sources">{MISSING}</td>
            <td data-col="accounts">{MISSING}</td>
            <td data-col="risk">{riskLabel(t, run.riskMode)}</td>
            <td>{summary === undefined ? MISSING : durationOf(summary.durationMs)}</td>
            <td data-col="last">
              {summary === undefined ? MISSING : (
                <span className="dsh-invest-strategy-pnl" data-tone={pnlTone(summary.pnl)}>{formatSignedMoney(summary.pnl)}</span>
              )}
            </td>
            <td data-col="actions">
              <button type="button" className="dsh-invest-strategy-tool" data-testid={`run-action-${run.id}`} onClick={() => { onOpenRun(strategy.id, run.id); }}>{t('trading.run.open')}</button>
            </td>
          </tr>
        );
      }) : null}
    </>
  );
}
