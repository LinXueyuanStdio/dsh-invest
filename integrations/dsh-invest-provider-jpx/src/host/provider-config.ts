/**
 * JPX（J-Quants）的 provider 配置后端。
 *
 * 一个 secret 字段：读当前生效的 Key（凭据缝 → 启动环境），写官方凭据域。
 * 值不进配置、日志或视图，宿主投影只留 configured / masked / source。
 *
 * @module dsh-invest-provider-jpx/host/provider-config
 */

import type { ProviderConfigBackend, ProviderConfigField } from 'dsh-invest';
import { KEY_ENV, PLUGIN_NAME } from '../shared/descriptor.ts';

/** 凭据缝里这个后端用到的两个方法。 */
export interface CredentialsFace {
  resolve(ref: string, workspaceRoot?: string): Promise<{ readonly value?: string } | undefined>;
  set(ref: string, value: string): Promise<void>;
}

/** 造一份 JPX 的配置后端（不注册；测试可直接用）。 */
export function createProviderConfig(
  credentials: () => CredentialsFace | undefined,
  environment: () => Record<string, string | undefined> = () => process.env,
): ProviderConfigBackend {
  const fields: ProviderConfigField[] = [{
    key: 'apiKey',
    label: { zh: 'J-Quants API Key', en: 'J-Quants API Key' },
    kind: 'secret',
    required: true,
    env: KEY_ENV,
    description: {
      zh: '只用于 J-Quants 日线；JPX 的上市名录不需要 Key。',
      en: 'Only J-Quants daily bars need it; the JPX listing does not.',
    },
  }];
  const read = async (workspaceRoot?: string): Promise<Record<string, string>> => {
    const host = credentials();
    let value = '';
    if (host !== undefined) {
      try {
        value = (await host.resolve(KEY_ENV, workspaceRoot))?.value ?? '';
      } catch {
        value = '';
      }
    }
    return { apiKey: value === '' ? environment()[KEY_ENV] ?? '' : value };
  };
  const backend: ProviderConfigBackend = {
    id: 'jpx',
    label: { zh: '东京证交所', en: 'Tokyo Stock Exchange' },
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
        await host.set(KEY_ENV, value);
      }
      return await read(workspaceRoot);
    },
  };
  return backend;
}
