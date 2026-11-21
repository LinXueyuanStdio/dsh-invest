import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import { SESSION_UI_CSS, SessionShell, ensureSessionUiStyles } from '../src/index.ts';
import { createSessionUiState, reduceSessionUi } from '../src/state.ts';
import { flush, mount, sessionView, withPendingApproval } from './helpers.ts';

it('renders the four-part skeleton and five tabs with no counts', () => {
  const view = sessionView();
  const ui = createSessionUiState({ executorIds: view.executors.map((e) => e.executorId), accountIds: view.accounts.map((a) => a.accountId) });
  const html = renderToStaticMarkup(<SessionShell view={view} ui={ui} onUi={() => {}} />);
  for (const marker of ['data-session-header', 'role="tablist"', 'data-session-body', 'data-dock']) expect(html).toContain(marker);
  expect(html).not.toMatch(/对话\s*(·\s*)?\d/);
});

it('keeps the title row and tablist inside one header, above the body', () => {
  /*
   * agent session 的骨架是「一条 header 规则收住 title + tablist」。
   * tablist 若落到 header 外面，左内边距与底边线都会和标题行错开。
   */
  const view = sessionView();
  const ui = createSessionUiState({ executorIds: view.executors.map((e) => e.executorId), accountIds: view.accounts.map((a) => a.accountId) });
  const html = renderToStaticMarkup(<SessionShell view={view} ui={ui} onUi={() => {}} />);
  const header = html.indexOf('data-session-header');
  const title = html.indexOf('data-session-title');
  const tablist = html.indexOf('role="tablist"');
  const body = html.indexOf('data-session-body');
  expect(header).toBeGreaterThan(-1);
  expect(title).toBeGreaterThan(header);
  expect(tablist).toBeGreaterThan(header);
  expect(body).toBeGreaterThan(tablist);
});

it('drops the ticket on the decision render, before the user expands', () => {
  const view = withPendingApproval(sessionView());
  const base = createSessionUiState({ executorIds: view.executors.map((e) => e.executorId), pendingApprovalIds: ['act-2'] });
  const shell = mount(<SessionShell view={view} ui={base} onUi={() => {}} />);
  expect(shell.query('[data-approval-panel]')).not.toBeNull();
  expect(shell.query('[data-ticket-submit]')).toBeNull();
  const decided = reduceSessionUi(base, { type: 'approval-decided', actionId: 'act-2' });
  shell.rerender(<SessionShell view={view} ui={decided} onUi={() => {}} />);
  expect(shell.query('[data-approval-panel]')).toBeNull();
  expect(shell.query('[data-ticket-submit]')).toBeNull();
  expect(shell.query('[data-dock]')!.getAttribute('data-collapsed')).toBe('true');
});

it('collapses the composer when a pending approval disappears from the refreshed view', async () => {
  const view = withPendingApproval(sessionView());
  const base = createSessionUiState({
    executorIds: view.executors.map((entry) => entry.executorId),
    pendingApprovalIds: ['act-2'],
  });
  const onUi = vi.fn();
  const shell = mount(<SessionShell view={view} ui={base} onUi={onUi} />);
  await flush(() => {});
  // 审批由另一个窗口/超时策略结算：本地没有 approval-decided，但 view 里已经没有了。
  shell.rerender(<SessionShell view={{ ...view, approvals: [] }} ui={base} onUi={onUi} />);
  await flush(() => {});
  expect(onUi).toHaveBeenCalledWith({ type: 'close' });
  shell.unmount();
});

it('binds decision and submit to one reducer action each', () => {
  const view = withPendingApproval(sessionView());
  const ui = createSessionUiState({ executorIds: view.executors.map((e) => e.executorId), pendingApprovalIds: ['act-2'] });
  const onUi = vi.fn();
  const shell = mount(<SessionShell view={view} ui={ui} onUi={onUi} />);
  (shell.query('[data-approval-action="allow"]') as HTMLButtonElement).click();
  expect(onUi).toHaveBeenCalledTimes(1);
  expect(onUi.mock.calls[0]![0]).toMatchObject({ type: 'approval-decided' });
});

it('scopes every selector, uses container queries, and injects once', () => {
  const scoped = SESSION_UI_CSS.replace(/\/\*[\s\S]*?\*\//g, '');
  for (const selector of scoped.matchAll(/(^|\})\s*([^@{}][^{}]*)\{/g)) {
    for (const part of (selector[2] ?? '').split(',')) {
      const trimmed = part.trim();
      if (trimmed === '' || trimmed.startsWith('@')) continue;
      expect(trimmed.startsWith('.dsh-invest-executor-session')).toBe(true);
    }
  }
  expect(SESSION_UI_CSS).toContain('@container (max-width: 1000px)');
  expect(SESSION_UI_CSS).toContain('@container (max-width: 560px)');
  expect(SESSION_UI_CSS).toContain('max-height: 0');
  expect(SESSION_UI_CSS).not.toContain('@media (max-width');
  // 底部 composer 不画外阴影（用户明确要求）；只保留 1px 边框与圆角。
  const dockRule = /\.dsh-invest-executor-session-dock \{[^}]*\}/.exec(SESSION_UI_CSS)?.[0] ?? '';
  expect(dockRule).not.toBe('');
  expect(dockRule).not.toContain('box-shadow');
  ensureSessionUiStyles(document);
  ensureSessionUiStyles(document);
  expect(document.querySelectorAll('style[data-dsh-invest-executor="session-ui"]')).toHaveLength(1);
});
