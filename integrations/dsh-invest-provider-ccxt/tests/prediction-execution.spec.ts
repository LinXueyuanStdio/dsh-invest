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

function fake(id = 'demo', flags: Row = {}, features: Row = {}) {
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
    features = features;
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
  it.each([
    ['binance', ['GTC'], ['FOK']],
    ['hyperliquid', ['GTC', 'IOC'], ['IOC']],
    ['kalshi', ['GTC', 'IOC', 'FOK', 'GTD'], ['IOC', 'FOK']],
    ['limitless', ['GTC', 'IOC'], ['FOK']],
    ['myriad', ['GTC', 'IOC', 'FOK', 'GTD'], ['FOK', 'IOC']],
    ['opinion', ['GTC'], []],
    ['polymarket', ['GTC', 'IOC', 'FOK', 'GTD'], ['FOK', 'IOC']],
    ['predictfun', ['GTC', 'FOK', 'GTD'], ['FOK']],
    ['sxbet', ['GTC', 'IOC', 'FOK', 'GTD'], ['IOC', 'FOK']],
  ] as const)('%s 逐单型开放有效期，市价单按参考价预览且不会挂单', async (id, limit, market) => {
    const { account, create, intent, createOrder } = fake(id);
    const live = create();
    const form = await live.orderForm!({ account, ticker: intent.instrument.ticker });
    const [limitEntry, marketEntry] = form!.entries;
    expect(limitEntry?.timeInForces).toEqual(limit);
    expect(marketEntry?.timeInForces ?? []).toEqual(market);
    expect(marketEntry?.reference).toBe('last');
    expect(marketEntry?.fields.includes('timeInForce')).toBe(market.length > 1);
    const buy = { ...intent, type: 'market' as const, referencePrice: 0.45, qty: 20 };
    expect(await live.previewOrder!(buy, account)).toMatchObject({ qty: 20, price: 0.45, notional: 9, issues: [] });
    for (const timeInForce of ['GTC', 'IOC', 'FOK', 'DAY', 'GTD'] as const) {
      if (!market.some((allowed) => allowed === timeInForce)) {
        await expect(live.place({ ...buy, timeInForce }, account)).rejects.toMatchObject({ code: 'not-covered' });
      }
    }
    expect(createOrder).not.toHaveBeenCalled();
    createOrder.mockResolvedValueOnce({ id: '42', status: 'closed', filled: id === 'sxbet' ? 9 : 20,
      average: 0.45, info: { filledUsdtAmount: '9' } });
    expect(await live.place(buy, account)).toMatchObject({ qty: 20, notional: 9, price: 0.45 });
    const params = market.length ? { timeInForce: market[0] } : {};
    expect(createOrder).toHaveBeenCalledExactlyOnceWith('EVENT:NO', 'market', 'buy',
      id === 'opinion' || id === 'sxbet' ? 9 : 20, 0.45, expect.objectContaining(params));
    if (id === 'opinion') expect(createOrder).toHaveBeenCalledWith('EVENT:NO', 'market', 'buy', 9, 0.45, {});
    if (id === 'binance') expect(createOrder).toHaveBeenCalledWith('EVENT:NO', 'market', 'buy', 20, 0.45,
      { accountType: 'SPOT', cost: 9, timeInForce: 'FOK' });
  });

  it.each([
    ['kalshi', { expiration_time: 1800000300, client_order_id: 'local-1' }],
    ['myriad', { timeInForce: 'GTD', expiration: '1800000300' }],
    ['polymarket', { timeInForce: 'GTD', expiration: '1800000360' }],
    ['predictfun', { expiration: 1800000300 }],
    ['sxbet', { expiry: 1800000300, clientOrderId: 'local-1' }],
  ] as const)('%s 指定实际到期时间，预览、提交和挂单保留同一期限', async (id, params) => {
    const { account, create, intent, createOrder } = fake(id);
    const live = create();
    const order = { ...intent, qty: 20, timeInForce: 'GTD' as const, expiresAt: now() + 300_000 };
    expect(await live.previewOrder!(order, account)).toMatchObject({ issues: [] });
    expect(await live.place(order, account)).toMatchObject({ resting: true, timeInForce: 'GTD', expiresAt: order.expiresAt });
    expect(createOrder).toHaveBeenCalledExactlyOnceWith('EVENT:NO', 'limit', 'buy', id === 'sxbet' ? 9 : 20, 0.45, params);
    const disabled = fake(id, {}, { prediction: { createOrder: { timeInForce: { GTD: false } } } });
    expect(disabled.create().timeInForces).not.toContain('GTD');
    await expect(disabled.create().place(order, account)).rejects.toMatchObject({ code: 'not-covered' });
    expect(disabled.createOrder).not.toHaveBeenCalled();
  });

  it('缺失、过期、非整秒、低于最短期限、非 GTD 带到期时间均不送单', async () => {
    const { account, create, intent, createOrder } = fake('polymarket');
    const live = create();
    for (const expiresAt of [undefined, now(), now() + 119_000, now() + 200_001, NaN, Infinity]) {
      const order = { ...intent, timeInForce: 'GTD' as const, expiresAt };
      expect((await live.previewOrder!(order, account))?.issues).toContain('ccxt-prediction-invalid-expiry');
      await expect(live.place(order, account)).rejects.toMatchObject({ code: 'rejected' });
    }
    await expect(live.place({ ...intent, expiresAt: now() + 400_000 }, account)).rejects.toMatchObject({ code: 'rejected' });
    expect(createOrder).not.toHaveBeenCalled();
  });

  it('Predict.fun 仅在显式选择 GTC 时覆盖 CCXT 默认到期时间', async () => {
    const { create, account, intent, createOrder } = fake('predictfun');
    const live = create();
    await live.place(intent, account);
    await live.place({ ...intent, clientOrderId: 'local-2', timeInForce: 'GTC' }, account);
    expect(createOrder).toHaveBeenNthCalledWith(1, 'EVENT:NO', 'limit', 'buy', 10, 0.45, {});
    expect(createOrder).toHaveBeenNthCalledWith(2, 'EVENT:NO', 'limit', 'buy', 10, 0.45, { expiration: 4102444800 });
  });

  it('只挂单仅能搭配支持的 GTC 限价单，Myriad 使用 PO', async () => {
    const { create, account, intent, createOrder } = fake('myriad');
    const live = create();
    const order = { ...intent, postOnly: true };
    const form = await live.orderForm!({ account, ticker: intent.instrument.ticker });
    expect(form!.entries[0]?.requiredTimeInForce).toEqual({ postOnly: 'GTC' });
    await expect(live.place({ ...order, timeInForce: 'IOC' }, account)).rejects.toMatchObject({ code: 'not-covered' });
    await expect(live.place({ ...order, type: 'market', referencePrice: 0.45 }, account)).rejects.toMatchObject({ code: 'not-covered' });
    expect(await live.place(order, account)).toMatchObject({ resting: true, postOnly: true });
    expect(createOrder).toHaveBeenCalledExactlyOnceWith('EVENT:NO', 'limit', 'buy', 10, 0.45, { timeInForce: 'PO' });
  });

  it('新适配器按声明发现市价单，明确禁用的有效期不再出现在表单', async () => {
    const { create } = fake('newvenue', { createMarketOrder: 'emulated' },
      { prediction: { createOrder: { timeInForce: { IOC: true, FOK: false } } } });
    expect(create().liveMarketOrder?.timeInForces).toEqual(['IOC']);
    expect(fake('kalshi', {}, { prediction: { createOrder: { timeInForce: { IOC: false, FOK: false } } } })
      .create().orderTypes).toEqual(['limit']);
  });

  it('按金额买入可能成交更多份，Opinion 卖出仍按份数，参考价不是成交价', async () => {
    const { create, account, intent, createOrder } = fake('opinion');
    const live = create();
    const order = { ...intent, type: 'market' as const, referencePrice: 0.45 };
    createOrder.mockResolvedValueOnce({ id: '42', status: 'closed', filled: 15, average: 0.3 });
    expect(await live.place(order, account)).toMatchObject({ qty: 15, price: 0.3, notional: 4.5 });
    createOrder.mockResolvedValueOnce({ id: '43', status: 'closed', filled: 10, average: 0.42 });
    expect(await live.place({ ...order, side: 'sell' }, account)).toMatchObject({ qty: 10, price: expect.closeTo(0.42) });
    expect(createOrder).toHaveBeenLastCalledWith('EVENT:NO', 'market', 'sell', 10, 0.45, {});
  });

  it.each(['limitless', 'myriad'])('%s 的 IOC 限价单用 FAK 提交，仅返回已成交部分', async (id) => {
    const { create, account, intent, createOrder } = fake(id);
    createOrder.mockResolvedValueOnce({ id: '42', status: 'canceled', filled: 4, average: 0.4 });
    expect(await create().place({ ...intent, timeInForce: 'IOC' }, account)).toMatchObject({ qty: 4, notional: 1.6 });
    expect(createOrder).toHaveBeenCalledExactlyOnceWith('EVENT:NO', 'limit', 'buy', 10, 0.45, { timeInForce: 'FAK' });
  });

  it('即时单只回编号时查单，无法确认保留编号，不能回退成长期挂单或重发', async () => {
    const { create, account, intent, createOrder, fetchOrder } = fake('kalshi');
    const live = create();
    const order = { ...intent, type: 'market' as const, referencePrice: 0.45, timeInForce: 'FOK' as const };
    await expect(live.place(order, account)).rejects.toMatchObject({ code: 'unknown', venueOrderId: '42' });
    expect(createOrder).toHaveBeenCalledOnce();
    expect(fetchOrder).toHaveBeenCalledOnce();
    fetchOrder.mockResolvedValueOnce({ id: '42', status: 'canceled', filled: 0 });
    expect(await live.orderStatus!(account, { ...order, resting: true, filledQty: 0, price: 0.45, createdAt: now() }))
      .toMatchObject({ status: 'canceled', filledQty: 0 });
  });

  it('没有合格的市价参考价时预览和提交都拒绝', async () => {
    const { create, account, intent, createOrder } = fake('kalshi');
    const live = create();
    for (const referencePrice of [NaN, 0, 1, -1, Infinity]) {
      const order = { ...intent, type: 'market' as const, referencePrice };
      expect((await live.previewOrder!(order, account))!.issues).toHaveLength(1);
      await expect(live.place(order, account)).rejects.toMatchObject({ code: 'rejected' });
    }
    expect(createOrder).not.toHaveBeenCalled();
  });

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
    const match = request.action?.orders?.[0]?.t?.limit?.tif === 'Ioc'
      ? { filled: { oid: 124, totalSz: '10', avgPx: '0.46' } } : { resting: { oid: 123 } };
    const body = type ? { status: 'ok', response: { type, data: { statuses: [type === 'order' ? match : 'success'] } } }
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
  const market = await live.place({ ...intent, clientOrderId: 'local-2', type: 'market', referencePrice: 0.45,
    instrument: { ...intent.instrument, ticker: 'BTC_ABOVE_81023_20300513:NO' } }, account);
  expect(market).toMatchObject({ venueOrderId: '124', qty: 10, price: expect.closeTo(0.46) });
  expect(requests).toMatchObject([{ type: 'outcomeMeta' }, { type: 'order', orders: [{
    a: 100000011, b: true, s: '10', p: '0.45', c: expect.stringMatching(/^0x[0-9a-f]{32}$/),
  }] }, { type: 'cancel', cancels: [{ a: 100000011, o: 123 }] },
  { type: 'order', orders: [{ a: 100000011, b: true, s: '10', t: { limit: { tif: 'Ioc' } } }] }]);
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

it('Kalshi 通过真实适配器签署 NO 限价和即时单，使用互补价格且不重发', async () => {
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const calls: Row[] = [];
  const markets = [{ ticker: 'KXTEST-26-ABC', event_ticker: 'KXTEST-26', title: 'Test event', status: 'active' }];
  const fetch: EgressFetch = async (url, init) => {
    if (init?.method === 'POST') calls.push({ path: new URL(url).pathname, ...JSON.parse(init.body!) });
    const body = init?.method === 'POST' ? { order_id: 'k' + calls.length, fill_count: '0', remaining_count: '10' }
      : url.endsWith('/orders/k2') ? { order: { order_id: 'k2', status: 'canceled', fill_count_fp: '0', action: 'buy',
        ticker: 'KXTEST-26-ABC', side: 'no' } } : { markets };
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
  await expect(live.place({ ...intent, clientOrderId: 'local-2', instrument: { ...intent.instrument, ticker },
    type: 'market', timeInForce: 'FOK', referencePrice: 0.45 }, account)).rejects.toMatchObject({ code: 'rejected' });
  const expiresAt = now() + 600_000;
  expect(await live.place({ ...intent, clientOrderId: 'local-3', instrument: { ...intent.instrument, ticker },
    timeInForce: 'GTD', expiresAt }, account)).toMatchObject({ resting: true, venueOrderId: 'k3', timeInForce: 'GTD', expiresAt });
  expect(calls).toMatchObject([{ path: '/trade-api/v2/portfolio/events/orders', ticker: 'KXTEST-26-ABC',
    side: 'ask', price: '0.55', count: '10', time_in_force: 'good_till_canceled', client_order_id: 'local-1' },
  { side: 'ask', price: '0.55', count: '10', time_in_force: 'fill_or_kill', client_order_id: 'local-2' },
  { side: 'ask', price: '0.55', time_in_force: 'good_till_canceled', expiration_time: expiresAt / 1000, client_order_id: 'local-3' }]);
});
