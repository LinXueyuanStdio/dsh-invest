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
import { brokerPlugin, json, type BrokerDriver } from '../src/index.ts';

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
function fixture() {
  const snapshot = vi.fn(async () => ({
    cash: 500,
    availableCash: 200,
    positions: [{ ticker: 'XYZ', qty: 10, avgPrice: 5, availableQty: 3 }],
  }));
  const place = vi.fn(async () => '9876543210987654321');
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
