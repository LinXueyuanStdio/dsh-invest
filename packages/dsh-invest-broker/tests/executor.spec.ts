import { expect, it, vi } from 'vitest';
import type {
  TradingAccount,
  OrderIntent,
  RestingOrder,
  ProviderCredentials,
  VenueManifest,
  InvestHostCtx,
} from 'dsh-invest';
import { validateManifest } from '../../dsh-invest/src/shared/invest/validation.ts';
import { brokerPlugin, executionError, json, type BrokerDriver } from '../src/index.ts';

const account: TradingAccount = {
  id: 'acc',
  createdAt: 1,
  updatedAt: 1,
  connectionId: 'link',
  label: 'account',
  executorId: 'testnet:sample:stock',
  mode: 'testnet',
  defaultRiskRuleId: 'default',
};
const intent: OrderIntent = {
  accountId: 'acc',
  executorSessionId: 'session',
  clientOrderId: 'mine',
  instrument: { venue: 'sample', ticker: 'XYZ' },
  basis: 'test',
  qty: 5,
  type: 'limit',
  limitPrice: 4,
  side: 'buy',
};
function fixture(options: Partial<BrokerDriver> = {}) {
  const snapshot = vi.fn(async () => ({
    cash: 500,
    availableCash: 200,
    positions: [{ ticker: 'XYZ', qty: 10, avgPrice: 5, availableQty: 3 }],
  }));
  const place = vi.fn<BrokerDriver['place']>(async () => '9876543210987654321');
  const driver: BrokerDriver = {
    id: 'sample',
    identityFields: ['token'],
    label: 'Sample',
    currency: 'USD',
    fields: [{ key: 'token', label: 'Token', secret: true, required: true }],
    modes: ['testnet', 'live'],
    ticker: (s) => s,
    snapshot,
    place,
    async status(_, ref) {
      return ref.venueOrderId === '42'
        ? { status: 'filled', filledQty: 5 }
        : { status: 'open', filledQty: 2, avgPrice: 3.5 };
    },
    async cancel() {
      return false;
    },
    ...options,
  };
  const plugin = brokerPlugin(driver);
  let manifest!: VenueManifest;
  const store: ProviderCredentials = {
    read: vi.fn(async () => ({ token: 'secret' })),
    write: vi.fn(),
    remove: vi.fn(),
  };
  plugin.apply({
    effect: (cb: () => unknown) => cb(),
    invest: {
      credentialStore: () => store,
      provideVenues: ([v]: VenueManifest[]) => {
        manifest = v!;
      },
    },
  } as unknown as InvestHostCtx);
  validateManifest(manifest);
  const facet = manifest.facets.execution!;
  const executor = facet.create!('testnet', {
    root: '',
    credentialStore: () => store,
    now: () => 123,
    egress: async () => async () => {
      throw Error('offline');
    },
  });
  return { executor, facet, store, place, snapshot, driver };
}
it('连接只读探测，非法模式与错误账户拒绝在出站前', async () => {
  const { executor, facet, place, snapshot } = fixture();
  const probe = await facet.adapter!.probe({
    mode: 'testnet',
    fetch: vi.fn(),
    now: Date.now,
    credentials: { token: 'x' },
    proxy: { enabled: false, url: '' },
  });
  expect(probe.capabilities[0]?.state).toBe('connected');
  expect(snapshot).toHaveBeenCalledTimes(1);
  await expect(executor.place(intent, { ...account, mode: 'live' })).rejects.toMatchObject({
    code: 'unauthorized',
  });
  await expect(executor.place({ ...intent, accountId: 'else' }, account)).rejects.toThrow();
  expect(place).not.toHaveBeenCalled();
  expect(snapshot).toHaveBeenCalledTimes(1);
});
it('读取可卖，拒绝超卖、组合或不支持时效，受理后按累计量查单', async () => {
  const { executor, place } = fixture();
  expect((await executor.snapshot!(account)).positions[0]?.sellableQty).toBe(3);
  for (const patch of [
    { side: 'sell' as const },
    { timeInForce: 'GTC' as const },
    { stopPrice: 2 },
    { qty: 0.1 },
    { orderClass: 'oco' as const },
  ]) {
    await expect(executor.place({ ...intent, ...patch }, account)).rejects.toThrow();
  }
  const result = (await executor.place(intent, account)) as RestingOrder;
  expect(result).toMatchObject({ resting: true, venueOrderId: '9876543210987654321', filledQty: 0 });
  expect(place).toHaveBeenCalledTimes(1);
  expect(await executor.orderStatus!(account, result)).toMatchObject({
    status: 'partial',
    filledQty: 2,
    filledNotional: 7,
  });
  expect(await executor.cancel!(account, 'mine', result.venueOrderId)).toBe(false);
});
it('异常、未知状态和不完整成交不泄露凭据或重复提交', async () => {
  const { executor, place } = fixture();
  place.mockRejectedValueOnce(new Error('secret'));
  await expect(executor.place(intent, account)).rejects.toMatchObject({ code: 'unknown' });
  expect(place).toHaveBeenCalledTimes(1);

  await expect(
    executor.orderStatus!(account, {
      ...intent,
      price: 4,
      filledQty: 0,
      resting: true,
      venueOrderId: '42',
      createdAt: 0,
    } as RestingOrder),
  ).rejects.toThrow();
});
it('按十进制原文保留订单编号', async () => {
  expect(
    await json(
      {
        mode: 'testnet',
        now: Date.now,
        credentials: {},
        fetch: async () => ({ status: 200, text: async () => '{"id":9999999999999999999}' }),
      },
      'https://unit.invalid',
    ),
  ).toEqual({ id: '9999999999999999999' });
});

