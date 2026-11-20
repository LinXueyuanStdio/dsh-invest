import { act } from 'react';
import { beforeEach, describe, expect, test } from 'vitest';
import { ChartTradingPanel } from '../../src/client/components/chart-trading-panel.tsx';
import { DICT_EN, DICT_ZH } from '../../src/client/i18n.ts';
import type { FrameScheduler } from '../../src/client/frame-batch.ts';
import type { TradingApi, TradingState } from '../../src/client/trading-api.ts';
import { flush, mount } from './helpers/kit.ts';

const t = (key: string): string => key;
const account = (id: string, label: string) => ({
  id, label, executorId: 'paper', mode: 'paper', limits: {}, defaultRiskRuleId: 'full-access', 
  createdAt: 0, updatedAt: 0,
}) as never;
const summary = { cash: 1000, positionsValue: 0, equity: 1000, pnl: 2, dayPnl: 1 };
const position = { instrumentId: 'BTC/USDT', qty: 0.1, avgPrice: 100, markPrice: 110, notional: 11 };
const executorSession = { id: 'r1', strategyId: 'p1', name: 'session', slug: 'session', execution: { kind: 'paper', accounts: [{ accountId: 'a1', executorId: 'paper:binance:spot', initialCash: 1000 }] }, status: 'running', riskRuleId: 'full-access', sessionId: '' } as never;
const strategy = { id: 'p1', name: 'Main', slug: 'main', createdAt: 1, updatedAt: 1 };

function state(accounts: readonly unknown[], executorSessions: readonly unknown[] = [executorSession]): TradingState {
  return {
    accounts: { items: accounts, revision: 1 },
    strategies: { items: [strategy], revision: 1 },
    executorSessions,
  } as unknown as TradingState;
}

function fakeApi(options: {
  state?: TradingState;
  summary?: unknown;
  positions?: readonly unknown[];
  orders?: readonly unknown[];
  triggers?: readonly unknown[];
  records?: ReadonlyArray<Record<string, unknown>>;
  failState?: boolean;
  failAccount?: boolean;
  failSync?: boolean;
} = {}): TradingApi {
  return {
    async readState() { if (options.failState === true) throw new Error('state down'); return options.state ?? state([]); },
    async accountSummary() { if (options.failAccount === true) throw new Error('summary down'); return options.summary ?? summary; },
    async accountPositions() { return options.positions ?? []; },
    async syncOrders() { if (options.failSync === true) throw new Error('sync down'); return { synced: 0, failures: [] }; },
    async openOrders() { return options.orders ?? []; },
    async listTriggers() { return options.triggers ?? []; },
    async readExecutorSessionJournal() { return { records: options.records ?? [], lastSeq: 0, badTail: false }; },
  } as unknown as TradingApi;
}

/**
 * 挂载面板。
 *
 * 面板默认折叠,而绝大多数用例要断言的是展开后的内容,所以这里先替用户点一下
 * 展开;「默认折叠」本身由 {@link renderCollapsed} 单独钉住。
 */
async function render(api: TradingApi | undefined = fakeApi()) {
  const mounted = renderCollapsed(api);
  await flush(() => { (mounted.view.query('[data-testid="chart-trading-collapse"]') as HTMLButtonElement).click(); });
  return mounted;
}

/** 按默认状态挂载:折叠。 */
function renderCollapsed(api: TradingApi | undefined = fakeApi(), scheduler?: FrameScheduler) {
  let connects = 0;
  let settings = 0;
  const view = mount(<ChartTradingPanel
    t={t}
    {...(api === undefined ? {} : { api })}
    {...(scheduler === undefined ? {} : { scheduler })}
    onConnect={() => { connects += 1; }}
    onSettings={() => { settings += 1; }}
  />);
  return { view, connects: () => connects, settings: () => settings };
}

/** 一个可以手动推进的假调度器(拖动高度走帧批处理,不能等真的 requestAnimationFrame)。 */
function fakeScheduler() {
  const queued = new Map<number, () => void>();
  let next = 1;
  const scheduler: FrameScheduler = {
    request(callback) {
      const handle = next;
      next += 1;
      queued.set(handle, callback);
      return handle;
    },
    cancel(handle) { queued.delete(handle); },
  };
  /** 推进一帧。 */
  const frame = (): void => {
    for (const [handle, callback] of [...queued]) {
      queued.delete(handle);
      act(() => { callback(); });
    }
  };
  return { scheduler, frame };
}

/** 在 window 上派发一个指针事件。 */
function pointer(type: string, clientY: number): void {
  act(() => {
    window.dispatchEvent(new MouseEvent(type, { bubbles: true, clientY, button: 0 }));
  });
}

