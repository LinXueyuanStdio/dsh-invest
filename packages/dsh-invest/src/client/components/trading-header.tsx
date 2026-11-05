/**
 * 交易工作区的单行 Header:左边面包屑,右边当前路径动作。
 *
 * 面包屑的 Segment 整块可点开菜单而不是原生 `<select>`:策略和 Run 的切换是
 * 导航,不是表单输入,原生 select 会把「当前在哪」和「改一个值」混成同一件事。
 *
 * @module dsh-invest/client/components/trading-header
 */

import { useCallback, useEffect, useRef, useState, type ReactElement, type ReactNode, type Ref } from 'react';
import { Check, ChevronDown, Download, Inbox, Pencil, Play, Plus, Search } from 'lucide-react';
import { Menu, MenuItemButton } from '@deepseek-ai/dsh-client-ui-primitives';
import type { TradingRun } from '../../shared/trading/index.ts';
import { pluralKey, type Translate } from '../i18n.ts';
import { getSessionId } from '../shell.ts';
import type { StrategyView, TradingWorkspaceView } from '../trading-workspace.ts';

/**
 * 选项超过这个数量才在菜单顶部放搜索框。
 *
 * 低于它时整个列表一屏内可以扫完,搜索框只是把「点一下」变成「点一下再打字」。
 */
const MENU_SEARCH_THRESHOLD = 20;

/**
 * 按用户看得见的文字匹配。needle 已经 trim + 小写。
 * @param needle - 小写搜索词;空串匹配全部。
 * @param parts - 名称、标识、状态等可匹配字段。
 * @returns 是否命中。
 */
function matchesMenuQuery(needle: string, parts: readonly string[]): boolean {
  return needle === '' || parts.some((part) => part.toLowerCase().includes(needle));
}

/** Header 向右发出的动作;页面负责解释它。 */
export type TradingHeaderAction =
  | 'new-strategy' | 'edit-strategy' | 'run-strategy' | 'manual-order' | 'activity' | 'downloads';

/** Header 入参。 */
export interface TradingHeaderProps {
  readonly t: Translate;
  readonly view: TradingWorkspaceView;
  readonly strategies: readonly StrategyView[];
  readonly strategy?: StrategyView;
  readonly run?: TradingRun;
  readonly onNavigate: (view: TradingWorkspaceView) => void;
  readonly onAction: (action: TradingHeaderAction) => void;
  /** 手动下单按钮的引用:抽屉关闭后由页面把焦点还回来。 */
  readonly manualOrderButtonRef?: Ref<HTMLButtonElement>;
  /** 下载入口的引用:从下载页返回后由页面把焦点还回来。 */
  readonly downloadsButtonRef?: Ref<HTMLButtonElement>;
  /**
   * 待处理审批数(工作区级,跨 Run)。
   *
   * 徽标读的是它;没有待办时不画数字,但按钮仍在 —— 审计也在这个入口里。
   */
  readonly pendingApprovals?: number;
}

/** 长列表下拉顶部的过滤框。 */
function MenuSearch({ label, value, onChange }: {
  readonly label: string;
  readonly value: string;
  readonly onChange: (value: string) => void;
}): ReactElement {
  const input = useRef<HTMLInputElement | null>(null);
  /*
   * 打开菜单即聚焦。Menu 的 portal 首帧用 visibility:hidden 量尺寸,那一刻
   * focus() 会落空,所以先试一次、再在随后几帧里重试,直到它真的拿到焦点。
   * 方向键仍归 Menu 管(输入框不是 button);这里只负责把光标放进去。
   */
  useEffect(() => {
    const focus = (): void => {
      const element = input.current;
      if (element === null) return;
      element.focus();
    };
    focus();
    if (typeof requestAnimationFrame !== 'function') return undefined;
    let frame = 0;
    let remaining = 4;
    const retry = (): void => {
      const element = input.current;
      if (element === null) return;
      if (document.activeElement !== element && remaining > 0) {
        remaining -= 1;
        element.focus();
        frame = requestAnimationFrame(retry);
      }
    };
    frame = requestAnimationFrame(retry);
    return () => { cancelAnimationFrame(frame); };
  }, []);
  return (
    <label className="dsh-invest-workspace-menu-search">
      <Search size={13} aria-hidden="true" />
      <input
        ref={input}
        type="search"
        data-testid="trading-menu-search"
        className="dsh-invest-workspace-menu-search-input"
        aria-label={label}
        placeholder={label}
        value={value}
        onChange={(event) => { onChange(event.target.value); }}
      />
    </label>
  );
}

