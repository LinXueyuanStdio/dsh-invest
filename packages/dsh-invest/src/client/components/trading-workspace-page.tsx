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
import type { InvestSettings } from '../../shared/settings.ts';
import type { SettingsApi } from '../settings-api.ts';
import type { Translate } from '../i18n.ts';
import { getShell } from '../shell.ts';
import type { PendingApproval, TradingApi, TradingState } from '../trading-api.ts';
import { findRun, findStrategy, listStrategies, resolveView, type TradingWorkspaceView } from '../trading-workspace.ts';
import { ActivityDialog } from './activity-dialog.tsx';
import { RunLauncher } from './run-launcher.tsx';
import { StrategyManage } from './strategy-manage.tsx';
import { RunWorkspace } from './run-workspace.tsx';
import { StrategyDetail } from './strategy-detail.tsx';
import { StrategyEditor } from './strategy-editor.tsx';
import { StrategyDisclaimer, disclaimerAcknowledged, rememberDisclaimer } from './strategy-disclaimer.tsx';
import { SettingsDialog, type SettingsDialogTab } from './settings-dialog.tsx';
import { StrategyList } from './strategy-list.tsx';
import { StrategyWizard } from './strategy-wizard.tsx';
import { TradingHeader } from './trading-header.tsx';

/** 页面入参。 */
export interface TradingWorkspacePageProps {
  readonly t: Translate;
  readonly api?: TradingApi;
  /** 页面语言标签;它只影响日期这类格式化,不改变文案(t 已定语言)。 */
  readonly locale?: string;
  /**
   * 设置客户端;缺省取壳上的那个。
   *
   * 显式入参是**测试注入**与「交易页单独挂载」的接缝:设置对话框和向导第 3 步的
   * 「添加账户/数据源」都要它,而壳在单元测试里没有。
   */
  readonly settingsApi?: SettingsApi;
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
    // 旧账户可能没写 dataProviderId:执行器就是它的数据源(paper 例外)。
    const id = account.dataProviderId ?? (account.executorId === 'paper' ? undefined : account.executorId);
    if (id !== undefined && id !== '' && !ids.includes(id)) ids.push(id);
  }
  return ids;
}

/**
 * 交易工作区。
 * @param props - 见 {@link TradingWorkspacePageProps}。
 * @returns 工作区页面。
 */
