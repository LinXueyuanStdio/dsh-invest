import { describe, expect, test, vi } from 'vitest';
import { ExecutorSessionContext } from '../../src/client/components/session-context.tsx';
import { ExecutorSessionWorkspace, mergeEquityPoints } from '../../src/client/components/session-workspace.tsx';
import { DICT_ZH, fallbackTranslate, interpolate } from '../../src/client/i18n.ts';
import { DEFAULT_RISK_LIMITS, type ExecutorSession } from '../../src/shared/trading/index.ts';
import type { PendingApproval, TradingApi } from '../../src/client/trading-api.ts';
import { setSessionId } from '../../src/client/session.ts';
import { setSidebarResourceFace, setUiWorkspace } from '../../src/client/navigation.ts';
import { flush, mount } from './helpers/kit.ts';

const t = (key: string, params?: Record<string, string | number>): string => params === undefined ? key : `${key}:${Object.values(params).join(':')}`;

/** 真字典(中文)的翻译:断言用户看到的文案,而不是回显的 key。 */
const zh = (key: string, params?: Record<string, string | number>): string =>
  interpolate(DICT_ZH[key as keyof typeof DICT_ZH] ?? key, params);

/** 通知走宿主 Toast(portal 到 body),所以在容器 text() 之外读 alert。 */
function toastText(): string {
  return [...document.body.querySelectorAll('[role="alert"]')].map((node) => node.textContent ?? '').join('\n');
}

const executorSession: ExecutorSession = { id: 'r1', name: 'Executor Session 1', slug: 'r1', strategyId: 'p1', execution: { kind: 'paper', accounts: [{ accountId: 'a1', executorId: 'paper:binance:spot', initialCash: 1000 }] }, sessionId: '', status: 'running', riskRuleId: 'full-access',  createdAt: 1, startedAt: Date.UTC(2026, 9, 19, 8, 2) };

/** 点一个页签。 */
async function clickTab(view: ReturnType<typeof mount>, testId: string): Promise<void> {
  await flush(() => { (view.query(`[data-testid="${testId}"]`) as HTMLButtonElement).click(); });
}


/*
 * 下单表单搬进了 portal 到 body 的抽屉:字段只能在 document 里查,不再属于挂载容器。
 * 首次下单要先勾风险确认,否则提交按钮是 disabled 的。
 */
function drawerField<T extends HTMLElement>(selector: string): T {
  return document.body.querySelector(selector) as T;
}

