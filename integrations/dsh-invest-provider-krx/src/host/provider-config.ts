/**
 * KRX（公共数据门户）的 provider 配置后端。
 *
 * 一个 secret 字段：读当前生效的 Key（凭据缝 → 启动环境），写官方凭据域。
 * 值不进配置、日志或视图，宿主投影只留 configured / masked / source。
 *
 * @module dsh-invest-provider-krx/host/provider-config
 */

import type { ProviderConfigBackend, ProviderConfigField } from 'dsh-invest';
import { KEY_ENV, PLUGIN_NAME } from '../shared/descriptor.ts';

/** 凭据缝里这个后端用到的两个方法。 */
export interface CredentialsFace {
  resolve(ref: string, workspaceRoot?: string): Promise<{ readonly value?: string } | undefined>;
  set(ref: string, value: string): Promise<void>;
}

/** 造一份 KRX 的配置后端（不注册；测试可直接用）。 */
export function createProviderConfig(
  credentials: () => CredentialsFace | undefined,
  environment: () => Record<string, string | undefined> = () => process.env,
): ProviderConfigBackend {
  const fields: ProviderConfigField[] = [{
    key: 'apiKey',
    label: { zh: '公共服务数据门户 API Key', en: 'Public Data Portal API Key' },
    kind: 'secret',
    required: true,
    env: KEY_ENV,
    description: {
      zh: '只用于公共数据门户的「주식시세정보」日线；KRX 的上市名录不需要 Key。',
      en: 'Only the public data portal daily prices need it; the KRX listing does not.',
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
    id: 'krx',
    label: { zh: '韩国交易所', en: 'Korea Exchange' },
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
