/**
 * /portfolio 的工作区壳:策略列表 → 策略详情 → Run 状态。
 *
 * Run 状态在本阶段复用既有的 `PortfolioPage`(它已经拥有下单、审批、触发器和
 * journal 行为),因此这里只负责导航和 Header。旧的平铺页保留为「管理工作区」,
 * 用于创建 Portfolio/Run —— 新策略向导还没有后端,不能假装存在。
 *
 * @module dsh-invest/client/components/trading-workspace-page
 */

import { useCallback, useEffect, useState, type ReactElement } from 'react';
import { ArrowLeft } from 'lucide-react';
import type { Translate } from '../i18n.ts';
import { getShell } from '../shell.ts';
import type { TradingApi, TradingState } from '../trading-api.ts';
import { findRun, findStrategy, listStrategies, resolveView, type TradingWorkspaceView } from '../trading-workspace.ts';
import { BacktestLauncher } from './backtest-launcher.tsx';
import { StrategyManage } from './strategy-manage.tsx';
import { RunWorkspace } from './run-workspace.tsx';
import { StrategyDetail } from './strategy-detail.tsx';
import { StrategyEditor } from './strategy-editor.tsx';
import { StrategyList } from './strategy-list.tsx';
import { TradingHeader } from './trading-header.tsx';

/** 页面入参。 */
export interface TradingWorkspacePageProps {
  readonly t: Translate;
  readonly api?: TradingApi;
}

/**
 * 交易工作区。
 * @param props - 见 {@link TradingWorkspacePageProps}。
 * @returns 工作区页面。
 */
export function TradingWorkspacePage({ t, api }: TradingWorkspacePageProps): ReactElement {
  const client = api ?? getShell()?.trading;
  const [state, setState] = useState<TradingState | undefined>(undefined);
  const [view, setView] = useState<TradingWorkspaceView>({ kind: 'list' });
  const [legacy, setLegacy] = useState(false);
  const [backtest, setBacktest] = useState<string | undefined>(undefined);
  const [editing, setEditing] = useState<string | undefined>(undefined);
  const [documentNonce, setDocumentNonce] = useState(0);
  const [error, setError] = useState<string | undefined>(undefined);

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
      return next;
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
      return undefined;
    }
  }, [client, t]);

  useEffect(() => { void load(); }, [load]);

  const strategies = state === undefined ? [] : listStrategies(state);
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
        <StrategyManage t={t} api={client} onOpenRun={(runId, portfolioId) => { void load().then((next) => { if (next !== undefined) { setLegacy(false); setView({ kind: 'run', strategyId: portfolioId, runId }); } }); }} />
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
          onNavigate={(next) => { if (state !== undefined) setView(resolveView(state, next)); }}
          onAction={(action) => {
            if (action === 'activity') getShell()?.navigate('activity');
            if (action === 'manual-order') {
              const section = document.querySelector('[data-testid="trading-order-section"]') as HTMLElement | null;
              section?.scrollIntoView?.({ block: 'start' });
            }
          }}
        />
        <RunWorkspace t={t} api={client} runId={view.runId} />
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
          if (action === 'new-strategy') setLegacy(true);
        }}
      />
      {error === undefined ? null : <p className="dsh-invest-trade-error" role="alert">{error}</p>}
      {state === undefined ? <p className="dsh-invest-trade-muted">{t('trading.loading')}</p> : view.kind === 'list' ? (
        <StrategyList
          t={t}
          strategies={strategies}
          onOpenStrategy={(strategyId) => { setView({ kind: 'strategy', strategyId }); }}
          onOpenRun={(strategyId, runId) => { setView({ kind: 'run', strategyId, runId }); }}
          onRunStrategy={() => { setBacktest(strategy!.id); }}
          onNewStrategy={() => { setLegacy(true); }}
          onManage={() => { setLegacy(true); }}
        />
      ) : (
        <StrategyDetail
          key={`${strategy!.id}-${documentNonce}`}
          t={t}
          strategy={strategy!}
          {...(client === undefined ? {} : { api: client })}
          onOpenRun={(runId) => { setView({ kind: 'run', strategyId: strategy!.id, runId }); }}
          onRunStrategy={() => { setBacktest(strategy!.id); }}
          onBack={() => { setView({ kind: 'list' }); }}
        />
      )}
      {editing === undefined || client === undefined ? null : <StrategyEditor t={t} api={client} strategyId={editing} onClose={() => { setEditing(undefined); }} onSaved={() => { setDocumentNonce((value) => value + 1); }} />}
      {backtest === undefined || client === undefined || state === undefined ? null : (() => {
        const chosen = findStrategy(state, backtest);
        return chosen === undefined ? null : <BacktestLauncher t={t} api={client} strategy={chosen} onClose={() => { setBacktest(undefined); }} />;
      })()}
    </div>
  );
}
