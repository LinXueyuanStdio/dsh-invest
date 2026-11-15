/**
 * 长桥的凭据面：记录按连接共享，启动环境里的三项作为默认值。
 *
 * @module dsh-invest-provider-longbridge/host/credentials
 */

import type { CredentialStoreFactory, ProviderCredentials } from 'dsh-invest';
import { CREDENTIAL_FIELDS } from '../shared/descriptor.ts';

/** 插件作用域；记录键是 `<scope>/<连接 id>`。 */
const SCOPE = 'dsh-invest-provider-longbridge';

/**
 * 造长桥的凭据读写面。
 * @param credentialStore - 宿主注入的默认存储工厂。
 * @returns provider 自己的凭据读写面。
 */
export function longbridgeCredentials(credentialStore: CredentialStoreFactory): ProviderCredentials {
  return credentialStore({
    scope: SCOPE,
    fields: CREDENTIAL_FIELDS,
    idOf: (target) => target.connectionId ?? target.id,
  });
}
