import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import { SESSION_UI_CSS, SessionShell, ensureSessionUiStyles } from '../src/index.ts';
import { createSessionUiState } from '../src/state.ts';
import { mount, sessionView, withPendingApproval } from './helpers.ts';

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

it('sends the approval decision without optimistically hiding the card', () => {
  const view = withPendingApproval(sessionView());
  const ui = createSessionUiState({ executorIds: view.executors.map((entry) => entry.executorId) });
  const onUi = vi.fn();
  const onDecideApproval = vi.fn();
  const shell = mount(<SessionShell view={view} ui={ui} onUi={onUi} onDecideApproval={onDecideApproval} />);
  (shell.query('[data-approval-action="allow"]') as HTMLButtonElement).click();
  expect(onDecideApproval).toHaveBeenCalledWith('act-2', 'approved');
  expect(onUi).not.toHaveBeenCalledWith({ type: 'approval-decided', actionId: 'act-2' });
  shell.unmount();
});

it('scopes every selector, uses container queries, and injects once', () => {
  const scoped = SESSION_UI_CSS.replace(/\/\*[\s\S]*?\*\//g, '');
  for (const selector of scoped.matchAll(/(^|\})\s*([^@{}][^{}]*)\{/g)) {
    for (const part of (selector[2] ?? '').split(',')) {
      const trimmed = part.trim();
      if (trimmed === '' || trimmed.startsWith('@')) continue;
      // @keyframes 里的 from/to/百分比是动画步骤,不是需要命名空间的选择器。
      if (trimmed === 'from' || trimmed === 'to' || /^\d+(\.\d+)?%$/.test(trimmed)) continue;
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