export function TradingWorkspacePage({ t, api, locale, settingsApi: injectedSettings }: TradingWorkspacePageProps): ReactElement {
  const client = api ?? getShell()?.trading;
  /* 设置面:图表页与这里共用同一个壳客户端;没有它就不画「去设置添加」按钮。 */
  const settingsApi = injectedSettings ?? getShell()?.settings;
  const [state, setState] = useState<TradingState | undefined>(undefined);
  const [summaries, setSummaries] = useState<Readonly<Record<string, RunSummary>>>({});
  const [view, setView] = useState<TradingWorkspaceView>({ kind: 'list' });
  const [legacy, setLegacy] = useState(false);
  const [wizard, setWizard] = useState(false);
  /*
   * 免责提示是创建流程的**门**:同一会话只问一次(输入 35)。已确认就直接进向导,
   * 没确认就先弹提示 —— 取消等于结束整个流程,不打开向导、不留草稿。
   */
  const [disclaimer, setDisclaimer] = useState(false);
  /*
   * 向导的第 3 步要能独立选数据源:来源是**设置里启用的数据源**,不是账户的副产物。
   * 没有设置客户端(测试注入 / 旧宿主)时退回「账户声明的源」,至少不是空的。
   */
  const [configuredSources, setConfiguredSources] = useState<readonly string[]>([]);
  /** 数据源 id → 设置里的名字;缺失时界面退回 id(旧账户没有 label)。 */
  const [configuredSourceLabels, setConfiguredSourceLabels] = useState<Readonly<Record<string, string>>>({});
  /** 设置对话框停在哪一页;undefined = 关着。 */
  const [settingsTab, setSettingsTab] = useState<SettingsDialogTab | undefined>(undefined);
  /** 每次 +1 重读设置(在设置里加/删数据源之后)。 */
  const [settingsReload, setSettingsReload] = useState(0);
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
  /*
   * 待审批与审计是**工作区级**的:它们不属于某个 Run,所以入口是 Header 面包屑
   * 末尾的 inbox(带待处理计数),内容在对话框里。这里只持开关与计数。
   */
  const [activityOpen, setActivityOpen] = useState(false);
  const [pendingApprovals, setPendingApprovals] = useState(0);
  /* 对话框里处理完审批后,Run 页的事实要跟着重读 —— 这个计数就是信号。 */
  const [refreshNonce, setRefreshNonce] = useState(0);

  /** 「新建策略」:先过会话级免责门,再打开向导。 */
  const openWizard = useCallback((): void => {
    if (disclaimerAcknowledged()) setWizard(true);
    else setDisclaimer(true);
  }, []);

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
      /*
       * 审批计数与状态同一轮读:徽标是「现在有几条要我处理」,不能等下一次
       * 手动刷新。审批读失败只让徽标停在上一轮,不该把整页压成错误。
       */
      const readApprovals = client.listApprovals;
      const [next, approvals] = await Promise.all([
        client.readState(),
        readApprovals === undefined
          ? Promise.resolve([] as readonly PendingApproval[])
          : readApprovals.call(client).catch(() => [] as readonly PendingApproval[]),
      ]);
      setState(next);
      setView((current) => resolveView(next, current));
      setPendingApprovals(approvals.filter((entry) => entry.status === 'pending').length);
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

  /** 把一份设置投影成向导第 3 步的数据源列表与名字。 */
  const applySettings = useCallback((value: InvestSettings): void => {
    const providers = [...value.builtins, ...value.custom, ...value.direct].filter((provider) => provider.enabled);
    setConfiguredSources([...new Set(providers.map((provider) => provider.id))]);
    setConfiguredSourceLabels(Object.fromEntries(providers.map((provider) => [provider.id, provider.label.trim() === '' ? provider.id : provider.label])));
  }, []);

  useEffect(() => {
    if (settingsApi === undefined) return undefined;
    let cancelled = false;
    void settingsApi.read().then((value) => {
      if (!cancelled) applySettings(value);
    }).catch(() => undefined);
    return () => { cancelled = true; };
  }, [applySettings, settingsApi, settingsReload]);

  /** 第 3 步的「添加数据源 / 添加交易账户」:打开同一份设置对话框。 */
  const openSettings = useCallback((tab: SettingsDialogTab): void => { setSettingsTab(tab); }, []);

  /**
   * 关闭设置后重读两侧状态:账户来自工作区账本,数据源来自 settings.json。
   * 不重读就会拿着打开对话框之前的那份列表 —— 用户刚加的账户看不见。
   */
  const closeSettings = useCallback((): void => {
    setSettingsTab(undefined);
    void load();
    setSettingsReload((count) => count + 1);
  }, [load]);

  const strategies = state === undefined ? [] : listStrategies(state);
  const sources = configuredSources.length > 0 ? configuredSources : dataSourcesOf(state?.accounts.items);
  const strategy = state === undefined || view.kind === 'list' ? undefined : findStrategy(state, view.strategyId);
  const found = state === undefined || view.kind !== 'run' ? undefined : findRun(state, view.runId);

  /*
   * 三个分支共用同一份对话框 jsx(宿主 `Modal` 会 portal 到 body,挂在哪个根下都不影响落点)。
   * 审批一旦处理,重读本页状态(徽标)并让 Run 页重读事实(refreshNonce)。
   */
  const activityDialog = (
    <ActivityDialog
      t={t}
      open={activityOpen}
      onClose={() => { setActivityOpen(false); }}
      onChanged={() => { setRefreshNonce((value) => value + 1); void load(); }}
      {...(client === undefined ? {} : { api: client })}
    />
  );

  if (legacy) {
    return (
      <>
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
          {...(client === undefined ? {} : { onNewStrategy: () => { setLegacy(false); openWizard(); } })}
        />
      </div>
      {activityDialog}
      </>
    );
  }

  if (view.kind === 'run' && found !== undefined && strategy !== undefined) {
    return (
      <>
      <div className="dsh-invest-workspace-page dsh-invest-trade-root">
        <TradingHeader
          t={t}
          view={view}
          strategies={strategies}
          strategy={strategy}
          run={found.run}
          manualOrderButtonRef={manualOrderButton}
          pendingApprovals={pendingApprovals}
          onNavigate={(next) => { setManualOrderOpen(false); if (state !== undefined) setView(resolveView(state, next)); }}
          onAction={(action) => {
            if (action === 'activity') {
              setManualOrderOpen(false);
              setActivityOpen(true);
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
          refreshNonce={refreshNonce}
          {...(locale === undefined ? {} : { locale })}
        />
      </div>
      {activityDialog}
      </>
    );
  }

  return (
    <>
    <div className="dsh-invest-trade-root dsh-invest-workspace-page">
      <TradingHeader
        t={t}
        view={view}
        strategies={strategies}
        {...(strategy === undefined ? {} : { strategy })}
        {...(found === undefined ? {} : { run: found.run })}
        pendingApprovals={pendingApprovals}
        onNavigate={(next) => { if (state !== undefined) setView(resolveView(state, next)); }}
        onAction={(action) => {
          if (action === 'run-strategy') setBacktest(strategy?.id);
          if (action === 'edit-strategy') setEditing(strategy?.id);
          if (action === 'new-strategy') openWizard();
          if (action === 'activity') setActivityOpen(true);
        }}
      />
      {error === undefined ? null : (
        <div className="dsh-invest-workspace-error">
          <p className="dsh-invest-trade-error" role="alert">{error}</p>
          {/* 读失败自带重试:刷新整页会丢掉当前这一页的选择。 */}
          <button type="button" data-testid="workspace-retry" onClick={() => { void load(); }}>{t('trading.files.retry')}</button>
        </div>
      )}
      {state === undefined ? (error === undefined ? <p className="dsh-invest-trade-muted">{t('trading.loading')}</p> : null) : view.kind === 'list' ? (
        <StrategyList
          t={t}
          strategies={strategies}
          summaries={summaries}
          {...(locale === undefined ? {} : { locale })}
          onOpenStrategy={(strategyId) => { setView({ kind: 'strategy', strategyId }); }}
          onOpenRun={(strategyId, runId) => { setView({ kind: 'run', strategyId, runId }); }}
          // 列表页没有「当前策略」:必须用行自己的 id,不能碰 strategy!。
          onRunStrategy={(strategyId) => { setBacktest(strategyId); }}
          onNewStrategy={openWizard}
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
          onRefresh={() => { void load(); }}
          onManage={() => { setLegacy(true); }}
        />
      )}
      <StrategyDisclaimer
        t={t}
        open={disclaimer}
        onCancel={() => { setDisclaimer(false); }}
        onConfirm={() => { rememberDisclaimer(); setDisclaimer(false); setWizard(true); }}
      />
      {wizard && client !== undefined ? (
        <StrategyWizard
          t={t}
          api={client}
          accounts={state?.accounts.items ?? []}
          sources={sources}
          sourceLabels={configuredSourceLabels}
          templates={strategies}
          {...(settingsApi === undefined ? {} : { onOpenSettings: openSettings })}
          onClose={() => { setWizard(false); }}
          onCreated={() => {
            setWizard(false);
            // 新建的 Portfolio 还不在这一帧的 state 里:读完再回列表,列表才是真的。
            void load().then(() => { setView({ kind: 'list' }); });
          }}
        />
      ) : null}
      {/* 设置对话框挂在页面这一层:向导只发「打开哪一页」,不实现设置面。 */}
      {settingsTab === undefined ? null : (
        <SettingsDialog
          t={t}
          initialTab={settingsTab}
          {...(settingsApi === undefined ? {} : { api: settingsApi })}
          {...(client === undefined ? {} : { trading: client })}
          onSaved={applySettings}
          onClose={closeSettings}
        />
      )}
      {editing === undefined || client === undefined ? null : <StrategyEditor t={t} api={client} strategyId={editing} onClose={() => { setEditing(undefined); }} onSaved={() => { setDocumentNonce((value) => value + 1); }} />}
      {backtest === undefined || client === undefined || state === undefined ? null : (() => {
        const chosen = findStrategy(state, backtest);
        return chosen === undefined ? null : (
          <RunLauncher
            t={t}
            api={client}
            strategy={chosen}
            // 默认停在「实时 / 模拟盘」;回测是用户的显式选择(输入 66)。
            mode="live"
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
    {activityDialog}
    </>
  );
}