/** 在元素上按下主键。 */
function press(element: Element | null, clientY: number): void {
  if (element === null) throw new Error('要按的元素不存在');
  act(() => {
    element.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, clientY, button: 0 }));
  });
}

describe('ChartTradingPanel', () => {
  // 高度记在 localStorage 里;不清掉的话上一条用例拖出来的高度会漏到下一条。
  beforeEach(() => { localStorage.clear(); });

  test('starts collapsed and expands when a tab is picked', async () => {
    const { view } = renderCollapsed();
    await flush(() => {});
    expect(view.query('[data-testid="chart-trading-panel"]')?.classList.contains('is-collapsed')).toBe(true);
    expect(view.query('.dsh-invest-chart-trading-body')).toBeNull();
    // 折叠时不画拖动条:没有可调的高度,画出来只会让人去拖一条拖不动的线。
    expect(view.query('[data-testid="chart-trading-resize"]')).toBeNull();

    await flush(() => { (view.query('[data-testid="chart-trading-tab-positions"]') as HTMLButtonElement).click(); });
    // 点页签就是「我要看这个」——展开和切换一起做,不让用户再点一次。
    expect(view.query('.dsh-invest-chart-trading-body')).not.toBeNull();
    expect(view.query('[data-testid="chart-trading-resize"]')).not.toBeNull();
    view.unmount();
  });

  test('drags the top edge to resize and remembers the height', async () => {
    const { scheduler, frame } = fakeScheduler();
    const first = renderCollapsed(fakeApi(), scheduler);
    await flush(() => { (first.view.query('[data-testid="chart-trading-collapse"]') as HTMLButtonElement).click(); });
    const panel = first.view.query('[data-testid="chart-trading-panel"]') as HTMLElement;
    const handle = first.view.query('[data-testid="chart-trading-resize"]');

    // 指针从 y=300 拖到 y=200:面板应当比默认的 238px 高 100px。
    press(handle, 300);
    pointer('pointermove', 200);
    frame();
    expect(panel.style.height).toBe('338px');
    pointer('pointerup', 200);
    expect(panel.style.height).toBe('338px');
    expect(localStorage.getItem('dsh-invest:trading-panel-height')).toBe('338');
    expect(handle?.getAttribute('aria-valuenow')).toBe('338');
    first.view.unmount();

    // 重新打开(相当于刷新)之后还记着这个高度。
    const second = await render(fakeApi());
    expect((second.view.query('[data-testid="chart-trading-panel"]') as HTMLElement).style.height).toBe('338px');
    second.view.unmount();
  });

  test('arrow keys resize the panel and clamp at the bottom', async () => {
    const { view } = await render();
    const panel = view.query('[data-testid="chart-trading-panel"]') as HTMLElement;
    const handle = view.query('[data-testid="chart-trading-resize"]') as HTMLElement;
    expect(panel.style.height).toBe('');

    const key = (name: string): void => { act(() => { handle.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true })); }); };
    key('ArrowUp');
    expect(panel.style.height).toBe('254px');
    expect(handle.getAttribute('aria-valuenow')).toBe('254');
    for (let step = 0; step < 40; step += 1) key('ArrowDown');
    // 下界不是 0:表头和一行表格还得看得见。
    expect(panel.style.height).toBe('132px');
    view.unmount();
  });

  test('renders the empty connect state, tabs, collapse and actions', async () => {
    const { view, connects, settings } = await render();
    await flush(() => {});
    expect(view.query('[data-testid="chart-trading-panel"]')).not.toBeNull();
    expect(view.query('[data-testid="chart-trading-connect"]')).not.toBeNull();
    // 空态不认交易所：新 provider 也有账户时同一句话仍然成立。
    for (const dict of [DICT_ZH, DICT_EN]) {
      for (const key of ['chart.trading.connectTitle', 'chart.trading.connectDesc', 'chart.trading.connect'] as const) {
        expect(dict[key].toLowerCase()).not.toContain('binance');
      }
    }
    for (const tab of ['balance', 'positions', 'orders', 'algos', 'trades', 'orderHistory', 'strategies']) {
      expect(view.query(`[data-testid="chart-trading-tab-${tab}"]`)).not.toBeNull();
    }
    await flush(() => { (view.query('[data-testid="chart-trading-connect"]') as HTMLButtonElement).click(); });
    expect(connects()).toBe(1);
    await flush(() => { (view.query('[aria-label="chart.trading.settings"]') as HTMLButtonElement).click(); });
    expect(settings()).toBe(1);
    await flush(() => { (view.query('[data-testid="chart-trading-collapse"]') as HTMLButtonElement).click(); });
    expect(view.query('.dsh-invest-chart-trading-body')).toBeNull();
    await flush(() => { (view.query('[data-testid="chart-trading-collapse"]') as HTMLButtonElement).click(); });
    expect(view.query('.dsh-invest-chart-trading-body')).not.toBeNull();
    view.unmount();
  });

  test('renders balances, positions, orders, algos, strategies and journals', async () => {
    const records = [
      { type: 'intent', intent: { clientOrderId: 'c1', instrumentId: 'BTC/USDT' } },
      { type: 'fill', fill: { clientOrderId: 'c1' } },
      { type: 'order-resolved', clientOrderId: 'c2' },
    ];
    const api = fakeApi({
      state: state([account('a1', 'Paper'), account('a2', 'Paper 2')]),
      positions: [position],
      orders: [{ id: 'o1', symbol: 'BTCUSDT', side: 'BUY', status: 'NEW' }, {}],
      triggers: [{ id: 't1', executorSessionId: 'r1', instrumentId: 'BTC/USDT', kind: 'price.cross', threshold: 100, direction: 'above' }],
      records,
    });
    const { view } = await render(api);
    await flush(() => {});
    expect(view.text()).toContain('$1,000.00');
    expect(view.text()).toContain('+$2.00');
    const tabs = (id: string) => view.query(`[data-testid="chart-trading-tab-${id}"]`) as HTMLButtonElement;
    await flush(() => { tabs('positions').click(); });
    expect(view.text()).toContain('BTC/USDT');
    await flush(() => { tabs('orders').click(); });
    expect(view.text()).toContain('o1');
    // 缺失的 status 画 —,不编一个 "open":那会让「读不到」看起来像「确认有挂单」。
    const orderRows = view.queryAll('.dsh-invest-chart-trading-table tbody tr');
    expect(orderRows[1]?.querySelectorAll('td')[3]?.textContent).toBe('—');
    await flush(() => { tabs('algos').click(); });
    expect(view.text()).toContain('trading.trigger.kind.priceCross');
    await flush(() => { tabs('trades').click(); });
    expect(view.text()).toContain('trading.feed.type.order');
    await flush(() => { tabs('orderHistory').click(); });
    expect(view.text()).toContain('trading.feed.type.fill');
    await flush(() => { tabs('strategies').click(); });
    expect(view.text()).toContain('Main');
    const select = view.query('select[aria-label="chart.trading.account"]') as HTMLSelectElement;
    await flush(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!;
      setter.call(select, 'a2');
      select.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await flush(() => {});
    expect(view.text()).toContain('Paper 2');
    await flush(() => { (view.query('button[aria-label="chart.trading.refresh"]') as HTMLButtonElement).click(); });
    await flush(() => {});
    view.unmount();
  });

  test('the strategies tab uses strategy headers, not strategy headers', async () => {
    const api = fakeApi({ state: state([account('a1', 'Paper')]) });
    const { view } = await render(api);
    await flush(() => {});
    await flush(() => { (view.query('[data-testid="chart-trading-tab-strategies"]') as HTMLButtonElement).click(); });
    const headers = view.queryAll('.dsh-invest-chart-trading-table th').map((cell) => cell.textContent);
    // 行是 Strategy 本身:名称 / 标识 / 账户数 / 会话。
    expect(headers).toEqual([
      'chart.trading.column.name',
      'chart.trading.column.slug',
      'chart.trading.column.accounts',
      'chart.trading.column.session',
    ]);
    expect(headers).not.toContain('trading.strategies.name');
    expect(view.text()).toContain('Main');
    view.unmount();
  });

  test('order side/status and trigger kind/direction come from the dictionary', async () => {
    const api = fakeApi({
      state: state([account('a1', 'Paper')]),
      orders: [
        { id: 'o1', symbol: 'BTCUSDT', side: 'buy', status: 'NEW' },
        { id: 'o2', symbol: 'BTCUSDT', side: 'sell', status: 'PARTIALLY_FILLED' },
      ],
      triggers: [{ id: 't1', executorSessionId: 'r1', instrumentId: 'BTC/USDT', kind: 'price.cross', threshold: 100, direction: 'below' }],
      records: [{ type: 'intent', intent: { clientOrderId: 'c1', instrumentId: 'BTC/USDT' } }],
    });
    const { view } = await render(api);
    await flush(() => {});
    const tabs = (id: string) => view.query(`[data-testid="chart-trading-tab-${id}"]`) as HTMLButtonElement;
    await flush(() => { tabs('orders').click(); });
    expect(view.text()).toContain('trading.order.buy');
    expect(view.text()).toContain('chart.trading.orderStatus.open');
    expect(view.text()).toContain('chart.trading.orderStatus.partiallyFilled');
    expect(view.text()).toContain('trading.order.sell');
    await flush(() => { tabs('algos').click(); });
    expect(view.text()).toContain('trading.trigger.kind.priceCross');
    expect(view.text()).toContain('trading.trigger.direction.below');
    view.unmount();
  });

  test('unknown protocol values stay raw instead of being guessed', async () => {
    const api = fakeApi({
      state: state([account('a1', 'Paper')]),
      orders: [{ id: 'o1', symbol: 'BTCUSDT', side: 'hedge', status: 'mystery' }],
      triggers: [
        { id: 't1', executorSessionId: 'r1', instrumentId: 'BTC/USDT', kind: 'pct.change', threshold: 5, direction: 'sideways' },
        { id: 't2', executorSessionId: 'r1', instrumentId: 'ETH/USDT', kind: 'exotic', threshold: 1 },
      ],
      records: [
        { type: 'approval.pending', approval: {} },
        { type: 'risk.limit', signal: {} },
        { type: 'signal', signal: {} },
        { type: 'session.created' },
      ],
    });
    const { view } = await render(api);
    await flush(() => {});
    const tabs = (id: string) => view.query(`[data-testid="chart-trading-tab-${id}"]`) as HTMLButtonElement;
    await flush(() => { tabs('orders').click(); });
    // 未知的 side/status 原样保留,不悄悄说成 buy/open。
    expect(view.text()).toContain('hedge');
    expect(view.text()).toContain('mystery');
    await flush(() => { tabs('algos').click(); });
    expect(view.text()).toContain('trading.trigger.kind.pctChange');
    expect(view.text()).toContain('sideways');
    expect(view.text()).toContain('exotic');
    await flush(() => { tabs('trades').click(); });
    expect(view.text()).toContain('trading.feed.type.approval');
    expect(view.text()).toContain('trading.feed.type.risk');
    expect(view.text()).toContain('trading.feed.type.session');
    view.unmount();
  });

  test('table headers come from the dictionary instead of hardcoded English', async () => {
    const api = fakeApi({
      state: state([account('a1', 'Paper')]),
      positions: [position],
      orders: [{ id: 'o1', symbol: 'BTCUSDT', side: 'BUY', status: 'NEW' }],
      triggers: [{ id: 't1', executorSessionId: 'r1', instrumentId: 'BTC/USDT', kind: 'price.cross', threshold: 100, direction: 'above' }],
      records: [{ type: 'intent', intent: { clientOrderId: 'c1', instrumentId: 'BTC/USDT' } }],
    });
    const { view } = await render(api);
    await flush(() => {});
    const tabs = (id: string) => view.query(`[data-testid="chart-trading-tab-${id}"]`) as HTMLButtonElement;
    for (const id of ['positions', 'orders', 'algos', 'trades', 'orderHistory', 'strategies'] as const) {
      await flush(() => { tabs(id).click(); });
      const headers = view.queryAll('.dsh-invest-chart-trading-table th').map((cell) => cell.textContent ?? '');
      // 替身 t 原样返回 key:任何写死的英文都会以普通单词出现在这里。
      expect(headers.every((text) => text === '' || text.startsWith('trading.') || text.startsWith('chart.')), `tab=${id}: ${headers.join(',')}`).toBe(true);
    }
    view.unmount();
  });

  test('shows the executorSession/empty states when the account has no executorSession or data', async () => {
    const api = fakeApi({ state: state([account('a1', 'Paper')], []), positions: [], orders: [], triggers: [], records: [] });
    const { view } = await render(api);
    await flush(() => {});
    const tabs = (id: string) => view.query(`[data-testid="chart-trading-tab-${id}"]`) as HTMLButtonElement;
    for (const [id, text] of [['positions', 'trading.positions.empty'], ['orders', 'chart.trading.sessionRequired'], ['algos', 'chart.trading.sessionRequired'], ['trades', 'chart.trading.noTrades']] as const) {
      await flush(() => { tabs(id).click(); });
      expect(view.text()).toContain(t(text));
    }
    view.unmount();
  });

  test('renders empty order/algo/strategy states and fallback cells', async () => {
    const base = state([account('a1', 'Paper')]);
    const noStrategies = { ...base, strategies: { items: [{ ...strategy, attachedSessionId: 'session-1' }], revision: 1 } } as unknown as TradingState;
    const api = fakeApi({
      state: noStrategies,
      orders: [],
      triggers: [],
      records: [{ type: 'other' }, { type: 'fill', fill: {}, intent: {} }],
    });
    const { view } = await render(api);
    await flush(() => {});
    const tabs = (id: string) => view.query(`[data-testid="chart-trading-tab-${id}"]`) as HTMLButtonElement;
    await flush(() => { tabs('orders').click(); });
    expect(view.text()).toContain('chart.trading.noOrders');
    await flush(() => { tabs('algos').click(); });
    expect(view.text()).toContain('trading.trigger.empty');
    await flush(() => { tabs('trades').click(); });
    expect(view.text()).toContain('trading.feed.type.fill');
    await flush(() => { tabs('strategies').click(); });
    expect(view.text()).toContain('trading.session.attached');
    view.unmount();

    const emptyBase = state([account('a1', 'Paper')]);
    const emptyStrategies = { ...emptyBase, strategies: { items: [], revision: 1 } } as unknown as TradingState;
    const emptyStrategyApi = fakeApi({
      state: emptyStrategies,
      triggers: [{ id: 't1', executorSessionId: 'r1', instrumentId: 'BTC/USDT', kind: 'price.cross', threshold: 100 }],
    });
    const second = await render(emptyStrategyApi);
    await flush(() => {});
    const secondTabs = (id: string) => second.view.query(`[data-testid="chart-trading-tab-${id}"]`) as HTMLButtonElement;
    await flush(() => { secondTabs('algos').click(); });
    expect(second.view.text()).toContain('—');
    await flush(() => { secondTabs('strategies').click(); });
    expect(second.view.text()).toContain('chart.trading.noStrategies');
    second.view.unmount();
  });

  test('surfaces state and account read failures', async () => {
    const failedApi = fakeApi();
    failedApi.readState = async () => { throw 'state down'; };
    const failed = await render(failedApi);
    await flush(() => {});
    // 读失败不等于「没有账户」:给错误 + 重试,而不是连接引导。
    expect(failed.view.text()).toContain('state down');
    expect(failed.view.query('[data-testid="chart-trading-connect"]')).toBeNull();
    expect(failed.view.query('[data-testid="chart-trading-retry"]')).not.toBeNull();
    failed.view.unmount();

    const accountApi = fakeApi({ state: state([account('a1', 'Paper')]) });
    accountApi.accountSummary = async () => { throw 'summary down'; };
    const accountFailed = await render(accountApi);
    await flush(() => {});
    expect(accountFailed.view.text()).toContain('summary down');
    accountFailed.view.unmount();
  });

  test('a read failure is retryable instead of a dead end', async () => {
    let fail = true;
    const base = fakeApi();
    const api = {
      ...base,
      async readState() {
        if (fail) throw new Error('state down');
        return state([]);
      },
    } as TradingApi;
    const { view } = await render(api);
    await flush(() => {});
    expect(view.text()).toContain('state down');
    const retry = view.query('[data-testid="chart-trading-retry"]') as HTMLButtonElement;
    expect(retry).not.toBeNull();
    fail = false;
    await flush(() => { retry.click(); });
    await flush(() => {});
    // 重试后回到真实空态(没有账户 → 连接引导),错误不再挂着。
    expect(view.text()).not.toContain('state down');
    expect(view.query('[data-testid="chart-trading-connect"]')).not.toBeNull();
    view.unmount();
  });

  test('keeps showing open orders when the sync call fails', async () => {
    const { view } = await render(fakeApi({ failSync: true, state: state([account('a1', 'Paper')]), orders: [{ clientOrderId: 'c1', side: 'buy', qty: 1 }] }));
    await flush(() => {});
    await flush(() => {});
    (view.query('[data-testid="chart-trading-tab-orders"]') as HTMLButtonElement).click();
    await flush(() => {});
    expect(view.text()).toContain('c1');
    expect(view.text()).not.toContain('sync down');
    view.unmount();
  });

  test('shows liquidation price for a perpetual position', async () => {
    const { view } = await render(fakeApi({
      state: state([account('a1', 'Perp')]),
      positions: [{ instrumentId: 'BTC/USDT', qty: 1, avgPrice: 100, markPrice: 110, notional: 110, liquidationPrice: 55, leverage: 5 }],
    }));
    await flush(() => {});
    await flush(() => {});
    (view.query('[data-testid="chart-trading-tab-positions"]') as HTMLButtonElement).click();
    await flush(() => {});
    expect(view.text()).toContain('$55.00');
    view.unmount();
  });
});
