import { registerExecutorSessionTab, type ExecutorSessionTabProps } from 'dsh-invest-executor-ui';
import { expect, it, vi } from 'vitest';
import { SessionShell } from '../src/SessionShell.tsx';
import { buildSessionTabs, CORE_SESSION_TABS, resolveActiveSessionView } from '../src/session-tabs.ts';
import { createSessionUiState, reduceSessionUi } from '../src/state.ts';
import { flush, mount, sessionView } from './helpers.ts';

function Body(): null {
  return null;
}

function stateOf(view: ReturnType<typeof sessionView>) {
  return createSessionUiState({
    executorIds: view.executors.map((entry) => entry.executorId),
    accountIds: view.accounts.map((entry) => entry.accountId),
  });
}

it('orders plugin tabs among the core tabs and falls back after the core five', () => {
  const tabs = buildSessionTabs([
    { id: 'demo:late', label: 'late', component: Body },
    { id: 'demo:early', label: 'early', order: 5, component: Body },
  ]);
  expect(tabs.slice(0, 3).map((tab) => tab.id)).toEqual(['chat', 'demo:early', 'trajectory']);
  expect(tabs.at(-1)?.id).toBe('demo:late');
  expect(CORE_SESSION_TABS.map((tab) => tab.id)).toEqual(['chat', 'trajectory', 'trade', 'history', 'fills']);
});

it('falls back to chat when the active plugin tab disappears', () => {
  const tabs = buildSessionTabs([]);
  expect(resolveActiveSessionView(tabs, 'demo:gone')).toBe('chat');
  expect(resolveActiveSessionView(tabs, 'history')).toBe('history');
});

it('translates core labels and leaves provider labels verbatim', async () => {
  const view = sessionView();
  const shell = mount(<SessionShell view={view} ui={stateOf(view)} onUi={() => {}} />);
  let dispose = (): void => { /* 注册失败时没有可撤的 */ };
  await flush(() => {
    dispose = registerExecutorSessionTab({ id: 'demo:literal', label: 'executor.tab.chat', component: Body });
  });
  try {
    expect((shell.query('[data-chat-trigger]') as HTMLElement).textContent).toBe('对话');
    const more = shell.query('[data-more-trigger]') as HTMLButtonElement;
    expect(more).not.toBeNull();
    await flush(() => { more.click(); });
    // 插件文案不是字典 key：即使长得像，也不能被翻译。
    expect((shell.query('[data-plugin-tab="demo:literal"]') as HTMLElement).querySelector('.dsh-invest-executor-session-more-label')!.textContent).toBe('executor.tab.chat');
  } finally {
    await flush(() => { dispose(); });
    shell.unmount();
  }
});

it('shows a tab registered after mount, renders its body on selection, and falls back on disposal', async () => {
  const view = sessionView();
  const base = stateOf(view);
  const onUi = vi.fn();
  const seen: ExecutorSessionTabProps[] = [];
  const tradeStats = { a1: { equity: 10_000, pnl: 120.5, dayPnl: 8, positionsValue: 6_840 } };
  const shell = mount(<SessionShell view={view} ui={base} onUi={onUi} />);
  const strip = (): HTMLElement => shell.query('[role="tablist"]') as HTMLElement;
  expect(strip().querySelector('[data-plugin-tab="demo:depth"]')).toBeNull();

  let dispose = (): void => { /* 注册失败时没有可撤的 */ };
  // 页面已经画完才注册：provider 的 client 半晚到是正常时序。
  await flush(() => {
    dispose = registerExecutorSessionTab({
      id: 'demo:depth', label: '深度', order: 25,
      component: (props) => {
        seen.push(props);
        return <div data-plugin-session-tab={props.view.executorSessionId}>深度正文 · {props.selectedAccountIds.length} 个账户</div>;
      },
    });
  });
  try {
    // 插件页签不进 tablist 本体，而是收在末尾的 More 里。
    expect(strip().querySelector('[data-plugin-tab="demo:depth"]')).toBeNull();
    const more = shell.query('[data-more-trigger]') as HTMLButtonElement;
    expect(more).not.toBeNull();
    await flush(() => { more.click(); });
    const tab = shell.query('[data-plugin-tab="demo:depth"]') as HTMLElement | null;
    expect(tab).not.toBeNull();
    expect(tab!.textContent).toContain('深度');

    await flush(() => { (tab!.querySelector('button') as HTMLButtonElement).click(); });
    expect(onUi).toHaveBeenCalledWith({ type: 'select-view', view: 'demo:depth' });

    shell.rerender(<SessionShell view={view} ui={reduceSessionUi(base, { type: 'select-view', view: 'demo:depth' })} onUi={onUi} tradeStats={tradeStats} />);
    const body = shell.query('[data-plugin-session-tab]');
    expect(body).not.toBeNull();
    expect(body!.textContent).toContain('深度正文');
    expect(shell.query('[data-chat]')).toBeNull();
    const received = seen.at(-1)!;
    expect(received.view.executorSessionId).toBe('es_1');
    expect(received.selectedAccountIds).toEqual(base.selectedAccountIds);
    // 宿主补的账户汇总随页签正文一起下传（交易动态页签用它画权益/盈亏）。
    expect(received.stats).toEqual(tradeStats);

    await flush(() => { dispose(); });
    expect(shell.query('[data-plugin-tab="demo:depth"]')).toBeNull();
    // More 入口始终在末尾；没有插件页签时给一条可读的空态，而不是把入口藏起来。
    const emptyMore = shell.query('[data-more-trigger]') as HTMLButtonElement;
    expect(emptyMore).not.toBeNull();
    await flush(() => { emptyMore.click(); });
    const menu = shell.query('[data-more-menu]') as HTMLElement;
    expect(menu.textContent).toContain('浏览更多插件');
    expect(menu.textContent).toContain('创建你的插件');
    // 活动 id 还停在已撤销的页签上：正文必须回退到对话，不能落进最后那个内建分支。
    expect(shell.query('[data-plugin-session-tab]')).toBeNull();
    expect(shell.query('[data-chat]')).not.toBeNull();
  } finally {
    dispose();
    shell.unmount();
  }
});
