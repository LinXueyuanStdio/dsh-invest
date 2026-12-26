import { createHash } from 'node:crypto';
import type {
  CredentialStoreFactory,
  ExchangeAdapter,
  ExecutionFacet,
  ExecutorScope,
  TradingExecutor,
} from 'dsh-invest';
import { executorIdOf } from 'dsh-invest/identity';
import { context, probe } from './account.ts';
import type { Broker, Mode } from './driver.ts';
import { executor } from './executor.ts';

function exchange(
  driver: Broker,
  executorIds: readonly string[],
  credentialFields: Broker['fields'],
  credentials: ExchangeAdapter['credentials'],
): ExchangeAdapter {
  const id = driver.id + '-account';
  const executorId = (mode: Mode) => executorIdOf(mode, driver.id, 'stock');
  return {
    id: driver.id,
    label: driver.label,
    modes: driver.modes,
    executorIds,
    credentialFields,
    credentials,
    capabilities: [{ id, label: driver.label, kind: 'account', market: 'stock' }],
    async probe(input) {
      const result = await probe(driver, () => context(driver, input.mode, input.credentials, input.now, input.fetch));
      const available = result.state === 'connected' || result.state === 'read-only';
      return { capabilities: [{ id, available, ...result }] };
    },
    cards(input) {
      const capability = input.capabilities.find((c) => c.id === id && c.available);
      if (!capability || !driver.modes.includes(input.mode)) return { accounts: [], sources: [] };
      return {
        accounts: [
          {
            market: 'stock',
            label: input.label + ' · ' + input.mode,
            executorId: executorId(input.mode),
            state: capability.state,
          },
        ],
        sources: [],
      };
    },
    venue: () => undefined,
  };
}

export function executionFacet(
  driver: Broker,
  factory?: CredentialStoreFactory,
  paper?: (scope: ExecutorScope) => TradingExecutor,
): ExecutionFacet {
  const identityFields = driver.identityFields ?? ['accountId'];
  if (!identityFields.length || identityFields.some((key) => !driver.fields.some((f) => f.key === key && f.required))) {
    throw new Error('Missing broker identity fields');
  }
  const fields =
    !driver.readOnly && driver.modes.includes('live')
      ? [
          ...driver.fields,
          {
            key: 'confirmLive',
            label: '实盘写入填 LIVE / Type LIVE to enable real orders',
            secret: false,
            required: false,
          },
        ]
      : driver.fields;
  function credentials(create?: CredentialStoreFactory) {
    return create?.({
      scope: 'dsh-invest-provider-' + driver.id,
      fields,
      identityFields,
      idOf: (t) =>
        t.mode +
        '-' +
        createHash('sha256')
          .update(t.connectionId ?? t.id)
          .digest('hex')
          .slice(0, 48),
    });
  }
  const store = credentials(factory);
  const watch = driver.readOnly ? undefined : driver.createWatch?.();
  const modes = paper ? ['paper' as const, ...driver.modes] : driver.modes;
  const executorIds = modes.map((mode) => executorIdOf(mode, driver.id, 'stock'));
  return {
    adapter: exchange(driver, executorIds, fields, store),
    credential: fields,
    caps: {
      modes,
      markets: ['stock'],
      methods: [
        'fetchBalance',
        'fetchPositions',
        ...(driver.status || driver.openOrders ? (['fetchOrders'] as const) : []),
        ...(driver.readOnly ? [] : (['createOrder', 'cancelOrder'] as const)),
      ],
    },
    create(mode, scope) {
      if (mode === 'paper' && paper) return paper(scope);
      if (mode === 'paper' || !driver.modes.includes(mode)) throw new Error('Unsupported broker mode');
      return executor(
        driver,
        mode,
        scope,
        mode === 'live' ? fields : driver.fields,
        credentials(scope.credentialStore) ?? store,
        watch,
      );
    },
  };
}
