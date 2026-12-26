import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { it, expect, vi } from 'vitest';
import type { CredentialStoreFactory, EgressFetch, InvestHostCtx, VenueManifest } from 'dsh-invest';
import { createCredentialSeam, createSeamCredentialStore } from '../../dsh-invest/src/host/trading/credentials.ts';
import { createExchangeRegistry } from '../../dsh-invest/src/host/trading/exchange-registry.ts';
import { createExchangeService } from '../../dsh-invest/src/host/trading/exchanges.ts';
import { createTradingRuntime } from '../../dsh-invest/src/host/trading/runtime.ts';
import { createSettingsStore } from '../../dsh-invest/src/host/settings/store.ts';
import { projectExecution } from '../../dsh-invest/src/host/invest/execution.ts';
import { brokerPlugin, type BrokerDriver } from '../src/index.ts';

it('受管账户完整连接、重新探测与令牌轮换，身份与环境不可原地替换', async () => {
  const root = await mkdtemp(join(tmpdir(), 'broker-account-'));
  try {
    const registry = createExchangeRegistry();
    const records = new Map<string, unknown>();
    const seam = createCredentialSeam(
      () => ({
        resolve: () => undefined,
        readRecord: (key: string) => records.get(key),
        modifyRecord: (key: string, mutate: (v: unknown) => unknown) => records.set(key, mutate(records.get(key))),
        deleteRecord: (key: string) => records.delete(key),
      }),
      () => ({}),
    );
    const credentialStore: CredentialStoreFactory = (opts) => createSeamCredentialStore({ ...opts, seam: () => seam });
    const fetch = vi.fn<EgressFetch>();
    const now = () => 1000;
    const runtime = createTradingRuntime({ root, now });
    const settings = createSettingsStore({ file: join(root, 'settings.json') });
    const service = createExchangeService({
      runtime,
      settings: async () => settings,
      exchanges: registry,
      now,
      egress: async () => fetch,
    });
    const driver: BrokerDriver = {
      id: 'sample',
      label: 'Sample',
      currency: 'USD',
      modes: ['testnet', 'live'],
      fields: [
        { key: 'accountId', label: 'Account', required: true, secret: true },
        { key: 'token', label: 'Token', required: true, secret: true },
      ],
      ticker: (s) => s,
      place: vi.fn(),
      status: vi.fn(),
      cancel: vi.fn(),
      async snapshot({ credentials }) {
        if (credentials.token === 'bad') throw Error('secret-data');
        return { cash: 100, positions: [], readOnly: credentials.token === 'readonly' };
      },
    };
    brokerPlugin(driver).apply({
      effect: (start: () => unknown) => start(),
      invest: {
        credentialStore,
        provideVenues: ([venue]: VenueManifest[]) => {
          const facet = venue!.facets.execution!;
          registry.register(facet.adapter!);
          for (const factory of projectExecution(venue!, facet)) {
            runtime.executors.register(factory.create({ root, now, credentialStore, egress: async () => fetch }));
          }
        },
      },
    } as unknown as InvestHostCtx);
    const link = await service.create({
      exchange: 'sample',
      mode: 'live',
      credentials: { accountId: 'first', token: 'ok' },
    });
    const id = link.accountIds[0]!;
    const first = (await runtime.accounts.read()).items[0]!;
    expect(first).toMatchObject({
      id,
      connectionId: link.id,
      mode: 'live',
      state: 'read-only',
      defaultRiskRuleId: 'human-approval',
    });
    expect(await runtime.testAccount(id)).toMatchObject({ ok: true, state: 'read-only' });
    await runtime.updateAccount(id, {}, { token: 'readonly', confirmLive: 'LIVE' });
    expect(await runtime.testAccount(id)).toMatchObject({ ok: true, state: 'read-only' });
    await runtime.updateAccount(id, {}, { token: 'rotated', accountId: 'first' });
    expect(await runtime.testAccount(id)).toMatchObject({ ok: true, state: 'connected' });
    const before = await runtime.accounts.read();
    await expect(runtime.updateAccount(id, { label: 'wrong' }, { accountId: 'other', token: 'bad' })).rejects.toThrow(
      'identity',
    );
    await expect(runtime.updateAccount(id, { mode: 'testnet', executorId: 'testnet:sample:stock' })).rejects.toThrow(
      'identity',
    );
    await expect(runtime.updateAccount(id, { connectionId: 'other' })).rejects.toThrow('identity');
    expect(await runtime.accounts.read()).toEqual(before);
    expect(await registry.get('sample')!.credentials!.read({ id: link.id, mode: 'live' })).toMatchObject({
      accountId: 'first',
      token: 'rotated',
    });
    await runtime.updateAccount(id, {}, { token: 'bad' });
    const failure = await runtime.testAccount(id);
    expect(failure).toMatchObject({ ok: true, state: 'unreachable' });
    expect(JSON.stringify(failure)).not.toContain('secret-data');
    await runtime.updateAccount(id, {}, { token: 'ok', confirmLive: 'READ' });
    await service.refresh(link.id);
    expect((await runtime.accounts.read()).items[0]?.state).toBe('read-only');
    await service.remove(link.id);
    expect(records.size).toBe(0);
    expect((await runtime.accounts.read()).items).toHaveLength(0);
    expect(fetch).not.toHaveBeenCalled();
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
