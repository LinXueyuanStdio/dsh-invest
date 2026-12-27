import { expect, it, vi } from 'vitest';
import { ComposerDock } from '../src/ComposerDock.tsx';
import { createSessionUiState, reduceSessionUi } from '../src/state.ts';
import { account, executor, flush, mount, sessionView } from './helpers.ts';

const executors = [executor('paper:binance:spot', 'binance', 'spot', 'a1'), executor('live:longbridge:stock', 'longbridge', 'hk', 'a2', 'live')];
const accounts = [account('a1', 'paper:binance:spot', 'USDT', '1000'), { ...account('a2', 'live:longbridge:stock', 'HKD', '42500'), mode: 'live' as const }];

function dock(ui: ReturnType<typeof createSessionUiState>, props: Partial<Parameters<typeof ComposerDock>[0]> = {}) {
  return mount(
    <ComposerDock
      executors={executors}
      accounts={accounts}
      ui={ui}
      pendingApproval={false}
      onUi={() => {}}
      onToggleExecutor={() => {}}
      onAllExecutors={() => {}}
      onClearExecutors={() => {}}
      {...props}
    >
      <div data-dock-content />
    </ComposerDock>,
  );
}

it('puts a single-select account strip in the order tab and selects its executor account', async () => {
  const onSelectOrderAccount = vi.fn();
  const base = createSessionUiState({ executorIds: executors.map((entry) => entry.executorId), accountIds: accounts.map((entry) => entry.accountId) });
  const view = dock({ ...base, dockTab: 'order' }, { onSelectOrderAccount });
  const strip = view.query('[data-dock-accounts]') as HTMLElement;
  expect(strip.getAttribute('data-dock-accounts')).toBe('single');
  expect(strip.textContent).not.toContain('下单账户');
  expect(strip.querySelector('[role="radiogroup"]')?.getAttribute('aria-label')).toBe('下单账户');
  expect(strip.querySelector('.dsh-invest-executor-session-venue')).toBeNull();
  const first = strip.querySelector('[data-dock-account="a1"]')!;
  expect(first.querySelector('[data-dock-account-equity]:first-child')?.textContent).toBe('1,000.00 USDT');
  expect(first.querySelector('[data-dock-account-name]')?.textContent).toContain(accounts[0]!.label);
  expect(first.querySelector('[data-dock-account-mode="paper"]')?.textContent).toBe('模拟');
  const selected = [...strip.querySelectorAll('[data-dock-account][aria-checked="true"]')].map((entry) => entry.getAttribute('data-dock-account'));
  expect(selected).toEqual(['a1']);
  await flush(() => { (view.query('[data-dock-account="a2"]') as HTMLButtonElement).click(); });
  expect(onSelectOrderAccount).toHaveBeenCalledWith('a2');
  view.unmount();
});

it('formats fractional account equity before showing it in the dock', () => {
  const ui = createSessionUiState({ executorIds: executors.map((entry) => entry.executorId) });
  const view = dock({ ...ui, dockTab: 'order' }, {
    accounts: [account('a1', executors[0]!.executorId, 'CNY', '120590.79999999999')],
  });
  expect(view.query('[data-dock-account]')?.textContent).toContain('120,590.80 CNY');
  view.unmount();
});

it('puts a multi-select account strip with select-all in the positions and orders tabs', async () => {
  const onSetPositionAccounts = vi.fn();
  const onSetOrderAccounts = vi.fn();
  const base = createSessionUiState({ executorIds: executors.map((entry) => entry.executorId), accountIds: accounts.map((entry) => entry.accountId) });
  const positionsUi = reduceSessionUi({ ...base, dockTab: 'positions' }, { type: 'set-position-accounts', ids: ['a1'] });
  const view = dock(positionsUi, { onSetPositionAccounts, onSetOrderAccounts });
  expect(view.query('[data-dock-accounts]')!.getAttribute('data-dock-accounts')).toBe('multiple');
  expect(view.query('[data-dock-accounts] [role="group"]')?.getAttribute('aria-label')).toBe('持仓账户');
  expect(view.query('[data-dock-account="a2"] > [data-dock-account-equity]:first-child')?.textContent).toBe('42,500.00 HKD');
  expect(view.query('[data-dock-account-name] + [data-dock-account-mode="live"]')?.textContent).toBe('实盘');
  await flush(() => { (view.query('[data-dock-account="a2"]') as HTMLButtonElement).click(); });
  expect(onSetPositionAccounts).toHaveBeenLastCalledWith(['a1', 'a2']);
  await flush(() => { (view.query('[data-dock-accounts-all]') as HTMLButtonElement).click(); });
  expect(onSetPositionAccounts).toHaveBeenLastCalledWith(['a1', 'a2']);
  view.unmount();

  const ordersUi = reduceSessionUi({ ...base, dockTab: 'orders' }, { type: 'set-order-accounts', ids: ['a2'] });
  const orderView = dock(ordersUi, { onSetPositionAccounts, onSetOrderAccounts });
  expect(orderView.query('[data-dock-accounts] [role="group"]')?.getAttribute('aria-label')).toBe('挂单账户');
  expect(orderView.query('[data-dock-account="a2"] > [data-dock-account-equity]:first-child')?.textContent).toBe('42,500.00 HKD');
  expect(orderView.query('[data-dock-account-name] + [data-dock-account-mode="live"]')?.textContent).toBe('实盘');
  await flush(() => { (orderView.query('[data-dock-account="a1"]') as HTMLButtonElement).click(); });
  expect(onSetOrderAccounts).toHaveBeenLastCalledWith(['a2', 'a1']);
  orderView.unmount();
});

it('keeps the executor picker free of account sections', () => {
  const base = createSessionUiState({ executorIds: executors.map((entry) => entry.executorId), accountIds: accounts.map((entry) => entry.accountId) });
  const view = dock(base);
  expect(view.query('[data-account-menu]')).toBeNull();
  expect(view.query('[data-executor-trigger]')).not.toBeNull();
  view.unmount();
});
