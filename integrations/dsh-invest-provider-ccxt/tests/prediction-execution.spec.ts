import { generateKeyPairSync } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import type { EgressFetch, ExecutorScope, OrderIntent, RestingOrder, TradingAccount } from 'dsh-invest';
import { loadCcxtNamespace } from '../src/host/discovery.ts';
import { predictionManifests } from '../src/host/prediction.ts';

type Row = Record<string, unknown>;
const now = () => 1_800_000_000_000;

function setup(namespace: Row, id: string, values: Record<string, string>, fetch: EgressFetch = vi.fn()) {
  const read = vi.fn(async () => values);
  const manifests = predictionManifests(namespace, undefined, vi.fn(), vi.fn(), () => ({
    read, write: vi.fn(), remove: vi.fn(),
  }));
  const venue = 'ccxt.prediction.' + id;
  const execution = manifests.find((one) => one.id === venue)!.facets.execution!;
  const account = { id: 'acc', mode: 'live', executorId: 'live:' + venue + ':prediction', connectionId: 'conn' } as TradingAccount;
  const scope = { now, egress: async () => fetch } as ExecutorScope;
  const create = () => execution.createIn!('live', 'prediction', scope);
  const intent = {
    accountId: account.id, clientOrderId: 'local-1', type: 'limit', side: 'buy', qty: 10, limitPrice: 0.45,
    instrument: { venue, market: 'prediction', ticker: 'EVENT:NO' },
  } as OrderIntent;
  return { execution, account, intent, read, create };
}

function fake(id = 'demo', flags: Row = {}) {
  const createOrder = vi.fn(async (): Promise<Row> => ({ id: '42' }));
  const fetchOrder = vi.fn(async (): Promise<Row> => ({ id: '42', status: 'open', filled: 0 }));
  const fetchOrders = vi.fn(async (): Promise<Row[]> => []);
  const fetchOpenOrders = vi.fn(async (): Promise<Row[]> => []);
  const fetchMyTrades = vi.fn(async (): Promise<Row[]> => []);
  const cancelOrder = vi.fn(async () => ({ id: '42', status: 'canceled' }));
  const fetchBalance = vi.fn(async () => ({ USDC: { free: 11, total: 15 } }));
  const fetchPositions = vi.fn(async () => [{ outcomeId: 'no', contracts: 4, entryPrice: 0.3, markPrice: 0.35 }]);
  const configs: Row[] = [];
  class Exchange {
    constructor(config: Row) { configs.push(config); }
    has = { createOrder: true, fetchOrder: true, cancelOrder: true, fetchMyTrades: true,
      fetchPositions: true, fetchOpenOrders: true, fetchBalance: true, ...flags };
    requiredCredentials = { apiKey: true, secret: false };
    precisionMode = 4;
    async loadMarkets() {
      return { EVENT: { market: 'EVENT', precision: { price: 0.01, amount: 1 },
        outcomes: [{ outcome: 'EVENT:YES', outcomeId: 'yes' }, { outcome: 'EVENT:NO', outcomeId: 'no' }] } };
    }
    createOrder = createOrder;
    fetchOrder = fetchOrder;
    fetchOrders = fetchOrders;
    cancelOrder = cancelOrder;
    fetchMyTrades = fetchMyTrades;
    fetchOpenOrders = fetchOpenOrders;
    fetchBalance = fetchBalance;
    fetchPositions = fetchPositions;
  }
  const base = setup({ prediction: { exchanges: [id], [id]: Exchange } }, id, {
    apiKey: 'first', walletAddress: 'wallet', secret: 'secret', privateKey: 'private', password: 'pass',
  });
  return { ...base, configs, fetchBalance, fetchPositions, createOrder, cancelOrder, fetchOrder, fetchOrders, fetchMyTrades, fetchOpenOrders };
}

