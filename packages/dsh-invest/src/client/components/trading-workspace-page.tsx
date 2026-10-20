/**
 * /portfolio 的工作区壳:策略列表 → 策略详情 → Run 状态。
 *
 * 列表/详情/Run 各自是独立组件;Run 页拥有下单、审批、触发器和 journal 行为。
 * 管理工作区负责创建 Portfolio/Run,不再复用旧的平铺页。
 *
 * Run 的聚合指标(`RunSummary`)由**这一层**统一读一次:列表与详情要的是同一批数字,
 * 让每个组件各自去读就会变成 N+1,而且同一个 Run 在两个页面上可能显示不同的值。
 *
 * @module dsh-invest/client/components/trading-workspace-page
 */

import { useCallback, useEffect, useRef, useState, type ReactElement } from 'react';
import { ArrowLeft } from 'lucide-react';
import type { RunSummary, TradingAccount } from '../../shared/trading/index.ts';
import type { Translate } from '../i18n.ts';
import { getShell } from '../shell.ts';
import type { TradingApi, TradingState } from '../trading-api.ts';
import { findRun, findStrategy, listStrategies, resolveView, type TradingWorkspaceView } from '../trading-workspace.ts';
import { RunLauncher } from './run-launcher.tsx';
import { StrategyManage } from './strategy-manage.tsx';
import { RunWorkspace } from './run-workspace.tsx';
import { StrategyDetail } from './strategy-detail.tsx';
import { StrategyEditor } from './strategy-editor.tsx';
import { StrategyList } from './strategy-list.tsx';
import { StrategyWizard } from './strategy-wizard.tsx';
import { TradingHeader } from './trading-header.tsx';

/** 页面入参。 */
export interface TradingWorkspacePageProps {
  readonly t: Translate;
  readonly api?: TradingApi;
  /** 页面语言标签;它只影响日期这类格式化,不改变文案(t 已定语言)。 */
  readonly locale?: string;
}

/**
 * 账户声明的数据源,按出现顺序去重。
 *
 * 向导的 sources 是**可用数据源 id**,不是模板列表;空串与缺省同义(没接数据源)。
 * @param accounts - 已读到的账户。
 * @returns 去重后的数据源 id。
 */
function dataSourcesOf(accounts: readonly TradingAccount[] | undefined): readonly string[] {
  const ids: string[] = [];
  for (const account of accounts ?? []) {
    const id = account.dataProviderId;
    if (id !== undefined && id !== '' && !ids.includes(id)) ids.push(id);
  }
  return ids;
}

/**
 * 交易工作区。
 * @param props - 见 {@link TradingWorkspacePageProps}。
 * @returns 工作区页面。
 */
