/** 价格预警 store：mux push 只负责叫醒，内容仍 HTTP 重读。 */

import { describe, expect, it, vi } from 'vitest';
import type { InvestAlertsApi } from 'dsh-invest/client/service';
import type { PriceAlertApi } from '../../src/client/price-alert-api.ts';
import { PriceAlertStore } from '../../src/client/price-alert-store.ts';

function apiOf() {
  const list = vi.fn(async () => ({ ok: true as const, value: { alerts: [] } }));
  return {
    list,
    api: {
      list,
      subscribe: vi.fn(),
    } as unknown as PriceAlertApi,
  };
}

describe('PriceAlertStore push', () => {
  it('收到 alerts 事件后合并重读一次；断开后不再重读；轮询仍保留', async () => {
    const { api, list } = apiOf();
    const store = new PriceAlertStore(api);
    await store.refresh();
    expect(list).toHaveBeenCalledTimes(1);

    let fire: ((event: unknown) => void) | undefined;
    const alerts: InvestAlertsApi = {
      subscribe(_key, handlers) {
        fire = (event) => { handlers.onAlert(event as never); };
        return () => { fire = undefined; };
      },
    };
    const disconnect = store.connect(alerts);
    fire?.({ type: 'hit', alertId: 'a', at: 't', payload: {} });
    fire?.({ type: 'status', alertId: 'a', at: 't', payload: {} });
    await new Promise((resolve) => setTimeout(resolve, 180));
    expect(list).toHaveBeenCalledTimes(2);

    disconnect();
    fire?.({ type: 'hit', alertId: 'a', at: 't2', payload: {} });
    await new Promise((resolve) => setTimeout(resolve, 180));
    expect(list).toHaveBeenCalledTimes(2);
    store.dispose();
  });

  it('没有 alerts 端口时保持轮询、connect 是 no-op', async () => {
    const { api, list } = apiOf();
    const store = new PriceAlertStore(api);
    const disconnect = store.connect(undefined);
    await store.refresh();
    expect(list).toHaveBeenCalledTimes(1);
    disconnect();
    store.dispose();
  });
});
