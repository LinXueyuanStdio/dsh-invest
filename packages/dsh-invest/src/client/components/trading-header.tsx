/**
 * 交易工作区的单行 Header:左边面包屑,右边当前路径动作。
 *
 * 面包屑的 Segment 整块可点开菜单而不是原生 `<select>`:策略和 Run 的切换是
 * 导航,不是表单输入,原生 select 会把「当前在哪」和「改一个值」混成同一件事。
 *
 * @module dsh-invest/client/components/trading-header
 */

import { useCallback, useRef, useState, type ReactElement, type Ref } from 'react';
import { ChevronDown, Inbox, Pencil, Play, Plus } from 'lucide-react';
import { Menu } from '@deepseek-ai/dsh-client-ui-primitives';
import type { TradingRun } from '../../shared/trading/index.ts';
import { pluralKey, type Translate } from '../i18n.ts';
import { getSessionId } from '../shell.ts';
import type { StrategyView, TradingWorkspaceView } from '../trading-workspace.ts';

/** Header 入参。 */
export interface TradingHeaderProps {
  readonly t: Translate;
  readonly view: TradingWorkspaceView;
  readonly strategies: readonly StrategyView[];
  readonly strategy?: StrategyView;
  readonly run?: TradingRun;
  readonly onNavigate: (view: TradingWorkspaceView) => void;
  readonly onAction: (action: 'new-strategy' | 'edit-strategy' | 'run-strategy' | 'manual-order' | 'activity') => void;
  /** 手动下单按钮的引用:抽屉关闭后由页面把焦点还回来。 */
  readonly manualOrderButtonRef?: Ref<HTMLButtonElement>;
  /**
   * 待处理审批数(工作区级,跨 Run)。
   *
   * 徽标读的是它;没有待办时不画数字,但按钮仍在 —— 审计也在这个入口里。
   */
  readonly pendingApprovals?: number;
}

/**
 * 交易 Header。
 * @param props - 见 {@link TradingHeaderProps}。
 * @returns 单行 Header。
 */