export function TradingWorkspacePage({ t, api, locale }: TradingWorkspacePageProps): ReactElement {
  const client = api ?? getShell()?.trading;
  const [state, setState] = useState<TradingState | undefined>(undefined);
  const [summaries, setSummaries] = useState<Readonly<Record<string, RunSummary>>>({});
  const [view, setView] = useState<TradingWorkspaceView>({ kind: 'list' });
  const [legacy, setLegacy] = useState(false);
  const [wizard, setWizard] = useState(false);
  const [backtest, setBacktest] = useState<string | undefined>(undefined);
  const [editing, setEditing] = useState<string | undefined>(undefined);
  const [documentNonce, setDocumentNonce] = useState(0);
  const [error, setError] = useState<string | undefined>(undefined);
  /*
   * 手动下单抽屉的开关是**页面**的显式状态:Header 按钮只发一个动作,抽屉由 Run 页
   * (它拿着 summary 与 facts 刷新)托管。用 querySelector 去找一块 DOM 会在抽屉
   * portal 出去之后指向一个不存在的位置。
   */
  const [manualOrderOpen, setManualOrderOpen] = useState(false);
  const manualOrderButton = useRef<HTMLButtonElement | null>(null);

  /** 关闭抽屉并把焦点还给打开它的 Header 按钮。 */
  const closeManualOrder = useCallback((): void => {
    setManualOrderOpen(false);
    manualOrderButton.current?.focus();
  }, []);

  const load = useCallback(async (): Promise<TradingState | undefined> => {
    if (client === undefined) {
      setError(t('trading.unavailable'));
      return undefined;
    }
    try {
      const next = await client.readState();
      setState(next);
      setView((current) => resolveView(next, current));
      setError(undefined);
      const readSummaries = client.readRunSummaries;
      if (readSummaries === undefined) {
        setSummaries({});
        return next;
      }
      const known = new Set(next.portfolios.items.map((portfolio) => portfolio.id));
      // 孤儿 Run 不进列表,也就不该进这次请求。
      const ids = next.runs.filter((run) => known.has(run.portfolioId)).map((run) => run.id);
      if (ids.length === 0) {
        setSummaries({});
        return next;
      }
      try {
        setSummaries(await readSummaries.call(client, ids));
      } catch (caught) {
        // 读不到指标就明说,并把上一批数字收起来:旧数字配新状态比空白更误导。
        setSummaries({});
        setError(caught instanceof Error ? caught.message : String(caught));
      }
      return next;
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
      return undefined;
    }
  }, [client, t]);

  useEffect(() => { void load(); }, [load]);

  const strategies = state === undefined ? [] : listStrategies(state);
  const sources = dataSourcesOf(state?.accounts.items);
  const strategy = state === undefined || view.kind === 'list' ? undefined : findStrategy(state, view.strategyId);
  const found = state === undefined || view.kind !== 'run' ? undefined : findRun(state, view.runId);

  if (legacy) {
    return (
      <div className="dsh-invest-workspace-legacy">
        <div className="dsh-invest-workspace-legacy-bar">
          <button
            type="button"
            className="dsh-invest-workspace-action"
            onClick={() => { setLegacy(false); void load(); }}
          >
            <ArrowLeft size={11} aria-hidden="true" />
            {t('trading.workspace.backToStrategies')}
          </button>
        </div>
        <StrategyManage
          t={t}
          api={client}
          onOpenRun={(runId, portfolioId) => { void load().then((next) => { if (next !== undefined) { setLegacy(false); setView({ kind: 'run', strategyId: portfolioId, runId }); } }); }}
          {...(client === undefined ? {} : { onNewStrategy: () => { setLegacy(false); setWizard(true); } })}
        />
      </div>
    );
  }

  if (view.kind === 'run' && found !== undefined && strategy !== undefined) {
    return (
      <div className="dsh-invest-workspace-page dsh-invest-trade-root">
        <TradingHeader
          t={t}
          view={view}
          strategies={strategies}
          strategy={strategy}
          run={found.run}
          manualOrderButtonRef={manualOrderButton}
          onNavigate={(next) => { setManualOrderOpen(false); if (state !== undefined) setView(resolveView(state, next)); }}
          onAction={(action) => {
            if (action === 'activity') {
              setManualOrderOpen(false);
              getShell()?.navigate('activity');
            }
            if (action === 'manual-order') setManualOrderOpen(true);
          }}
        />
        <RunWorkspace
          t={t}
          api={client}
          runId={view.runId}
          manualOrderOpen={manualOrderOpen}
          onManualOrderClose={closeManualOrder}
          {...(locale === undefined ? {} : { locale })}
        />
      </div>
    );
  }

  return (
    <div className="dsh-invest-trade-root dsh-invest-workspace-page">
      <TradingHeader
        t={t}
        view={view}
        strategies={strategies}
        {...(strategy === undefined ? {} : { strategy })}
        {...(found === undefined ? {} : { run: found.run })}
        onNavigate={(next) => { if (state !== undefined) setView(resolveView(state, next)); }}
        onAction={(action) => {
          if (action === 'run-strategy') setBacktest(strategy?.id);
          if (action === 'edit-strategy') setEditing(strategy?.id);
          if (action === 'new-strategy') setWizard(true);
        }}
      />
      {error === undefined ? null : <p className="dsh-invest-trade-error" role="alert">{error}</p>}
      {state === undefined ? <p className="dsh-invest-trade-muted">{t('trading.loading')}</p> : view.kind === 'list' ? (
        <StrategyList
          t={t}
          strategies={strategies}
          summaries={summaries}
          {...(locale === undefined ? {} : { locale })}
          onOpenStrategy={(strategyId) => { setView({ kind: 'strategy', strategyId }); }}
          onOpenRun={(strategyId, runId) => { setView({ kind: 'run', strategyId, runId }); }}
          // 列表页没有「当前策略」:必须用行自己的 id,不能碰 strategy!。
          onRunStrategy={(strategyId) => { setBacktest(strategyId); }}
          onNewStrategy={() => { setWizard(true); }}
          onManage={() => { setLegacy(true); }}
          onRefresh={() => { void load(); }}
        />
      ) : (
        <StrategyDetail
          key={`${strategy!.id}-${documentNonce}`}
          t={t}
          strategy={strategy!}
          summaries={summaries}
          {...(locale === undefined ? {} : { locale })}
          {...(client === undefined ? {} : { api: client })}
          onOpenRun={(runId) => { setView({ kind: 'run', strategyId: strategy!.id, runId }); }}
          onRunStrategy={() => { setBacktest(strategy!.id); }}
          onBack={() => { setView({ kind: 'list' }); }}
        />
      )}
      {wizard && client !== undefined ? (
        <StrategyWizard
          t={t}
          api={client}
          accounts={state?.accounts.items ?? []}
          sources={sources}
          onClose={() => { setWizard(false); }}
          onCreated={() => {
            setWizard(false);
            // 新建的 Portfolio 还不在这一帧的 state 里:读完再回列表,列表才是真的。
            void load().then(() => { setView({ kind: 'list' }); });
          }}
        />
      ) : null}
      {editing === undefined || client === undefined ? null : <StrategyEditor t={t} api={client} strategyId={editing} onClose={() => { setEditing(undefined); }} onSaved={() => { setDocumentNonce((value) => value + 1); }} />}
      {backtest === undefined || client === undefined || state === undefined ? null : (() => {
        const chosen = findStrategy(state, backtest);
        return chosen === undefined ? null : (
          <RunLauncher
            t={t}
            api={client}
            strategy={chosen}
            // 运行入口默认停在回测(用户故事 7);live 由弹窗里的模式按钮进入。
            mode="backtest"
            onClose={() => { setBacktest(undefined); }}
            onStarted={(runId) => {
              setBacktest(undefined);
              // 新建的 Run 还不在这一帧的 state 里:先重读一次,再打开它。
              void load().then(() => { setView({ kind: 'run', strategyId: chosen.id, runId }); });
            }}
          />
        );
      })()}
    </div>
  );
}