describe('预测市场实盘', () => {
  it('按声明裁剪执行、撤单、账户快照和查询', async () => {
    expect(fake('demo', { createOrder: false }).execution).toBeUndefined();
    const { create, account, fetchPositions } = fake('demo', { cancelOrder: false, fetchOrder: false, fetchBalance: false });
    const live = create();
    expect(live.cancel).toBeUndefined();
    expect(live.orderStatus).toBeUndefined();
    expect(live.snapshot).toBeUndefined();
    expect(await live.probe!(account)).toEqual({ state: 'connected' });
    expect(fetchPositions).toHaveBeenCalledOnce();
  });

  it('凭据绑定连接，轮换后重建客户端，错误账户不能读凭据', async () => {
    const { create, account, configs, read, intent } = fake();
    const live = create();
    await expect(live.place(intent, { ...account, executorId: 'other' })).rejects.toMatchObject({ code: 'unauthorized' });
    expect(read).not.toHaveBeenCalled();
    await live.probe!(account);
    expect(read).toHaveBeenCalledWith({ id: 'acc', mode: 'live', connectionId: 'conn' });
    expect(await live.snapshot!(account)).toMatchObject({ cash: 15, availableCash: 11,
      positions: [{ instrument: intent.instrument, qty: 4, avgPrice: 0.3, markPrice: 0.35, notional: 1.4 }] });
    read.mockResolvedValue({ apiKey: 'second' });
    await live.probe!(account);
    expect(configs.map((one) => one.apiKey).filter(Boolean)).toEqual(['first', 'second']);
    read.mockResolvedValue({});
    expect(await live.probe!(account)).toMatchObject({ state: 'unauthorized' });
  });

  it('表单和下单遵守份数、价格精度与 GTC 限制', async () => {
    const { create, account, intent, createOrder } = fake();
    const live = create();
    expect(await live.orderForm!({ account, ticker: intent.instrument.ticker })).toMatchObject({
      entries: [{ type: 'limit' }], quantity: { unit: 'share', step: 1 }, price: { tick: 0.01 },
    });
    expect(await live.previewOrder!(intent, account)).toMatchObject({ notional: 4.5, issues: [] });
    for (const patch of [{ qty: 0.1 }, { limitPrice: 0.455 }, { limitPrice: 1 }, { type: 'market' },
      { timeInForce: 'IOC' }, { instrument: { ...intent.instrument, ticker: 'OTHER:YES' } }]) {
      await expect(live.place({ ...intent, ...patch } as OrderIntent, account)).rejects.toThrow();
    }
    expect(createOrder).not.toHaveBeenCalled();
  });

  it('仅返回订单号时不重发，重启后按上游编号对账与撤单', async () => {
    const { create, account, intent, createOrder, fetchOrder, cancelOrder } = fake();
    fetchOrder.mockRejectedValueOnce(new Error('timeout'));
    const pending = await create().place(intent, account) as RestingOrder;
    expect(pending).toMatchObject({ resting: true, venueOrderId: '42', filledQty: 0 });
    expect(createOrder).toHaveBeenCalledExactlyOnceWith('EVENT:NO', 'limit', 'buy', 10, 0.45, {});
    const live = create();
    fetchOrder.mockResolvedValueOnce({ id: '42', status: 'open', filled: 4, average: 0.4, outcome: 'EVENT:NO' });
    expect(await live.orderStatus!(account, pending)).toMatchObject({ status: 'partial', filledQty: 4, filledNotional: 1.6 });
    await expect(live.cancel!(account, 'local-1', '43')).rejects.toMatchObject({ code: 'rejected' });
    expect(await live.cancel!(account, 'local-1')).toBe(true);
    expect(cancelOrder).toHaveBeenCalledExactlyOnceWith('42', 'EVENT:NO');
    fetchOrder.mockResolvedValueOnce({ id: 'other', status: 'open', filled: 0 });
    await expect(live.orderStatus!(account, pending)).rejects.toMatchObject({ code: 'unknown' });
  });

  it('拒单、交易结果不明或结果方向不符均不能生成虚假挂单或泄漏原文', async () => {
    const { create, account, intent, createOrder } = fake();
    const live = create();
    createOrder.mockResolvedValueOnce({ id: '42', status: 'rejected' });
    await expect(live.place(intent, account)).rejects.toMatchObject({ code: 'rejected' });
    createOrder.mockResolvedValueOnce({ id: '42', status: 'closed', filled: 10, average: 0.4, outcome: 'EVENT:YES' });
    await expect(live.place(intent, account)).rejects.toMatchObject({ code: 'unknown' });
    createOrder.mockRejectedValueOnce(new Error('secret response'));
    await expect(live.place(intent, account)).rejects.toMatchObject({ code: 'unknown', message: 'ccxt-prediction-order-unconfirmed' });
    expect(createOrder).toHaveBeenCalledTimes(3);
  });

  it('按成交明细核实价格，忽略 CCXT 从限价推算的 cost 和其他订单', async () => {
    const { create, account, intent, createOrder, fetchMyTrades } = fake();
    createOrder.mockResolvedValueOnce({ id: '42', status: 'closed', filled: 10, price: 0.45, cost: 4.5 });
    fetchMyTrades.mockResolvedValueOnce([{ order: '42', amount: 10, price: 0.41 }, { order: 'other', amount: 10, price: 0.3 }]);
    expect(await create().place(intent, account)).toMatchObject({ qty: 10, notional: 4.1, venueOrderId: '42' });
  });

  it('Binance 按订单列表回查原始累计成交', async () => {
    const { create, account, intent, fetchOrders, fetchOrder, createOrder } = fake('binance', { fetchOrder: false, fetchOrders: 'emulated' });
    fetchOrders.mockResolvedValueOnce([{ id: '42', status: 'open', info: { filledShareQty: '5', filledUsdtAmount: '2' } }]);
    expect(await create().place(intent, account)).toMatchObject({ filledQty: 5, filledNotional: 2 });
    expect(createOrder).toHaveBeenCalledWith('EVENT:NO', 'limit', 'buy', 10, 0.45, { accountType: 'SPOT' });
    expect(fetchOrder).not.toHaveBeenCalled();
  });

  it('Polymarket 一笔成交包含多张挂单时只计入当前订单的成交量', async () => {
    const { create, account, intent, createOrder, fetchMyTrades } = fake('polymarket');
    createOrder.mockResolvedValueOnce({ id: '42', status: 'open', filled: 4, price: 0.45, cost: 1.8 });
    fetchMyTrades.mockResolvedValueOnce([{ order: 'taker', amount: 10, price: 0.4, info: { maker_orders: [
      { order_id: '42', matched_amount: '4', price: '0.40' }, { order_id: 'other', matched_amount: '6', price: '0.40' },
    ] } }]);
    expect(await create().place(intent, account)).toMatchObject({ resting: true, filledQty: 4, filledNotional: 1.6 });
  });

  it('SX Bet 把买入份数换为投入额，禁止把卖出解释为押注另一方', async () => {
    const { create, account, intent, createOrder } = fake('sxbet');
    const live = create();
    await expect(live.place({ ...intent, side: 'sell' }, account)).rejects.toMatchObject({ code: 'not-covered' });
    await live.place({ ...intent, qty: 20 }, account);
    expect(createOrder).toHaveBeenCalledExactlyOnceWith('EVENT:NO', 'limit', 'buy', 9, 0.45, { clientOrderId: 'local-1' });
  });

  it('Limitless 只按本连接跟踪的结果读取挂单，保留本地编号', async () => {
    const { create, account, intent, fetchOpenOrders } = fake('limitless', { fetchBalance: false });
    const live = create();
    await live.place(intent, account);
    fetchOpenOrders.mockResolvedValue([{ id: '42', clientOrderId: 'external', outcome: 'EVENT:NO', amount: 10, price: 0.45 }]);
    expect(await live.openOrders!({ ...account, connectionId: 'other' })).toEqual([]);
    expect(await live.openOrders!(account)).toMatchObject([{ clientOrderId: 'local-1', venueOrderId: '42', qty: 10 }]);
    expect(fetchOpenOrders).toHaveBeenCalledExactlyOnceWith('EVENT:NO');
  });
});

