export type * from './driver.ts';
export * from './data.ts';

import { createHash } from 'node:crypto';
import type { CredentialStoreFactory, ExchangeAdapter, InvestHostCtx, VenueManifest } from 'dsh-invest';
import { context, executor, probeState } from './executor.ts';
import type { BrokerDriver } from './driver.ts';

function credentials(driver: BrokerDriver, factory?: CredentialStoreFactory) {
  return factory?.({
    scope: 'dsh-invest-provider-' + driver.id,
    fields: driver.fields,
    identityFields: driver.identityFields,
    idOf: (t) =>
      t.mode +
      '-' +
      createHash('sha256')
        .update(t.connectionId ?? t.id)
        .digest('hex')
        .slice(0, 48),
  });
}

export function brokerPlugin(source: BrokerDriver) {
  const name = 'dsh-invest-provider-' + source.id;
  const driver = { ...source, identityFields: source.identityFields ?? ['accountId'] };
  if (
    !driver.identityFields.length ||
    driver.identityFields.some((key) => !driver.fields.some((f) => f.key === key && f.required))
  ) {
    throw new Error('Missing broker identity fields');
  }
  driver.fields =
    !driver.readOnly && source.modes.includes('live')
      ? [
          ...source.fields,
          {
            key: 'confirmLive',
            label: '实盘写入填 LIVE / Type LIVE to enable real orders',
            secret: false,
            required: false,
          },
        ]
      : source.fields;
  function apply(ctx: InvestHostCtx) {
    const factory: CredentialStoreFactory | undefined = ctx.invest.credentialStore
      ? (options) => ctx.invest.credentialStore!(options)
      : undefined;
    const store = credentials(driver, factory);
    const id = driver.id + '-account';
    const executorId = (mode: string) => mode + ':' + driver.id + ':stock';
    const adapter: ExchangeAdapter = {
      id: driver.id,
      label: driver.label,
      modes: driver.modes,
      executorIds: driver.modes.map(executorId),
      credentialFields: driver.fields,
      credentials: store,
      capabilities: [{ id, label: driver.label, kind: 'account', market: 'stock' }],
      async probe(input) {
        try {
          const connection = context(driver, input.mode, input.credentials, input.now, input.fetch);
          const state = await probeState(driver, connection);
          return { capabilities: [{ id, available: true, state }] };
        } catch {
          return {
            capabilities: [
              {
                id,
                available: false,
                state: 'unreachable',
                message: 'Check account, permissions and environment.',
              },
            ],
          };
        }
      },
      cards(input) {
        const capability = input.capabilities.find((c) => c.id === id && c.available);
        const accounts =
          !capability || !driver.modes.includes(input.mode)
            ? []
            : [
                {
                  market: 'stock',
                  label: input.label + ' · ' + input.mode,
                  executorId: executorId(input.mode),
                  state: capability.state,
                },
              ];
        return { accounts, sources: [] };
      },
      venue: () => undefined,
    };
    const display = { zh: driver.label, en: driver.label };
    const venue: VenueManifest = {
      id: driver.id,
      plugin: name,
      display,
      assetClass: 'equity',
      marketType: 'stock',
      markets: [
        {
          family: 'stock',
          display,
          symbols: {
            matches(symbol) {
              try {
                return !!driver.ticker(symbol);
              } catch {
                return false;
              }
            },
          },
        },
      ],
      facets: {
        execution: {
          adapter,
          credential: driver.fields,
          caps: {
            modes: driver.modes,
            markets: ['stock'],
            methods: driver.readOnly
              ? ['fetchBalance', 'fetchPositions']
              : ['fetchBalance', 'fetchPositions', 'createOrder', 'fetchOrders', 'cancelOrder'],
          },
          create(mode, scope) {
            if (mode === 'paper' || !driver.modes.includes(mode)) throw new Error('Unsupported broker mode');
            return executor(driver, mode, scope, credentials(driver, scope.credentialStore) ?? store);
          },
        },
      },
    };
    ctx.effect(() => ctx.invest.provideVenues([venue]), driver.id + ':venues');
  }
  return { name, inject: ['invest'], apply };
}
