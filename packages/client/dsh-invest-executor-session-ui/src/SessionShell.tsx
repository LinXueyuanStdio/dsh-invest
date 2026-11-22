import type { ActionCall, ExecutorSessionView, PositionView } from 'dsh-invest-executor-api';
import { useEffect, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { ComposerDock } from './ComposerDock.tsx';
import { ChatView } from './ChatView.tsx';
import { RecordsView, type RecordFilters } from './RecordsView.tsx';
import { resolveActiveSessionView, useSessionTabs } from './session-tabs.ts';
import { SessionHeader } from './SessionHeader.tsx';
import { SessionStatusLine, type SessionFootIcons } from './SessionStatusLine.tsx';
import { TradeView, type TradeAccountStat } from './TradeView.tsx';
import { TrajectoryView } from './TrajectoryView.tsx';
import { ViewTabs } from './ViewTabs.tsx';
import type { SessionUiAction, SessionUiState } from './state.ts';
import { buildDockViews, pendingApprovalOf, type TicketSeed } from './views.tsx';
import { translatorFor, type Translate } from './i18n.ts';

export interface SessionShellProps {
  readonly view: ExecutorSessionView;
  readonly ui: SessionUiState;
  /** Host-backed activity window; absent for legacy/local surfaces. */
  readonly chatHistory?: import('./ChatView.tsx').ChatHistoryView;
  onUi(action: SessionUiAction): void;
  onDecideApproval?(actionId: string, outcome: 'approved' | 'rejected'): void;
  onSubmitTicket?(call: ActionCall): void;
  readonly busy?: boolean;
  readonly now?: () => number;
  readonly t?: Translate;
  /** 宿主读到的账户汇总（旧详情页统计卡口径）。 */
  readonly tradeStats?: Readonly<Record<string, TradeAccountStat>>;
  /** composer 下方统计行的第三方图标；由核心注入，展示包不绑定图标库。 */
  readonly footIcons?: SessionFootIcons;
  /** 交易详情里的账户市值曲线卡；宿主渲染（Vela 不进入本包）。 */
  readonly equityCard?: ReactNode;
  onDownloadTransactions?(): void;
  onDownloadPositions?(): void;
  onOpenAgentSession?(): void;
  onPause?(): void;
  onStop?(): void;
  /** 页面栈里的返回键；局部视图（底页/面板）不传。 */
  onBack?(): void;
  loadBook?: (venue: string, instrument: string) => Promise<readonly import('dsh-invest-executor-ticket').OrderBookLevel[]>;
  /** 标的搜索入口；缺席时票据保留原生 select。 */
  pickSymbol?(venue: string, current: string, kind: string): Promise<string | undefined>;
  onApprovalPolicy?(actionId: string, policy: 'auto-reject' | 'auto-accept' | 'agent'): void;
  onSimulateApprovalTimeout?(actionId: string): void;
  /** More 菜单里的插件入口；核心负责接到宿主导航。 */
  onBrowsePlugins?(): void;
  onCreatePlugin?(): void;
}

export function SessionShell(props: SessionShellProps): ReactElement {
  const { view, ui, onUi } = props;
  const t = props.t ?? translatorFor('zh');
  const [approvalPolicy, setApprovalPolicy] = useState<'auto-reject' | 'auto-accept' | 'agent'>('auto-reject');
  const [orderFilters, setOrderFilters] = useState<RecordFilters>({});
  const [fillFilters, setFillFilters] = useState<RecordFilters>({});
  const [ticketSeed, setTicketSeed] = useState<TicketSeed | undefined>(undefined);
  /*
   * 审批可能由别人（另一个窗口、超时策略、后台 agent）结算，本地不会收到
   * `approval-decided`；view 一刷新待审批就没了。折叠是「审批结束」的默认落点，
   * 所以盯住民意的 pending 数量，而不是只等本组件的按钮。
   */
  const pendingCount = pendingApprovalOf(view, ui).length;
  const previousPending = useRef(pendingCount);
  useEffect(() => {
    if (previousPending.current > 0 && pendingCount === 0) onUi({ type: 'close' });
    previousPending.current = pendingCount;
  }, [pendingCount, onUi]);
  const onPositionAction = (position: PositionView, action: 'close' | 'protect'): void => {
    const qty = Math.abs(Number(position.qty));
    if (!Number.isFinite(qty) || qty <= 0) return;
    const executor = view.executors.find((entry) => entry.executorId === position.executorId);
    const orderAction = view.actions.find((entry) => entry.name === 'order.place'
      && entry.available
      && entry.target.kind === 'executor'
      && entry.target.executorId === position.executorId);
    const reduceOnly = orderAction?.capabilities?.supportsReduceOnly ?? executor?.kind === 'perp';
    onUi({ type: 'select-executor', id: position.executorId });
    onUi({ type: 'select-tab', tab: 'order' });
    setTicketSeed({
      executorId: position.executorId,
      instrument: position.instrument,
      side: Number(position.qty) > 0 ? 'sell' : 'buy',
      type: action === 'close' ? 'market' : 'limit',
      qty: String(qty),
      ...(action === 'protect' && position.mark !== undefined ? { price: position.mark } : {}),
      ...(reduceOnly ? { reduceOnly: true } : {}),
      ...(action === 'protect' ? { tpSlOpen: true } : {}),
      nonce: Date.now(),
    });
  };
  const dock = buildDockViews({
    t,
    view,
    ui,
    busy: props.busy,
    onDecide: (actionId, outcome) => {
      props.onDecideApproval?.(actionId, outcome);
      onUi({ type: 'approval-decided', actionId });
    },
    loadBook: props.loadBook,
    ...(props.pickSymbol === undefined ? {} : { pickSymbol: props.pickSymbol }),
    approvalPolicy,
    onApprovalPolicy: (actionId, policy) => { setApprovalPolicy(policy); props.onApprovalPolicy?.(actionId, policy); },
    ...(props.onSimulateApprovalTimeout === undefined ? {} : { onSimulateTimeout: props.onSimulateApprovalTimeout }),
    ticketSeed,
    onPositionAction,
    onSubmitTicket: (call) => {
      props.onSubmitTicket?.(call);
      onUi({ type: 'order-submitted' });
      setTicketSeed(undefined);
    },
  });
  /*
   * 页签表 = 内建五页 + 下游插件注入的页。活动 id 可能来自一个已经被撤销的
   * 插件页签（注册表晚到/撤走都是正常时序），所以先回退，再决定正文。
   */
  const tabs = useSessionTabs();
  const activeView = resolveActiveSessionView(tabs, ui.activeView);
  const PluginTab = tabs.find((tab) => tab.id === activeView && tab.component !== undefined)?.component;
  const chat = (
    <ChatView t={t} view={view} mode={ui.chatMode} onMode={(mode) => onUi({ type: 'set-chat-mode', mode })} selectedAccountIds={ui.selectedAccountIds} {...(props.chatHistory === undefined ? {} : { chatHistory: props.chatHistory })} />
  );
  const body = activeView === 'chat' ? (
    chat
  ) : activeView === 'trajectory' ? (
    <TrajectoryView t={t} view={view} />
  ) : activeView === 'trade' ? (
    <TradeView t={t} view={view} selectedAccountIds={ui.selectedAccountIds} {...(props.tradeStats === undefined ? {} : { tradeStats: props.tradeStats })} {...(props.equityCard === undefined ? {} : { equityCard: props.equityCard })} {...(props.onDownloadTransactions === undefined ? {} : { onDownloadTransactions: props.onDownloadTransactions })} {...(props.onDownloadPositions === undefined ? {} : { onDownloadPositions: props.onDownloadPositions })} />
  ) : activeView === 'history' ? (
    <RecordsView t={t} view={view} kind="orders" filters={orderFilters} onFilters={setOrderFilters} visibleAccountIds={ui.selectedAccountIds} />
  ) : activeView === 'fills' ? (
    <RecordsView t={t} view={view} kind="fills" filters={fillFilters} onFilters={setFillFilters} visibleAccountIds={ui.selectedAccountIds} />
  ) : PluginTab === undefined ? (
    chat
  ) : (
    <PluginTab view={view} selectedAccountIds={ui.selectedAccountIds} {...(props.tradeStats === undefined ? {} : { stats: props.tradeStats })} />
  );
  const dockBody = ui.dockTab === 'order' ? dock.order : ui.dockTab === 'positions' ? dock.positions : dock.orders;
  return (
    <section className="dsh-invest-executor-session" data-session-shell>
      <SessionHeader t={t} view={view} {...(props.onBack === undefined ? {} : { onBack: props.onBack })} {...(props.onOpenAgentSession === undefined ? {} : { onOpenAgentSession: props.onOpenAgentSession })}>
        <div className="dsh-invest-executor-session-tabs-row">
          <ViewTabs
            t={t}
            tabs={tabs}
            active={activeView}
            chatMode={ui.chatMode}
            onView={(next) => onUi({ type: 'select-view', view: next })}
            onChatMode={(mode) => onUi({ type: 'set-chat-mode', mode })}
            {...(props.onBrowsePlugins === undefined ? {} : { onBrowsePlugins: props.onBrowsePlugins })}
            {...(props.onCreatePlugin === undefined ? {} : { onCreatePlugin: props.onCreatePlugin })}
          />
          <div className="dsh-invest-executor-session-tabs-actions">
            <button
              className="dsh-invest-executor-session-action-button"
              type="button"
              title={view.status === 'paused' ? t('executor.shell.resumeTitle') : t('executor.shell.pauseTitle')}
              aria-label={view.status === 'paused' ? t('executor.shell.resumeTitle') : t('executor.shell.pauseTitle')}
              onClick={props.onPause}
              disabled={props.onPause === undefined}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M9 5v14M15 5v14" /></svg>
              <span>{view.status === 'paused' ? t('executor.shell.resume') : t('executor.shell.pause')}</span>
            </button>
            <button
              className="dsh-invest-executor-session-action-button dsh-invest-executor-session-action-danger"
              type="button"
              title={t('executor.shell.stopTitle')}
              aria-label={t('executor.shell.stopTitle')}
              onClick={props.onStop}
              disabled={props.onStop === undefined}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><rect x="6" y="6" width="12" height="12" rx="1.5" /></svg>
              <span>{t('executor.shell.stop')}</span>
            </button>
          </div>
        </div>
      </SessionHeader>
      <main className="dsh-invest-executor-session-body" data-session-body key={activeView}>{body}</main>
      <ComposerDock
        t={t}
        executors={view.executors}
        accounts={view.accounts}
        ui={ui}
        pendingApproval={pendingApprovalOf(view, ui).length > 0}
        onUi={onUi}
        onToggleExecutor={(id) => onUi({ type: 'toggle-executor', id })}
        onAllExecutors={() => onUi({ type: 'select-all-executors' })}
        onClearExecutors={() => onUi({ type: 'clear-all-executors' })}
        onSelectOrderAccount={(accountId) => {
          const executor = view.executors.find((entry) => entry.accountId === accountId);
          if (executor !== undefined) onUi({ type: 'select-executor', id: executor.executorId });
        }}
        onSetPositionAccounts={(ids) => onUi({ type: 'set-position-accounts', ids })}
        onSetOrderAccounts={(ids) => onUi({ type: 'set-order-accounts', ids })}
      >
        {dockBody}
      </ComposerDock>
      <SessionStatusLine
        t={t}
        view={view}
        {...(props.tradeStats === undefined ? {} : { tradeStats: props.tradeStats })}
        {...(props.now === undefined ? {} : { now: props.now })}
        {...(props.footIcons === undefined ? {} : { icons: props.footIcons })}
      />
    </section>
  );
}