it('真实 Hyperliquid 适配器在注入出口签名下单和撤单，始终使用 NO 结果且不额外授权', async () => {
  const requests: Row[] = [];
  const fetch: EgressFetch = async (_url, init) => {
    const request = JSON.parse(init!.body!);
    requests.push(request.action ?? request);
    const type = request.action?.type;
    const body = type ? { status: 'ok', response: { type, data: { statuses: [type === 'order' ? { resting: { oid: 123 } } : 'success'] } } }
      : { outcomes: [{ outcome: 1, name: 'Recurring', sideSpecs: [{ name: 'Yes' }, { name: 'No' }],
        description: 'class:priceBinary|underlying:BTC|expiry:20300513-0300|targetPrice:81023|period:1d' }] };
    return { ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body) };
  };
  const { account, create, intent } = setup(await loadCcxtNamespace(), 'hyperliquid', {
    privateKey: '0x' + '11'.repeat(32), walletAddress: '0x' + '22'.repeat(20),
  }, fetch);
  const live = create();
  const result = await live.place({ ...intent, instrument: { ...intent.instrument, ticker: 'BTC_ABOVE_81023_20300513:NO' } }, account);
  expect(result).toMatchObject({ resting: true, venueOrderId: '123' });
  expect(await live.cancel!(account, 'local-1')).toBe(true);
  expect(requests).toMatchObject([{ type: 'outcomeMeta' }, { type: 'order', orders: [{
    a: 100000011, b: true, s: '10', p: '0.45', c: expect.stringMatching(/^0x[0-9a-f]{32}$/),
  }] }, { type: 'cancel', cancels: [{ a: 100000011, o: 123 }] }]);
});

