import { expect, it, vi } from 'vitest';
import type { CredentialStoreFactory, InvestHostCtx, VenueManifest } from 'dsh-invest';
import { assertVenue } from '../../dsh-invest/src/testing.ts';
import { projectExecution } from '../../dsh-invest/src/host/invest/execution.ts';
import { createExchangeRegistry } from '../../dsh-invest/src/host/trading/exchange-registry.ts';

import { createCredentialSeam, createSeamCredentialStore } from '../../dsh-invest/src/host/trading/credentials.ts';
import { parseAccount } from '../../dsh-invest/src/shared/trading/schema.ts';

const dual = [
  'xtp',
  'emt',
  'tiger',
  'moomoo',
  'fubon',
  'kabu',
  'kis',
  'ibkr',
  'saxo',
  'webull',
  'tradier',
  'tradestation',
  'trading212',
  'etrade',
];
const live = ['emquant', 'xtquant', 'usmart', 'chief', 'shioaji'];
const readOnly = ['vbkr', 'robinhood'];
const repricing = ['tradier', 'ibkr', 'saxo', 'tiger', 'usmart', 'chief', 'moomoo', 'fubon', 'shioaji'];

it('loads broker entries together, validates real account registrations, fails closed offline and disposes all', async () => {
  const registry = createExchangeRegistry();
  const records = new Map<string, unknown>();
  const seam = createCredentialSeam(
    () => ({
      resolve: () => undefined,
      readRecord: (key: string) => records.get(key),
      modifyRecord: (key: string, mutate: (record: unknown) => unknown) => records.set(key, mutate(records.get(key))),
      deleteRecord: (key: string) => records.delete(key),
    }),
    () => ({}),
  );
  const credentialStore: CredentialStoreFactory = (options) =>
    createSeamCredentialStore({ ...options, seam: () => seam });
  const disposers: (() => void)[] = [];
  const fetch = vi.fn();
  const ids = [...dual, ...live, ...readOnly];
  for (const id of ids) {
    const name = 'dsh-invest-provider-' + id;
    const entry = new URL('../../../integrations/' + name + '/src/index.ts', import.meta.url);
    const plugin = await import(/* @vite-ignore */ entry.href);
    expect(plugin.name).toBe(name);
    let venue!: VenueManifest;
    plugin.apply({
      effect: (start: () => () => void) => disposers.push(start()),
      invest: {
        credentialStore,
        provideVenues: ([manifest]: VenueManifest[]) => {
          venue = manifest!;
          assertVenue(venue);
          return registry.register(venue.facets.execution!.adapter!);
        },
      },
    } as unknown as InvestHostCtx);
    expect(venue.id).toBe(id);
    const adapter = registry.get(id)!;
    const facet = venue.facets.execution!;
    const writable = !readOnly.includes(id);
    expect(adapter.modes).toEqual(dual.includes(id) ? ['testnet', 'live'] : ['live']);
    expect(facet.caps.methods.includes('createOrder')).toBe(writable);
    expect(adapter.credentialFields.some((f) => f.key === 'confirmLive')).toBe(writable);
    const factories = projectExecution(venue, facet);
    expect(factories.map((f) => f.id)).toEqual(adapter.executorIds);
    for (const factory of factories) {
      if (factory.mode === 'paper') {
        expect(factory.id).toBe('paper:tradier:stock');
        const local = factory.create({ root: '', credentialStore, now: Date.now, egress: async () => fetch });
        expect(local.id).toBe(factory.id);
        expect(local.credentials).toBeUndefined();
        expect(local.seedPositions).toBeTypeOf('function');
        continue;
      }
      if (!factory.mode) throw Error('unsupported environment');
      const executor = factory.create({ root: '', credentialStore, now: Date.now, egress: async () => fetch });
      expect(executor.id).toBe(factory.id);
      expect(executor.selectable).toBe(writable);
      expect(executor.credentialFields?.some((f) => f.key === 'confirmLive')).toBe(writable && factory.mode === 'live');
      for (const method of ['cancel', 'previewOrder', 'orderForm'] as const) {
        expect(typeof executor[method] === 'function').toBe(writable);
      }
      expect(typeof executor.orderStatus === 'function').toBe(id !== 'robinhood');
      expect(typeof executor.openOrders === 'function').toBe(id !== 'robinhood');
      expect(typeof executor.modify === 'function').toBe(repricing.includes(id));
      expect(facet.caps.methods.includes('fetchOrders')).toBe(id !== 'robinhood');
      if (writable) expect(executor.timeInForces?.[0]).toBe('DAY');
      const result = await adapter.probe({
        mode: factory.mode,
        credentials: {},
        now: Date.now,
        fetch,
        proxy: { enabled: false, url: '' },
      });
      expect(result.capabilities[0]).toMatchObject({ available: false, state: 'unauthorized' });
      const cards = adapter.cards({
        connectionId: 'abc',
        mode: factory.mode,
        label: 'Account',
        capabilities: adapter.capabilities.map((cap) => ({ ...cap, available: true, state: 'read-only' as const })),
      });
      expect(cards.accounts).toMatchObject([{ market: 'stock', executorId: factory.id, state: 'read-only' }]);
      const managed = parseAccount({ ...cards.accounts[0], id: 'abc-stock', connectionId: 'abc', mode: factory.mode });
      if (!managed.ok) throw Error(managed.message);
      const current = managed.value;
      await expect(executor.probe!(current)).resolves.toMatchObject({ state: 'unauthorized' });
      if (!writable) {
        await expect(
          executor.place(
            {
              accountId: current.id,
              executorSessionId: 'test',
              clientOrderId: 'test',
              instrument: { venue: id, ticker: 'XYZ' },
              side: 'buy',
              type: 'limit',
              qty: 1,
              limitPrice: 1,
              basis: 'test',
            },
            current,
          ),
        ).rejects.toMatchObject({ code: 'unauthorized' });
      }
      const key = adapter.credentialFields[0]!.key;
      const value = { [key]: 'test-value-' + executor.id };
      expect(await executor.credentials!.read(current)).toBeUndefined();
      await adapter.credentials!.write({ id: 'abc', mode: factory.mode }, value);
      expect(await executor.credentials!.read(current)).toEqual(value);
      await expect(executor.credentials!.write(current, { [key]: 'different', confirmLive: 'LIVE' })).rejects.toThrow(
        'identity',
      );
      expect(await executor.credentials!.read(current)).toEqual(value);
      expect(await executor.credentials!.read({ ...current, connectionId: 'elsewhere' })).toBeUndefined();
    }
  }
  expect(records.size).toBe(dual.length * 2 + live.length + readOnly.length);
  expect(fetch).not.toHaveBeenCalled();
  expect(registry.descriptors()).toHaveLength(ids.length);
  for (const dispose of disposers.reverse()) dispose();
  expect(registry.list()).toHaveLength(0);
});
