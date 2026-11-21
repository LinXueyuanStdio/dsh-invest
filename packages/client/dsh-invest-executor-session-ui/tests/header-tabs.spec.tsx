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

  const onView = vi.fn();
  const view = mount(<ViewTabs active="chat" chatMode="balanced" onView={onView} onChatMode={() => {}} />);
  await flush(() => { (view.query('[data-chat-trigger]') as HTMLButtonElement).click(); });
  expect(onView).toHaveBeenCalledWith('chat');
  expect(view.query('[data-chat-mode-menu]')).toBeNull();
  await flush(() => { (view.query('[data-chat-mode-trigger]') as HTMLButtonElement).click(); });
  expect(onView).toHaveBeenCalledTimes(1);
  expect(view.query('[data-chat-mode-menu]')).not.toBeNull();
  expect(view.queryAll('[data-chat-mode-option]')).toHaveLength(3);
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
