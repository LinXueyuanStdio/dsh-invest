/**
 * 手动下单:首次风险模态、抽屉契约与摘要。
 *
 * 「点 Header → 风险模态 → 确认 → 抽屉」这条接线用页面测;抽屉本身单独挂载。
 * @module tests/client/manual-order-drawer
 */

import { afterEach, describe, expect, test, vi } from 'vitest';
import { ManualOrderDrawer, type ManualOrderDrawerProps } from '../../src/client/components/manual-order-drawer.tsx';
import { ManualOrderRiskDialog } from '../../src/client/components/manual-order-risk.tsx';
import { TradingWorkspacePage } from '../../src/client/components/trading-workspace-page.tsx';
import type { PlaceOrderInput, TradingApi } from '../../src/client/trading-api.ts';
import { DEFAULT_RISK_LIMITS, type AccountSummary, type HoldingView, type TradingAccount, type ExecutorSession } from '../../src/shared/trading/index.ts';
import { flush, mount } from './helpers/kit.ts';

const t = (key: string, params?: Record<string, string | number>): string => (
  params === undefined ? key : `${key} ${Object.values(params).join(' ')}`
);

const executorSession: ExecutorSession = {
  id: 'r1', slug: 'r1', name: 'Executor Session 1', strategyId: 'main',
  execution: { kind: 'paper', accounts: [{ accountId: 'a1', executorId: 'paper:binance:spot', initialCash: 1000 }] },
  sessionId: '', status: 'running', riskRuleId: 'full-access',  createdAt: 2,
};

const account: TradingAccount = {
  id: 'a1', label: 'Paper', executorId: 'paper', mode: 'paper',
  // 默认 100 的单笔限额装不下 60000 的 0.01 手:测试要的是「能下单」的常态。
  // 硬上限在 Executor Session 的规则配置里，账户不再携带。
  defaultRiskRuleId: 'full-access',  createdAt: 1, updatedAt: 1,
};

/* 测试失败时 portal 会留在 body 里,下一条用例的 inBody 会读到上一条的节点。 */
afterEach(() => {
  document.body.innerHTML = '';
  document.body.style.overflow = '';
});

const summary: AccountSummary = { cash: 1000, positionsValue: 0, equity: 1000, pnl: 0, dayPnl: 0 };

const positions: readonly HoldingView[] = [
  { instrumentId: 'BTC/USDT', qty: 0.12, avgPrice: 60000, markPrice: 61000, notional: 7320 },
];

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
      executorSession={executorSession}
      account={account}
      summary={summary}
      positions={positions}
      onSubmit={onSubmit}
      {...overrides}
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

/** 填一组可提交的数量/价格;抽屉不再预填任何行情,所以每次提交前都要先填。 */
async function fillOrder(qty: string, price: string): Promise<void> {
  await flush(() => { change('order-qty', qty); change('order-price', price); });
}

describe('ManualOrderRiskDialog', () => {
  test('lists all five risks and gates continue behind the acknowledgement', async () => {
    const onContinue = vi.fn();
    const onCancel = vi.fn();
    const view = mount(<ManualOrderRiskDialog t={t} open onCancel={onCancel} onContinue={onContinue} />);
    const dialog = inBody('.dsh-invest-manual-risk')!;
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(dialog.getAttribute('aria-label')).toBe('trading.order.risk.title');
    // 五条风险逐条读得到,不是一句概括。
    expect(dialog.querySelectorAll('.dsh-invest-manual-risk-list li')).toHaveLength(5);
    expect(dialog.textContent).toContain('trading.order.riskFirst.lead');

    const next = inBody('[data-testid="manual-risk-continue"]') as HTMLButtonElement;
    expect(next.disabled).toBe(true);
    await flush(() => { (inBody('[data-testid="manual-risk-ack"]') as HTMLInputElement).click(); });
    expect(next.disabled).toBe(false);
    await flush(() => { next.click(); });
    expect(onContinue).toHaveBeenCalledTimes(1);
    expect(onCancel).not.toHaveBeenCalled();
    view.unmount();
  });

  test('cancel, Escape and backdrop all end the flow without continuing', async () => {
    const onContinue = vi.fn();
    const onCancel = vi.fn();
    const view = mount(<ManualOrderRiskDialog t={t} open onCancel={onCancel} onContinue={onContinue} />);
    await flush(() => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); });
    await flush(() => { inBody('[data-testid="stub-modal-mask"]')!.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    await flush(() => { (inBody('.dsh-invest-manual-risk-actions button') as HTMLButtonElement).click(); });
    expect(onCancel).toHaveBeenCalledTimes(3);
    expect(onContinue).not.toHaveBeenCalled();
    view.unmount();
  });
});