it('实盘须明确启用，缺失授权时只读，目标与环境共同决定凭据', async () => {
  const { facet, store, place } = fixture();
  const probe = await facet.adapter!.probe({
    mode: 'live',
    fetch: vi.fn(),
    now: Date.now,
    credentials: { token: 'x' },
    proxy: { enabled: false, url: '' },
  });
  expect(probe.capabilities[0]?.state).toBe('read-only');
  const live: TradingAccount = { ...account, mode: 'live', executorId: 'live:sample:stock' };
  const executor = facet.create!('live', {
    root: '',
    credentialStore: () => store,
    now: Date.now,
    egress: async () => async () => {
      throw Error('offline');
    },
  });
  await expect(executor.place(intent, live)).rejects.toMatchObject({ code: 'unauthorized' });
  expect(place).not.toHaveBeenCalled();
  expect(store.read).toHaveBeenCalledWith(expect.objectContaining({ mode: 'live', connectionId: 'link' }));
});
it('连接异常时不能报撤，即使已启用实盘写入', async () => {
  const { facet, store, place } = fixture();
  vi.mocked(store.read).mockResolvedValue({ token: 'x', confirmLive: 'LIVE' });
  const live: TradingAccount = { ...account, mode: 'live', executorId: 'live:sample:stock' };
  const executor = facet.create!('live', {
    root: '',
    credentialStore: () => store,
    now: Date.now,
    egress: async () => async () => {
      throw Error('offline');
    },
  });
  for (const state of ['unauthorized', 'unreachable', 'read-only'] as const) {
    const blocked = { ...live, state };
    await expect(executor.place(intent, blocked)).rejects.toMatchObject({ code: 'unauthorized' });
    await expect(executor.cancel!(blocked, 'local', '1')).rejects.toMatchObject({ code: 'unauthorized' });
  }
  expect(place).not.toHaveBeenCalled();
  await expect(executor.place(intent, { ...live, state: 'connected' })).resolves.toMatchObject({ resting: true });
  expect(place).toHaveBeenCalledTimes(1);
});

it('宿主在 effect 启动后抛错，立即撤销注册且不重复清理', () => {
  const { driver } = fixture();
  const dispose = vi.fn();
  let stop!: () => void;
  expect(() =>
    brokerPlugin(driver).apply({
      invest: { provideVenues: () => dispose },
      effect(start: () => () => void) {
        stop = start();
        throw Error('effect failed');
      },
    } as unknown as InvestHostCtx),
  ).toThrow('effect failed');
  expect(dispose).toHaveBeenCalledTimes(1);
  stop();
  expect(dispose).toHaveBeenCalledTimes(1);
});

