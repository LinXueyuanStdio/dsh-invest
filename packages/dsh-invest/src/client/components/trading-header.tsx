/**
 * 交易工作区的单行 Header:左边面包屑,右边当前路径动作。
 *
 * 面包屑的 Segment 整块可点开菜单而不是原生 `<select>`:策略和 Run 的切换是
 * 导航,不是表单输入,原生 select 会把「当前在哪」和「改一个值」混成同一件事。
 *
 * @module dsh-invest/client/components/trading-header
 */

import { useState, type ReactElement, type Ref } from 'react';
import { Check, ChevronDown, Pencil, Play, Plus } from 'lucide-react';
import { Menu } from '@deepseek-ai/dsh-client-ui-primitives';
import type { TradingRun } from '../../shared/trading/index.ts';
import { pluralKey, type Translate } from '../i18n.ts';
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
}

/**
 * 交易 Header。
 * @param props - 见 {@link TradingHeaderProps}。
 * @returns 单行 Header。
 */
export function TradingHeader({ t, view, strategies, strategy, run, onNavigate, onAction, manualOrderButtonRef }: TradingHeaderProps): ReactElement {
  const [open, setOpen] = useState<'strategy' | 'run' | undefined>(undefined);
  const strategyName = strategy?.name ?? '—';
  const attached = strategy?.portfolio.attachedSessionId !== undefined;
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
            <span className="dsh-invest-workspace-slash" aria-hidden="true">/</span>
            <div className="dsh-invest-workspace-segment">
              <Menu
                open={open === 'strategy'}
                selectedId={strategy?.id}
                listClassName="dsh-invest-workspace-menu-card"
                onClose={() => { setOpen(undefined); }}
                onSelect={(id) => {
                  setOpen(undefined);
                  onNavigate({ kind: 'strategy', strategyId: id });
                }}
                items={strategies.map((item) => ({
                  id: item.id,
                  label: <span className="dsh-invest-workspace-option"><span><strong>{item.name}</strong><small>{item.slug} · {t(pluralKey('trading.runs.count', item.runs.length), { count: item.runs.length })}</small></span>{item.id === strategy?.id ? <Check size={11} aria-hidden="true" /> : null}</span>,
                }))}
                anchor={(
                  <button
                    type="button"
                    className="dsh-invest-workspace-segment-button"
                    data-testid="trading-strategy-segment"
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
          </>
        )}
        {view.kind === 'run' && run !== undefined ? (
          <>
            <span className="dsh-invest-workspace-slash" aria-hidden="true">/</span>
            <div className="dsh-invest-workspace-segment">
              <Menu
                open={open === 'run'}
                selectedId={run.id}
                align="end"
                listClassName="dsh-invest-workspace-menu-card"
                onClose={() => { setOpen(undefined); }}
                onSelect={(id) => {
                  setOpen(undefined);
                  onNavigate({ kind: 'run', strategyId: view.strategyId, runId: id });
                }}
                items={(strategy?.runs ?? []).map((item) => ({
                  id: item.id,
                  label: <span className="dsh-invest-workspace-option"><span><strong>{item.name}</strong><small>{item.slug} · {t(`trading.run.status.${item.status}`)}</small></span>{item.id === run.id ? <Check size={11} aria-hidden="true" /> : null}</span>,
                }))}
                anchor={(
                  <button
                    type="button"
                    className="dsh-invest-workspace-segment-button"
                    data-testid="trading-run-segment"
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
          </>
        ) : null}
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
          <>
            <button type="button" className="dsh-invest-workspace-action" data-testid="trading-activity" onClick={() => { onAction('activity'); }}>{t('trading.activity')}</button>
            {/* 回测 Run 没有订单门:手工下单入口留着只会点出一个不该存在的动作。 */}
            {run?.kind === 'backtest' ? null : <button ref={manualOrderButtonRef} type="button" className="dsh-invest-workspace-action is-primary" data-testid="trading-manual-order" aria-haspopup="dialog" onClick={() => { onAction('manual-order'); }}>{t('trading.order')}</button>}
          </>
        ) : null}
      </div>
    </header>
  );
}