/** 给抽屉填一组可提交的值;抽屉不再预填任何行情,所以每次提交前都要先填。 */
async function fillManualOrder(qty = '1', price = '100'): Promise<void> {
  const set = (testid: string, value: string): void => {
    const input = drawerField<HTMLInputElement | HTMLSelectElement>(`[data-testid="${testid}"]`);
    const proto = input instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(input, value);
    input.dispatchEvent(new Event(input instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
  };
  await flush(() => {
    // 没有白名单也没有持仓时,标的是空输入;测试像用户一样把它填上。
    if (drawerField<HTMLInputElement>('[data-testid="order-instrument"]').value === '') {
      set('order-instrument', 'BTC/USDT');
    }
    set('order-qty', qty);
    set('order-price', price);
  });
}

async function acknowledgeManualRisk(): Promise<void> {
  // 首次点「手动下单」先出独立风险模态;勾选并继续之后抽屉才出现。
  await flush(() => { drawerField<HTMLInputElement>('[data-testid="manual-risk-ack"]').click(); });
  await flush(() => { drawerField<HTMLButtonElement>('[data-testid="manual-risk-continue"]').click(); });
  await fillManualOrder();
}

function api(overrides: Record<string, unknown> = {}): TradingApi {
  return {
    async readState() { return { accounts: { revision: 1, items: [{ id: 'a1', label: 'Paper', executorId: 'paper', mode: 'paper', limits: {}, defaultRiskRuleId: 'full-access' }] }, strategies: { revision: 1, items: [{ id: 'p1', name: 'Main', slug: 'main', createdAt: 1, updatedAt: 1 }] }, executorSessions: [executorSession] } as never; },
    async accountPositions() { return [{ instrumentId: 'BTC/USDT', qty: 1, avgPrice: 100, markPrice: 110, notional: 110 }]; },
    async accountSummary() { return { cash: 1000, positionsValue: 110, equity: 1110, pnl: 110, dayPnl: 0 }; },
    async readExecutorSessionReport() { return { metrics: { trades: 1, exposurePct: 10 } }; },
    async readExecutorSessionJournal(_id: string, kind: string) {
      if (kind === 'events') return { records: [{ type: 'decision', signalId: 's1' }], lastSeq: 1, badTail: false };
      if (kind === 'audit') return { records: [], lastSeq: 0, badTail: false };
      return { records: [{ type: 'fill', fill: { clientOrderId: 'c1' } }], lastSeq: 1, badTail: false };
    },
    async openOrders() { return [{ clientOrderId: 'o1', side: 'buy', qty: 1 }]; },
    async listTriggers() { return [{ id: 't1', executorSessionId: 'r1', instrumentId: 'BTC/USDT', kind: 'price.cross', threshold: 100, direction: 'above', cooldownMs: 1 }]; },
    async listTriggerStates() { return [{ id: 't1', fireCount: 2, lastFiredAt: 1 }]; },
    async addTrigger() { return { id: 't2' }; },
    async removeTrigger() { return true; },
    async startExecutorSession() { return executorSession; }, async pauseExecutorSession() { return executorSession; }, async stopExecutorSession() { return executorSession; }, async resumeExecutorSession() { return executorSession; },
    async reconcileExecutorSession() { return { ok: true }; },
    async setKillSwitch() { return undefined; },
    async placeOrder() { return {}; },
    async decideApproval() { return {}; },
    async resolveUnknown() { return undefined; },
    ...overrides,
  } as unknown as TradingApi;
}

describe('mergeEquityPoints', () => {
  test('keeps backfilled history and lets the latest page overwrite the same instant', () => {
    const point = (at: number, equity: number) => ({ at, equity, cash: equity, positionsValue: 0 });
    const merged = mergeEquityPoints(
      [point(1, 100), point(2, 101), point(3, 102)],
      [point(3, 999), point(4, 103)],
    );
    expect(merged.map((entry) => entry.at)).toEqual([1, 2, 3, 4]);
    // 同一时刻以最新页为准;旧的历史点不能被整段替换掉。
    expect(merged.find((entry) => entry.at === 3)?.equity).toBe(999);
    expect(merged).toHaveLength(4);
  });

  test('每轮新来的「现在」点替换上一帧,不累积', () => {
    /*
     * host 每次请求都现算一个 `at = now()` 的合成点。若按 at 去重累积，
     * 开着的页面每轮会多留一个点、永不回收 —— 这正是长时间运行后卡顿的来源。
     */
    const point = (at: number, equity: number, live?: boolean) => ({
      at, equity, cash: equity, positionsValue: 0, ...(live === true ? { live: true } : {}),
    });
    let series = mergeEquityPoints([], [point(1, 100), point(2, 101)]);
    for (let round = 0; round < 50; round += 1) {
      series = mergeEquityPoints(series, [point(3 + round, 200 + round, true)]);
    }
    // 历史点只留那两个，合成点始终只有最后一个。
    expect(series.map((entry) => entry.at)).toEqual([1, 2, 52]);
    expect(series.at(-1)?.live).toBe(true);
  });

  test('点数有上限,超出时保留最近的', () => {
    const point = (at: number) => ({ at, equity: at, cash: at, positionsValue: 0 });
    const many = Array.from({ length: 3_000 }, (_, index) => point(index + 1));
    const merged = mergeEquityPoints([], many);
    expect(merged).toHaveLength(2_000);
    expect(merged[0]?.at).toBe(1_001);
    expect(merged.at(-1)?.at).toBe(3_000);
  });
});

describe('ExecutorSessionWorkspace', () => {
  test('renders the identity bar, positions, orders and drives executorSession controls', async () => {
    const view = mount(<ExecutorSessionWorkspace t={t} api={api()} executorSessionId="r1" />);
    await flush(() => {});
    expect(view.text()).toContain('Executor Session 1');
    expect(view.text()).toContain('BTC/USDT');
    // 四个页签:默认 Open orders,触发器收在 Triggers 面板里。
    for (const id of ['session-tab-orders', 'session-tab-triggers', 'session-tab-history', 'session-tab-trades']) {
      expect(view.query(`[data-testid="${id}"]`)).not.toBeNull();
    }
    expect(view.query('[data-testid="session-tab-orders"]')?.getAttribute('aria-selected')).toBe('true');
    // 页签是标准 tablist 结构:选中项可 Tab 到,其余用方向键走;面板指回它的页签。
    const ordersTab = view.query('[data-testid="session-tab-orders"]')!;
    const ordersPanel = view.query('[data-testid="session-panel-orders"]')!;
    expect(ordersTab.getAttribute('role')).toBe('tab');
    // id 按实例唯一(useId),所以断言关系而不是写死字符串。
    const ordersId = ordersTab.getAttribute('id') ?? '';
    expect(ordersId).toMatch(/^session-tab-.+-orders$/);
    expect(ordersTab.getAttribute('aria-controls')).toBe(ordersPanel.getAttribute('id'));
    expect(ordersPanel.getAttribute('id')).toMatch(/^session-panel-.+-orders$/);
    expect(ordersTab.getAttribute('tabindex')).toBe('0');
    expect(ordersPanel.getAttribute('role')).toBe('tabpanel');
    expect(ordersPanel.getAttribute('aria-labelledby')).toBe(ordersId);
    // 未选中的页签不指向不存在或别人的面板。
    expect(view.query('[data-testid="session-tab-triggers"]')?.getAttribute('aria-controls')).toBeNull();
    expect(view.query('[data-testid="session-tab-triggers"]')?.getAttribute('tabindex')).toBe('-1');
    // 页签行也是卡片头:42px + 分隔线,和 Positions/Files 同一规格。
    expect(ordersTab.closest('.dsh-invest-card-head')).not.toBeNull();
    // End / ArrowRight / ArrowLeft / Home 都移动选中项并把焦点带过去。
    await flush(() => { (view.query('[data-testid="session-tab-triggers"]') as HTMLElement).dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true })); });
    expect(view.query('[data-testid="session-tab-trades"]')?.getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(view.query('[data-testid="session-tab-trades"]'));
    await flush(() => { (view.query('[data-testid="session-tab-trades"]') as HTMLElement).dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })); });
    expect(view.query('[data-testid="session-tab-orders"]')?.getAttribute('aria-selected')).toBe('true');
    await flush(() => { (view.query('[data-testid="session-tab-orders"]') as HTMLElement).dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true })); });
    expect(view.query('[data-testid="session-tab-trades"]')?.getAttribute('aria-selected')).toBe('true');
    await flush(() => { (view.query('[data-testid="session-tab-trades"]') as HTMLElement).dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true })); });
    expect(view.query('[data-testid="session-tab-orders"]')?.getAttribute('aria-selected')).toBe('true');
    // 其他键(Enter 等)不归页签键盘逻辑管,也不该被 preventDefault。
    const ignored = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
    (view.query('[data-testid="session-tab-orders"]') as HTMLElement).dispatchEvent(ignored);
    expect(ignored.defaultPrevented).toBe(false);
    expect(view.query('[data-testid="session-tab-orders"]')?.getAttribute('aria-selected')).toBe('true');
    expect(view.text()).toContain('o1');
    // 协议 side 走字典,不直接把 `buy` 画给用户。
    expect(view.text()).toContain('trading.buy 1');
    await clickTab(view, 'session-tab-triggers');
    expect(view.text()).toContain('trading.trigger.kind.priceCross 100');
    // 选中后 aria-controls 才有目标,并且目标就是刚渲染的面板。
    expect(view.query('[data-testid="session-tab-triggers"]')?.getAttribute('aria-controls'))
      .toBe(view.query('[data-testid="session-panel-triggers"]')?.getAttribute('id'));
    expect(view.text()).toContain('trading.trigger.fired');
    await clickTab(view, 'session-tab-trades');
    expect(view.text()).toContain('c1');
    // 控制组只有停止;暂停/熔断/对账都已经删掉。运行中不画 Start。
    expect(view.query('[data-testid="session-stop"]')).not.toBeNull();
    expect(view.query('[data-testid="session-start"]')).toBeNull();
    expect(view.query('[data-testid="session-pause"]')).toBeNull();
    expect(view.query('[data-testid="session-kill"]')).toBeNull();
    // 对账不再是常驻按钮:它只在 unknown 订单那条告警里出现。
    expect(view.query('[data-testid="session-reconcile"]')).toBeNull();
    await flush(() => { (view.query('[data-testid="session-stop"]') as HTMLButtonElement).click(); });
    expect(toastText()).toContain('trading.session.stop');
    // 右栏记录页签:默认 decisions,切到日志才画 transactions。
    const decisionsTab = view.query('[data-testid="feed-tab-decisions"]')!;
    expect(decisionsTab.getAttribute('aria-selected')).toBe('true');
    const decisionsPanelId = decisionsTab.getAttribute('aria-controls') ?? '';
    const decisionsPanel = view.query(`[id="${decisionsPanelId}"]`)!;
    expect(decisionsPanel.getAttribute('role')).toBe('tabpanel');
    expect(decisionsPanel.getAttribute('aria-labelledby')).toBe(decisionsTab.getAttribute('id'));
    // 列表语义留在 ul 上:tabpanel 是外面那层 div。
    const feedList = view.query('[data-testid="decision-feed"]')!;
    expect(feedList.tagName).toBe('UL');
    expect(feedList.getAttribute('role')).toBeNull();
    expect(decisionsPanel.contains(feedList)).toBe(true);
    // 可聚焦的必须是**滚动容器**本身:Tab 落到 Feed 后 PageDown/方向键才滚得动。
    expect(feedList.getAttribute('tabindex')).toBe('0');
    expect(decisionsPanel.getAttribute('tabindex')).toBeNull();
    await flush(() => { (feedList as HTMLElement).focus(); });
    expect(document.activeElement).toBe(feedList);
    expect(decisionsTab.closest('.dsh-invest-card-head')).not.toBeNull();
    expect(view.query('[data-testid="feed-tab-log"]')?.getAttribute('aria-controls')).toBeNull();
    await clickTab(view, 'feed-tab-log');
    expect(view.text()).toContain('trading.feed.type.fill');
    view.unmount();
  });

  test('the log tab merges transactions, events and the executorSession audit trail', async () => {
    /*
     * 日志是「这个 Executor Session 发生过什么」的证据面:交易、事件与审计三本 journal 按时间
     * 倒序合成一条。右栏只有决策/日志两档(输入 39),没有第三个「活动」页签。
     */
    const client = api({
      async readExecutorSessionJournal(_id: string, kind: string) {
        if (kind === 'events') {
          return {
            records: [
              { type: 'signal', seq: 3, at: Date.UTC(2026, 9, 19, 8, 3), signal: { digest: 'risk check passed' } },
              // 成交信号与 transactions 的 fill 是同一笔:日志里只留交易记录那一行。
              { type: 'signal', seq: 4, at: Date.UTC(2026, 9, 19, 8, 2), signal: { kind: 'order.fill', digest: 'fill c1' } },
            ],
            lastSeq: 4,
            badTail: false,
          };
        }
        if (kind === 'audit') return { records: [{ type: 'session.created', seq: 1, at: Date.UTC(2026, 9, 19, 8, 1), accountId: 'a1' }], lastSeq: 1, badTail: false };
        return { records: [{ type: 'fill', at: Date.UTC(2026, 9, 19, 8, 2), fill: { instrumentId: 'BTC/USDT', side: 'buy', qty: 1, price: 100 } }], lastSeq: 1, badTail: false };
      },
    });
    const view = mount(<ExecutorSessionWorkspace t={t} api={client} executorSessionId="r1" />);
    await flush(() => {});
    expect(view.query('[data-testid="feed-tab-activity"]')).toBeNull();
    await clickTab(view, 'feed-tab-log');
    const rows = view.queryAll('.dsh-invest-trade-log-row');
    expect(rows).toHaveLength(3);
    // 时间倒序:signal(08:03) → fill(08:02) → session.created(08:01)。
    expect(rows[0]?.getAttribute('data-kind')).toBe('risk');
    expect(rows[0]?.textContent).toContain('risk check passed');
    expect(rows[1]?.getAttribute('data-kind')).toBe('fill');
    expect(rows[2]?.getAttribute('data-kind')).toBe('session');
    expect(rows[2]?.textContent).toContain('session.created');
    expect(rows[2]?.textContent).toContain('a1');
    // 成交信号与 fill 交易重复,不再单独占一行。
    expect(view.text()).not.toContain('fill c1');
    // 页签计数是三类记录之和,不是其中一本的长度。
    expect(view.query('[data-testid="feed-tab-log"] .dsh-invest-session-tab-count')?.textContent).toBe('3');
    view.unmount();
  });

  test('an empty log tab says so instead of rendering an empty list', async () => {
    const client = api({ async readExecutorSessionJournal() { return { records: [], lastSeq: 0, badTail: false }; } });
    const view = mount(<ExecutorSessionWorkspace t={t} api={client} executorSessionId="r1" />);
    await flush(() => {});
    await clickTab(view, 'feed-tab-log');
    expect(view.queryAll('.dsh-invest-trade-log-row')).toHaveLength(0);
    expect(view.text()).toContain('trading.session.noEvents');
    view.unmount();
  });

  test('adds and removes a trigger', async () => {
    const add = vi.fn(async () => ({ id: 't2' }));
    const remove = vi.fn(async () => true);
    const view = mount(<ExecutorSessionWorkspace t={t} api={api({ addTrigger: add, removeTrigger: remove })} executorSessionId="r1" />);
    await flush(() => {});
    await clickTab(view, 'session-tab-triggers');
    const form = view.query('.dsh-invest-session-trigger-form')!;
    const inputs = form.querySelectorAll('input');
    await flush(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(inputs[0]!, 'ETH/USDT');
      inputs[0]!.dispatchEvent(new Event('input', { bubbles: true }));
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(inputs[1]!, '5');
      inputs[1]!.dispatchEvent(new Event('input', { bubbles: true }));
    });
    const kind = form.querySelectorAll('select')[0] as HTMLSelectElement;
    // 协议值只做 option value,标签必须是字典文案。
    expect(kind.options[0]?.textContent).toBe('trading.trigger.kind.priceCross');
    expect(kind.options[1]?.textContent).toBe('trading.trigger.kind.pctChange');
    await flush(() => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(kind, 'pct.change');
      kind.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await flush(() => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(kind, 'price.cross');
      kind.dispatchEvent(new Event('change', { bubbles: true }));
    });
    const direction = form.querySelectorAll('select')[1] as HTMLSelectElement;
    expect(direction.options[0]?.textContent).toBe('trading.trigger.direction.above');
    expect(direction.options[1]?.textContent).toBe('trading.trigger.direction.below');
    await flush(() => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(direction, 'below');
      direction.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await flush(() => { (view.query('.dsh-invest-session-trigger-form button') as HTMLButtonElement).click(); });
    expect(add).toHaveBeenCalled();
    await flush(() => { (view.query('.dsh-invest-session-trigger-actions button') as HTMLButtonElement).click(); });
    expect(remove).toHaveBeenCalledWith('t1');
    view.unmount();
    const noState = mount(<ExecutorSessionWorkspace t={t} api={api({ async listTriggerStates() { return []; } })} executorSessionId="r1" />);
    await flush(() => {});
    await clickTab(noState, 'session-tab-triggers');
    expect(noState.text()).toContain('trading.trigger.kind.priceCross 100');
    noState.unmount();
    const noTriggers = mount(<ExecutorSessionWorkspace t={t} api={api({ async listTriggers() { return []; } })} executorSessionId="r1" />);
    await flush(() => {});
    await clickTab(noTriggers, 'session-tab-triggers');
    expect(noTriggers.text()).toContain('trading.trigger.empty');
    noTriggers.unmount();
  });

  test('starts the trigger form from real configuration instead of a constant', async () => {
    const withAllowlist = mount(<ExecutorSessionWorkspace t={t} api={api({
      async accountPositions() { return []; },
      async listTriggers() { return []; },
      async listTriggerStates() { return []; },
      async readState() {
        return { accounts: { revision: 1, items: [{ id: 'a1', label: 'Paper', executorId: 'paper', mode: 'paper', defaultRiskRuleId: 'full-access' }] }, strategies: { revision: 1, items: [{ id: 'p1', name: 'Main', slug: 'main', createdAt: 1, updatedAt: 1 }] }, executorSessions: [{ ...executorSession, riskRuleConfigSnapshot: { limits: { ...DEFAULT_RISK_LIMITS, symbolAllowlist: ['ETH/USDT'] } } }] } as never;
      },
    })} executorSessionId="r1" />);
    await flush(() => {});
    await clickTab(withAllowlist, 'session-tab-triggers');
    const form = withAllowlist.query('.dsh-invest-session-trigger-form')!;
    expect((form.querySelectorAll('input')[0] as HTMLInputElement).value).toBe('ETH/USDT');
    // 阈值不预填 100:没填就是没填,提交按钮因此禁用。
    expect((form.querySelectorAll('input')[1] as HTMLInputElement).value).toBe('');
    expect((form.querySelector('button') as HTMLButtonElement).disabled).toBe(true);
    withAllowlist.unmount();

    // 既没有白名单也没有持仓时留空,不退回 BTC/USDT。
    const bare = mount(<ExecutorSessionWorkspace t={t} api={api({
      async accountPositions() { return []; },
      async listTriggers() { return []; },
      async listTriggerStates() { return []; },
      async readState() {
        return { accounts: { revision: 1, items: [{ id: 'a1', label: 'Paper', executorId: 'paper', mode: 'paper', limits: {}, defaultRiskRuleId: 'full-access' }] }, strategies: { revision: 1, items: [{ id: 'p1', name: 'Main', slug: 'main', createdAt: 1, updatedAt: 1 }] }, executorSessions: [executorSession] } as never;
      },
    })} executorSessionId="r1" />);
    await flush(() => {});
    await clickTab(bare, 'session-tab-triggers');
    expect((bare.query('.dsh-invest-session-trigger-form input') as HTMLInputElement).value).toBe('');
    bare.unmount();
  });

  test('maps protocol side and trigger kind to dictionary labels, unknown stays raw', async () => {
    const view = mount(<ExecutorSessionWorkspace t={t} api={api({
      async openOrders() { return [{ clientOrderId: 'o2', side: 'sell', qty: 2 }, { clientOrderId: 'o3', side: 'hold', qty: 3 }]; },
      async listTriggers() {
        return [
          { id: 't1', executorSessionId: 'r1', instrumentId: 'BTC/USDT', kind: 'pct.change', threshold: 5, direction: 'above', cooldownMs: 1 },
          { id: 't2', executorSessionId: 'r1', instrumentId: 'ETH/USDT', kind: 'mystery', threshold: 1, cooldownMs: 1 },
        ] as never;
      },
      async listTriggerStates() { return []; },
    })} executorSessionId="r1" />);
    await flush(() => {});
    // 协议 side 不在界面上裸奔;未知值原样保留。
    expect(view.text()).toContain('trading.sell 2');
    expect(view.text()).toContain('hold 3');
    await clickTab(view, 'session-tab-triggers');
    expect(view.text()).toContain('trading.trigger.kind.pctChange 5');
    // 未知 kind 原样保留,不冒充已知的两档。
    expect(view.text()).toContain('mystery 1');
    view.unmount();
  });

  test('reconciles and resolves an unknown order', async () => {
    const resolve = vi.fn(async () => undefined);
    const view = mount(<ExecutorSessionWorkspace t={t} api={api({ async readExecutorSessionJournal(_id: string, kind: string) { return { records: kind === 'events' ? [] : [{ type: 'order-unknown', intent: { clientOrderId: 'c9' } }], lastSeq: 1, badTail: false }; }, resolveUnknown: resolve })} executorSessionId="r1" />);
    await flush(() => {});
    expect(view.text()).toContain('trading.unknownOrder');
    const buttons = view.queryAll('.dsh-invest-trade-unknown-actions button') as HTMLButtonElement[];
    await flush(() => { buttons[0]!.click(); });
    expect(toastText()).toContain('trading.reconcile.done');
    await flush(() => { (view.queryAll('.dsh-invest-trade-unknown-actions button')[1] as HTMLButtonElement).click(); });
    expect(view.text()).toContain('trading.unknown.confirm');
    await flush(() => { (view.queryAll('.dsh-invest-trade-unknown-actions button')[1] as HTMLButtonElement).click(); });
    expect(resolve).toHaveBeenCalledWith('r1', 'c9');
    view.unmount();
  });

  test('does not render a risk card and keeps fallback log records', async () => {
    const view = mount(<ExecutorSessionWorkspace t={t} api={api({ async readState() { return { accounts: { revision: 1, items: [] }, strategies: { revision: 1, items: [] }, executorSessions: [{ ...executorSession }] } as never; }, async readExecutorSessionJournal() { return { records: [{}], lastSeq: 1, badTail: false }; }, async listTriggerStates() { return []; } })} executorSessionId="r1" />);
    await flush(() => {});
    // 输入 52:Executor Session 页不再画 Risk 卡片,风控信息留在身份卡与策略 About 里。
    expect(view.text()).not.toContain('core:limits');
    expect(view.text()).not.toContain('extra');
    expect(view.query('[data-testid="decision-feed"]')?.textContent).toContain('trading.feed.type.session');
    view.unmount();
  });

  test('handles an unknown order without a client id', async () => {
    const view = mount(<ExecutorSessionWorkspace t={t} api={api({ async readExecutorSessionJournal() { return { records: [{ type: 'order-unknown', intent: {} }], lastSeq: 1, badTail: false }; } })} executorSessionId="r1" />);
    await flush(() => {});
    expect(view.text()).toContain('trading.unknownOrder');
    expect(view.queryAll('.dsh-invest-trade-unknown-actions button')).toHaveLength(1);
    view.unmount();
  });

  test('places a manual order and approves the pending result', async () => {
    const place = vi.fn(async () => ({ approval: { id: 'ap1', executorSessionId: 'r1', summary: 'buy 1', createdAt: 1, status: 'pending', expiresAt: Date.now() + 60_000 } }));
    const decide = vi.fn(async () => ({}));
    const view = mount(<ExecutorSessionWorkspace t={t} api={api({ placeOrder: place, decideApproval: decide })} executorSessionId="r1" manualOrderOpen />);
    await flush(() => {});
    await acknowledgeManualRisk();
    await flush(() => { drawerField<HTMLButtonElement>('[data-testid="order-place"]').click(); });
    expect(place).toHaveBeenCalled();
    expect(view.text()).toContain('buy 1');
    // 需要人工审批时不能先说「订单已提交」:这时只提交了审批请求。
    expect(toastText()).toContain('trading.order.pendingSubmitted');
    expect(toastText()).not.toContain('trading.order.placed');
    const buttons = view.queryAll('.dsh-invest-trade-pending button') as HTMLButtonElement[];
    await flush(() => { buttons[0]!.click(); });
    expect(decide).toHaveBeenCalledWith('ap1', 'allowed-once');
    view.unmount();
  });

  test('handles paused/human/killed executorSessions, expired approvals, and reconcile failure', async () => {
    const paused = mount(<ExecutorSessionWorkspace t={t} api={api({ async readState() { return { accounts: { revision: 1, items: [] }, strategies: { revision: 1, items: [] }, executorSessions: [{ ...executorSession, status: 'paused', riskRuleId: 'human-approval', killSwitch: true }] } as never; } })} executorSessionId="r1" />);
    await flush(() => {});
    expect(paused.text()).toContain('trading.risk.human');
    expect(paused.text()).toContain('trading.session.startTrading');
    expect(paused.query('[data-testid="session-kill"]')).toBeNull();
    expect(paused.query('[data-testid="session-pause"]')).toBeNull();
    paused.unmount();

    const expired = mount(<ExecutorSessionWorkspace t={t} api={api({ async placeOrder() { return { approval: { id: 'ap2', executorSessionId: 'r1', summary: 'old', createdAt: 1, status: 'pending', expiresAt: Date.now() - 1000 } }; } })} executorSessionId="r1" manualOrderOpen />);
    await flush(() => {});
    await acknowledgeManualRisk();
    await flush(() => { drawerField<HTMLButtonElement>('[data-testid="order-place"]').click(); });
    expect(expired.text()).toContain('trading.order.expired');
    expired.unmount();
  });

  test('fails open without a client and stringifies a non-Error', async () => {
    const noClient = mount(<ExecutorSessionWorkspace t={t} executorSessionId="r1" />);
    await flush(() => {});
    expect(noClient.text()).toContain('trading.unavailable');
    noClient.unmount();
    const stringError = mount(<ExecutorSessionWorkspace t={t} api={api({ async readState() { throw 'offline'; } })} executorSessionId="r1" />);
    await flush(() => {});
    expect(stringError.text()).toContain('offline');
    stringError.unmount();
  });

  test('edits the order form, rejects an approval, and handles fallback rows', async () => {
    const reject = vi.fn(async () => ({}));
    const view = mount(<ExecutorSessionWorkspace t={t} api={api({
      async accountPositions() { return [{ instrumentId: 'BTC/USDT', qty: 1, avgPrice: 110, markPrice: 100, notional: 100 }]; },
      async accountSummary() { return { cash: 1, positionsValue: 0, equity: 1, pnl: -5, dayPnl: 0 }; },
      async openOrders() { return [{}]; },
      async placeOrder() { return { approval: { id: 'ap3', executorSessionId: 'r1', summary: 'old', createdAt: 1, status: 'pending', expiresAt: Date.now() + 60_000 } }; },
      decideApproval: reject,
    })} executorSessionId="r1" manualOrderOpen />);
    await flush(() => {});
    // 抽屉在首次风险确认之后才存在,所以先确认再改字段。
    await acknowledgeManualRisk();
    const change = (testid: string, value: string): void => {
      const input = drawerField<HTMLInputElement>(`[data-testid="${testid}"]`);
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    };
    await flush(() => { change('order-instrument', 'ETH/USDT'); change('order-qty', '2'); change('order-price', '2000'); });
    await flush(() => { drawerField<HTMLButtonElement>('[data-testid="order-side-sell"]').click(); });
    const check = drawerField<HTMLInputElement>('.dsh-invest-order-drawer-check input');
    await flush(() => { check.click(); });
    await flush(() => { drawerField<HTMLButtonElement>('[data-testid="order-place"]').click(); });
    const buttons = view.queryAll('.dsh-invest-trade-pending button') as HTMLButtonElement[];
    await flush(() => { buttons[1]!.click(); });
    expect(reject).toHaveBeenCalledWith('ap3', 'rejected');
    await clickTab(view, 'feed-tab-log');
    expect(view.text()).toContain('trading.feed.type.fill');
    view.unmount();
  });

  test('drops the pending card once the inbox no longer lists the approval', async () => {
    const approval: PendingApproval = {
      id: 'ap7', executorSessionId: 'r1', summary: 'buy 1', createdAt: 1, status: 'pending', expiresAt: Date.now() + 60_000,
      order: { executorSessionId: 'r1', instrumentId: 'BTC/USDT', side: 'buy', qty: 1, type: 'limit', limitPrice: 100 },
    };
    let listed: PendingApproval[] = [approval];
    const listApprovals = vi.fn(async () => listed);
    const view = mount(<ExecutorSessionWorkspace t={t} api={api({
      async placeOrder() { return { approval }; },
      listApprovals,
    })} executorSessionId="r1" manualOrderOpen refreshNonce={0} />);
    await flush(() => {});
    await acknowledgeManualRisk();
    await flush(() => { drawerField<HTMLButtonElement>('[data-testid="order-place"]').click(); });
    expect(view.query('.dsh-invest-trade-pending')).not.toBeNull();

    // 读失败只让卡片留在原地,不因为一次巡检失败就把它撤掉。
    listApprovals.mockRejectedValueOnce(new Error('inbox offline'));
    view.rerender(<ExecutorSessionWorkspace t={t} api={api({ async placeOrder() { return { approval }; }, listApprovals })} executorSessionId="r1" manualOrderOpen refreshNonce={1} />);
    await flush(() => {});
    expect(view.query('.dsh-invest-trade-pending')).not.toBeNull();

    // 审批已在别处处理掉:巡检到达时收起卡片。
    listed = [];
    view.rerender(<ExecutorSessionWorkspace t={t} api={api({ async placeOrder() { return { approval }; }, listApprovals })} executorSessionId="r1" manualOrderOpen refreshNonce={2} />);
    await flush(() => {});
    await flush(() => {});
    expect(view.query('.dsh-invest-trade-pending')).toBeNull();
    view.unmount();
  });

  test('accepts an order with no approval and renders empty rows', async () => {
    const view = mount(<ExecutorSessionWorkspace t={t} api={api({ async placeOrder() { return {}; }, async accountPositions() { return []; }, async openOrders() { return []; } })} executorSessionId="r1" manualOrderOpen />);
    await flush(() => {});
    expect(view.text()).toContain('trading.positions.empty');
    expect(view.text()).toContain('trading.openOrders.empty');
    await acknowledgeManualRisk();
    await flush(() => { drawerField<HTMLButtonElement>('[data-testid="order-place"]').click(); });
    expect(toastText()).toContain('trading.order.placed');
    view.unmount();
  });

  test('shows partial fills and cancels a resting order', async () => {
    const cancelled: string[] = [];
    const view = mount(<ExecutorSessionWorkspace t={t} api={api({
      async openOrders() { return [{ clientOrderId: 'o1', side: 'buy', qty: 10, filledQty: 2, status: 'partial' }]; },
      async cancelOrder(_runId: string, clientOrderId: string) { cancelled.push(clientOrderId); return true; },
      async syncOrders() { return { synced: 1, failures: [] }; },
    })} executorSessionId="r1" />);
    await flush(() => {});
    expect(view.text()).toContain('trading.openOrders.partial');
    expect(view.text()).toContain('trading.openOrders.filled');
    const cancel = view.queryAll('.dsh-invest-session-list button')[0] as HTMLButtonElement;
    expect(cancel.textContent).toContain('trading.openOrders.cancel');
    await flush(() => { cancel.click(); });
    expect(cancelled).toEqual(['o1']);
    expect(toastText()).toContain('trading.openOrders.cancelled');
    view.unmount();
  });

  test('says an accepted order is resting rather than filled', async () => {
    const view = mount(<ExecutorSessionWorkspace t={t} api={api({
      async placeOrder() { return { ok: true, order: { clientOrderId: 'c9' } }; },
      async accountPositions() { return []; },
      async openOrders() { return []; },
    })} executorSessionId="r1" manualOrderOpen />);
    await flush(() => {});
    await acknowledgeManualRisk();
    await flush(() => { drawerField<HTMLButtonElement>('[data-testid="order-place"]').click(); });
    expect(toastText()).toContain('trading.order.resting');
    expect(toastText()).not.toContain('trading.order.placed');
    view.unmount();
  });

  test('syncs orders before reading the open order list', async () => {
    const calls: string[] = [];
    const view = mount(<ExecutorSessionWorkspace t={t} api={api({
      async syncOrders() { calls.push('sync'); return { synced: 0, failures: [] }; },
      async openOrders() { calls.push('open'); return []; },
    })} executorSessionId="r1" />);
    await flush(() => {});
    await flush(() => {});
    expect(calls.slice(0, 2)).toEqual(['sync', 'open']);
    view.unmount();
  });

  test('re-reads account facts after an accepted order and shows the new position', async () => {
    let positionReads = 0;
    let summaryReads = 0;
    const positions = vi.fn(async () => {
      positionReads += 1;
      const btc = { instrumentId: 'BTC/USDT', qty: 1, avgPrice: 100, markPrice: 110, notional: 110 };
      // 第二读是成交之后:多出一个 ETH 持仓。
      return positionReads === 1 ? [btc] : [btc, { instrumentId: 'ETH/USDT', qty: 2, avgPrice: 10, markPrice: 11, notional: 22 }];
    });
    const summary = vi.fn(async () => {
      summaryReads += 1;
      // 成交花掉 100 现金:抽屉里的 Available 必须跟着变。
      return { cash: summaryReads === 1 ? 1000 : 900, positionsValue: 0, equity: 1000, pnl: 0, dayPnl: 0 };
    });
    const view = mount(<ExecutorSessionWorkspace t={t} api={api({ accountPositions: positions, accountSummary: summary })} executorSessionId="r1" manualOrderOpen />);
    await flush(() => {});
    expect(view.text()).toContain('BTC/USDT');
    expect(view.text()).not.toContain('ETH/USDT');
    await acknowledgeManualRisk();
    expect(drawerField('[data-testid="order-available"]').textContent).toContain('$1,000.00');
    await flush(() => { drawerField<HTMLButtonElement>('[data-testid="order-place"]').click(); });
    // 成交后 summary/positions 各重读一次:只刷 Executor Session 事实会留下成交前的权益与持仓。
    expect(positions).toHaveBeenCalledTimes(2);
    expect(summary).toHaveBeenCalledTimes(2);
    expect(view.text()).toContain('ETH/USDT');
    expect(drawerField('[data-testid="order-available"]').textContent).toContain('$900.00');
    // 只有 facts 变化才重读:多等几帧,次数不能自己往上涨(N+1 循环)。
    await flush(() => {});
    await flush(() => {});
    expect(positions).toHaveBeenCalledTimes(2);
    expect(summary).toHaveBeenCalledTimes(2);
    view.unmount();
  });

  test('closes every position with reduce-only market orders after a confirmation', async () => {
    const place = vi.fn(async (_input: unknown) => ({}));
    const view = mount(<ExecutorSessionWorkspace t={t} api={api({
      async accountPositions() {
        return [
          { instrumentId: 'BTC/USDT', qty: 1, avgPrice: 100, markPrice: 110, notional: 110 },
          { instrumentId: 'ETH/USDT', qty: -2, avgPrice: 10, markPrice: 9, notional: -18 },
        ];
      },
      placeOrder: place,
    })} executorSessionId="r1" />);
    await flush(() => {});
    const closeAll = (): HTMLButtonElement => view.query('[data-testid="positions-close-all"]') as HTMLButtonElement;
    expect(closeAll()).not.toBeNull();
    // 第一次点只是进入确认态,不发任何订单。
    await flush(() => { closeAll().click(); });
    expect(place).not.toHaveBeenCalled();
    expect(view.text()).toContain('trading.positions.closeAllNote');
    await flush(() => { closeAll().click(); });
    expect(place).toHaveBeenCalledTimes(2);
    // 多头卖出、空头买回,都带 reduceOnly 与真实标记价。
    expect(place).toHaveBeenCalledWith(expect.objectContaining({
      executorSessionId: 'r1', instrumentId: 'BTC/USDT', side: 'sell', qty: 1, type: 'market', referencePrice: 110, reduceOnly: true,
    }));
    expect(place).toHaveBeenCalledWith(expect.objectContaining({
      executorSessionId: 'r1', instrumentId: 'ETH/USDT', side: 'buy', qty: 2, type: 'market', referencePrice: 9, reduceOnly: true,
    }));
    expect(toastText()).toContain('trading.positions.closeAllDone');
    // 两笔都是人点的:决策流里各有一条「你」的帖子。
    expect(view.queryAll('.dsh-invest-decision-post[data-author="you"]')).toHaveLength(2);
    view.unmount();
  });

  test('keeps the orders already sent when a later close order fails', async () => {
    const place = vi.fn()
      .mockResolvedValueOnce({})
      .mockRejectedValueOnce(new Error('venue down'));
    const view = mount(<ExecutorSessionWorkspace t={t} api={api({
      async accountPositions() {
        return [
          { instrumentId: 'BTC/USDT', qty: 1, avgPrice: 100, markPrice: 110, notional: 110 },
          { instrumentId: 'ETH/USDT', qty: 2, avgPrice: 10, markPrice: 11, notional: 22 },
        ];
      },
      placeOrder: place,
    })} executorSessionId="r1" />);
    await flush(() => {});
    await flush(() => { (view.query('[data-testid="positions-close-all"]') as HTMLButtonElement).click(); });
    await flush(() => { (view.query('[data-testid="positions-close-all"]') as HTMLButtonElement).click(); });
    // 失败原因可见,而且第一笔已提交的订单仍然有「你」的帖子,不会被一起丢掉。
    expect(view.text()).toContain('venue down');
    expect(view.queryAll('.dsh-invest-decision-post[data-author="you"]')).toHaveLength(1);
    view.unmount();
  });

  test('hides close all while the executorSession is inactive and never claims a fill when it only queued approvals', async () => {
    const paused = mount(<ExecutorSessionWorkspace t={t} api={api({
      async readState() {
        return { accounts: { revision: 1, items: [{ id: 'a1', label: 'Paper', executorId: 'paper', mode: 'paper', limits: {}, defaultRiskRuleId: 'full-access' }] }, strategies: { revision: 1, items: [{ id: 'p1', name: 'Main', slug: 'main', createdAt: 1, updatedAt: 1 }] }, executorSessions: [{ ...executorSession, status: 'paused' }] } as never;
      },
    })} executorSessionId="r1" />);
    await flush(() => {});
    // 非活动 Executor Session 是只读页面:平仓按钮不是禁用,而是整组不出现。
    expect(paused.query('[data-testid="positions-close-all"]')).toBeNull();
    expect(paused.query('[data-testid="positions-close-all-cancel"]')).toBeNull();
    expect(paused.text()).not.toContain('trading.positions.closeAllNote');
    paused.unmount();

    const place = vi.fn(async () => ({
      approval: { id: 'ap9', executorSessionId: 'r1', summary: 'close BTC/USDT', createdAt: 1, status: 'pending', expiresAt: Date.now() + 60_000 },
    }));
    const queued = mount(<ExecutorSessionWorkspace t={t} api={api({
      async readState() {
        return { accounts: { revision: 1, items: [{ id: 'a1', label: 'Paper', executorId: 'paper', mode: 'paper', limits: {}, defaultRiskRuleId: 'full-access' }] }, strategies: { revision: 1, items: [{ id: 'p1', name: 'Main', slug: 'main', createdAt: 1, updatedAt: 1 }] }, executorSessions: [{ ...executorSession, status: 'running', riskRuleId: 'human-approval' }] } as never;
      },
      placeOrder: place,
    })} executorSessionId="r1" />);
    await flush(() => {});
    await flush(() => { (queued.query('[data-testid="positions-close-all"]') as HTMLButtonElement).click(); });
    await flush(() => { (queued.query('[data-testid="positions-close-all"]') as HTMLButtonElement).click(); });
    // 审批模式:先排队,不能说「已平仓」,也不能插一条「你已提交」的成交帖。
    expect(toastText()).toContain('trading.positions.closeAllPending');
    expect(toastText()).not.toContain('trading.positions.closeAllDone');
    expect(queued.queryAll('.dsh-invest-decision-post[data-author="you"]')).toHaveLength(0);
    expect(queued.text()).toContain('close BTC/USDT');
    queued.unmount();
  });

  test('shows a retryable error instead of an empty book when account facts fail', async () => {
    let reads = 0;
    const positions = vi.fn(async () => {
      reads += 1;
      if (reads === 1) throw new Error('account down');
      return [{ instrumentId: 'BTC/USDT', qty: 1, avgPrice: 100, markPrice: 110, notional: 110 }];
    });
    const view = mount(<ExecutorSessionWorkspace t={t} api={api({ accountPositions: positions })} executorSessionId="r1" />);
    await flush(() => {});
    // 「读不到」不是「没有持仓」:空态文案不能出现,权益也不能画成 0。
    expect(view.text()).toContain('trading.account.factsError:account down');
    expect(view.text()).not.toContain('trading.positions.empty');
    expect(view.queryAll('.dsh-invest-session-kpis > div')[0]!.textContent).toContain('—');
    expect(view.queryAll('.dsh-invest-session-kpis > div')[1]!.textContent).toContain('—');
    expect(view.queryAll('.dsh-invest-session-kpis > div')[1]!.textContent).not.toContain('$0.00');
    // 持仓计数同样是「不知道」,不是 0 条。
    expect(view.query('[data-testid="positions-count"]')?.textContent).toBe('—');
    expect(view.query('[data-testid="session-facts-retry"]')).not.toBeNull();
    // 重试跟着失败点走:再读一次,成功就换成真实持仓。
    await flush(() => { (view.query('[data-testid="session-facts-retry"]') as HTMLButtonElement).click(); });
    expect(positions).toHaveBeenCalledTimes(2);
    expect(view.query('[data-testid="positions-count"]')?.textContent).toBe('1');
    expect(view.text()).toContain('BTC/USDT');
    expect(view.text()).not.toContain('trading.account.factsError');
    expect(view.query('[data-testid="session-facts-error"]')).toBeNull();
    view.unmount();
  });

  test('treats a failed summary read the same and never reads facts for backtests', async () => {
    const view = mount(<ExecutorSessionWorkspace t={t} api={api({ async accountSummary() { throw 'summary down'; } })} executorSessionId="r1" />);
    await flush(() => {});
    // 非 Error 也走 messageOf:字符串原文保留,不变成 "Error: ..."。
    expect(view.text()).toContain('trading.account.factsError:summary down');
    expect(view.text()).not.toContain('trading.positions.empty');
    view.unmount();

    const positions = vi.fn(async () => []);
    const backtestRun: ExecutorSession = { ...executorSession, execution: { kind: 'backtest', initialCash: 10_000 }, status: 'stopped', startedAt: undefined };
    const backtest = mount(<ExecutorSessionWorkspace t={t} api={api({
      async readState() {
        return {
          accounts: { revision: 1, items: [{ id: 'a1', label: 'Paper', executorId: 'paper', mode: 'paper', limits: {}, defaultRiskRuleId: 'full-access' }] },
          strategies: { revision: 1, items: [{ id: 'p1', name: 'Main', slug: 'main', createdAt: 1, updatedAt: 1 }] },
          executorSessions: [backtestRun],
        } as never;
      },
      accountPositions: positions,
    })} executorSessionId="r1" />);
    await flush(() => {});
    // 回测不描述账户现状:这对请求根本不该发,也不该出现账户读取错误。
    expect(positions).not.toHaveBeenCalled();
    expect(backtest.query('[data-testid="session-facts-error"]')).toBeNull();
    backtest.unmount();
  });

  test('surfaces a read failure and a missing executorSession', async () => {
    const broken = mount(<ExecutorSessionWorkspace t={t} api={api({ async readState() { throw new Error('max-drawdown'); } })} executorSessionId="r1" />);
    await flush(() => {});
    expect(broken.text()).toContain('trading.error.maxDrawdown');
    const failedOrder = mount(<ExecutorSessionWorkspace t={t} api={api({ async placeOrder() { throw new Error('max-drawdown'); } })} executorSessionId="r1" manualOrderOpen />);
    await flush(() => {});
    await acknowledgeManualRisk();
    await flush(() => { drawerField<HTMLButtonElement>('[data-testid="order-place"]').click(); });
    // 失败原因画在抽屉里:遮罩背后的那行错误用户看不见。
    expect(drawerField('.dsh-invest-trade-error').textContent).toBe('trading.error.maxDrawdown');
    failedOrder.unmount();
    broken.unmount();
    const missing = mount(<ExecutorSessionWorkspace t={t} api={api({ async readState() { return { accounts: { items: [], revision: 0 }, strategies: { items: [], revision: 0 }, executorSessions: [] } as never; } })} executorSessionId="missing" />);
    await flush(() => {});
    expect(missing.text()).toContain('trading.error.sessionNotFound');
    missing.unmount();
  });

  test('renders the executorSession identity card and four aggregated KPIs', async () => {
    const view = mount(<ExecutorSessionWorkspace t={t} api={api({
      async accountSummary() { return { startingEquity: 1000, cash: 1000, positionsValue: 110, equity: 1110, pnl: 110, dayPnl: 86.12 }; },
      async readExecutorSessionReport() { return { metrics: { returnPct: 2.48, exposurePct: 14.2, fees: 1.84, trades: 1 } }; },
    })} executorSessionId="r1" />);
    await flush(() => {});
    const context = view.query('.dsh-invest-session-context')!;
    expect(context.getAttribute('data-status')).toBe('running');
    // 路径不在这张卡里:它和文件清单一起画在 Files 卡上,只出现一次。
    expect(context.textContent).not.toContain('strategies/main/sessions/r1');
    expect(context.querySelector('.dsh-invest-status')?.getAttribute('data-tone')).toBe('ok');
    expect(context.textContent).toContain('trading.mode.paper');
    expect(context.textContent).toContain('trading.session.startedAt:2026-10-19 08:02');
    // 账户/引擎/风控是带图标的事实,不再拼「账户 {x}」这种前缀。
    expect(context.textContent).toContain('Binance · spot');
    expect(context.textContent).toContain('trading.provider.name.paper');
    expect(context.textContent).toContain('trading.risk.fullAccess');
    expect(context.querySelectorAll('.dsh-invest-session-fact')).toHaveLength(4);
    // 四张 KPI:每张都是「图标标签 / 数值 / 同源附加信息」三行。
    const cells = view.queryAll('.dsh-invest-session-kpis > div');
    expect(cells).toHaveLength(4);
    expect(cells[0]!.textContent).toContain('trading.metric.equity');
    expect(cells[0]!.textContent).toContain('$1,110.00');
    expect(cells[0]!.textContent).toContain('trading.kpi.sub.startingEquity:$1,000.00');
    // 权益高于启动资金 → 整张卡的文字按「赚」着色;敞口是中性量,不染红绿。
    expect(cells[0]!.getAttribute('data-tone')).toBe('up');
    expect(cells[3]!.getAttribute('data-tone')).toBe('flat');
    expect(cells[1]!.textContent).toContain('+$110.00');
    expect(cells[1]!.textContent).toContain('trading.kpi.sub.returnPct:+2.48%');
    expect(cells[1]!.querySelector('.dsh-invest-session-kpi-value')?.getAttribute('data-tone')).toBe('up');
    expect(cells[1]!.querySelector('.dsh-invest-session-kpi-sub')?.getAttribute('data-tone')).toBe('up');
    expect(cells[2]!.textContent).toContain('+$86.12');
    expect(cells[2]!.textContent).toContain('trading.kpi.sub.fees:$1.84');
    expect(cells[2]!.querySelector('.dsh-invest-session-kpi-value')?.getAttribute('data-tone')).toBe('up');
    expect(cells[3]!.textContent).toContain('14.2%');
    expect(cells[3]!.textContent).toContain('trading.kpi.sub.positionsValue:$110.00');
    // 三行是真的三层结构,不是把三段文本挤在一行。
    expect(cells[0]!.querySelector('.dsh-invest-session-kpi-head')).not.toBeNull();
    expect(cells[0]!.querySelector('.dsh-invest-session-kpi-value')).not.toBeNull();
    expect(cells[0]!.querySelector('.dsh-invest-session-kpi-sub')).not.toBeNull();
    view.unmount();
  });

  test('colors an equity below starting capital red', async () => {
    const view = mount(<ExecutorSessionWorkspace t={t} api={api({
      async accountSummary() { return { startingEquity: 1000, cash: 900, positionsValue: 0, equity: 900, pnl: -100, dayPnl: -100 }; },
      async readExecutorSessionReport() { return { metrics: { returnPct: -10, exposurePct: 0 } }; },
    })} executorSessionId="r1" />);
    await flush(() => {});
    const card = view.queryAll('.dsh-invest-session-kpis > div')[0]!;
    expect(card.getAttribute('data-tone')).toBe('down');
    expect(card.querySelector('.dsh-invest-session-kpi-value')?.getAttribute('data-tone')).toBe('down');
    view.unmount();
  });

  test('scopes KPI and positions by account, with a portfolio overview option', async () => {
    const multiRun: ExecutorSession = {
      ...executorSession,
      execution: { kind: 'paper', accounts: [
        { accountId: 'a1', executorId: 'paper:binance:spot', initialCash: 1000, label: 'Spot' },
        { accountId: 'a2', executorId: 'paper:binance:usdm', initialCash: 2000, label: 'Perp' },
      ] },
    };
    const summaries: string[] = [];
    const view = mount(<ExecutorSessionWorkspace t={t} api={api({
      async readState() {
        return {
          accounts: { revision: 1, items: [] },
          paperAccounts: [
            { id: 'a1', label: 'Spot', executorId: 'paper:binance:spot', mode: 'paper', limits: {}, defaultRiskRuleId: 'full-access' },
            { id: 'a2', label: 'Perp', executorId: 'paper:binance:usdm', mode: 'paper', limits: {}, defaultRiskRuleId: 'full-access' },
          ],
          strategies: { revision: 1, items: [{ id: 'p1', name: 'Main', slug: 'main', createdAt: 1, updatedAt: 1 }] },
          executorSessions: [multiRun],
        } as never;
      },
      async accountSummary(accountId: string) {
        summaries.push(accountId);
        return accountId === 'a1'
          ? { cash: 1000, positionsValue: 0, equity: 1000, pnl: 0, dayPnl: 0, startingEquity: 1000 }
          : { cash: 2000, positionsValue: 0, equity: 2000, pnl: 0, dayPnl: 0, startingEquity: 2000 };
      },
      async accountPositions(accountId: string) {
        return accountId === 'a1' ? [{ instrumentId: 'BTC/USDT', qty: 1, avgPrice: 100, markPrice: 100, notional: 100 }] : [];
      },
    })} executorSessionId="r1" />);
    await flush(() => {});
    expect(view.query('.dsh-invest-session-mark')).toBeNull();
    const trigger = view.query('[data-testid="session-account-view"]') as HTMLButtonElement;
    expect(trigger.textContent).toContain('trading.session.accountOverview');
    const bar = view.query('.dsh-invest-session-account-bar') as HTMLElement;
    const kpis = view.query('.dsh-invest-session-kpis') as HTMLElement;
    expect(bar.compareDocumentPosition(kpis) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(view.query('[data-kpi="equity"]')?.textContent).toContain('$3,000.00');
    await flush(() => { trigger.click(); });
    await flush(() => {});
    const options = [...document.body.querySelectorAll('.dsh-invest-session-account-option')];
    expect(options.map((option) => option.textContent)).toHaveLength(3);
    const a1 = options.find((option) => option.textContent?.includes('Binance · spot')) as HTMLElement;
    const a2 = options.find((option) => option.textContent?.includes('Binance · usdm')) as HTMLElement;
    expect(a1.textContent).toContain('Binance · spot');
    expect(a2.textContent).toContain('Binance · usdm');
    expect(a1.textContent).toContain('trading.session.asset $1,000.00');
    await flush(() => { (a2.closest('button') as HTMLButtonElement).click(); });
    expect(view.query('[data-kpi="equity"]')?.textContent).toContain('$2,000.00');
    expect(summaries).toContain('a2');
    view.unmount();
  });

  test('labels the live engine from the account executor', async () => {
    const stateWith = (executorId: string | undefined) => ({
      accounts: { revision: 1, items: executorId === undefined ? [] : [{ id: 'a1', label: 'Live', ...(executorId === undefined ? {} : { executorId, venue: executorId }), mode: 'live', limits: {}, defaultRiskRuleId: 'full-access' }] },
      strategies: { revision: 1, items: [{ id: 'p1', name: 'Main', slug: 'main', createdAt: 1, updatedAt: 1 }] },
      executorSessions: [executorSession],
    } as never);

    for (const [executorId, expected] of [
      // 已知执行器走字典里的展示名;这里是真实中文名,不是 key。
      ['binance', zh('trading.provider.name.binance')],
      ['kraken', zh('trading.provider.name.kraken')],
      // 未知执行器原样保留 id(包括已合并的旧 id):诊断新执行器时比 — 有用。
      ['acme-unknown', 'acme-unknown'],
    ] as const) {
      const view = mount(<ExecutorSessionWorkspace t={zh} api={api({ async readState() { return stateWith(executorId); } })} executorSessionId="r1" />);
      await flush(() => {});
      expect(view.query('[data-kind="engine"]')?.textContent).toBe(expected);
      view.unmount();
    }

    // 账户读不到时引擎仍是「不知道」,不猜一个。
    const missing = mount(<ExecutorSessionWorkspace t={t} api={api({ async readState() { return stateWith(undefined); } })} executorSessionId="r1" />);
    await flush(() => {});
    expect(missing.query('[data-kind="engine"]')?.textContent).toBe('—');
    missing.unmount();
  });

  test('finds the per-Executor Session paper account from paperAccounts, not the account list', async () => {
    const paperAccount = { id: 'a1', label: 'Paper 内部账', executorId: 'paper:binance:usdm', mode: 'paper', limits: {}, defaultRiskRuleId: 'full-access' };
    const view = mount(<ExecutorSessionWorkspace t={t} api={api({
      async readState() {
        return {
          accounts: { revision: 1, items: [] },
          paperAccounts: [paperAccount],
          strategies: { revision: 1, items: [{ id: 'p1', name: 'Main', slug: 'main', createdAt: 1, updatedAt: 1 }] },
          executorSessions: [executorSession],
        } as never;
      },
    })} executorSessionId="r1" />);
    await flush(() => {});
    // 账户列表里没有它，但 Executor Session 页面仍能从 paperAccounts 找到执行器。
    expect(view.query('[data-kind="engine"]')?.textContent).toBe('trading.provider.name.paper');
    view.unmount();
  });

  test('folds a canceled order into its single decision post with canceled status', async () => {
    const view = mount(<ExecutorSessionWorkspace t={t} api={api({
      async readExecutorSessionJournal(_id: string, kind: string) {
        if (kind !== 'transactions') return { records: [], lastSeq: 0, badTail: false };
        return {
          records: [
            { type: 'intent', at: 2, intent: { clientOrderId: 'c1', instrumentId: 'BTC/USDT', side: 'buy', qty: 1, limitPrice: 100, status: 'canceled' } },
            { type: 'order-closed', at: 3, clientOrderId: 'c1', resolution: 'canceled', intent: { clientOrderId: 'c1', instrumentId: 'BTC/USDT', side: 'buy', qty: 1, limitPrice: 100, status: 'canceled' } },
          ],
          lastSeq: 2,
          badTail: false,
        };
      },
    })} executorSessionId="r1" />);
    await flush(() => {});
    await clickTab(view, 'feed-tab-decisions');
    const posts = view.queryAll('.dsh-invest-decision-post');
    // intent 一条决策;order-closed 是日志事实,不再变成第二张决策卡。
    expect(posts).toHaveLength(1);
    expect(posts[0]!.textContent).toContain('trading.feed.status.canceled');
    view.unmount();
  });

  test('tags a manual order in the log as manual and adds a you post', async () => {
    let placedId: string | undefined;
    const place = vi.fn(async (input: { clientOrderId?: string }) => {
      placedId = input.clientOrderId;
      return {};
    });
    const view = mount(<ExecutorSessionWorkspace t={t} api={api({
      placeOrder: place,
      async readExecutorSessionJournal(_id: string, kind: string) {
        if (kind === 'transactions' && placedId !== undefined) {
          return {
            records: [
              { type: 'intent', at: 2, intent: { clientOrderId: placedId, instrumentId: 'BTC/USDT', side: 'buy', qty: 1, limitPrice: 100 } },
              // 成交与 intent 共用 clientOrderId,但成交仍是 fill,不能被标成第二条「手动」。
              { type: 'fill', at: 3, fill: { clientOrderId: placedId, instrumentId: 'BTC/USDT', side: 'buy', qty: 1, price: 100 } },
            ],
            lastSeq: 2,
            badTail: false,
          };
        }
        return { records: [], lastSeq: 0, badTail: false };
      },
    })} executorSessionId="r1" manualOrderOpen />);
    await flush(() => {});
    await acknowledgeManualRisk();
    await flush(() => { drawerField<HTMLButtonElement>('[data-testid="order-place"]').click(); });
    await flush(() => {});
    await flush(() => {});
    expect(place).toHaveBeenCalled();
    expect(placedId).toBeTruthy();
    // 日志里这一笔是「手动」,不是和 Agent 的 intent 混在一起。
    await clickTab(view, 'feed-tab-log');
    const rows = view.queryAll('.dsh-invest-trade-log-row');
    expect(rows.some((row) => row.getAttribute('data-kind') === 'manual')).toBe(true);
    // 决策流顶部同时有「你」的帖子;成交摘要补进这条帖,而不是再画一条 agent 帖。
    await clickTab(view, 'feed-tab-decisions');
    const you = view.queryAll('.dsh-invest-decision-post[data-author="you"]');
    expect(you).toHaveLength(1);
    expect(you[0]!.textContent).toContain('trading.feed.status.filled');
    expect(you[0]!.textContent).toContain('trading.feed.fillPct100%');
    view.unmount();
  });

  test('shows backtest results and disables live-only controls', async () => {
    const backtestRun: ExecutorSession = { ...executorSession, execution: { kind: 'backtest', initialCash: 10_000 }, status: 'stopped', startedAt: undefined };
    const view = mount(<ExecutorSessionWorkspace t={t} api={api({
      async readState() {
        return {
          accounts: { revision: 1, items: [{ id: 'a1', label: 'Paper', executorId: 'paper', mode: 'paper', limits: {}, defaultRiskRuleId: 'full-access' }] },
          strategies: { revision: 1, items: [{ id: 'p1', name: 'Main', slug: 'main', createdAt: 1, updatedAt: 1 }] },
          executorSessions: [backtestRun],
        } as never;
      },
      async readExecutorSessionReport() {
        return { engineId: 'builtin:simple', metrics: { equity: 10967.05, pnl: 967.05, returnPct: 9.67, maxDrawdownPct: 1.23, trades: 2 } };
      },
      async listBacktestEngines() {
        return [{ id: 'builtin:simple', label: 'Built-in spot', sources: ['BINANCE'], assetClasses: ['spot'], capabilities: { fees: true, slippage: true, funding: false } }];
      },
      // host 会把 result.trades 同时写进 transactions:页签数与 KPI 的 trades 同源。
      async readExecutorSessionJournal(_id: string, kind: string) {
        if (kind === 'events') return { records: [], lastSeq: 0, badTail: false };
        return {
          records: [
            { type: 'intent', at: 1000, intent: { clientOrderId: 'bt_1', side: 'buy', qty: 1, limitPrice: 100, at: 1700000000000 } },
            { type: 'fill', at: 1000, fill: { clientOrderId: 'bt_1', side: 'buy', qty: 1, price: 100, feeNotional: 0.1, at: 1700000000000 } },
            { type: 'intent', at: 1000, intent: { clientOrderId: 'bt_2', side: 'sell', qty: 1, limitPrice: 110, at: 1700000000000 } },
            { type: 'fill', at: 1000, fill: { clientOrderId: 'bt_2', side: 'sell', qty: 1, price: 110, feeNotional: 0.1, at: 1700000000000 } },
          ],
          lastSeq: 4,
          badTail: false,
        };
      },
    })} executorSessionId="r1" manualOrderOpen />);
    await flush(() => {});
    // 身份卡上的执行方式 tag 走统一的 `trading.mode.*` 家族:backtest 也在其中,
    // 所以「这条 Executor Session 不是实盘」一眼可辨,且不需要一套回测专用 tag key。
    expect(view.query('.dsh-invest-session-context')?.textContent).toContain('trading.mode.backtest');
    // 引擎显示人话 label,不显示注册表 id(输入 74)。
    expect(view.query('.dsh-invest-session-context')?.textContent).toContain('Built-in spot');
    expect(view.query('.dsh-invest-session-context')?.textContent).not.toContain('builtin:simple');
    const cells = view.queryAll('.dsh-invest-session-kpis > div');
    expect(cells).toHaveLength(4);
    expect(cells[0]!.textContent).toContain('trading.backtest.finalEquity');
    expect(cells[0]!.textContent).toContain('$10,967.05');
    expect(cells[0]!.textContent).toContain('trading.kpi.sub.startingEquity:$10,000.00');
    expect(cells[1]!.textContent).toContain('+$967.05');
    expect(cells[1]!.textContent).toContain('trading.kpi.sub.returnPct:+9.67%');
    expect(cells[2]!.textContent).toContain('1.23%');
    expect(cells[2]!.textContent).toContain('trading.kpi.sub.fromPeak');
    expect(cells[2]!.getAttribute('data-tone')).toBe('down');
    expect(cells[2]!.querySelector('.dsh-invest-session-kpi-sub')?.getAttribute('data-tone')).toBe('down');
    expect(cells[3]!.textContent).toContain('2');
    expect(cells[3]!.textContent).toContain('trading.kpi.sub.fees');
    // 页签计数与 KPI 的成交数一致:History=订单 2、Trades=成交 2。
    expect(view.query('[data-testid="session-tab-history"] .dsh-invest-session-tab-count')?.textContent).toBe('2');
    expect(view.query('[data-testid="session-tab-trades"] .dsh-invest-session-tab-count')?.textContent).toBe('2');
    await clickTab(view, 'session-tab-trades');
    expect(view.queryAll('[data-testid="session-panel-trades"] li')).toHaveLength(2);
    expect(view.text()).toContain('sell 1 @ 110');
    // 时刻读嵌套的 fill.at(K 线时刻),不是 journal 顶层的落盘时刻 1000。
    expect(view.text()).toContain('22:13:20');
    expect(view.text()).not.toContain('00:00:01');
    await clickTab(view, 'session-tab-history');
    expect(view.queryAll('[data-testid="session-panel-history"] li')).toHaveLength(2);
    expect(view.text()).toContain('trading.session.backtest.finished');
    // 回测已经结束:控制组整组不画(不是画一排灰按钮让人猜)。
    for (const id of ['session-start', 'session-stop']) {
      expect(view.query(`[data-testid="${id}"]`), id).toBeNull();
    }
    // 持仓是账户事实,不属于回测:整张卡不出现。
    expect(view.text()).not.toContain('trading.positions.empty');
    // 手工下单抽屉即使被 Header 打开,回测 Executor Session 也不挂载它。
    expect(document.body.querySelector('.dsh-invest-order-drawer')).toBeNull();
    view.unmount();
  });

  test('keeps backtest tab counts above the 20-record window and labels the list recent', async () => {
    const backtestRun: ExecutorSession = { ...executorSession, execution: { kind: 'backtest', initialCash: 10_000 }, status: 'stopped', startedAt: undefined };
    const records = Array.from({ length: 10 }, (_, index) => [
      { type: 'intent', intent: { clientOrderId: `bt_${index * 2 + 1}`, side: 'buy', qty: 1, limitPrice: 100 } },
      { type: 'fill', fill: { clientOrderId: `bt_${index * 2 + 1}`, side: 'buy', qty: 1, price: 100, feeNotional: 0.1 } },
      { type: 'intent', intent: { clientOrderId: `bt_${index * 2 + 2}`, side: 'sell', qty: 1, limitPrice: 110 } },
      { type: 'fill', fill: { clientOrderId: `bt_${index * 2 + 2}`, side: 'sell', qty: 1, price: 110, feeNotional: 0.1 } },
    ]).flat().slice(0, 20);
    const view = mount(<ExecutorSessionWorkspace t={t} api={api({
      async readState() {
        return {
          accounts: { revision: 1, items: [{ id: 'a1', label: 'Paper', executorId: 'paper', mode: 'paper', limits: {}, defaultRiskRuleId: 'full-access' }] },
          strategies: { revision: 1, items: [{ id: 'p1', name: 'Main', slug: 'main', createdAt: 1, updatedAt: 1 }] },
          executorSessions: [backtestRun],
        } as never;
      },
      async readExecutorSessionReport() {
        return { metrics: { equity: 10967.05, pnl: 967.05, returnPct: 9.67, maxDrawdownPct: 1.23, orders: 11, trades: 11 } };
      },
      async readExecutorSessionJournal(_id: string, kind: string) {
        return kind === 'events' ? { records: [], lastSeq: 0, badTail: false } : { records, lastSeq: 22, badTail: false };
      },
    })} executorSessionId="r1" />);
    await flush(() => {});
    // 窗口只有 20 条(10 笔),总数来自 result.json:页签 11,与 KPI 的 trades 一致。
    expect(view.query('[data-testid="session-tab-history"] .dsh-invest-session-tab-count')?.textContent).toBe('11');
    expect(view.query('[data-testid="session-tab-trades"] .dsh-invest-session-tab-count')?.textContent).toBe('11');
    await clickTab(view, 'session-tab-trades');
    expect(view.queryAll('[data-testid="session-panel-trades"] li')).toHaveLength(10);
    // 列表只画最近 10 条,所以必须明说它是窗口,而不是全部。
    expect(view.text()).toContain('trading.session.recent:10:11');
    view.unmount();
  });

  test('keeps a zero PnL flat instead of up', async () => {
    const view = mount(<ExecutorSessionWorkspace t={t} api={api({
      async accountSummary() { return { cash: 1000, positionsValue: 0, equity: 1000, pnl: 0, dayPnl: 0 }; },
    })} executorSessionId="r1" />);
    await flush(() => {});
    const pnl = view.queryAll('.dsh-invest-session-kpis > div')[3]!;
    expect(pnl.textContent).toContain('$0.00');
    expect(pnl.querySelector('[data-tone]')?.getAttribute('data-tone')).toBe('flat');
    view.unmount();
  });

  test('reads the executorSession equity series and explains when there are not two points yet', async () => {
    const readExecutorSessionEquity = vi.fn(async () => ({ executorSessionId: 'r1', points: [{ at: 1, equity: 1000, cash: 1000, positionsValue: 0 }], hasMore: false }));
    const view = mount(<ExecutorSessionWorkspace t={t} api={api({ readExecutorSessionEquity })} executorSessionId="r1" />);
    await flush(() => {});
    expect(readExecutorSessionEquity).toHaveBeenCalledWith('r1', { limit: 500 });
    expect(view.query('[data-testid="session-equity"]')).not.toBeNull();
    expect(view.text()).toContain('trading.session.equity.empty');
    view.unmount();
  });

  test('renders seven position columns and derives the side from qty', async () => {
    const view = mount(<ExecutorSessionWorkspace t={t} api={api({
      async accountPositions() {
        return [
          { instrumentId: 'BTC/USDT', qty: 1, avgPrice: 100, markPrice: 110, notional: 110 },
          { instrumentId: 'ETH/USDT', qty: -2, avgPrice: 2000, markPrice: 1990, notional: -3980 },
          { instrumentId: 'SOL/USDT', qty: Number.NaN, avgPrice: 50, markPrice: 50, notional: 0 },
        ];
      },
    })} executorSessionId="r1" />);
    await flush(() => {});
    // 七列都 nowrap,必须有一层可横向滚动的容器(否则窄侧栏会把 Notional 挤没)。
    const wrap = view.query('.dsh-invest-session-table-wrap')!;
    const table = view.query('.dsh-invest-position-table')!;
    expect(wrap.contains(table)).toBe(true);
    expect(table.querySelectorAll('thead th')).toHaveLength(7);
    expect(table.querySelectorAll('tbody .dsh-invest-position-side')).toHaveLength(3);
    expect([...table.querySelectorAll('tbody .dsh-invest-position-side')].map((side) => side.getAttribute('data-side'))).toEqual(['long', 'short', 'long']);
    expect(table.textContent).toContain('trading.position.long');
    expect(table.textContent).toContain('trading.position.short');
    // uPnL 用「(标记价 − 均价) × 带符号数量」:空头在价格下跌时是赚的。
    expect(table.textContent).toContain('+$10.00');
    expect(table.textContent).toContain('+$20.00');
    expect(table.textContent).toContain('$2,000.00');
    expect(table.textContent).toContain('-$3,980.00');
    // 非有限数量是「读不到」,不是 0:数量列画 —,uPnL 也画 —。
    const qtyCells = [...table.querySelectorAll('tbody td[data-col="qty"]')].map((cell) => cell.textContent);
    expect(qtyCells).toEqual(['1', '-2', '—']);
    expect(table.querySelector('tbody tr:nth-child(3) td[data-col="upnl"]')?.getAttribute('data-tone')).toBe('flat');
    view.unmount();
  });

  test('shows stop while running and copies a connection prompt otherwise', async () => {
    const view = mount(<ExecutorSessionWorkspace t={t} api={api()} executorSessionId="r1" />);
    await flush(() => {});
    const stop = view.query('[data-testid="session-stop"]') as HTMLButtonElement;
    expect(stop.className).toContain('dsh-invest-session-stop');
    // 停止带图标。
    expect(stop.querySelector('svg')).not.toBeNull();
    expect(view.query('[data-testid="session-pause"]')).toBeNull();
    expect(view.query('[data-testid="session-kill"]')).toBeNull();
    view.unmount();

    /*
     * 非运行中的「开始交易」不是启动请求:它把连接提示词递给当前 Agent。
     * 已停止也是终态但按钮仍可点 —— 复制提示词不依赖 Executor Session 的状态。
     */
    const clipboard = { writeText: vi.fn(async (_value: string) => undefined) };
    Object.defineProperty(navigator, 'clipboard', { value: clipboard, configurable: true });
    const startExecutorSession = vi.fn(async () => executorSession);
    const resumeExecutorSession = vi.fn(async () => executorSession);
    try {
      const paused = mount(<ExecutorSessionWorkspace t={t} api={api({ startExecutorSession, resumeExecutorSession, async readState() { return { accounts: { revision: 1, items: [] }, strategies: { revision: 1, items: [] }, executorSessions: [{ ...executorSession, status: 'paused' }] } as never; } })} executorSessionId="r1" />);
      await flush(() => {});
      const start = paused.query('[data-testid="session-start"]') as HTMLButtonElement;
      expect(start.className).toContain('dsh-invest-session-start');
      expect(start.querySelector('svg')).not.toBeNull();
      expect(paused.text()).toContain('trading.session.startTrading');
      expect(start.disabled).toBe(false);
      expect(start.getAttribute('data-action')).toBe('copy-prompt');
      expect(start.getAttribute('title')).toBe('trading.session.startTradingHint');
      await flush(() => { start.click(); });
      expect(clipboard.writeText).toHaveBeenCalledTimes(1);
      expect(String(clipboard.writeText.mock.calls[0]![0])).toContain('Executor Session 1');
      expect(toastText()).toContain('trading.agent.promptCopied');
      expect(startExecutorSession).not.toHaveBeenCalled();
      expect(resumeExecutorSession).not.toHaveBeenCalled();
      paused.unmount();

      const stopped = mount(<ExecutorSessionWorkspace t={t} api={api({ startExecutorSession, resumeExecutorSession, async readState() { return { accounts: { revision: 1, items: [] }, strategies: { revision: 1, items: [] }, executorSessions: [{ ...executorSession, status: 'stopped' }] } as never; } })} executorSessionId="r1" />);
      await flush(() => {});
      const stoppedStart = stopped.query('[data-testid="session-start"]') as HTMLButtonElement;
      expect(stoppedStart.disabled).toBe(false);
      expect(stoppedStart.getAttribute('data-action')).toBe('copy-prompt');
      await flush(() => { stoppedStart.click(); });
      expect(clipboard.writeText).toHaveBeenCalledTimes(2);
      stopped.unmount();
    } finally {
      Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true });
    }
  });

  test('shows a dash for unknown metrics and omits an unknown strategy path', async () => {
    const view = mount(<ExecutorSessionWorkspace t={t} api={api({
      async readState() { return { accounts: { revision: 1, items: [] }, strategies: { revision: 1, items: [] }, executorSessions: [{ ...executorSession, startedAt: undefined }] } as never; },
      async accountSummary() { return { cash: 0, positionsValue: 0, equity: 0, pnl: 0, dayPnl: 0 }; },
      async readExecutorSessionReport() { return {}; },
    })} executorSessionId="r1" />);
    await flush(() => {});
    expect(view.text()).not.toContain('strategies/');
    expect(view.text()).toContain('trading.session.startedAt:—');
    const cells = view.queryAll('.dsh-invest-session-kpis > div');
    // 没有手续费这条数据时是 —,不能画成 $0.00。
    expect(cells[2]!.textContent).toContain('trading.kpi.sub.fees:—');
    expect(cells[2]!.textContent).not.toContain('trading.kpi.sub.fees:$0.00');
    // Exposure 也没有数据:不能画成 0%。
    expect(cells[3]!.textContent).toContain('—');
    expect(cells[1]!.querySelector('.dsh-invest-session-kpi-value')?.getAttribute('data-tone')).toBe('flat');
    view.unmount();
  });

  test('ExecutorSessionContext dashes missing props instead of inventing them', () => {
    const dashed = mount(<ExecutorSessionContext t={t} executorSession={{ ...executorSession, name: 'lowercase executorSession' }} startedAt={Number.NaN} />);
    // 路径不属于这张卡:有没有都画不出来。
    expect(dashed.query('.dsh-invest-session-path')).toBeNull();
    expect(dashed.text()).toContain('trading.session.startedAt:—');
    expect(dashed.text()).not.toContain('trading.session.meta.account');
    // 账户/引擎缺失画 —;风控来自 executorSession.riskRuleId,不缺失。
    expect(dashed.query('[data-kind="account"]')?.textContent).toBe('—');
    expect(dashed.query('[data-kind="engine"]')?.textContent).toBe('—');
    dashed.unmount();
    const zero = mount(<ExecutorSessionContext t={t} executorSession={executorSession} startedAt={0} />);
    expect(zero.text()).toContain('trading.session.startedAt:—');
    zero.unmount();
  });

  test('shows the three agent connection states and copies a prompt when disconnected', async () => {
    const clipboard = { writeText: vi.fn(async (_value: string) => undefined) };
    Object.defineProperty(navigator, 'clipboard', { value: clipboard, configurable: true });
    const openSession = vi.fn();
    setUiWorkspace({ openSession });
    try {
      // 1) 就是当前会话:显示「已连接」,点击没有动作。
      setSessionId('s1');
      const current = mount(<ExecutorSessionWorkspace t={t} api={api({ async readState() { return { accounts: { revision: 1, items: [] }, strategies: { revision: 1, items: [] }, executorSessions: [{ ...executorSession, sessionId: 's1' }] } as never; } })} executorSessionId="r1" />);
      await flush(() => {});
      const currentChip = current.query('[data-kind="agent"]') as HTMLButtonElement;
      expect(currentChip.textContent).toContain('trading.agent.connectedCurrent');
      expect(currentChip.getAttribute('data-state')).toBe('current');
      await flush(() => { currentChip.click(); });
      expect(openSession).not.toHaveBeenCalled();
      expect(clipboard.writeText).not.toHaveBeenCalled();
      current.unmount();

      // 2) 挂在别的会话:显示「其他会话」,点击经过宿主跳过去。
      setSessionId('s1');
      const other = mount(<ExecutorSessionWorkspace t={t} api={api({ async readState() { return { accounts: { revision: 1, items: [] }, strategies: { revision: 1, items: [] }, executorSessions: [{ ...executorSession, sessionId: 's2' }] } as never; } })} executorSessionId="r1" />);
      await flush(() => {});
      const otherChip = other.query('[data-kind="agent"]') as HTMLButtonElement;
      expect(otherChip.textContent).toContain('trading.agent.connectedOther');
      expect(otherChip.getAttribute('data-state')).toBe('other');
      await flush(() => { otherChip.click(); });
      expect(openSession).toHaveBeenCalledWith('s2');
      other.unmount();

      // 3) 没挂:显示「未连接」,悬停提示要说明点击会复制提示词。
      setSessionId('s1');
      const none = mount(<ExecutorSessionWorkspace t={t} api={api()} executorSessionId="r1" />);
      await flush(() => {});
      const noneChip = none.query('[data-kind="agent"]') as HTMLButtonElement;
      expect(noneChip.textContent).toContain('trading.agent.disconnected');
      expect(noneChip.getAttribute('data-state')).toBe('none');
      expect(noneChip.getAttribute('title')).toContain('trading.agent.disconnectedHint');
      await flush(() => { noneChip.click(); });
      expect(clipboard.writeText).toHaveBeenCalledTimes(1);
      expect(String(clipboard.writeText.mock.calls[0]![0])).toContain('Executor Session 1');
      expect(toastText()).toContain('trading.agent.promptCopied');
      none.unmount();
    } finally {
      setUiWorkspace(undefined);
      setSessionId(undefined);
      Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true });
    }
  });

  test('opens executorSession files and the executorSession folder through the sidebar host', async () => {
    const clipboard = { writeText: vi.fn(async (_value: string) => undefined) };
    Object.defineProperty(navigator, 'clipboard', { value: clipboard, configurable: true });
    const openResource = vi.fn();
    setSidebarResourceFace({ openResource });
    // 文件地址按「当前会话 + .dsh/invest 数据根下的相对路径」拼:换会话不会指到盘上的绝对路径。
    setSessionId('s1');
    try {
      const view = mount(<ExecutorSessionWorkspace t={t} api={api({
        async readExecutorSessionFiles() { return [{ name: 'session.log', size: 12, updatedAt: 1 }]; },
      })} executorSessionId="r1" />);
      await flush(() => {});
      const file = view.query('[data-testid="session-file-session.log"]') as HTMLButtonElement;
      expect(file).not.toBeNull();
      await flush(() => { file.click(); });
      expect(openResource).toHaveBeenCalledWith('dsh-resource://file/session/s1/.dsh/invest/strategies/main/sessions/r1/session.log', undefined);

      await flush(() => { (view.query('[data-testid="session-files-open"]') as HTMLButtonElement).click(); });
      expect(openResource).toHaveBeenLastCalledWith(
        'dsh-resource://file/session/s1/.dsh/invest/strategies/main/sessions/r1',
        { kind: 'files', params: { path: '.dsh/invest/strategies/main/sessions/r1' } },
      );

      await flush(() => { (view.query('[data-testid="session-files-copy"]') as HTMLButtonElement).click(); });
      // copy 是异步写剪贴板;等一拍再断言提示。
      await flush(() => {});
      expect(clipboard.writeText).toHaveBeenCalledWith('strategies/main/sessions/r1');
      expect(toastText()).toContain('trading.files.pathCopied');
      view.unmount();
    } finally {
      setSessionId(undefined);
      setSidebarResourceFace(undefined);
      Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true });
    }
  });

  test('the empty position row spans all seven columns', async () => {
    const view = mount(<ExecutorSessionWorkspace t={t} api={api({ async accountPositions() { return []; } })} executorSessionId="r1" />);
    await flush(() => {});
    const cell = view.query('.dsh-invest-session-table-wrap .dsh-invest-position-table tbody td') as HTMLTableCellElement;
    expect(cell.colSpan).toBe(7);
    view.unmount();
  });

  test('renders risk labels from the real dictionary, never raw keys', async () => {
    /*
     * 前面用替身 t(回显 key)钉「渲染了哪个 key」;这里换成真字典,钉「用户看到的
     * 是文案」。缺 key 时 fallbackTranslate 会把 key 本身画出来 —— 那就是泄漏。
     */
    const real = (key: string, params?: Record<string, string | number>): string => fallbackTranslate(key, params);
    const empty = mount(<ExecutorSessionWorkspace t={real} api={api()} executorSessionId="r1" />);
    await flush(() => {});
    // 风控模式仍在身份卡里;Risk 卡本身不再画(输入 52)。
    expect(empty.text()).toContain('Full access');
    expect(empty.text()).not.toContain('Active risk policies');
    expect(empty.text()).not.toMatch(/trading\.[a-z]/);
    empty.unmount();
    const filled = mount(<ExecutorSessionWorkspace t={real} api={api({ async readState() { return { accounts: { revision: 1, items: [] }, strategies: { revision: 1, items: [] }, executorSessions: [{ ...executorSession }] } as never; } })} executorSessionId="r1" />);
    await flush(() => {});
    expect(filled.text()).not.toContain('core:limits');
    expect(filled.text()).toContain('Full access');
    expect(filled.text()).not.toMatch(/trading\.[a-z]/);
    filled.unmount();
  });

  test('derives order history and trades from the transactions journal', async () => {
    const view = mount(<ExecutorSessionWorkspace t={t} api={api({
      async readExecutorSessionJournal(_id: string, kind: string) {
        if (kind === 'transactions') {
          return {
            records: [
              { type: 'intent', at: 1000, intent: { instrumentId: 'BTC/USDT', side: 'buy', qty: 0.01, limitPrice: 60000 } },
              { type: 'fill', at: 2000, fill: { instrumentId: 'BTC/USDT', side: 'buy', qty: 0.01, price: 60000, feeNotional: 0.6 } },
            ],
            lastSeq: 2,
            badTail: false,
          };
        }
        return { records: [], lastSeq: 0, badTail: false };
      },
    })} executorSessionId="r1" />);
    await flush(() => {});
    await clickTab(view, 'session-tab-history');
    const history = view.query('[data-testid="session-panel-history"]')!;
    // 历史只收 intent:成交归 Trades,同一笔不该在两处都算一次。
    expect(history.querySelectorAll('li')).toHaveLength(1);
    expect(history.textContent).toContain('BTC/USDT trading.buy 0.01');
    expect(history.textContent).toContain('@ 60000');
    expect(history.textContent).toContain('00:00:01');
    await clickTab(view, 'session-tab-trades');
    const trades = view.query('[data-testid="session-panel-trades"]')!;
    expect(trades.querySelectorAll('li')).toHaveLength(1);
    expect(trades.textContent).toContain('00:00:02');
    expect(trades.textContent).toContain('$0.60');
    view.unmount();
  });

  test('shows explicit empty states for history and trades', async () => {
    const view = mount(<ExecutorSessionWorkspace t={t} api={api({ async readExecutorSessionJournal() { return { records: [], lastSeq: 0, badTail: false }; } })} executorSessionId="r1" />);
    await flush(() => {});
    await clickTab(view, 'session-tab-history');
    expect(view.text()).toContain('trading.session.historyEmpty');
    await clickTab(view, 'session-tab-trades');
    expect(view.text()).toContain('trading.session.tradesEmpty');
    view.unmount();
  });

  test('renders the decision feed with journal time and Chinese type labels', async () => {
    const view = mount(<ExecutorSessionWorkspace t={zh} api={api({
      async readExecutorSessionJournal(_id: string, kind: string) {
        return kind === 'events'
          ? {
            records: [
              { type: 'signal', at: Date.UTC(2026, 9, 19, 8, 14, 22), signal: { digest: 'fill c1' } },
              { type: 'approval.pending', approval: { id: 'ap1', executorSessionId: 'r1', summary: 'buy 1 BTC', createdAt: Date.UTC(2026, 9, 19, 8, 15, 0), status: 'pending', expiresAt: 0 } },
              { type: 'order-unknown', intent: {} },
              { type: 'risk.rejected', at: Date.UTC(2026, 9, 19, 8, 15, 30) },
            ],
            lastSeq: 3,
            badTail: false,
          }
          : { records: [{ type: 'fill', at: Date.UTC(2026, 9, 19, 8, 16, 0), fill: { instrumentId: 'BTC/USDT', side: 'buy', qty: 0.01, price: 60000 } }], lastSeq: 1, badTail: false };
      },
    })} executorSessionId="r1" />);
    await flush(() => {});
    // 默认 decisions:事件流水在左栏页签之外,时间直接取记录里的 at。
    const feed = view.query('[data-testid="decision-feed"]')!;
    expect(feed.textContent).toContain('08:14:22');
    expect(feed.textContent).toContain(DICT_ZH['trading.feed.type.session']);
    expect(feed.textContent).toContain('fill c1');
    expect(feed.textContent).toContain('08:15:00');
    expect(feed.textContent).toContain(DICT_ZH['trading.feed.type.approval']);
    expect(feed.textContent).toContain('buy 1 BTC');
    // 缺 at 的记录画 —,不画 1970。
    expect(view.queryAll('[data-testid="decision-feed"] li')[3]?.querySelector('time')?.textContent).toBe('—');
    // 风控记录也走同一张表,不是把 journal 的原始类型名画出来。
    expect(feed.textContent).toContain('08:15:30');
    expect(feed.textContent).toContain(DICT_ZH['trading.feed.type.risk']);
    await clickTab(view, 'feed-tab-log');
    const logs = view.query('[data-testid="decision-feed"]')!;
    expect(logs.textContent).toContain('08:16:00');
    expect(logs.textContent).toContain(DICT_ZH['trading.feed.type.fill']);
    expect(logs.textContent).toContain(`BTC/USDT ${DICT_ZH['trading.buy']} 0.01`);
    view.unmount();
  });

  test('aggregates fills into the order decision, with reason, exit plan and fill percentage', async () => {
    const view = mount(<ExecutorSessionWorkspace t={t} api={api({
      async readExecutorSessionJournal(_id: string, kind: string) {
        if (kind === 'transactions') {
          return {
            records: [
              {
                type: 'intent',
                at: Date.UTC(2026, 9, 19, 9, 0, 0),
                intent: {
                  clientOrderId: 'c1', instrumentId: 'BTC/USDT', side: 'buy', qty: 10, limitPrice: 100,
                  basis: '4h 突破前高，趋势延续', exitPlan: '跌破 95 离场',
                },
              },
              {
                type: 'fill',
                fill: { clientOrderId: 'c1', instrumentId: 'BTC/USDT', side: 'buy', qty: 4, price: 100, feeNotional: 0.4, at: Date.UTC(2026, 9, 19, 9, 0, 1) },
              },
            ],
            lastSeq: 2,
            badTail: false,
          };
        }
        return { records: [], lastSeq: 0, badTail: false };
      },
      async accountPositions() { return [{ instrumentId: 'BTC/USDT', qty: 4, avgPrice: 100, markPrice: 110, notional: 440 }]; },
    })} executorSessionId="r1" />);
    await flush(() => {});
    const feed = view.query('[data-testid="decision-feed"]')!;
    // 开仓理由与退出计划都是 agent 写下的自然语言,不是机器 token。
    expect(feed.textContent).toContain('4h 突破前高，趋势延续');
    expect(feed.textContent).toContain('trading.feed.exitPlan');
    expect(feed.textContent).toContain('跌破 95 离场');
    expect(feed.textContent).toContain('trading.feed.role.open');
    // 成交 4 / 委托 10:状态与进度条都不能说成「已成交」。
    expect(feed.textContent).toContain('trading.feed.status.partial:40');
    expect(feed.textContent).toContain('trading.feed.fillPct40%');
    expect(feed.textContent).toContain('trading.feed.avgFill$100.00');
    expect(feed.textContent).toContain('trading.metric.fees$0.40');
    // 标记价 110:浮动盈亏 (110-100)*4 = 40。
    expect(feed.textContent).toContain('trading.feed.pnl.unrealized+$40.00');
    const progress = feed.querySelector('[role="progressbar"]')!;
    expect(progress.getAttribute('aria-valuenow')).toBe('40');
    // 成交信号不另开一帖;决策只有这一条。
    expect(view.query('[data-testid="feed-tab-decisions"] .dsh-invest-session-tab-count')?.textContent).toBe('1');
    view.unmount();
  });

  test('counts the loaded feed rows and shows LIVE only while running', async () => {
    const view = mount(<ExecutorSessionWorkspace t={t} api={api()} executorSessionId="r1" />);
    await flush(() => {});
    expect(view.query('[data-testid="feed-tab-decisions"] .dsh-invest-session-tab-count')?.textContent).toBe('1');
    // 日志 = 事件(decision) + 交易(fill);审计这本默认为空。
    expect(view.query('[data-testid="feed-tab-log"] .dsh-invest-session-tab-count')?.textContent).toBe('2');
    expect(view.query('.dsh-invest-session-feed-live')).not.toBeNull();
    view.unmount();
    const idle = mount(<ExecutorSessionWorkspace t={t} api={api({ async readState() { return { accounts: { revision: 1, items: [] }, strategies: { revision: 1, items: [] }, executorSessions: [{ ...executorSession, status: 'stopped' }] } as never; } })} executorSessionId="r1" />);
    await flush(() => {});
    // 停止的 Executor Session 不该挂「LIVE」:它没有在动。
    expect(idle.query('.dsh-invest-session-feed-live')).toBeNull();
    idle.unmount();
  });

  test('renders executorSession files with byte sizes and an unknown mtime as a dash', async () => {
    const view = mount(<ExecutorSessionWorkspace t={t} api={api({
      async readExecutorSessionFiles() {
        return [
          { name: 'checkpoint.json', size: 512, updatedAt: 0 },
          { name: 'events.jsonl', size: 2048, updatedAt: 0 },
          { name: 'session.log', size: 5 * 1024 * 1024, updatedAt: Date.UTC(2026, 9, 19, 8, 14, 22) },
          { name: 'odd.bin', size: Number.NaN, updatedAt: 0 },
        ];
      },
    })} executorSessionId="r1" />);
    await flush(() => {});
    const card = view.query('[data-testid="session-files"]')!;
    const rows = [...card.querySelectorAll('tbody tr')];
    expect(rows).toHaveLength(4);
    expect(rows[0]!.querySelector('[data-col="name"]')?.textContent).toContain('checkpoint.json');
    expect(rows[0]!.querySelector('[data-col="size"]')?.textContent).toBe('512 B');
    expect(rows[1]!.querySelector('[data-col="size"]')?.textContent).toBe('2.0 KB');
    expect(rows[2]!.querySelector('[data-col="size"]')?.textContent).toBe('5.0 MB');
    // updatedAt 0 = 不知道;不能拿 now() 冒充「刚更新」。
    expect(rows[0]!.querySelector('[data-col="updated"]')?.textContent).toBe('—');
    // 非零要带日期:文件可能来自前几天,只有时分秒没法复核。
    expect(rows[2]!.querySelector('[data-col="updated"]')?.textContent).toBe('2026-10-19 08:14');
    // 非有限大小是「读不到」,不是 0 B。
    expect(rows[3]!.querySelector('[data-col="size"]')?.textContent).toBe('—');
    expect(card.textContent).toContain('strategies/main/sessions/r1');
    view.unmount();
  });

  test('shows explicit files states for an old host, an empty dir, and a failure', async () => {
    // 文件卡的加载文案要说「文件」,不能复用整页的 trading.loading。
    let finishFiles: (() => void) | undefined;
    const loading = mount(<ExecutorSessionWorkspace t={t} api={api({
      readExecutorSessionFiles() {
        return new Promise((resolve) => { finishFiles = () => { resolve([]); }; });
      },
    })} executorSessionId="r1" />);
    await flush(() => {});
    expect(loading.text()).toContain('trading.files.loading');
    expect(loading.text()).not.toContain('trading.loading');
    await flush(() => { finishFiles?.(); });
    await flush(() => {});
    expect(loading.text()).toContain('trading.session.filesEmpty');
    loading.unmount();

    const unsupported = mount(<ExecutorSessionWorkspace t={t} api={api()} executorSessionId="r1" />);
    await flush(() => {});
    expect(unsupported.text()).toContain('trading.session.filesUnavailable');
    unsupported.unmount();

    const empty = mount(<ExecutorSessionWorkspace t={t} api={api({ async readExecutorSessionFiles() { return []; } })} executorSessionId="r1" />);
    await flush(() => {});
    expect(empty.text()).toContain('trading.session.filesEmpty');
    empty.unmount();

    let attempts = 0;
    const failing = mount(<ExecutorSessionWorkspace t={t} api={api({
      async readExecutorSessionFiles() {
        attempts += 1;
        if (attempts === 1) throw new Error('session-not-found');
        return [{ name: 'result.json', size: 10, updatedAt: 0 }];
      },
    })} executorSessionId="r1" />);
    await flush(() => {});
    expect(failing.text()).toContain('trading.session.filesError');
    // 重试点跟着失败点走:原地重试就能拿到文件。
    await flush(() => { (failing.query('[data-testid="session-files-retry"]') as HTMLButtonElement).click(); });
    expect(failing.text()).toContain('result.json');
    expect(failing.text()).not.toContain('trading.session.filesError');
    failing.unmount();
  });

  test('file updatedAt follows the locale handed to the executorSession page', async () => {
    const files = [{ name: 'session.log', size: 5 * 1024 * 1024, updatedAt: Date.UTC(2026, 9, 19, 8, 14, 22) }];
    const cell = (view: ReturnType<typeof mount>): string =>
      view.query('[data-testid="session-files"] tbody td[data-col="updated"]')?.textContent ?? '';

    const en = mount(<ExecutorSessionWorkspace t={t} api={api({ async readExecutorSessionFiles() { return files; } })} executorSessionId="r1" locale="en" />);
    await flush(() => {});
    expect(cell(en)).toBe('10/19/2026, 08:14');
    en.unmount();

    const zh = mount(<ExecutorSessionWorkspace t={t} api={api({ async readExecutorSessionFiles() { return files; } })} executorSessionId="r1" locale="zh" />);
    await flush(() => {});
    expect(cell(zh)).toBe('2026/10/19 08:14');
    zh.unmount();
  });

  test('renders every signal kind and copies the decision reason', async () => {
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    const at = Date.UTC(2026, 9, 19, 9, 0, 0);
    const events = [
      { type: 'signal', at, signal: { digest: 'price crossed', instrumentId: 'BTC/USDT', kind: 'price.cross', severity: 'info' } },
      { type: 'signal', at: at + 1, signal: { digest: 'pct moved', instrumentId: 'BTC/USDT', kind: 'pct.change', severity: 'attention' } },
      { type: 'signal', at: at + 2, signal: { digest: 'bar closed', instrumentId: 'BTC/USDT', kind: 'bar.close', severity: 'risk' } },
      { type: 'signal', at: at + 3, signal: { digest: 'account risk', instrumentId: 'BTC/USDT', kind: 'account.risk', severity: 'unknown' } },
      { type: 'signal', at: at + 4, signal: { digest: 'filled', instrumentId: 'BTC/USDT', kind: 'order.fill' } },
      { type: 'signal', at: at + 5, signal: { digest: 'rejected', instrumentId: 'BTC/USDT', kind: 'order.rejected' } },
      // 未知 kind 原样保留,不悄悄说成订单。
      { type: 'signal', at: at + 6, signal: { digest: 'mystery', instrumentId: 'BTC/USDT', kind: 'mystery.kind' } },
    ];
    const view = mount(<ExecutorSessionWorkspace t={t} api={api({ async readExecutorSessionJournal(_id: string, kind: string) { return { records: kind === 'events' ? events : [{ type: 'intent' }, { type: 'intent', intent: { side: 'buy', qty: 2 } }], lastSeq: 7, badTail: false }; } })} executorSessionId="r1" />);
    await flush(() => {});
    const feed = view.query('[data-testid="decision-feed"]')!;
    for (const label of ['trading.trigger.kind.priceCross', 'trading.trigger.kind.pctChange', 'trading.signal.kind.barClose', 'trading.signal.kind.accountRisk', 'trading.signal.kind.orderRejected']) {
      expect(feed.textContent).toContain(label);
    }
    // order.fill 是成交通知,不是第二条决策:它已经聚合进对应的 intent 卡。
    expect(feed.textContent).not.toContain('trading.signal.kind.orderFill');
    expect(feed.textContent).toContain('mystery.kind');
    // severity 的已知值走字典,未知值原样保留。
    expect(feed.textContent).toContain('trading.signal.severity.info');
    expect(feed.textContent).toContain('trading.signal.severity.attention');
    expect(feed.textContent).toContain('trading.signal.severity.risk');
    expect(feed.textContent).toContain('unknown');
    // 只有 intent 没有字段时不编数量/价格,但仍是一条下单帖。
    expect(feed.textContent).toContain('trading.feed.status.submitted');

    // 复制理由走浏览器剪贴板;没有它的环境里静默跳过。
    const copy = view.query('[data-testid^="feed-copy-"]') as HTMLButtonElement;
    await flush(() => { copy.click(); });
    expect(writeText).toHaveBeenCalled();
    delete (navigator as { clipboard?: unknown }).clipboard;
    await flush(() => { copy.click(); });
    view.unmount();
  });

  test('filters the executorSession file list with Go to file', async () => {
    const view = mount(<ExecutorSessionWorkspace t={t} api={api({
      async readExecutorSessionFiles() {
        return [
          { name: 'checkpoint.json', size: 12, updatedAt: 0 },
          { name: 'session.log', size: 34, updatedAt: 0 },
        ];
      },
    })} executorSessionId="r1" />);
    await flush(() => {});
    const jump = view.query('[data-testid="session-files-jump"]') as HTMLInputElement;
    expect(jump).not.toBeNull();
    const set = (value: string): void => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(jump, value);
      jump.dispatchEvent(new Event('input', { bubbles: true }));
    };
    await flush(() => { set('session'); });
    expect(view.queryAll('[data-testid="session-files"] .dsh-invest-session-table tbody tr')).toHaveLength(1);
    expect(view.text()).toContain('session.log');
    expect(view.text()).not.toContain('checkpoint.json');
    await flush(() => { set('zzz'); });
    expect(view.query('[data-testid="session-files-no-match"]')).not.toBeNull();
    view.unmount();
  });

  test('运行中的 Executor Session 每 5 秒重读状态与事实（价格由宿主行情轮询喂入）', async () => {
    vi.useFakeTimers();
    try {
      const state = { accounts: { revision: 1, items: [{ id: 'a1', label: 'Paper', executorId: 'paper', mode: 'paper', limits: {}, defaultRiskRuleId: 'full-access' }] }, strategies: { revision: 1, items: [{ id: 'p1', name: 'Main', slug: 'main', createdAt: 1, updatedAt: 1 }] }, executorSessions: [executorSession] };
      const readState = vi.fn(async () => state as never);
      const accountPositions = vi.fn(async () => [{ instrumentId: 'BTC/USDT', qty: 1, avgPrice: 100, markPrice: 110, notional: 110 }]);
      const view = mount(<ExecutorSessionWorkspace t={t} api={api({ readState, accountPositions })} executorSessionId="r1" />);
      await flush(() => {});
      expect(readState).toHaveBeenCalledTimes(1);
      const factsBefore = accountPositions.mock.calls.length;
      await flush(() => { vi.advanceTimersByTime(5_000); });
      await flush(() => {});
      expect(readState).toHaveBeenCalledTimes(2);
      expect(accountPositions.mock.calls.length).toBeGreaterThan(factsBefore);
      view.unmount();
    } finally {
      vi.useRealTimers();
    }
  });

  test('停了的 Executor Session 不轮询', async () => {
    vi.useFakeTimers();
    try {
      const stopped = { ...executorSession, status: 'stopped' as const };
      const readState = vi.fn(async () => ({ accounts: { revision: 1, items: [] }, strategies: { revision: 1, items: [] }, executorSessions: [stopped] }) as never);
      const view = mount(<ExecutorSessionWorkspace t={t} api={api({ readState })} executorSessionId="r1" />);
      await flush(() => {});
      expect(readState).toHaveBeenCalledTimes(1);
      await flush(() => { vi.advanceTimersByTime(15_000); });
      expect(readState).toHaveBeenCalledTimes(1);
      view.unmount();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('refreshNonce:外部要求重读时,状态徽标必须跟着变', () => {
  test('executorSession 从 interrupted 变 running,只靠 refreshNonce 就能显示出来', async () => {
    /*
     * 详情页显示的 `session.status` 来自本组件自己的 `state`。若它的读只发生在挂载时，
     * agent `session.start` 之后徽标会一直停在 interrupted —— 而那条 5 秒轮询正好被
     * `session.status === 'running'` 挡着，在 interrupted 时不会跑。
     */
    let status = 'interrupted';
    const client = api({
      async readState() {
        return {
          accounts: { revision: 1, items: [] },
          strategies: { revision: 1, items: [{ id: 'main', slug: 'main', name: 'Main', createdAt: 1, updatedAt: 10 }] },
          executorSessions: [{ ...executorSession, status }],
        } as never;
      },
    });
    const view = mount(<ExecutorSessionWorkspace t={t} api={client} executorSessionId="r1" refreshNonce={0} />);
    await flush(() => {});
    expect(view.text()).toContain('interrupted');

    status = 'running';
    view.rerender(<ExecutorSessionWorkspace t={t} api={client} executorSessionId="r1" refreshNonce={1} />);
    await flush(() => {});
    expect(view.text()).toContain('running');
    view.unmount();
  });
});
