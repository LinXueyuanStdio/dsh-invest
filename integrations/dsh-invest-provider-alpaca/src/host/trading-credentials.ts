/**
 * Alpaca 交易凭据：testnet（官方 Paper Trading）与 live 分开存、分开读。
 *
 * 两把 Key 不能互相冒充：Alpaca 的 Paper 与 Live 是不同的账户与端点。
 * 凭据按 `<scope>/<connectionId ?? accountId>` 存一条 grant 记录，启动环境
 * 变量只作为默认值（界面保存的值优先）。
 *
 * @module dsh-invest-provider-alpaca/host/trading-credentials
 */

import type { CredentialStoreFactory, ExchangeCredentialField, ProviderCredentials } from 'dsh-invest';

const SCOPE = 'dsh-invest-provider-alpaca';

/** 两个模式的环境变量前缀；名字是仓库自己的约定，不伪装成 Alpaca 官方变量。 */
export const ALPACA_TRADING_ENV = {
  live: { key: 'APCA_API_KEY_ID', secret: 'APCA_API_SECRET_KEY' },
  testnet: { key: 'APCA_PAPER_API_KEY_ID', secret: 'APCA_PAPER_API_SECRET_KEY' },
} as const;

export function alpacaCredentialFields(mode: 'live' | 'testnet'): ExchangeCredentialField[] {
  const env = ALPACA_TRADING_ENV[mode];
  return [
    { key: 'apiKey', label: 'API Key', required: true, env: env.key },
    { key: 'apiSecret', label: 'API Secret', secret: true, required: true, env: env.secret },
  ];
}

/** 连接卡 / 全局配置用的字段表（live 为默认）。 */
export const ALPACA_TRADING_CREDENTIAL_FIELDS: readonly ExchangeCredentialField[] = alpacaCredentialFields('live');

/**
 * 模式感知的凭据面。
 * @param credentialStore - 宿主注入的默认存储工厂。
 * @returns provider 自己的凭据读写面。
 */
export function alpacaCredentials(credentialStore: CredentialStoreFactory): ProviderCredentials {
  const stores = {
    live: credentialStore({
      scope: SCOPE,
      fields: alpacaCredentialFields('live'),
      idOf: (target) => target.connectionId ?? target.id,
    }),
    testnet: credentialStore({
      scope: SCOPE,
      fields: alpacaCredentialFields('testnet'),
      idOf: (target) => target.connectionId ?? target.id,
    }),
  };
  const pick = (mode: string | undefined): ProviderCredentials =>
    mode === 'testnet' ? stores.testnet : stores.live;
  return {
    read: (target) => pick(target.mode).read(target),
    write: (target, values) => pick(target.mode).write(target, values),
    remove: async (target) => {
      await Promise.all([stores.live.remove(target), stores.testnet.remove(target)]);
    },
    describe: (target) => pick(target.mode).describe?.(target) ?? Promise.resolve([]),
  };
}