it('预检只用于本次委托，连接凭据为独立的只读副本', async () => {
  const { executor, snapshot, place, store } = fixture();
  const credentials = { token: 'secret' };
  vi.mocked(store.read).mockResolvedValue(credentials);
  await executor.place(intent, account);
  const [ctx, , preflight] = place.mock.calls[0]!;
  expect(snapshot).toHaveBeenCalledWith(ctx);
  expect(preflight?.context).toBe(ctx);
  expect(preflight?.balance).toBe(await snapshot.mock.results[0]!.value);
  expect(ctx.credentials).not.toBe(credentials);
  expect(Object.isFrozen(ctx.credentials)).toBe(true);
});

it('区分明确拒单、未知写入和权限不足，不透传外部异常', async () => {
  const { executor, place, snapshot } = fixture();
  place.mockRejectedValueOnce(executionError('rejected', 'Order rejected.'));
  await expect(executor.place(intent, account)).rejects.toMatchObject({ code: 'rejected' });
  place.mockRejectedValueOnce(Object.assign(Error('secret'), { code: 'rejected' }));
  await expect(executor.place(intent, account)).rejects.toMatchObject({
    code: 'unknown',
    message: expect.not.stringContaining('secret'),
  });
  snapshot.mockRejectedValueOnce(executionError('unauthorized', 'Invalid credentials.'));
  await expect(executor.probe!(account)).resolves.toMatchObject({ state: 'unauthorized' });
  expect(place).toHaveBeenCalledTimes(2);
});

it('表单、预览和报单都在本地拒绝不覆盖的标的', async () => {
  const { executor, store } = fixture();
  const invalid = { ...intent, instrument: { ...intent.instrument, ticker: '' } };
  await expect(executor.orderForm!({ account, ticker: '' })).rejects.toMatchObject({ code: 'not-covered' });
  await expect(executor.previewOrder!(invalid, account)).rejects.toMatchObject({ code: 'not-covered' });
  await expect(executor.place(invalid, account)).rejects.toMatchObject({ code: 'not-covered' });
  expect(store.read).not.toHaveBeenCalled();
});

it('未取得平台订单号不撤单，成交回退或与状态矛盾时不记账', async () => {
  const { executor, store } = fixture();
  await expect(executor.cancel!(account, 'mine')).rejects.toMatchObject({ code: 'unknown' });
  expect(store.read).not.toHaveBeenCalled();
  const order = (await executor.place(intent, account)) as RestingOrder;
  for (const patch of [{ filledQty: 3 }, { filledQty: 1, filledNotional: 8 }, { qty: 2 }]) {
    await expect(executor.orderStatus!(account, { ...order, ...patch })).rejects.toMatchObject({ code: 'unknown' });
  }
});

it('按标记价计算持仓市值，缺失时回退成本，冻结金额独立于可用余额', async () => {
  const { executor } = fixture({
    snapshot: async () => ({
      cash: 100,
      frozenCash: 12,
      availableCash: 83,
      positions: [
        { ticker: 'A', qty: 2, avgPrice: 3, markPrice: 5 },
        { ticker: 'B', qty: 3, avgPrice: 4 },
      ],
    }),
  });
  expect(await executor.snapshot!(account)).toMatchObject({
    cash: 100,
    availableCash: 83,
    frozenCash: 12,
    positions: [
      { markPrice: 5, avgPrice: 3, notional: 10 },
      { markPrice: 4, notional: 12 },
    ],
  });
});

it('按券商声明投影时效，预览和写入都拒绝未支持的时效', async () => {
  const { executor, place } = fixture({ timeInForces: ['GTC', 'IOC'] });
  expect(await executor.orderForm!({ account, ticker: 'XYZ' })).toMatchObject({
    entries: [{ fields: ['price', 'timeInForce'], timeInForces: ['DAY', 'GTC', 'IOC'] }],
  });
  await expect(executor.previewOrder!({ ...intent, timeInForce: 'FOK' }, account)).rejects.toMatchObject({
    code: 'rejected',
  });
  await expect(executor.place({ ...intent, timeInForce: 'FOK' }, account)).rejects.toMatchObject({ code: 'rejected' });
  await expect(executor.previewOrder!({ ...intent, timeInForce: 'GTD', expiresAt: Date.now() + 60_000 }, account))
    .rejects.toMatchObject({ code: 'rejected' });
  await expect(executor.place({ ...intent, timeInForce: 'GTD', expiresAt: Date.now() + 60_000 }, account))
    .rejects.toMatchObject({ code: 'rejected' });
  for (const timeInForce of ['DAY', 'GTC'] as const) {
    await expect(executor.place({ ...intent, timeInForce }, account)).resolves.toMatchObject({ timeInForce });
  }
  expect(place.mock.calls.map(([, order]) => order.timeInForce)).toEqual([undefined, 'GTC']);
});

