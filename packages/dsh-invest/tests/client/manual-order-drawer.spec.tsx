/**
 * 手动下单抽屉:portal 契约、首次风险门与摘要。
 *
 * 这里直接挂载抽屉本身(而不是每次都走页面);「Header 点击 → body 里出现抽屉 →
 * Esc 把焦点还给 Header 按钮」这条接线单独用页面测,因为焦点归还是页面的职责。
 * @module tests/client/manual-order-drawer
 */

import { describe, expect, test, vi } from 'vitest';
import { ManualOrderDrawer, type ManualOrderDrawerProps } from '../../src/client/components/manual-order-drawer.tsx';
import { TradingWorkspacePage } from '../../src/client/components/trading-workspace-page.tsx';
import type { PlaceOrderInput, TradingApi } from '../../src/client/trading-api.ts';
import { DEFAULT_RISK_LIMITS, type AccountSummary, type TradingAccount, type TradingRun } from '../../src/shared/trading/index.ts';
import { flush, mount } from './helpers/kit.ts';

const t = (key: string): string => key;

const run: TradingRun = {
  id: 'r1', slug: 'r1', name: 'Run 1', portfolioId: 'main', accountId: 'a1', executionMode: 'paper',
  sessionId: '', status: 'running', riskMode: 'autonomous', riskPolicies: [], createdAt: 2,
};

const account: TradingAccount = {
  id: 'a1', label: 'Paper', executorId: 'paper', mode: 'paper', limits: DEFAULT_RISK_LIMITS,
  defaultRiskMode: 'autonomous', riskPolicyIds: [], createdAt: 1, updatedAt: 1,
};

const summary: AccountSummary = { cash: 1000, positionsValue: 0, equity: 1000, pnl: 0, dayPnl: 0 };

/** body 下的查询:抽屉 portal 到 body,不在挂载容器里。 */
function inBody(selector: string): HTMLElement | null {
  return document.body.querySelector(selector);
}

function render(overrides: Partial<ManualOrderDrawerProps> = {}) {
  const onSubmit = overrides.onSubmit ?? vi.fn(async () => {});
  const onClose = overrides.onClose ?? vi.fn();
  const view = mount(
    <ManualOrderDrawer
      t={t}
      open
      onClose={onClose}
      run={run}
      account={account}
      summary={summary}
      onSubmit={onSubmit}
      {...overrides}
      // 两个回调被上面的展开覆盖时,tight 的断言仍然读得到同一份引用。
    />,
  );
  return { view, onSubmit, onClose };
}

