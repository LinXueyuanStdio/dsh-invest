/**
 * Binance 的凭据面：三个市场各自一组环境变量，记录按连接共享。
 *
 * 与 ccxt provider 同一条分工：provider 声明字段与地址，宿主注入默认存储实现
 * （官方凭据域 + 启动环境兜底）。核心不读这里的任何值。
 *
 * @module dsh-invest-provider-binance/host/credentials
 */

import { createHash } from 'node:crypto';
import type {
  CredentialTarget,
  CredentialStoreFactory,
  ExchangeCredentialField,
  ProviderCredentials,
} from 'dsh-invest';
import type { CredentialPrefixDefaults } from './binance-rest.ts';

/** 插件作用域；记录键是 `<scope>/<连接 id>`。 */
const SCOPE = 'dsh-invest-provider-binance';

/** 一个市场、一个模式的凭据字段。 */
export function binanceCredentialFields(
  mode: 'live' | 'testnet',
  prefixes: CredentialPrefixDefaults,
): ExchangeCredentialField[] {
  const prefix = mode === 'testnet' ? prefixes.testnet : prefixes.live;
  return [
    { key: 'apiKey', label: 'API Key', required: true, env: `${prefix}_API_KEY` },
    { key: 'apiSecret', label: 'API Secret', secret: true, required: true, env: `${prefix}_API_SECRET` },
  ];
}

/**
 * 造一份模式感知的凭据面。
 * @param credentialStore - 宿主注入的默认存储工厂。
 * @param prefixes - 该市场的环境变量前缀（live / testnet）。
 * @returns provider 自己的凭据读写面。
 */
export function binanceCredentials(
  credentialStore: CredentialStoreFactory,
  prefixes: CredentialPrefixDefaults,
): ProviderCredentials {
  function forMode(mode: 'live' | 'testnet') {
    const fields = binanceCredentialFields(mode, prefixes);
    const probe = credentialStore({ scope: SCOPE + '-' + mode + '-probe', fields });
    const stored = credentialStore({
      scope: SCOPE,
      fields: fields.map(({ env: _env, ...field }) => field),
      idOf: (target) => {
        const id = target.connectionId ?? target.id;
        // 标准连接号自身带环境，其他名称在宿主截断、转小写前固定身份。
        if (new RegExp('^binance-' + mode + '-[a-f0-9]{8}$').test(id)) return id;
        return mode + '-' + createHash('sha256').update(id).digest('hex').slice(0, 48);
      },
    });
    return { probe, stored };
  }
  const stores = { live: forMode('live'), testnet: forMode('testnet') };
  function pick(target: CredentialTarget) {
    if (target.mode !== 'testnet' && target.mode !== 'live') throw new Error('binance-mode-invalid');
    return stores[target.mode];
  }
  return {
    read: (target) => {
      const { probe, stored } = pick(target);
      return target.connectionId === undefined && target.id === 'probe-' + target.mode
        ? probe.read(target) : stored.read(target);
    },
    write: (target, values) => pick(target).stored.write(target, values),
    remove: (target) => pick(target).stored.remove(target),
    describe: (target) => pick(target).stored.describe?.(target) ?? Promise.resolve([]),
  };
}
