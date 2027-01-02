/**
 * 只用动作面走「.env → settings.list_providers → settings.configure_provider」：五个新配置后端的入口。
 */

import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createBroker } from '../../../src/host/actions/broker.ts';
import { createActionRegistry, type ActionRegistry } from '../../../src/host/actions/registry.ts';
import { registerSettingsActions } from '../../../src/host/actions/settings.ts';
import { createInvestRuntime, type InvestRuntime } from '../../../src/host/settings/runtime.ts';
import { createProviderConfigRegistry, type ProviderConfigRegistry } from '../../../src/host/invest/provider-config.ts';
import { createCredentialSeam } from '../../../src/host/trading/credentials.ts';
import { createWorkspaceCredentials } from '../../../src/host/trading/workspace-credentials.ts';
import { createProviderConfig as polygonConfig } from '../../../../../integrations/dsh-invest-provider-polygon/src/host/provider-config.ts';
import { createProviderConfig as tiingoConfig } from '../../../../../integrations/dsh-invest-provider-tiingo/src/host/provider-config.ts';
import { createProviderConfig as twelvedataConfig } from '../../../../../integrations/dsh-invest-provider-twelvedata/src/host/provider-config.ts';
import { createProviderConfig as jpxConfig } from '../../../../../integrations/dsh-invest-provider-jpx/src/host/provider-config.ts';
import { createProviderConfig as krxConfig } from '../../../../../integrations/dsh-invest-provider-krx/src/host/provider-config.ts';

let root = '';
let runtime: InvestRuntime;
let registry: ActionRegistry;
let broker: ReturnType<typeof createBroker>;
let providerConfigs: ProviderConfigRegistry;
let dispose: () => void;
let store: Map<string, string>;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'dsh-invest-provider-flow-'));
  runtime = createInvestRuntime({ resolveRoot: async () => root });
  registry = createActionRegistry();
  providerConfigs = createProviderConfigRegistry();
  broker = createBroker({ hostActions: registry, clientActions: () => [], scriptEngines: () => [] });
  store = new Map<string, string>();
  const seam = createCredentialSeam(
    () => ({
      async resolve(ref: string) {
        const value = store.get(ref);
        return value === undefined ? undefined : { value, source: 'file' };
      },
      async describe(ref: string) {
        const value = store.get(ref);
        return value === undefined
          ? { configured: false, writable: true }
          : { configured: true, source: 'file', writable: true, masked: `••••${value.slice(-4)}` };
      },
      async set(ref: string, value: string) { store.set(ref, value); return value; },
    }),
    () => ({}),
    createWorkspaceCredentials(() => '/nonexistent-workspace'),
  );
  dispose = registerSettingsActions(registry, runtime, {
    providerConfigs,
    workspaceRoot: async () => root,
    describeSecret: (ref, workspaceRoot) => seam.describe(ref, workspaceRoot),
  });
  providerConfigs.register(polygonConfig(() => seam, () => ({})));
  providerConfigs.register(tiingoConfig(() => seam, () => ({})));
  providerConfigs.register(twelvedataConfig(() => seam, () => ({})));
  providerConfigs.register(jpxConfig(() => seam, () => ({})));
  providerConfigs.register(krxConfig(() => seam, () => ({})));
});

afterEach(async () => {
  dispose();
  await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
});

describe('provider 配置的动作流程', () => {
  it('.env 的变量名可以在 settings.list_providers 里搜到对应 provider，再用 settings.configure_provider 写入', async () => {
    await writeFile(join(root, '.env'), [
      'POLYGON_API_KEY=from-env-polygon',
      'TIINGO_API_KEY=from-env-tiingo',
      'TWELVEDATA_API_KEY=from-env-twelve',
      'JQUANTS_API_KEY=from-env-jquants',
      'DATA_GO_KR_KEY=from-env-krx',
      '',
    ].join('\n'), 'utf8');
    const expected: Array<[string, string]> = [
      ['POLYGON_API_KEY', 'polygon'],
      ['TIINGO_API_KEY', 'tiingo'],
      ['TWELVEDATA_API_KEY', 'twelvedata'],
      ['JQUANTS_API_KEY', 'jpx'],
      ['DATA_GO_KR_KEY', 'krx'],
    ];
    for (const [env, id] of expected) {
      const listed = await broker.dispatch('settings.list_providers', { detail: 'full', query: env }, { cwd: root });
      if (!listed.ok) throw new Error(listed.message);
      const providers = (listed.result as { providers: Array<{ providerId: string; fields: Array<{ env?: string }> }> }).providers;
      expect(providers).toHaveLength(1);
      expect(providers[0]!.providerId).toBe(id);
      expect(providers[0]!.fields.some((field) => field.env === env)).toBe(true);
      expect((providers[0] as unknown as { secrets: Record<string, { source?: string }> }).secrets['apiKey']?.source)
        .toBe('workspace-env');

      const configured = await broker.dispatch('settings.configure_provider', {
        providerId: id, values: { apiKey: `from-action-${id}` },
      }, { cwd: root });
      expect(configured).toMatchObject({ ok: true, result: { secrets: { apiKey: { configured: true } } } });
      expect(store.get(env)).toBe(`from-action-${id}`);
    }
  });
});