describe('ManualOrderDrawer', () => {
  test('portals the dialog to document.body and renders no inline risk list', async () => {
    const { view } = render();
    const dialog = inBody('[role="dialog"]');
    expect(dialog).not.toBeNull();
    expect(dialog!.getAttribute('aria-modal')).toBe('true');
    expect(dialog!.getAttribute('aria-label')).toBe('trading.order');
    // 风险清单只在首次模态里,抽屉里不再重复。
    expect(inBody('.dsh-invest-order-risk')).toBeNull();
    expect(view.query('[role="dialog"]')).toBeNull();

    await flush(() => { view.rerender(<ManualOrderDrawer t={t} open={false} onClose={vi.fn()} executorSession={executorSession} account={account} onSubmit={vi.fn(async () => {})} />); });
    expect(inBody('[role="dialog"]')).toBeNull();
    view.unmount();
  });

  test('switches side with segmented buttons and changes the submit label', async () => {
    const { view, onSubmit } = render();
    const place = (): HTMLButtonElement => inBody('[data-testid="order-place"]') as HTMLButtonElement;
    expect(place().textContent).toBe('trading.order.placeBuy');
    expect(place().getAttribute('data-side')).toBe('buy');

    await flush(() => { (inBody('[data-testid="order-side-sell"]') as HTMLButtonElement).click(); });
    expect(place().textContent).toBe('trading.order.placeSell');
    expect(place().getAttribute('data-side')).toBe('sell');
    expect((inBody('[data-testid="order-side-sell"]') as HTMLButtonElement).getAttribute('aria-pressed')).toBe('true');

    await fillOrder('1', '100');
    await flush(() => { place().click(); });
    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ side: 'sell' }));
    view.unmount();
  });

  test('starts from the real mark price and never invents one', async () => {
    const withMark = render();
    // 持仓里有 BTC/USDT 的标记价 61000:限价就是它,数量留空等用户填。
    expect((inBody('[data-testid="order-price"]') as HTMLInputElement).value).toBe('61000');
    expect((inBody('[data-testid="order-qty"]') as HTMLInputElement).value).toBe('');
    // 没有数量就没有订单金额,提交按钮是禁用的。
    expect((inBody('[data-testid="order-place"]') as HTMLButtonElement).disabled).toBe(true);
    withMark.view.unmount();

    const noMark = render({ positions: [] });
    // 读不到标记价时留空,而不是填一个看起来像行情的 60000。
    expect((inBody('[data-testid="order-price"]') as HTMLInputElement).value).toBe('');
    expect((inBody('[data-testid="order-place"]') as HTMLButtonElement).disabled).toBe(true);
    noMark.view.unmount();
  });

  test('fills quantity from 25/50/75/Max and recomputes the order value', async () => {
    const { view } = render();
    await flush(() => { change('order-price', '100'); });
    // 买入上限 = 可用现金 1000 / 100 = 10。
    expect(inBody('[data-testid="order-max"]')?.textContent).toContain('10');
    await flush(() => { (inBody('[data-testid="order-qty-25"]') as HTMLButtonElement).click(); });
    expect((inBody('[data-testid="order-qty"]') as HTMLInputElement).value).toBe('2.5');
    expect(inBody('[data-testid="order-value"]')?.textContent).toBe('$250.00');
    await flush(() => { (inBody('[data-testid="order-qty-100"]') as HTMLButtonElement).click(); });
    expect((inBody('[data-testid="order-qty"]') as HTMLInputElement).value).toBe('10');
    view.unmount();
  });

  test('shows order value, mark price, an unknown fee and the risk verdict', async () => {
    const { view } = render();
    await flush(() => { change('order-qty', '2'); change('order-price', '100'); });
    expect(inBody('[data-testid="order-value"]')?.textContent).toBe('$200.00');
    expect(inBody('[data-testid="order-available"]')?.textContent).toBe('$1,000.00');
    expect(inBody('[data-testid="order-mark"]')?.textContent).toContain('$61,000.00');
    // paper 执行器不收手续费:0 是真实值;换到 testnet/live 则画 —(未知)。
    expect(inBody('[data-testid="order-fee"]')?.textContent).toBe('—');
    expect(inBody('[data-testid="order-risk"]')?.getAttribute('data-ok')).toBe('true');

    // 超出 Executor Session 冻结的单笔限额:文案变、提交禁用。
    await flush(() => {
      view.rerender(<ManualOrderDrawer t={t} open onClose={vi.fn()} executorSession={{ ...executorSession, riskRuleConfigSnapshot: { limits: { ...DEFAULT_RISK_LIMITS, maxOrderNotional: 250 } } }} account={account} summary={summary} positions={positions} onSubmit={vi.fn(async () => {})} />);
    });
    await flush(() => { change('order-qty', '3'); change('order-price', '100'); });
    expect(inBody('[data-testid="order-risk"]')?.getAttribute('data-ok')).toBe('false');
    expect(inBody('[data-testid="order-risk"]')?.textContent).toBe('trading.order.riskBlocked');
    expect((inBody('[data-testid="order-place"]') as HTMLButtonElement).disabled).toBe(true);

    // 读不到数量/价格时是 —,不是 $0.00。
    await flush(() => { change('order-qty', 'abc'); });
    expect(inBody('[data-testid="order-value"]')?.textContent).toBe('—');

    // 没有账户摘要时 Available 与 Max 只能画 —。
    await flush(() => { view.rerender(<ManualOrderDrawer t={t} open onClose={vi.fn()} executorSession={executorSession} account={account} onSubmit={vi.fn(async () => {})} />); });
    expect(inBody('[data-testid="order-available"]')?.textContent).toBe('—');
    expect((inBody('[data-testid="order-qty-25"]') as HTMLButtonElement).disabled).toBe(true);
    view.unmount();
  });

  test('uses a symbol select when the account allowlist is not empty', async () => {
    const { view, onSubmit } = render();
    expect((inBody('[data-testid="order-instrument"]') as HTMLElement).tagName).toBe('INPUT');
    await flush(() => {
      view.rerender(<ManualOrderDrawer t={t} open onClose={vi.fn()} executorSession={{ ...executorSession, riskRuleConfigSnapshot: { limits: { ...DEFAULT_RISK_LIMITS, symbolAllowlist: ['BTC/USDT', 'ETH/USDT'] } } }} account={account} summary={summary} onSubmit={onSubmit} />);
    });
    const select = inBody('[data-testid="order-instrument"]') as HTMLSelectElement;
    expect(select.tagName).toBe('SELECT');
    expect([...select.options].map((option) => option.value)).toEqual(['BTC/USDT', 'ETH/USDT']);
    expect(select.value).toBe('BTC/USDT');

    await flush(() => { change('order-instrument', 'ETH/USDT'); });
    await fillOrder('1', '100');
    await flush(() => { (inBody('[data-testid="order-place"]') as HTMLButtonElement).click(); });
    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ instrumentId: 'ETH/USDT' }));
    view.unmount();
  });

  test('closes on Escape, backdrop, the close button and cancel', async () => {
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
    view.unmount();
  });

  test('locks body scrolling while open and restores it afterwards', async () => {
    const { view } = render();
    expect(document.body.style.overflow).toBe('hidden');
    await flush(() => { view.rerender(<ManualOrderDrawer t={t} open={false} onClose={vi.fn()} executorSession={executorSession} account={account} onSubmit={vi.fn(async () => {})} />); });
    expect(document.body.style.overflow).toBe('');
    view.unmount();
    expect(document.body.style.overflow).toBe('');
  });

  test('shows a rejected submit inside the drawer and keeps it open', async () => {
    const onClose = vi.fn();
    const { view } = render({ onClose, onSubmit: vi.fn(async () => { throw new Error('max-order-notional'); }) });
    await fillOrder('0.01', '100');
    await flush(() => { (inBody('[data-testid="order-place"]') as HTMLButtonElement).click(); });
    expect(inBody('.dsh-invest-trade-error')?.textContent).toBe('max-order-notional');
    expect(onClose).not.toHaveBeenCalled();
    // 输入没丢:数量仍是提交前那个值。
    expect((inBody('[data-testid="order-qty"]') as HTMLInputElement).value).toBe('0.01');
    view.unmount();

    // 拒绝的原因不是 Error 时也要有一句可读的话,而不是空字符串。
    const other = render({ onSubmit: vi.fn(async () => { throw 'offline'; }) });
    await fillOrder('0.01', '100');
    await flush(() => { (inBody('[data-testid="order-place"]') as HTMLButtonElement).click(); });
    expect(inBody('.dsh-invest-trade-error')?.textContent).toBe('offline');
    other.view.unmount();
  });

  test('keeps submit disabled while the executorSession is not running and while a submit is in flight', async () => {
    const paused = render({ executorSession: { ...executorSession, status: 'paused' } });
    expect((inBody('[data-testid="order-place"]') as HTMLButtonElement).disabled).toBe(true);
    expect(inBody('.dsh-invest-order-drawer')?.textContent).toContain('trading.session.notRunning');
    paused.view.unmount();

    let resolve: (() => void) | undefined;
    const onClose = vi.fn();
    const pending = render({ onClose, onSubmit: vi.fn(() => new Promise<void>((done) => { resolve = done; })) });
    await fillOrder('0.01', '100');
    await flush(() => { (inBody('[data-testid="order-place"]') as HTMLButtonElement).click(); });
    expect((inBody('[data-testid="order-place"]') as HTMLButtonElement).disabled).toBe(true);
    await flush(() => { resolve?.(); });
    expect(onClose).toHaveBeenCalledTimes(1);
    pending.view.unmount();
  });
});