const working = {
  venueOrderId: '123',
  ticker: 'XYZ',
  side: 'buy' as const,
  qty: 5,
  price: 4,
  filledQty: 1,
  filledNotional: 3,
};
it('挂单只投影允许字段，不编造客户标签，拒绝截断和重复委托', async () => {
  const raw = { ...working, private: 'hidden' };
  const openOrders = vi.fn<NonNullable<BrokerDriver['openOrders']>>().mockResolvedValue([raw]);
  const { executor } = fixture({ openOrders });
  expect(await executor.openOrders!(account)).toEqual([
    {
      id: '123',
      venueOrderId: '123',
      instrument: { venue: 'sample', market: 'stock', ticker: 'XYZ' },
      type: 'limit',
      side: 'buy',
      qty: 5,
      price: 4,
      filledQty: 1,
      filledNotional: 3,
    },
  ]);
  for (const bad of [[working, working], [{ ...working, filledQty: 5 }], [{ ...working, filledNotional: -1 }]]) {
    openOrders.mockResolvedValueOnce(bad);
    await expect(executor.openOrders!(account)).rejects.toMatchObject({ code: 'venue-error' });
  }
  await expect(executor.openOrders!({ ...account, mode: 'live' })).rejects.toMatchObject({ code: 'unauthorized' });
  expect(openOrders).toHaveBeenCalledTimes(4);
});

it('改单只接受改价，复查增量资金与权限，不改量、不补单', async () => {
  const modifyPrice = vi
    .fn<NonNullable<BrokerDriver['modifyPrice']>>()
    .mockResolvedValue({ status: 'open', filledQty: 1, avgPrice: 3 });
  const { executor, place } = fixture({ modifyPrice, openOrders: async () => [working] });
  const order: RestingOrder = {
    ...working,
    resting: true,
    accountId: account.id,
    clientOrderId: 'mine',
    instrument: intent.instrument,
    type: 'limit',
    createdAt: 0,
  };
  await expect(executor.modify!(account, order, { qty: 6, price: 5 })).rejects.toMatchObject({ code: 'not-covered' });
  await expect(executor.modify!(account, order, { price: 100 })).rejects.toMatchObject({ code: 'rejected' });
  await expect(executor.modify!({ ...account, state: 'read-only' }, order, { price: 5 })).rejects.toMatchObject({
    code: 'unauthorized',
  });
  await expect(executor.modify!(account, order, { price: 5 })).resolves.toMatchObject({
    status: 'partial',
    filledQty: 1,
    filledNotional: 3,
  });
  expect(modifyPrice).toHaveBeenCalledOnce();
  expect(place).not.toHaveBeenCalled();
});

it('市价和止损委托必须显式启用，保留触发价，市价参考价不能绕过资金检查', async () => {
  const market = { ...intent, type: 'market' as const, referencePrice: 4 };
  const ordinary = fixture();
  await expect(ordinary.executor.place(market, account)).rejects.toMatchObject({ code: 'rejected' });
  const { executor, place } = fixture({ marketOrders: true, stopOrders: true });
  const form = await executor.orderForm!({ account, ticker: 'XYZ' });
  expect(form?.entries.map((e) => e.type)).toEqual(['limit', 'market', 'stop-limit', 'stop-market']);
  await expect(executor.place({ ...market, stopPrice: 60 }, account)).rejects.toMatchObject({ code: 'rejected' });
  await expect(executor.place({ ...market, stopPrice: 5 }, account)).resolves.toMatchObject({
    type: 'market',
    triggerPrice: 5,
  });
  expect(place.mock.calls[0]?.[1]).toMatchObject({ type: 'market', price: 4, stopPrice: 5 });
  await expect(executor.place({ ...intent, stopPrice: 5, stopKind: 'take-profit' }, account)).rejects.toMatchObject({
    code: 'rejected',
  });
  expect(place).toHaveBeenCalledOnce();
});