/**
 * 交易 Header。
 * @param props - 见 {@link TradingHeaderProps}。
 * @returns 单行 Header。
 */
export function TradingHeader({ t, view, strategies, strategy, run, onNavigate, onAction, manualOrderButtonRef, downloadsButtonRef, pendingApprovals = 0 }: TradingHeaderProps): ReactElement {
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
  const [strategyQuery, setStrategyQuery] = useState('');
  const [runQuery, setRunQuery] = useState('');
  const runs = strategy?.runs ?? [];
  const strategiesSearchable = strategies.length > MENU_SEARCH_THRESHOLD;
  const runsSearchable = runs.length > MENU_SEARCH_THRESHOLD;
  const closeMenus = useCallback(() => {
    setOpen(undefined);
    setStrategyQuery('');
    setRunQuery('');
  }, []);
  const toggleMenu = (kind: 'strategy' | 'run'): void => {
    // 每次切换都从完整列表开始:两个列表的搜索词互不相干,也不跨打开存活。
    setStrategyQuery('');
    setRunQuery('');
    setOpen((current) => current === kind ? undefined : kind);
  };
  const strategyNeedle = strategyQuery.trim().toLowerCase();
  const visibleStrategies = strategies.filter((item) => matchesMenuQuery(strategyNeedle, [item.name, item.slug]));
  const runNeedle = runQuery.trim().toLowerCase();
  const visibleRuns = runs.filter((item) => matchesMenuQuery(runNeedle, [item.name, item.slug, t(`trading.run.status.${item.status}`)]));
  const runStrategyId = view.kind === 'run' ? view.strategyId : undefined;
  const navigateToStrategy = (id: string): void => {
    closeMenus();
    onNavigate({ kind: 'strategy', strategyId: id });
  };
  const navigateToRun = (id: string): void => {
    if (runStrategyId === undefined) return;
    closeMenus();
    onNavigate({ kind: 'run', strategyId: runStrategyId, runId: id });
  };
  /**
   * 一行策略的名字/标识。搜索打开时由我们画当前项的对勾 —— `MenuItemButton`
   * 不参与 Menu 的 selectedId,而静默丢掉这个标记会让「现在在哪」消失。
   */
  const strategyOption = (item: StrategyView, withCheck: boolean): ReactNode => (
    <span className="dsh-invest-workspace-option" data-current={item.id === strategy?.id ? 'true' : undefined}>
      <span className="dsh-invest-workspace-option-copy">
        <strong>{item.name}</strong>
        <small>{item.slug} · {t(pluralKey('trading.runs.count', item.runs.length), { count: item.runs.length })}</small>
      </span>
      {withCheck && item.id === strategy?.id ? <Check size={12} className="dsh-invest-workspace-option-check" aria-hidden="true" /> : null}
    </span>
  );
  /** 一行 Run 的名字/标识与状态;对勾同上。 */
  const runOption = (item: TradingRun, withCheck: boolean): ReactNode => (
    <span className="dsh-invest-workspace-option" data-current={item.id === run?.id ? 'true' : undefined}>
      <span className="dsh-invest-workspace-option-copy">
        <strong>{item.name}</strong>
        <small>{item.slug} · {t(`trading.run.status.${item.status}`)}</small>
      </span>
      {withCheck && item.id === run?.id ? <Check size={12} className="dsh-invest-workspace-option-check" aria-hidden="true" /> : null}
    </span>
  );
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
          onClick={() => { closeMenus(); onNavigate({ kind: 'list' }); }}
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
                onClose={closeMenus}
                onSelect={navigateToStrategy}
                /*
                 * 长列表改用组件行(`children`)而不是 `items`:只有组件行能在列表
                 * 顶部塞进一个非 menuitem 的搜索框。短列表保持宿主数据行,选中勾由
                 * 宿主画。
                 */
                items={strategiesSearchable ? [] : strategies.map((item) => ({
                  id: item.id,
                  icon: <span className="dsh-invest-workspace-option-mark" aria-hidden="true">{item.name.slice(0, 1).toUpperCase()}</span>,
                  label: strategyOption(item, false),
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
                    onClick={() => { toggleMenu('strategy'); }}
                  >
                    <span className="dsh-invest-workspace-segment-label">{strategyName}</span>
                    <ChevronDown size={10} aria-hidden="true" />
                  </button>
                )}
              >
                {strategiesSearchable ? (
                  <>
                    <MenuSearch
                      label={t('trading.breadcrumb.searchStrategy')}
                      value={strategyQuery}
                      onChange={setStrategyQuery}
                    />
                    {visibleStrategies.map((item) => (
                      <MenuItemButton
                        key={item.id}
                        icon={<span className="dsh-invest-workspace-option-mark" aria-hidden="true">{item.name.slice(0, 1).toUpperCase()}</span>}
                        onSelect={() => { navigateToStrategy(item.id); }}
                      >
                        {strategyOption(item, true)}
                      </MenuItemButton>
                    ))}
                    {visibleStrategies.length === 0 ? (
                      <div className="dsh-invest-workspace-menu-empty" data-testid="trading-menu-empty">{t('trading.breadcrumb.noMatch')}</div>
                    ) : null}
                  </>
                ) : null}
              </Menu>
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
                onClose={closeMenus}
                onSelect={navigateToRun}
                items={runsSearchable ? [] : runs.map((item) => ({
                  id: item.id,
                  icon: <span className="dsh-invest-workspace-option-dot" data-status={item.status} aria-hidden="true" />,
                  label: runOption(item, false),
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
                    onClick={() => { toggleMenu('run'); }}
                  >
                    <span className="dsh-invest-workspace-segment-label">{run.name}</span>
                    <ChevronDown size={10} aria-hidden="true" />
                  </button>
                )}
              >
                {runsSearchable ? (
                  <>
                    <MenuSearch
                      label={t('trading.breadcrumb.searchRun')}
                      value={runQuery}
                      onChange={setRunQuery}
                    />
                    {visibleRuns.map((item) => (
                      <MenuItemButton
                        key={item.id}
                        icon={<span className="dsh-invest-workspace-option-dot" data-status={item.status} aria-hidden="true" />}
                        onSelect={() => { navigateToRun(item.id); }}
                      >
                        {runOption(item, true)}
                      </MenuItemButton>
                    ))}
                    {visibleRuns.length === 0 ? (
                      <div className="dsh-invest-workspace-menu-empty" data-testid="trading-menu-empty">{t('trading.breadcrumb.noMatch')}</div>
                    ) : null}
                  </>
                ) : null}
              </Menu>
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
          onClick={() => { closeMenus(); onAction('activity'); }}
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
        {/*
          * 下载入口与当前停在哪个视图无关:它是**工作区级**的另一页(同一 tab 正文里
          * 的局部视图),不在策略列表/详情/Run 的层级里。
          */}
        <button ref={downloadsButtonRef} type="button" className="dsh-invest-workspace-action" data-testid="trading-downloads" data-action="downloads" onClick={() => { onAction('downloads'); }}>
          <Download size={12} aria-hidden="true" />{t('downloads.entry')}
        </button>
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