it('Polymarket 探针只用已有 L2 凭据读余额，不创建密钥和数据源卡', async () => {
  const values = { apiKey: 'test', secret: 'dGVzdA==', password: 'passphrase',
    privateKey: '0x' + '11'.repeat(32), walletAddress: '0x' + '22'.repeat(20) };
  const { account, execution } = setup(await loadCcxtNamespace(), 'polymarket', values);
  const adapter = execution.adapter!;
  const calls: string[] = [];
  const fetch: EgressFetch = async (url, init) => {
    calls.push(init!.method + ' ' + new URL(url).pathname);
    const body = { balance: '20000000' };
    return { ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body) };
  };
  const input = { mode: 'live' as const, credentials: values, proxy: { enabled: false, url: '' }, fetch, now };
  const cards = { label: 'Prediction', mode: input.mode, connectionId: account.connectionId! };
  const missing = await adapter.probe({ ...input, credentials: { ...values, password: '' } });
  expect(missing.capabilities[0]).toMatchObject({ available: false, state: 'unauthorized' });
  expect(adapter.cards({ ...cards, capabilities: missing.capabilities }).accounts).toEqual([]);
  const { capabilities } = await adapter.probe(input);
  expect(capabilities[0]).toMatchObject({ available: true, state: 'connected' });
  expect(adapter.cards({ ...cards, capabilities })).toMatchObject({
    accounts: [{ market: 'prediction', executorId: account.executorId }], sources: [],
  });
  expect(calls).toEqual(['GET /balance-allowance']);
});

it('Kalshi 通过真实适配器把 NO 限价买单转换成互补价格，签名后只提交一次', async () => {
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const calls: Row[] = [];
  const markets = [{ ticker: 'KXTEST-26-ABC', event_ticker: 'KXTEST-26', title: 'Test event', status: 'active' }];
  const fetch: EgressFetch = async (url, init) => {
    if (init?.method === 'POST') calls.push({ path: new URL(url).pathname, ...JSON.parse(init.body!) });
    const body = init?.method === 'POST' ? { order_id: 'k1', fill_count: '0', remaining_count: '10' } : { markets };
    return { ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body) };
  };
  const ns = await loadCcxtNamespace();
  const manifest = predictionManifests(ns, undefined, vi.fn(), vi.fn()).find((m) => m.id === 'ccxt.prediction.kalshi')!;
  const rows = await manifest.facets.catalog!.list('prediction', { fetchJson: async () => ({ status: 200, body: { markets } }) });
  const ticker = rows.find((row) => row.ticker.endsWith(':NO'))!.ticker;
  const { account, create, intent } = setup(ns, 'kalshi', { apiKey: 'test',
    privateKey: privateKey.export({ type: 'pkcs1', format: 'pem' }).toString() }, fetch);
  const live = create();
  expect(live.riskNotional!(ticker, 'sell', 10, 0.45, account)).toBe(5.5);
  const result = await live.place({ ...intent, instrument: { ...intent.instrument, ticker } }, account);
  expect(result).toMatchObject({ resting: true, venueOrderId: 'k1', side: 'buy', price: 0.45 });
  expect(calls).toMatchObject([{ path: '/trade-api/v2/portfolio/events/orders', ticker: 'KXTEST-26-ABC',
    side: 'ask', price: '0.55', count: '10', time_in_force: 'good_till_canceled', client_order_id: 'local-1' }]);
});
