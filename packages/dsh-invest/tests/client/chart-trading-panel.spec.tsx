import { describe, expect, test } from 'vitest';
import { ChartTradingPanel } from '../../src/client/components/chart-trading-panel.tsx';
import type { TradingApi, TradingState } from '../../src/client/trading-api.ts';
import { flush, mount } from './helpers/kit.ts';

const t = (key: string): string => key;
const account = (id: string, label: string) => ({
  id, label, executorId: 'paper', mode: 'paper', limits: {}, defaultRiskRuleId: 'full-access', 
  createdAt: 0, updatedAt: 0,
}) as never;
const summary = { cash: 1000, positionsValue: 0, equity: 1000, pnl: 2, dayPnl: 1 };
const position = { instrumentId: 'BTC/USDT', qty: 0.1, avgPrice: 100, markPrice: 110, notional: 11 };
const run = { id: 'r1', strategyId: 'p1', name: 'run', slug: 'run', execution: { kind: 'paper', accountId: 'a1' }, status: 'running', riskRuleId: 'full-access', sessionId: '' } as never;
const strategy = { id: 'p1', name: 'Main', slug: 'main', createdAt: 1, updatedAt: 1 };

function state(accounts: readonly unknown[], runs: readonly unknown[] = [run]): TradingState {
  return {
    accounts: { items: accounts, revision: 1 },
    strategies: { items: [strategy], revision: 1 },
    runs,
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
  funding?: Record<string, { instrumentId: string; rate: number; markPrice?: number }>;
} = {}): TradingApi {
  return {
    async readState() { if (options.failState === true) throw new Error('state down'); return options.state ?? state([]); },
    async accountSummary() { if (options.failAccount === true) throw new Error('summary down'); return options.summary ?? summary; },
    async accountPositions() { return options.positions ?? []; },
    async syncOrders() { if (options.failSync === true) throw new Error('sync down'); return { synced: 0, failures: [] }; },
    async funding(instrumentId: string) { return options.funding?.[instrumentId] ?? Promise.reject(new Error('no funding')); },
    async openOrders() { return options.orders ?? []; },
    async listTriggers() { return options.triggers ?? []; },
    async readRunJournal() { return { records: options.records ?? [], lastSeq: 0, badTail: false }; },
  } as unknown as TradingApi;
}

function render(api: TradingApi | undefined = fakeApi()) {
  let connects = 0;
  let settings = 0;
  const view = mount(<ChartTradingPanel t={t} {...(api === undefined ? {} : { api })} onConnect={() => { connects += 1; }} onSettings={() => { settings += 1; }} />);
  return { view, connects: () => connects, settings: () => settings };
}

describe('ChartTradingPanel', () => {
  test('renders the empty connect state, tabs, collapse and actions', async () => {
    const { view, connects, settings } = render();
    await flush(() => {});
    expect(view.query('[data-testid="chart-trading-panel"]')).not.toBeNull();
    expect(view.query('[data-testid="chart-trading-connect"]')).not.toBeNull();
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
      triggers: [{ id: 't1', runId: 'r1', instrumentId: 'BTC/USDT', kind: 'price.cross', threshold: 100, direction: 'above' }],
      records,
    });
    const { view } = render(api);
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
    const { view } = render(api);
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
      triggers: [{ id: 't1', runId: 'r1', instrumentId: 'BTC/USDT', kind: 'price.cross', threshold: 100, direction: 'below' }],
      records: [{ type: 'intent', intent: { clientOrderId: 'c1', instrumentId: 'BTC/USDT' } }],
    });
    const { view } = render(api);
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
        { id: 't1', runId: 'r1', instrumentId: 'BTC/USDT', kind: 'pct.change', threshold: 5, direction: 'sideways' },
        { id: 't2', runId: 'r1', instrumentId: 'ETH/USDT', kind: 'exotic', threshold: 1 },
      ],
      records: [
        { type: 'approval.pending', approval: {} },
        { type: 'risk.limit', signal: {} },
        { type: 'signal', signal: {} },
        { type: 'run.created' },
      ],
    });
    const { view } = render(api);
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
    expect(view.text()).toContain('trading.feed.type.run');
    view.unmount();
  });

  test('table headers come from the dictionary instead of hardcoded English', async () => {
    const api = fakeApi({
      state: state([account('a1', 'Paper')]),
      positions: [position],
      orders: [{ id: 'o1', symbol: 'BTCUSDT', side: 'BUY', status: 'NEW' }],
      triggers: [{ id: 't1', runId: 'r1', instrumentId: 'BTC/USDT', kind: 'price.cross', threshold: 100, direction: 'above' }],
      records: [{ type: 'intent', intent: { clientOrderId: 'c1', instrumentId: 'BTC/USDT' } }],
    });
    const { view } = render(api);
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

  test('shows the run/empty states when the account has no run or data', async () => {
    const api = fakeApi({ state: state([account('a1', 'Paper')], []), positions: [], orders: [], triggers: [], records: [] });
    const { view } = render(api);
    await flush(() => {});
    const tabs = (id: string) => view.query(`[data-testid="chart-trading-tab-${id}"]`) as HTMLButtonElement;
    for (const [id, text] of [['positions', 'trading.positions.empty'], ['orders', 'chart.trading.runRequired'], ['algos', 'chart.trading.runRequired'], ['trades', 'chart.trading.noTrades']] as const) {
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
    const { view } = render(api);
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
      triggers: [{ id: 't1', runId: 'r1', instrumentId: 'BTC/USDT', kind: 'price.cross', threshold: 100 }],
    });
    const second = render(emptyStrategyApi);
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
    const failed = render(failedApi);
    await flush(() => {});
    // 读失败不等于「没有账户」:给错误 + 重试,而不是连接引导。
    expect(failed.view.text()).toContain('state down');
    expect(failed.view.query('[data-testid="chart-trading-connect"]')).toBeNull();
    expect(failed.view.query('[data-testid="chart-trading-retry"]')).not.toBeNull();
    failed.view.unmount();

    const accountApi = fakeApi({ state: state([account('a1', 'Paper')]) });
    accountApi.accountSummary = async () => { throw 'summary down'; };
    const accountFailed = render(accountApi);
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
    const { view } = render(api);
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
    const { view } = render(fakeApi({ failSync: true, state: state([account('a1', 'Paper')]), orders: [{ clientOrderId: 'c1', side: 'buy', qty: 1 }] }));
    await flush(() => {});
    await flush(() => {});
    (view.query('[data-testid="chart-trading-tab-orders"]') as HTMLButtonElement).click();
    await flush(() => {});
    expect(view.text()).toContain('c1');
    expect(view.text()).not.toContain('sync down');
    view.unmount();
  });

  test('shows funding and liquidation price for a perpetual position', async () => {
    const { view } = render(fakeApi({
      state: state([account('a1', 'Perp')]),
      positions: [{ instrumentId: 'BTC/USDT', qty: 1, avgPrice: 100, markPrice: 110, notional: 110, liquidationPrice: 55, leverage: 5 }],
      funding: { 'BTC/USDT': { instrumentId: 'BTC/USDT', rate: 0.0001, markPrice: 110 } },
    }));
    await flush(() => {});
    await flush(() => {});
    (view.query('[data-testid="chart-trading-tab-positions"]') as HTMLButtonElement).click();
    await flush(() => {});
    expect(view.text()).toContain('0.0100%');
    expect(view.text()).toContain('$55.00');
    view.unmount();
  });
});
