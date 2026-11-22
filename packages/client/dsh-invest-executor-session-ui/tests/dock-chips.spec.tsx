import { expect, it } from 'vitest';
import { ensureSessionUiStyles } from '../src/index.ts';
import { SessionShell } from '../src/SessionShell.tsx';
import { createSessionUiState } from '../src/state.ts';
import { mount, sessionView } from './helpers.ts';

it('makes the three dock chips 32px tall with 13px centered labels', () => {
  ensureSessionUiStyles(document);
  const view = sessionView();
  const ui = createSessionUiState({ executorIds: view.executors.map((entry) => entry.executorId), accountIds: view.accounts.map((entry) => entry.accountId) });
  const shell = mount(<SessionShell view={view} ui={ui} onUi={() => {}} />);
  for (const tab of ['order', 'positions', 'orders']) {
    const chip = shell.query(`[data-dock-tab="${tab}"]`) as HTMLButtonElement;
    const style = getComputedStyle(chip);
    expect(style.height).toBe('32px');
    expect(style.fontSize).toBe('13px');
    expect(style.paddingLeft).toBe('14px');
    expect(style.paddingRight).toBe('14px');
    expect(style.borderRadius).toBe('9px');
    expect(style.display).toBe('inline-flex');
    expect(style.alignItems).toBe('center');
    expect(style.lineHeight).toBe('1');
  }
  shell.unmount();
});