export function TradingHeader({ t, view, strategies, strategy, run, onNavigate, onAction, manualOrderButtonRef, pendingApprovals = 0 }: TradingHeaderProps): ReactElement {
  const [open, setOpen] = useState<'strategy' | 'run' | undefined>(undefined);
  const strategySegment = useRef<HTMLButtonElement | null>(null);
  const runSegment = useRef<HTMLButtonElement | null>(null);
  /*
   * portal 模式下弹层的锚点是**触发按钮的矩形**,不是包着它的 span。span 会被
   * 面包屑的 flex 收缩规则改写宽度,量它会把弹层放到按钮左边或下面一截。
   * 回调保持稳定:Menu 把它放进定位 effect 的依赖里,每次渲染换一个新函数会让
   * 弹层在打开期间被反复重新定位。
   */
  const strategyAnchorRect = useCallback((): DOMRect | null => strategySegment.current?.getBoundingClientRect() ?? null, []);
  const runAnchorRect = useCallback((): DOMRect | null => runSegment.current?.getBoundingClientRect() ?? null, []);
  const strategyName = strategy?.name ?? '—';
  /*
   * 徽标回答的是「**当前这个** agent session 能不能直接操作这个策略」。attach 在
   * 别的会话上时画出来,会让用户以为这里的下单/暂停作用在自己正在聊的会话上。
   */
  const attached = strategy?.strategy.attachedSessionId !== undefined
    && strategy.strategy.attachedSessionId === getSessionId();
  const inboxLabel = pendingApprovals > 0
    ? t('trading.inbox.labelWithCount', { count: pendingApprovals })
    : t('trading.inbox.label');
  return (
    <header className="dsh-invest-workspace-header">
      <nav className="dsh-invest-workspace-breadcrumb" aria-label={t('trading.breadcrumb')}>
        <button
          type="button"
          className="dsh-invest-workspace-root"
          data-testid="trading-breadcrumb-root"
          aria-current={view.kind === 'list' ? 'page' : undefined}
          onClick={() => { setOpen(undefined); onNavigate({ kind: 'list' }); }}
        >
          {t('trading.workspace.root')}
        </button>
        {view.kind === 'list' ? null : (
          <>
            {/*
              * 分隔符和它后面的 segment 必须一起换行:窄栏里只剩一个「/」留在
              * 上一行会让人以为后面还有内容被截掉了。
              */}
            <span className="dsh-invest-workspace-crumb">
            <span className="dsh-invest-workspace-slash" aria-hidden="true">/</span>
            <div className="dsh-invest-workspace-segment">
              <Menu
                open={open === 'strategy'}
                selectedId={strategy?.id}
                portal
                getAnchorRect={strategyAnchorRect}
                listClassName="dsh-invest-workspace-menu-card"
                onClose={() => { setOpen(undefined); }}
                onSelect={(id) => {
                  setOpen(undefined);
                  onNavigate({ kind: 'strategy', strategyId: id });
                }}
                items={strategies.map((item) => ({
                  id: item.id,
                  icon: <span className="dsh-invest-workspace-option-mark" aria-hidden="true">{item.name.slice(0, 1).toUpperCase()}</span>,
                  label: (
                    <span className="dsh-invest-workspace-option" data-current={item.id === strategy?.id ? 'true' : undefined}>
                      <span className="dsh-invest-workspace-option-copy">
                        <strong>{item.name}</strong>
                        <small>{item.slug} · {t(pluralKey('trading.runs.count', item.runs.length), { count: item.runs.length })}</small>
                      </span>
                    </span>
                  ),
                }))}
                anchor={(
                  <button
                    ref={strategySegment}
                    type="button"
                    className="dsh-invest-workspace-segment-button"
                    data-testid="trading-strategy-segment"
                    title={strategyName}
                    aria-haspopup="menu"
                    aria-expanded={open === 'strategy'}
                    aria-current={view.kind === 'strategy' ? 'page' : undefined}
                    onClick={() => { setOpen((current) => current === 'strategy' ? undefined : 'strategy'); }}
                  >
                    <span className="dsh-invest-workspace-segment-label">{strategyName}</span>
                    <ChevronDown size={10} aria-hidden="true" />
                  </button>
                )}
              />
            </div>
            </span>
          </>
        )}
        {view.kind === 'run' && run !== undefined ? (
          <>
            <span className="dsh-invest-workspace-crumb">
            <span className="dsh-invest-workspace-slash" aria-hidden="true">/</span>
            <div className="dsh-invest-workspace-segment">
              <Menu
                open={open === 'run'}
                selectedId={run.id}
                align="start"
                portal
                getAnchorRect={runAnchorRect}
                listClassName="dsh-invest-workspace-menu-card"
                onClose={() => { setOpen(undefined); }}
                onSelect={(id) => {
                  setOpen(undefined);
                  onNavigate({ kind: 'run', strategyId: view.strategyId, runId: id });
                }}
                items={(strategy?.runs ?? []).map((item) => ({
                  id: item.id,
                  icon: <span className="dsh-invest-workspace-option-dot" data-status={item.status} aria-hidden="true" />,
                  label: (
                    <span className="dsh-invest-workspace-option" data-current={item.id === run.id ? 'true' : undefined}>
                      <span className="dsh-invest-workspace-option-copy">
                        <strong>{item.name}</strong>
                        <small>{item.slug} · {t(`trading.run.status.${item.status}`)}</small>
                      </span>
                    </span>
                  ),
                }))}
                anchor={(
                  <button
                    ref={runSegment}
                    type="button"
                    className="dsh-invest-workspace-segment-button"
                    data-testid="trading-run-segment"
                    title={run.name}
                    aria-haspopup="menu"
                    aria-expanded={open === 'run'}
                    aria-current="page"
                    onClick={() => { setOpen((current) => current === 'run' ? undefined : 'run'); }}
                  >
                    <span className="dsh-invest-workspace-segment-label">{run.name}</span>
                    <ChevronDown size={10} aria-hidden="true" />
                  </button>
                )}
              />
            </div>
            </span>
          </>
        ) : null}
        {/*
          * 待审批与审计是**工作区级**的:入口挂在面包屑末尾,与当前停在哪个
          * 策略/Run 无关。徽标只在真有等待处理的审批时显示数字。
          */}
        <button
          type="button"
          className="dsh-invest-workspace-inbox"
          data-testid="trading-inbox"
          aria-label={inboxLabel}
          title={inboxLabel}
          onClick={() => { setOpen(undefined); onAction('activity'); }}
        >
          <Inbox size={13} aria-hidden="true" />
          {pendingApprovals > 0 ? <span className="dsh-invest-workspace-inbox-count" aria-hidden="true">{pendingApprovals}</span> : null}
        </button>
      </nav>
      <div className="dsh-invest-workspace-actions">
        {attached ? (
          <span className="dsh-invest-workspace-session">
            <span className="dsh-invest-workspace-session-dot" aria-hidden="true" />
            {t('trading.session.attached')}
          </span>
        ) : null}
        {view.kind === 'list' ? (
          <button type="button" className="dsh-invest-workspace-action is-primary" data-testid="trading-new-strategy" onClick={() => { onAction('new-strategy'); }}>
            <Plus size={12} aria-hidden="true" />{t('trading.workspace.newStrategy')}
          </button>
        ) : null}
        {view.kind === 'strategy' ? (
          <>
            <button type="button" className="dsh-invest-workspace-action" data-testid="trading-edit-strategy" onClick={() => { onAction('edit-strategy'); }}>
              <Pencil size={12} aria-hidden="true" />{t('trading.workspace.editStrategy')}
            </button>
            <button type="button" className="dsh-invest-workspace-action is-primary" data-testid="trading-run-strategy" onClick={() => { onAction('run-strategy'); }}>
              <Play size={12} aria-hidden="true" />{t('trading.workspace.runStrategy')}
            </button>
          </>
        ) : null}
        {view.kind === 'run' ? (
          // 回测 Run 没有订单门:手工下单入口留着只会点出一个不该存在的动作。
          run?.execution.kind === 'backtest' ? null : <button ref={manualOrderButtonRef} type="button" className="dsh-invest-workspace-action is-primary" data-testid="trading-manual-order" aria-haspopup="dialog" onClick={() => { onAction('manual-order'); }}>{t('trading.order')}</button>
        ) : null}
      </div>
    </header>
  );
}
