import { expect, it, vi } from 'vitest';
import type {
  CredentialStoreFactory,
  CredentialValues,
  EgressFetch,
  InvestHostCtx,
  RestingOrder,
  TradingAccount,
  VenueManifest,
} from 'dsh-invest';
import { apply } from '../src/index.ts';

it('uses the matching account and token on each executor even when connection and upstream IDs coincide', async () => {
  const saved = new Map<string, CredentialValues>();
  const credentialStore: CredentialStoreFactory = ({ idOf }) => ({
    read: async (target) => saved.get(idOf!(target)),
    async write(target, values) {
      saved.set(idOf!(target), values);
    },
    async remove(target) {
      saved.delete(idOf!(target));
    },
  });
  let venue!: VenueManifest;
  apply({
    effect: (cb: () => unknown) => cb(),
    invest: {
      credentialStore,
      provideVenues: ([v]: VenueManifest[]) => {
        venue = v!;
      },
    },
  } as unknown as InvestHostCtx);
  const routed: string[] = [];
  const fetch = vi.fn<EgressFetch>(async (url, init) => {
    const target = new URL(url);
    const account = target.pathname.split('/')[3]!;
    routed.push([target.host, account, init?.headers?.Authorization, init?.method].join(' '));
    let row: unknown;
    if (target.pathname.endsWith('/balances'))
      row = {
        balances: {
          account_number: account,
          account_type: 'cash',
          total_cash: 100,
          total_equity: 100,
          cash: { cash_available: 100 },
        },
      };
    else if (target.pathname.endsWith('/positions'))
      row = { positions: { position: { symbol: 'IBM', quantity: 2, cost_basis: 10 } } };
    else if (init?.method === 'POST') row = { order: { id: 777, status: 'ok' } };
    else
      row = {
        order: {
          id: 777,
          class: 'equity',
          type: 'limit',
          tag: 'my-ticket',
          duration: 'day',
          status: 'partially_filled',
          exec_quantity: 1,
          avg_fill_price: 10,
        },
      };
    return new Response(JSON.stringify(row));
  });
  const create = venue.facets.execution!.create!;
  const scope = { root: '', now: Date.now, credentialStore, egress: async () => fetch };
  const testnet = create('testnet', scope);
  const live = create('live', scope);
  const paperAccount: TradingAccount = {
    id: 'test',
    mode: 'testnet',
    label: 'example',
    executorId: testnet.id,
    connectionId: 'same',
    createdAt: 1,
    updatedAt: 1,
    defaultRiskRuleId: 'example',
  };
  const liveAccount: TradingAccount = { ...paperAccount, id: 'real', mode: 'live', executorId: live.id };
  await testnet.credentials!.write(paperAccount, { accountId: 'VA12', accessToken: 'demo' });
  await live.credentials!.write(liveAccount, { accountId: 'AB34', accessToken: 'production' });
  expect(saved.size).toBe(2);
  const placed = (await testnet.place(
    {
      accountId: 'test',
      executorSessionId: 's',
      clientOrderId: 'my-ticket',
      instrument: { venue: 'tradier', ticker: 'IBM' },
      side: 'buy',
      qty: 2,
      type: 'limit',
      limitPrice: 10,
      basis: 'test',
    },
    paperAccount,
  )) as RestingOrder;
  expect(routed).toEqual([
    'sandbox.tradier.com VA12 Bearer demo GET',
    'sandbox.tradier.com VA12 Bearer demo GET',
    'sandbox.tradier.com VA12 Bearer demo POST',
  ]);
  expect(await testnet.orderStatus!(paperAccount, placed)).toMatchObject({
    status: 'partial',
    filledQty: 1,
    filledNotional: 10,
  });
  expect(routed.every((r) => r.startsWith('sandbox.tradier.com VA12 Bearer demo '))).toBe(true);
  routed.length = 0;
  await expect(live.orderStatus!(liveAccount, placed)).rejects.toThrow();
  await expect(live.cancel!(liveAccount, placed.clientOrderId, placed.venueOrderId)).rejects.toThrow();
  await expect(testnet.cancel!(liveAccount, placed.clientOrderId, placed.venueOrderId)).rejects.toThrow();
  expect(routed).toEqual([]);
  await live.snapshot!(liveAccount);
  expect(routed).toEqual(['api.tradier.com AB34 Bearer production GET', 'api.tradier.com AB34 Bearer production GET']);
});
