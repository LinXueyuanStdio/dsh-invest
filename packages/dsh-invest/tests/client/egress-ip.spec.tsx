/**
 * 「当前出口 IP」：跟着出站选择探测、可复制、失败可重试。
 *
 * 这一块的价值全在**诚实**：探测失败时不能画一个 IP，也不能把全局代理的地址当成
 * 专用代理的地址。用例分别钉住这两条。
 * @module tests/client/egress-ip
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { EgressIpRow } from '../../src/client/components/egress-ip.tsx';
import { DICT_ZH, interpolate } from '../../src/client/i18n.ts';
import type { EgressIpQuery, TradingApi } from '../../src/client/trading-api.ts';
import { flush, mount, type Mounted } from './helpers/kit.ts';

const t = (key: string, params?: Record<string, string | number>): string =>
  interpolate(DICT_ZH[key as keyof typeof DICT_ZH] ?? key, params);

let mounted: Mounted | undefined;
afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
  Reflect.deleteProperty(navigator, 'clipboard');
});

/** 等异步探测落进 React 状态。 */
async function settle(): Promise<void> {
  await flush(async () => { await Promise.resolve(); await Promise.resolve(); });
}

/** 一个只实现探测面的客户端。 */
function apiWith(probe: (query?: EgressIpQuery) => Promise<{ readonly ip: string }>): TradingApi {
  return { egressIp: probe } as unknown as TradingApi;
}

describe('EgressIpRow', () => {
  it('shows the host egress IP and copies it', async () => {
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    const calls: Array<EgressIpQuery | undefined> = [];
    const api = apiWith(async (query) => { calls.push(query); return { ip: '203.0.113.9' }; });
    mounted = mount(<EgressIpRow t={t} api={api} />);
    await settle();

    expect(mounted.text()).toContain('203.0.113.9');
    expect(calls).toEqual([{ mode: 'global' }]);

    await flush(() => { (mounted!.query('.dsh-invest-connect-copy') as HTMLButtonElement).click(); });
    await settle();
    expect(writeText).toHaveBeenCalledWith('203.0.113.9');
    expect(mounted.text()).toContain(t('trading.connect.copied'));
  });

  it('waits for the custom proxy address, then probes through it', async () => {
    const calls: Array<EgressIpQuery | undefined> = [];
    const api = apiWith(async (query) => { calls.push(query); return { ip: '198.51.100.8' }; });
    mounted = mount(<EgressIpRow t={t} api={api} egress={{ mode: 'custom', url: '' }} />);
    await settle();
    // 地址还没填:不探,也不显示一个属于直连的 IP。
    expect(calls).toEqual([]);
    expect(mounted.text()).toContain(t('trading.connect.ipPending'));

    mounted.rerender(<EgressIpRow t={t} api={api} egress={{ mode: 'custom', url: 'http://127.0.0.1:7890' }} />);
    // 专用代理地址是逐字输入的:等停手再探。
    await flush(async () => { await new Promise((resolve) => { setTimeout(resolve, 500); }); });
    expect(calls).toEqual([{ mode: 'custom', url: 'http://127.0.0.1:7890' }]);
    expect(mounted.text()).toContain('198.51.100.8');
  });

  it('shows a retry when the probe fails and recovers on retry', async () => {
    let attempts = 0;
    const api = apiWith(async () => {
      attempts += 1;
      if (attempts === 1) throw new Error('offline');
      return { ip: '198.51.100.4' };
    });
    mounted = mount(<EgressIpRow t={t} api={api} />);
    await settle();
    expect(mounted.text()).toContain(t('trading.connect.ipUnavailable'));

    await flush(() => {
      const retry = [...mounted!.queryAll('button')].find((button) => button.textContent === t('trading.connect.retry'));
      (retry as HTMLButtonElement).click();
    });
    await settle();
    expect(mounted.text()).toContain('198.51.100.4');
  });

  it('does not claim a copy it could not make', async () => {
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: async () => { throw new Error('denied'); } },
      configurable: true,
    });
    const api = apiWith(async () => ({ ip: '203.0.113.9' }));
    mounted = mount(<EgressIpRow t={t} api={api} />);
    await settle();
    await flush(() => { (mounted!.query('.dsh-invest-connect-copy') as HTMLButtonElement).click(); });
    await settle();
    expect(mounted.text()).toContain(t('trading.connect.copyFailed'));
    expect(mounted.text()).not.toContain(t('trading.connect.copied'));
  });

  it('renders nothing when the host cannot probe', async () => {
    mounted = mount(<EgressIpRow t={t} api={{} as TradingApi} />);
    await settle();
    expect(mounted.query('[data-testid="egress-ip"]')).toBeNull();
  });
});
