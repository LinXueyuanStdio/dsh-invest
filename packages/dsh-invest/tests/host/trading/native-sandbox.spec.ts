import { generateKeyPairSync } from 'node:crypto';
import { expect, it } from 'vitest';
import { createAlpacaExecutor } from '../../../../../integrations/dsh-invest-provider-alpaca/src/host/executor.ts';
import { createKalshiExecutor } from '../../../../../integrations/dsh-invest-provider-kalshi/src/host/executor.ts';

const routes = {
  alpaca: ['https://paper-api.alpaca.markets/v2/account'],
  kalshi: ['https://demo-api.kalshi.co/trade-api/v2/portfolio/balance?subaccount=0', 'https://demo-api.kalshi.co/trade-api/v2/api_keys'],
};
type Venue = keyof typeof routes;
type Transport = (url: string, init: RequestInit) => Promise<Response>;

function readOnly(venue: Venue, transport: Transport) {
  return async (url: string, init?: { method?: string; headers?: Record<string, string>; body?: string }) => {
    if (init?.method !== 'GET' || init.body !== undefined || !routes[venue].includes(url)) {
      throw new Error('sandbox-route-rejected');
    }
    return transport(url, {
      method: 'GET', headers: init.headers ?? {}, redirect: 'error', signal: AbortSignal.timeout(10_000),
    });
  };
}

async function probe(venue: Venue, key: string, secret: string, transport: Transport) {
  const blocked = async (): Promise<never> => { throw new Error('sandbox-store-read-only'); };
  const common = { mode: 'testnet' as const, fetch: readOnly(venue, transport) };
  const executor = venue === 'alpaca'
    ? createAlpacaExecutor({
      ...common, baseUrl: () => 'https://paper-api.alpaca.markets',
      credentials: { read: async () => ({ apiKey: key, apiSecret: secret }), write: blocked, remove: blocked },
    })
    : createKalshiExecutor({
      ...common, origin: 'https://demo-api.kalshi.co', env: {},
      credentials: { read: async () => ({ keyId: key, privateKey: secret }), write: blocked, remove: blocked },
    });
  return (await executor.probe!({
    mode: 'testnet', id: 'probe', label: 'probe', createdAt: 0, updatedAt: 0,
    executorId: venue === 'alpaca' ? 'testnet:alpaca:stock' : 'testnet:kalshi:prediction',
    defaultRiskRuleId: 'human-approval',
  })).state;
}

it.each(['alpaca', 'kalshi'] as const)('%s 只读探针只访问指定沙盒，不跟随重定向', async venue => {
  const calls: string[] = [];
  const secret = venue === 'alpaca' ? 'offline' : generateKeyPairSync('ed25519').privateKey.export({ format: 'pem', type: 'pkcs8' }).toString();
  const state = await probe(venue, 'fixture', secret, async (url, init) => {
    calls.push(url);
    expect(init.redirect).toBe('error');
    if (url.endsWith('/api_keys')) return Response.json({ api_keys: [{ api_key_id: 'fixture', scopes: ['read', 'write::trade'] }] });
    return Response.json(venue === 'alpaca' ? { status: 'ACTIVE' } : { balance: 100, portfolio_value: 100 });
  });
  expect(calls).toEqual(routes[venue]);
  expect(state).toBe('connected');
  expect(await probe(venue, 'fixture', secret, async () => new Response(null, { status: 401 }))).not.toBe('connected');
});

it('探针拒绝实盘、跨平台、写入、带 body 和附加路径的请求', async () => {
  const request = readOnly('alpaca', async () => { throw new Error('unexpected transport'); });
  for (const url of ['https://api.alpaca.markets/v2/account', routes.kalshi[0]!, routes.alpaca[0] + '/orders']) {
    await expect(request(url, { method: 'GET' })).rejects.toThrow('sandbox-route-rejected');
  }
  for (const init of [{ method: 'POST' }, { method: 'GET', body: '{}' }]) {
    await expect(request(routes.alpaca[0]!, init)).rejects.toThrow('sandbox-route-rejected');
  }
});

// 独立的显式入口。默认仅执行上面的内存测试，从不加载宿主密钥或读取常规 API 环境变量。
const selected = process.env['DSH_INVEST_SANDBOX_READ'];
if (selected === 'alpaca' || selected === 'kalshi') {
  it('显式启用的官方模拟账户只读检查', async () => {
    const key = process.env['DSH_TESTNET_PROBE_KEY_ID'];
    const secret = process.env['DSH_TESTNET_PROBE_SECRET'];
    if (!key || !secret) throw new Error('missing sandbox probe credentials');
    expect(await probe(selected, key, secret, fetch)).toBe('connected');
  }, 25_000);
}