/** 受控输入的赋值:必须走原生 setter,React 才看得见变化。 */
function change(testid: string, value: string): void {
  const input = inBody(`[data-testid="${testid}"]`) as HTMLInputElement | HTMLSelectElement;
  const proto = input instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(input, value);
  input.dispatchEvent(new Event(input instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
}

describe('ManualOrderDrawer', () => {
  test('portals the dialog to document.body, outside the provider root', async () => {
    const { view } = render();
    const dialog = inBody('[role="dialog"]');
    expect(dialog).not.toBeNull();
    expect(dialog!.getAttribute('aria-modal')).toBe('true');
    expect(dialog!.getAttribute('aria-label')).toBe('trading.order');
    // portal 的字面判据:provider 根(挂载容器)里没有它。
    expect(view.query('[role="dialog"]')).toBeNull();
    expect(view.text()).not.toContain('order-place');

    await flush(() => { view.rerender(<ManualOrderDrawer t={t} open={false} onClose={vi.fn()} run={run} account={account} onSubmit={vi.fn(async () => {})} />); });
    expect(inBody('[role="dialog"]')).toBeNull();
    view.unmount();
  });

  test('traps Tab inside the dialog and gives focus back when it closes', async () => {
    const trigger = document.createElement('button');
    trigger.textContent = 'open drawer';
    document.body.appendChild(trigger);
    trigger.focus();

    const { view } = render();
    // 打开时脚本先把焦点送进第一个字段。
    expect(document.activeElement?.getAttribute('data-testid')).toBe('order-instrument');

    // 让提交按钮可用,它才是 DOM 顺序里的最后一个可聚焦控件。
    await flush(() => { (inBody('[data-testid="manual-risk-ack"]') as HTMLInputElement).click(); });
    const place = inBody('[data-testid="order-place"]') as HTMLButtonElement;
    place.focus();

    // 最后一个控件上 Tab 绕回第一个(关闭按钮),而不是跑出弹层。
    const forward = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
    document.dispatchEvent(forward);
    expect(forward.defaultPrevented).toBe(true);
    expect(document.activeElement?.getAttribute('aria-label')).toBe('trading.order.drawerClose');

    // 第一个控件上 Shift+Tab 绕回最后一个。
    const backward = new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true, cancelable: true });
    document.dispatchEvent(backward);
    expect(backward.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(place);

    // 关闭后焦点回到打开它的那个控件,不是掉到 body。
    await flush(() => { view.rerender(<ManualOrderDrawer t={t} open={false} onClose={vi.fn()} run={run} account={account} summary={summary} onSubmit={vi.fn(async () => {})} />); });
    expect(document.activeElement).toBe(trigger);
    trigger.remove();
    view.unmount();
  });

  test('gates the first submit behind the risk checklist, then stays acknowledged', async () => {
    const { view, onSubmit, onClose } = render();
    const risk = inBody('.dsh-invest-order-risk');
    expect(risk).not.toBeNull();
    expect(risk!.textContent).toContain('trading.order.risk.ack');

    const place = (): HTMLButtonElement => inBody('[data-testid="order-place"]') as HTMLButtonElement;
    expect(place().disabled).toBe(true);
    await flush(() => { (inBody('[data-testid="manual-risk-ack"]') as HTMLInputElement).click(); });
    expect(place().disabled).toBe(false);

    await flush(() => { place().click(); });
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit).toHaveBeenCalledWith({
      runId: 'r1', instrumentId: 'BTC/USDT', side: 'buy', qty: 0.01, limitPrice: 60000,
    } as PlaceOrderInput);
    expect(onClose).toHaveBeenCalledTimes(1);

    // 同 run 的第二次打开不再显示清单,提交直接可用。
    await flush(() => { view.rerender(<ManualOrderDrawer t={t} open={false} onClose={onClose} run={run} account={account} summary={summary} onSubmit={onSubmit} />); });
    await flush(() => { view.rerender(<ManualOrderDrawer t={t} open onClose={onClose} run={run} account={account} summary={summary} onSubmit={onSubmit} />); });
    expect(inBody('.dsh-invest-order-risk')).toBeNull();
    expect(place().disabled).toBe(false);
    view.unmount();
  });

  test('shows order value, available cash and the risk limit', async () => {
    const { view } = render();
    await flush(() => { change('order-qty', '2'); change('order-price', '100'); });
    expect(inBody('[data-testid="order-value"]')?.textContent).toBe('$200.00');
    expect(inBody('[data-testid="order-available"]')?.textContent).toBe('$1,000.00');
    expect(inBody('[data-testid="order-limit"]')?.textContent).toBe('$100.00');

    // 读不到数量/价格时是 —,不是 $0.00。
    await flush(() => { change('order-qty', 'abc'); });
    expect(inBody('[data-testid="order-value"]')?.textContent).toBe('—');

    // 没有账户摘要时 Available 只能画 —。
    await flush(() => { view.rerender(<ManualOrderDrawer t={t} open onClose={vi.fn()} run={run} account={account} onSubmit={vi.fn(async () => {})} />); });
    expect(inBody('[data-testid="order-available"]')?.textContent).toBe('—');

    // Run 冻结的限额快照优先于账户当前限额。
    await flush(() => {
      view.rerender(<ManualOrderDrawer t={t} open onClose={vi.fn()} run={{ ...run, riskLimitsSnapshot: { ...DEFAULT_RISK_LIMITS, maxOrderNotional: 250 } }} account={account} summary={summary} onSubmit={vi.fn(async () => {})} />);
    });
    expect(inBody('[data-testid="order-limit"]')?.textContent).toBe('$250.00');

    // 账户与 Run 都没有限额时同样画 —(不编一个默认值)。
    await flush(() => {
      view.rerender(<ManualOrderDrawer t={t} open onClose={vi.fn()} run={run} account={{ ...account, limits: {} as never }} summary={summary} onSubmit={vi.fn(async () => {})} />);
    });
    expect(inBody('[data-testid="order-limit"]')?.textContent).toBe('—');
    view.unmount();
  });

  test('uses a symbol select when the account allowlist is not empty', async () => {
    const { view, onSubmit } = render();
    expect((inBody('[data-testid="order-instrument"]') as HTMLElement).tagName).toBe('INPUT');
    await flush(() => {
      view.rerender(<ManualOrderDrawer t={t} open onClose={vi.fn()} run={run} account={{ ...account, limits: { ...DEFAULT_RISK_LIMITS, symbolAllowlist: ['BTC/USDT', 'ETH/USDT'] } }} summary={summary} onSubmit={onSubmit} />);
    });
    const select = inBody('[data-testid="order-instrument"]') as HTMLSelectElement;
    expect(select.tagName).toBe('SELECT');
    expect([...select.options].map((option) => option.value)).toEqual(['BTC/USDT', 'ETH/USDT']);
    expect(select.value).toBe('BTC/USDT');

    await flush(() => { change('order-instrument', 'ETH/USDT'); (inBody('[data-testid="manual-risk-ack"]') as HTMLInputElement).click(); });
    await flush(() => { (inBody('[data-testid="order-place"]') as HTMLButtonElement).click(); });
    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ instrumentId: 'ETH/USDT' }));
    view.unmount();
  });

  test('closes on Escape, backdrop, the close button and cancel — without acknowledging', async () => {
    const onClose = vi.fn();
    const { view } = render({ onClose });
    await flush(() => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); });
    expect(onClose).toHaveBeenCalledTimes(1);

    await flush(() => { inBody('.dsh-invest-order-drawer-overlay')!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); });
    expect(onClose).toHaveBeenCalledTimes(2);

    await flush(() => { (inBody('.dsh-invest-order-drawer-head button') as HTMLButtonElement).click(); });
    expect(onClose).toHaveBeenCalledTimes(3);

    await flush(() => { (inBody('.dsh-invest-order-drawer-actions button') as HTMLButtonElement).click(); });
    expect(onClose).toHaveBeenCalledTimes(4);

    // 抽屉内部点一下不该关闭(遮罩判定按 target === currentTarget)。
    await flush(() => { inBody('.dsh-invest-order-drawer')!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); });
    expect(onClose).toHaveBeenCalledTimes(4);

    // 取消以后风险门仍在:上次打开时勾过的 checkbox 也回到未勾选。
    await flush(() => {
      (inBody('[data-testid="manual-risk-ack"]') as HTMLInputElement).click();
      view.rerender(<ManualOrderDrawer t={t} open={false} onClose={onClose} run={run} account={account} summary={summary} onSubmit={vi.fn(async () => {})} />);
    });
    await flush(() => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); });
    expect(onClose).toHaveBeenCalledTimes(4);
    await flush(() => {
      view.rerender(<ManualOrderDrawer t={t} open onClose={onClose} run={run} account={account} summary={summary} onSubmit={vi.fn(async () => {})} />);
    });
    expect(inBody('.dsh-invest-order-risk')).not.toBeNull();
    expect((inBody('[data-testid="manual-risk-ack"]') as HTMLInputElement).checked).toBe(false);
    expect((inBody('[data-testid="order-place"]') as HTMLButtonElement).disabled).toBe(true);
    view.unmount();
  });

  test('locks body scrolling while open and restores it afterwards', async () => {
    const { view } = render();
    expect(document.body.style.overflow).toBe('hidden');
    await flush(() => { view.rerender(<ManualOrderDrawer t={t} open={false} onClose={vi.fn()} run={run} account={account} onSubmit={vi.fn(async () => {})} />); });
    expect(document.body.style.overflow).toBe('');
    view.unmount();
    expect(document.body.style.overflow).toBe('');
  });

  test('shows a rejected submit inside the drawer and keeps the gate', async () => {
    const onClose = vi.fn();
    const { view } = render({ onClose, onSubmit: vi.fn(async () => { throw new Error('max-order-notional'); }) });
    await flush(() => {
      (inBody('[data-testid="manual-risk-ack"]') as HTMLInputElement).click();
    });
    await flush(() => { (inBody('[data-testid="order-place"]') as HTMLButtonElement).click(); });
    expect(inBody('.dsh-invest-trade-error')?.textContent).toBe('max-order-notional');
    expect(onClose).not.toHaveBeenCalled();
    expect(inBody('.dsh-invest-order-risk')).not.toBeNull();
    view.unmount();

    // 拒绝的原因不是 Error 时也要有一句可读的话,而不是空字符串。
    const other = render({ onSubmit: vi.fn(async () => { throw 'offline'; }) });
    await flush(() => { (inBody('[data-testid="manual-risk-ack"]') as HTMLInputElement).click(); });
    await flush(() => { (inBody('[data-testid="order-place"]') as HTMLButtonElement).click(); });
    expect(inBody('.dsh-invest-trade-error')?.textContent).toBe('offline');
    other.view.unmount();
  });

  test('keeps submit disabled while the run is not running and while a submit is in flight', async () => {
    const paused = render({ run: { ...run, status: 'paused' } });
    expect((inBody('[data-testid="order-place"]') as HTMLButtonElement).disabled).toBe(true);
    expect(inBody('.dsh-invest-order-drawer')?.textContent).toContain('trading.run.notRunning');
    paused.view.unmount();

    let resolve: (() => void) | undefined;
    const onClose = vi.fn();
    const pending = render({ onClose, onSubmit: vi.fn(() => new Promise<void>((done) => { resolve = done; })) });
    await flush(() => { (inBody('[data-testid="manual-risk-ack"]') as HTMLInputElement).click(); });
    await flush(() => { (inBody('[data-testid="order-place"]') as HTMLButtonElement).click(); });
    expect((inBody('[data-testid="order-place"]') as HTMLButtonElement).disabled).toBe(true);
    await flush(() => { resolve?.(); });
    expect(onClose).toHaveBeenCalledTimes(1);
    pending.view.unmount();
  });
});

