/**
 * 配置后端：一个 secret 字段，写进官方凭据域的 `MASSIVE_API_KEY`。
 *
 * 读到的是**当前生效**的 Key（工作区 `.env` → 启动环境 → 官方凭据域），所以只写了
 * `.env` 的部署也会显示「已配置」。空值写入 = 不改，不会把已有 Key 清掉。
 */

import type { ProviderConfigBackend, ProviderConfigField } from 'dsh-invest';
import { CREDENTIAL_ENV, PLUGIN_NAME } from '../shared/descriptor.ts';
import { resolveKey, type CredentialSeamLike } from './auth.ts';

/** 凭据缝里本包用到的两个成员。 */
export interface CredentialFace extends CredentialSeamLike {
  set(ref: string, value: string): Promise<void>;
}

/**
 * 造配置后端（不注册；测试可直接用）。
 * @param credentials - 凭据缝的晚绑定读取。
 * @param environment - 启动环境；缺省 `process.env`。
 * @returns 配置后端。
 */
export function createProviderConfig(
  credentials: () => CredentialFace | undefined,
  environment: () => Record<string, string | undefined> = () => process.env,
): ProviderConfigBackend {
  const fields: ProviderConfigField[] = [{
    key: 'apiKey',
    label: { zh: 'Massive API Key', en: 'Massive API key' },
    kind: 'secret',
    required: true,
    env: CREDENTIAL_ENV,
  }];
  const read = async (workspaceRoot?: string): Promise<Record<string, string>> => ({
    apiKey: (await resolveKey({
      credentials,
      environment,
      ...(workspaceRoot === undefined ? {} : { workspaceRoot }),
    })) ?? '',
  });
  return {
    id: 'massive',
    label: { zh: 'Massive', en: 'Massive' },
    plugin: PLUGIN_NAME,
    fields,
    async read(workspaceRoot) {
      return await read(workspaceRoot);
    },
    async write(values, workspaceRoot) {
      const value = typeof values['apiKey'] === 'string' ? values['apiKey'].trim() : '';
      if (value !== '') {
        const host = credentials();
        if (host === undefined || typeof host.set !== 'function') {
          throw new Error('当前部署没有可写的凭据域，无法保存 Key（可以改用 .env 的 MASSIVE_API_KEY）。');
        }
        await host.set(CREDENTIAL_ENV, value);
      }
      return await read(workspaceRoot);
    },
  };
}