/** 页面最小客户端:一个 running Executor Session,足以进入 Executor Session 页。 */
function api(overrides: Record<string, unknown> = {}): TradingApi & { readExecutorSessionJournal: ReturnType<typeof vi.fn>; readState: ReturnType<typeof vi.fn> } {
  const readExecutorSessionJournal = vi.fn(async () => ({ records: [], lastSeq: 0, badTail: false }));
  const readState = vi.fn(async () => ({
    accounts: { revision: 1, items: [account] },
    strategies: { revision: 1, items: [{ id: 'main', slug: 'main', name: 'Main', createdAt: 1, updatedAt: 1 }] },
    executorSessions: [executorSession],
  }));
  const client = {
    readState,
    async listRiskRules() { return []; },
    async accountPositions() { return positions; },
    async accountSummary() { return summary; },
    async readExecutorSessionReport() { return {}; },
    readExecutorSessionJournal,
    async listTriggers() { return []; },
    async listTriggerStates() { return []; },
    async openOrders() { return []; },
    async placeOrder() { return {}; },
    ...overrides,
  } as unknown as TradingApi & { readExecutorSessionJournal: ReturnType<typeof vi.fn>; readState: ReturnType<typeof vi.fn> };
  return client;
}

/** 从列表进 Executor Session 页。 */
async function openRun(view: ReturnType<typeof mount>): Promise<void> {
  await flush(() => { (view.query('[data-testid="strategy-open-main"]') as HTMLButtonElement).click(); });
  await flush(() => { (view.query('[data-testid="detail-session-r1"]') as HTMLButtonElement).click(); });
}

