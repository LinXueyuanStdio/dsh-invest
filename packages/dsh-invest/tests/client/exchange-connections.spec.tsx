/**
 * 「添加交易所 API Key」卡片里的出口 IP：默认跟随全局代理，改出站选择会重探。
 *
 * 用户申请 Key 时要把这个地址填进交易所白名单，所以卡片上显示的必须是**这把 Key
 * 真正会用的**地址，而不是页面打开时碰巧探到的那个。
 * @module tests/client/exchange-connections
 */

import { afterEach, describe, expect, it } from 'vitest';
import { ExchangeConnections } from '../../src/client/components/exchange-connections.tsx';
import { DICT_ZH, interpolate } from '../../src/client/i18n.ts';
import type { EgressIpQuery, TradingApi } from '../../src/client/trading-api.ts';
import { flush, mount, type Mounted } from './helpers/kit.ts';

const t = (key: string, params?: Record<string, string | number>): string =>
  interpolate(DICT_ZH[key as keyof typeof DICT_ZH] ?? key, params);

/** 一个声明了两项凭据的交易所目录项。 */
const EXCHANGES = [{
  id: 'acme',
  label: 'Acme',
  modes: ['live', 'testnet'],
  executorIds: ['live:acme:spot', 'testnet:acme:spot'],
  credentialFields: [
    { key: 'apiKey', label: 'API Key', required: true },
    { key: 'apiSecret', label: 'API Secret', secret: true, required: true },
  ],
  capabilities: [],
}] as const;

/** 一条已连接的记录（刷新按钮在连接卡上）。 */
const CONNECTION = {
  id: 'acme-live-abcd1234',
  exchangeId: 'acme',
  exchangeLabel: 'Acme',
  mode: 'live',
  label: 'Main',
  createdAt: 1,
  updatedAt: 1,
  proxy: { mode: 'global', url: '' },
  capabilities: [{ id: 'spot-data', available: true, state: 'connected' }],
  accountIds: [],
  sourceIds: [],
} as const;

function fakeApi(options: { readonly refreshFails?: boolean } = {}) {
  const calls: Array<EgressIpQuery | undefined> = [];
  const api = {
    async readState() {
      return { accounts: { items: [], revision: 0 }, strategies: { items: [], revision: 0 }, executorSessions: [] };
    },
    async listExchanges() {
      return {
        connections: options.refreshFails === true ? [CONNECTION] : [],
        exchanges: EXCHANGES,
      };
    },
    async refreshExchange() {
      throw Object.assign(new Error('connection credentials are missing'), { code: 'exchange-secret-missing' });
    },
    async egressIp(query?: EgressIpQuery) {
      calls.push(query);
      return { ip: '203.0.113.9', ipv4: '203.0.113.9', ipv6: '2401:db8::9' };
    },
  } as unknown as TradingApi;
  return { api, calls };
}

/** 受控 select 赋值。 */
function choose(view: Mounted, value: string): Promise<void> {
  return flush(() => {
    const select = view.query('[data-testid="exchange-proxy-mode"]') as HTMLSelectElement;
    const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!;
    setter.call(select, value);
    select.dispatchEvent(new Event('change', { bubbles: true }));
  });
}

/** 受控 input 赋值。 */
function typeInto(view: Mounted, testId: string, value: string): Promise<void> {
  return flush(() => {
    const input = view.query(`[data-testid="${testId}"]`) as HTMLInputElement;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    setter.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

let mounted: Mounted | undefined;
afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
});

describe('ExchangeConnections 出口 IP', () => {
  it('shows the egress IP of the selected outbound proxy', async () => {
    const { api, calls } = fakeApi();
    mounted = mount(<ExchangeConnections t={t} api={api} sources={[]} onCardsChanged={() => {}} />);
    await flush(async () => { await Promise.resolve(); await Promise.resolve(); });
    expect(mounted.query('[data-testid="egress-ip-ipv4"]')?.textContent).toBe('203.0.113.9');
    expect(mounted.query('[data-testid="egress-ip-ipv6"]')?.textContent).toBe('2401:db8::9');
    // 默认「跟随全局代理」。
    expect(calls).toEqual([{ mode: 'global' }]);

    await choose(mounted, 'none');
    await flush(async () => { await Promise.resolve(); await Promise.resolve(); });
    expect(calls.at(-1)).toEqual({ mode: 'none' });

    // 专用代理还要等地址；没填之前不探，也不给一个直连的 IP。
    await choose(mounted, 'custom');
    await flush(async () => { await Promise.resolve(); });
    expect(mounted.text()).toContain(t('trading.connect.ipPending'));

    await typeInto(mounted, 'exchange-proxy-url', 'http://127.0.0.1:7890');
    await flush(async () => { await new Promise((resolve) => { setTimeout(resolve, 500); }); });
    expect(calls.at(-1)).toEqual({ mode: 'custom', url: 'http://127.0.0.1:7890' });
  });

  it('hides the row when the host has no probe route', async () => {
    const { api } = fakeApi();
    // 旧 host:没有这条方法。
    delete (api as { egressIp?: unknown }).egressIp;
    mounted = mount(<ExchangeConnections t={t} api={api} sources={[]} onCardsChanged={() => {}} />);
    await flush(async () => { await Promise.resolve(); await Promise.resolve(); });
    expect(mounted.query('[data-testid="egress-ip"]')).toBeNull();
  });

  it('localizes a missing-credential refresh failure', async () => {
    const { api } = fakeApi({ refreshFails: true });
    mounted = mount(<ExchangeConnections t={t} api={api} sources={[]} onCardsChanged={() => {}} />);
    await flush(async () => { await Promise.resolve(); await Promise.resolve(); });
    await flush(() => {
      const refresh = [...mounted!.queryAll('button')].find((button) => button.textContent?.includes(t('prefs.exchange.refresh')));
      (refresh as HTMLButtonElement).click();
    });
    await flush(async () => { await Promise.resolve(); await Promise.resolve(); });
    // 不能把宿主的英文诊断直接倒给用户；迁移解决不了时也要说下一步做什么。
    expect(mounted.text()).toContain(t('prefs.exchange.error.secretMissing'));
    expect(mounted.text()).not.toContain('connection credentials are missing');
  });

});
