/** 全局 alert outbox：hit → core toast，去重、忽略非 hit、可停。 */

import { describe, expect, it, vi } from 'vitest';
import type { InvestAlertsApi } from 'dsh-invest/client/service';
import type { ToastRequest } from 'dsh-invest/client';
import { startAlertOutbox } from '../../src/client/alert-outbox.ts';
import { createLocaleSource } from '../../src/client/i18n.ts';

function harness() {
  let fire: ((event: unknown) => void) | undefined;
  const stop = vi.fn();
  const alerts: InvestAlertsApi = {
    subscribe(_key, handlers) {
      fire = (event) => { handlers.onAlert(event as never); };
      return () => { stop(); fire = undefined; };
    },
  };
  const notify = vi.fn<(request: ToastRequest) => void>();
  const localeSource = createLocaleSource();
  return { alerts, notify, localeSource, fire: (event: unknown) => { fire?.(event); }, stop };
}

const HIT = {
  type: 'hit',
  alertId: 'alert-1',
  at: '2026-12-06T10:00:00.000Z',
  payload: {
    title: 'BTC 上破',
    rule: { venue: 'binance', ticker: 'BTCUSDT', timeframe: '1m', direction: 'above', level: 100 },
    hit: { id: 'hit-1', alertId: 'alert-1', occurrenceKey: 'alert-1:1', barAt: '2026-12-06T10:00:00.000Z', price: 101, level: 100, direction: 'above', timeframe: '1m', delivery: 'inbox', createdAt: '2026-12-06T10:00:00.000Z' },
  },
};

describe('startAlertOutbox', () => {
  it('把 hit 折成右下角 toast，并按 hit id 去重', () => {
    const { alerts, notify, localeSource, fire } = harness();
    const stop = startAlertOutbox(alerts, {
      localeSource,
      notify,
      sourceOf: () => ({ label: 'Binance', assetClass: 'crypto', marketType: 'spot' }),
    });
    fire(HIT);
    expect(notify).toHaveBeenCalledTimes(1);
    expect(notify.mock.calls[0]?.[0]).toMatchObject({
      id: 'price-alert:hit-1',
      kind: 'info',
      title: 'BTC 上破',
      duration: 8_000,
    });
    expect(notify.mock.calls[0]?.[0].description).toContain('BTCUSDT · Binance · Crypto · Spot');
    expect(notify.mock.calls[0]?.[0].description).toContain('Cross above 100');
    expect(notify.mock.calls[0]?.[0].description).toContain('close 101');

    fire(HIT);
    expect(notify).toHaveBeenCalledTimes(1);
    fire({ ...HIT, type: 'changed' });
    expect(notify).toHaveBeenCalledTimes(1);
    fire({ ...HIT, payload: { ...HIT.payload, hit: { id: 'bad' } } });
    expect(notify).toHaveBeenCalledTimes(1);
    stop();
  });

  it('没有 alerts 端口时是 no-op；断开后不再通知', () => {
    const { alerts, notify, localeSource, fire } = harness();
    expect(startAlertOutbox(undefined, { localeSource, notify })).toBeTypeOf('function');
    const stop = startAlertOutbox(alerts, {
      localeSource,
      notify,
      sourceOf: () => ({ label: 'Binance', assetClass: 'crypto', marketType: 'spot' }),
    });
    fire(HIT);
    expect(notify).toHaveBeenCalledTimes(1);
    stop();
    fire({ ...HIT, payload: { ...HIT.payload, hit: { ...HIT.payload.hit, id: 'hit-2' } } });
    expect(notify).toHaveBeenCalledTimes(1);
  });
});