describe('TradingWorkspacePage + ManualOrderDrawer', () => {
  test('the first header click opens the risk dialog, confirm then opens the drawer', async () => {
    const view = mount(<TradingWorkspacePage t={t} api={api()} />);
    await flush(() => {});
    await openRun(view);
    const header = view.query('[data-testid="trading-manual-order"]') as HTMLButtonElement;

    await flush(() => { header.click(); });
    expect(inBody('.dsh-invest-manual-risk')).not.toBeNull();
    expect(inBody('.dsh-invest-order-drawer')).toBeNull();
    // 未勾选时「继续」禁用。
    expect((inBody('[data-testid="manual-risk-continue"]') as HTMLButtonElement).disabled).toBe(true);

    await flush(() => { (inBody('[data-testid="manual-risk-ack"]') as HTMLInputElement).click(); });
    await flush(() => { (inBody('[data-testid="manual-risk-continue"]') as HTMLButtonElement).click(); });
    expect(inBody('.dsh-invest-manual-risk')).toBeNull();
    expect(inBody('[role="dialog"]')?.getAttribute('aria-label')).toBe('trading.order');

    await flush(() => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); });
    expect(inBody('[role="dialog"]')).toBeNull();
    expect(document.activeElement).toBe(header);

    // 同一个 Executor Session 第二次点直接进抽屉,不再弹风险模态。
    await flush(() => { header.click(); });
    expect(inBody('.dsh-invest-manual-risk')).toBeNull();
    expect(inBody('[role="dialog"]')?.getAttribute('aria-label')).toBe('trading.order');
    view.unmount();
  });

  test('a placed order closes the drawer, refreshes facts and inserts a YOU decision', async () => {
    const placeOrder = vi.fn(async (_input: unknown) => ({}));
    const client = api({ placeOrder });
    const view = mount(<TradingWorkspacePage t={t} api={client} />);
    await flush(() => {});
    await openRun(view);
    const before = client.readExecutorSessionJournal.mock.calls.length;

    await flush(() => { (view.query('[data-testid="trading-manual-order"]') as HTMLButtonElement).click(); });
    await flush(() => { (inBody('[data-testid="manual-risk-ack"]') as HTMLInputElement).click(); });
    await flush(() => { (inBody('[data-testid="manual-risk-continue"]') as HTMLButtonElement).click(); });
    await flush(() => {
      change('order-qty', '2');
      change('order-price', '100');
    });
    await flush(() => { (inBody('[data-testid="order-place"]') as HTMLButtonElement).click(); });

    // 页面先给这笔单订一个 clientOrderId:日志要按它把 intent 标成「手动」。
    expect(placeOrder).toHaveBeenCalledWith(expect.objectContaining({
      executorSessionId: 'r1', instrumentId: 'BTC/USDT', side: 'buy', qty: 2, limitPrice: 100,
    }));
    const placedInput = placeOrder.mock.calls[0]?.[0] as { clientOrderId?: string } | undefined;
    expect(placedInput?.clientOrderId).toMatch(/^manual_/);
    expect(inBody('[role="dialog"]')).toBeNull();
    // 成功提交后 facts 重新读一次(不是只改界面上的数字):transactions / events / audit 三份。
    expect(client.readExecutorSessionJournal.mock.calls.length).toBe(before + 3);
    // 成功提示走宿主 Toast(portal 到 body):页面内的 notice 出现/消失会把下面的卡片推上推下。
    expect(document.body.textContent).toContain('trading.order.placed');
    // feed 顶部多一条「你」的决策,并计入决策数。
    const you = view.query('[data-author="you"]');
    expect(you).not.toBeNull();
    expect(you!.textContent).toContain('trading.feed.manual.reason');
    expect(you!.textContent).toContain('trading.feed.manual.notified');
    expect(view.query('[data-testid="feed-tab-decisions"] .dsh-invest-session-tab-count')?.textContent).toBe('1');
    view.unmount();
  });

  test('shows an unknown fee on a non-paper account instead of zero', async () => {
    const { view } = render({ account: { ...account, mode: 'testnet' } });
    expect(inBody('[data-testid="order-fee"]')?.textContent).toBe('—');
    view.unmount();
  });
});