/** 页面最小客户端:一个 running Run,足以进入 Run 页。 */
function api(overrides: Record<string, unknown> = {}): TradingApi & { readRunJournal: ReturnType<typeof vi.fn> } {
  const readRunJournal = vi.fn(async () => ({ records: [], lastSeq: 0, badTail: false }));
  const state = {
    accounts: { revision: 1, items: [account] },
    portfolios: { revision: 1, items: [{ id: 'main', slug: 'main', name: 'Main', accountIds: ['a1'], createdAt: 1, updatedAt: 1 }] },
    runs: [run],
  };
  const client = {
    async readState() { return state as never; },
    async listRiskPolicies() { return []; },
    async accountPositions() { return []; },
    async accountSummary() { return summary; },
    async readRunReport() { return {}; },
    readRunJournal,
    async listTriggers() { return []; },
    async listTriggerStates() { return []; },
    async openOrders() { return []; },
    async placeOrder() { return {}; },
    ...overrides,
  } as unknown as TradingApi & { readRunJournal: ReturnType<typeof vi.fn> };
  return client;
}

/** 从列表进 Run 页。 */
async function openRun(view: ReturnType<typeof mount>): Promise<void> {
  await flush(() => { (view.query('[data-testid="strategy-open-main"]') as HTMLButtonElement).click(); });
  await flush(() => { (view.query('[data-testid="detail-run-r1"]') as HTMLButtonElement).click(); });
}

