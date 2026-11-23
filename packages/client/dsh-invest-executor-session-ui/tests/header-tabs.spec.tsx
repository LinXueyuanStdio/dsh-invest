import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import { AccountFilter, SessionHeader } from '../src/SessionHeader.tsx';
import { ViewTabs } from '../src/ViewTabs.tsx';
import { createSessionUiState } from '../src/state.ts';
import { account, flush, mount, sessionView } from './helpers.ts';

it('renders five tabs without counts and keeps the chat text separate from the chevron', async () => {
  const html = renderToStaticMarkup(<ViewTabs active="chat" chatMode="balanced" onView={() => {}} onChatMode={() => {}} />);
  for (const label of ['对话', '轨迹', '交易详情', '订单历史', '成交历史']) expect(html).toContain(label);
  expect(html).not.toMatch(/对话\s*(·\s*)?\d/);
  expect(html).toContain('data-chat-trigger');
  expect(html).toContain('data-chat-mode-trigger');
  // 没有宿主动作时，不渲染空 More；插件页签本身直接进 tablist。
  expect(html).not.toContain('data-more-trigger');

  const onView = vi.fn();
  const onBrowsePlugins = vi.fn();
  const onCreatePlugin = vi.fn();
  const view = mount(<ViewTabs active="chat" chatMode="balanced" onView={onView} onChatMode={() => {}} onBrowsePlugins={onBrowsePlugins} onCreatePlugin={onCreatePlugin} />);
  await flush(() => { (view.query('[data-chat-trigger]') as HTMLButtonElement).click(); });
  expect(onView).toHaveBeenCalledWith('chat');
  expect(view.query('[data-chat-mode-menu]')).toBeNull();
  await flush(() => { (view.query('[data-chat-mode-trigger]') as HTMLButtonElement).click(); });
  expect(onView).toHaveBeenCalledTimes(1);
  expect(view.query('[data-chat-mode-menu]')).not.toBeNull();
  expect(view.queryAll('[data-chat-mode-option]')).toHaveLength(3);
  await flush(() => { (view.query('[data-more-trigger]') as HTMLButtonElement).click(); });
  const menu = view.query('[data-more-menu]') as HTMLElement;
  expect(menu).not.toBeNull();
  expect(menu.textContent).toContain('浏览更多插件');
  expect(menu.textContent).toContain('创建你的插件');
  const rows = [...menu.querySelectorAll('[role="menuitem"]')];
  await flush(() => { (rows[0] as HTMLButtonElement).click(); });
  expect(onBrowsePlugins).toHaveBeenCalledTimes(1);
  expect(onCreatePlugin).not.toHaveBeenCalled();
  expect(view.query('[data-more-menu]')).toBeNull();
  await flush(() => { (view.query('[data-more-trigger]') as HTMLButtonElement).click(); });
  const rowsAgain = [...(view.query('[data-more-menu]') as HTMLElement).querySelectorAll('[role="menuitem"]')];
  await flush(() => { (rowsAgain[rowsAgain.length - 1] as HTMLButtonElement).click(); });
  expect(onCreatePlugin).toHaveBeenCalledTimes(1);
});

it('copies a digest and downloads the current view', async () => {
  const writeText = vi.fn(async () => {});
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  const createObjectURL = vi.fn(() => 'blob:preview');
  const revokeObjectURL = vi.fn();
  Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: createObjectURL });
  Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: revokeObjectURL });
  const view = sessionView();
  const ui = createSessionUiState({ executorIds: view.executors.map((e) => e.executorId), accountIds: view.accounts.map((a) => a.accountId) });
  const header = mount(<SessionHeader view={view} ui={ui} onUi={() => {}} />);
  await flush(() => { (header.query('[data-header-action="copy"]') as HTMLButtonElement).click(); });
  expect(writeText).toHaveBeenCalledTimes(1);
  expect(String(writeText.mock.calls[0]![0])).toContain('多市场组合');
  expect(String(writeText.mock.calls[0]![0])).toContain('Binance');
  expect(String(writeText.mock.calls[0]![0])).toContain('## 对话');
  await flush(() => { (header.query('[data-header-action="download"]') as HTMLButtonElement).click(); });
  expect(createObjectURL).toHaveBeenCalledTimes(1);
  expect(revokeObjectURL).toHaveBeenCalledWith('blob:preview');
  header.unmount();
});

it('filters accounts without touching the executor selection', async () => {
  const onToggle = vi.fn();
  const view = mount(<AccountFilter accounts={[account('a1'), account('a2')]} selected={['a1']} onToggle={onToggle} onAll={() => {}} />);
  expect(view.text()).toContain('1 个账户');
  await flush(() => { (view.query('[data-account-filter]') as HTMLButtonElement).click(); });
  expect(view.query('[data-account-menu]')).not.toBeNull();
  await flush(() => { (view.query('[data-account-toggle="a2"]') as HTMLInputElement).click(); });
  expect(onToggle).toHaveBeenCalledWith('a2');
  expect(renderToStaticMarkup(<AccountFilter accounts={[]} selected={[]} onToggle={() => {}} onAll={() => {}} />)).toContain('暂无账户');
});

it('renders the title, accounts, and a status badge without a session summary line', () => {
  const view = sessionView();
  const ui = createSessionUiState({ executorIds: view.executors.map((e) => e.executorId), accountIds: view.accounts.map((a) => a.accountId) });
  const html = renderToStaticMarkup(<SessionHeader view={view} ui={ui} onUi={() => {}} />);
  expect(html).toContain('多市场组合');
  expect(html).toContain('已连接到当前会话');
  expect(html).toContain('data-account-filter');
  expect(html).toContain('data-header-action="copy"');
  expect(html).toContain('data-header-action="download"');
  expect(html).toContain('<h1');
  expect(html).not.toContain('时钟运行中');
  expect(html).not.toContain('根 bar');
  expect(html).not.toContain('合并');
});

it('opens the linked agent session from the status badge', async () => {
  const view = sessionView();
  const linked = { ...view, link: { status: 'linked' as const, sessionId: 'agent-1' } };
  const onOpenAgentSession = vi.fn();
  const tree = mount(
    <SessionHeader
      view={linked}
      ui={createSessionUiState({ executorIds: linked.executors.map((entry) => entry.executorId), accountIds: linked.accounts.map((entry) => entry.accountId) })}
      onUi={() => {}}
      onOpenAgentSession={onOpenAgentSession}
    />,
  );
  await flush(() => { (tree.query('[data-session-agent-link]') as HTMLButtonElement).click(); });
  expect(onOpenAgentSession).toHaveBeenCalledTimes(1);
  tree.unmount();
});
