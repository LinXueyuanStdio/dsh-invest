/**
 * Twelve Data 的 provider 配置后端。
 *
 * 一个 secret 字段：读当前生效的 Key（凭据缝 → 启动环境），写官方凭据域。
 * 值不进配置、日志或视图，宿主投影只留 configured / masked / source。
 *
 * @module dsh-invest-provider-twelvedata/host/provider-config
 */

import type { ProviderConfigBackend, ProviderConfigField } from 'dsh-invest';
import { CREDENTIAL_ENV, PLUGIN_NAME, SOURCE_DESCRIPTION, SOURCE_LABEL } from '../shared/descriptor.ts';

/** 凭据缝里这个后端用到的两个方法。 */
export interface CredentialsFace {
  resolve(ref: string, workspaceRoot?: string): Promise<{ readonly value?: string } | undefined>;
  set(ref: string, value: string): Promise<void>;
}

/** 造一份 Twelve Data 的配置后端（不注册；测试可直接用）。 */
export function createProviderConfig(
  credentials: () => CredentialsFace | undefined,
  environment: () => Record<string, string | undefined> = () => process.env,
): ProviderConfigBackend {
  const fields: ProviderConfigField[] = [{
    key: 'apiKey',
    label: { zh: 'Twelve Data API Key', en: 'Twelve Data API Key' },
    kind: 'secret',
    required: true,
    env: CREDENTIAL_ENV,
  }];
  const read = async (workspaceRoot?: string): Promise<Record<string, string>> => {
    const host = credentials();
    let value = '';
    if (host !== undefined) {
      try {
        value = (await host.resolve(CREDENTIAL_ENV, workspaceRoot))?.value ?? '';
      } catch {
        value = '';
      }
    }
    return { apiKey: value === '' ? environment()[CREDENTIAL_ENV] ?? '' : value };
  };
  const backend: ProviderConfigBackend = {
    id: 'twelvedata',
    label: { ...SOURCE_LABEL },
    description: { ...SOURCE_DESCRIPTION },
    plugin: PLUGIN_NAME,
    fields,
    async read(workspaceRoot) {
      return await read(workspaceRoot);
    },
    async write(values, workspaceRoot) {
      const value = typeof values['apiKey'] === 'string' ? values['apiKey'].trim() : '';
      if (value !== '') {
        const host = credentials();
        if (host === undefined) throw new Error('当前部署没有可写的凭据域，无法保存 Key');
        await host.set(CREDENTIAL_ENV, value);
      }
      return await read(workspaceRoot);
    },
  };
  return backend;
}