describe('TradingWorkspacePage + ManualOrderDrawer', () => {
  test('the header button opens the portaled drawer and Escape gives focus back', async () => {
    const view = mount(<TradingWorkspacePage t={t} api={api()} />);
    await flush(() => {});
    await openRun(view);
    const header = view.query('[data-testid="trading-manual-order"]') as HTMLButtonElement;
    expect(header).not.toBeNull();

    await flush(() => { header.click(); });
    expect(inBody('[role="dialog"]')).not.toBeNull();
    expect(view.query('[role="dialog"]')).toBeNull();
    // 打开时焦点进第一个字段,否则键盘用户要 Tab 穿过整页。
    expect(document.activeElement?.getAttribute('data-testid')).toBe('order-instrument');

    await flush(() => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); });
    expect(inBody('[role="dialog"]')).toBeNull();
    expect(document.activeElement).toBe(header);
    view.unmount();
  });

  test('a placed order closes the drawer and refreshes the run facts', async () => {
    const placeOrder = vi.fn(async () => ({}));
    const client = api({ placeOrder });
    const view = mount(<TradingWorkspacePage t={t} api={client} />);
    await flush(() => {});
    await openRun(view);
    const before = client.readRunJournal.mock.calls.length;

    await flush(() => { (view.query('[data-testid="trading-manual-order"]') as HTMLButtonElement).click(); });
    await flush(() => {
      change('order-qty', '2');
      change('order-price', '100');
      (inBody('[data-testid="manual-risk-ack"]') as HTMLInputElement).click();
    });
    await flush(() => { (inBody('[data-testid="order-place"]') as HTMLButtonElement).click(); });

    expect(placeOrder).toHaveBeenCalledWith({ runId: 'r1', instrumentId: 'BTC/USDT', side: 'buy', qty: 2, limitPrice: 100 });
    expect(inBody('[role="dialog"]')).toBeNull();
    // 成功提交后 facts 重新读一次(不是只改界面上的数字)。
    expect(client.readRunJournal.mock.calls.length).toBe(before + 2);
    expect(view.text()).toContain('trading.order.placed');
    view.unmount();
  });
});
