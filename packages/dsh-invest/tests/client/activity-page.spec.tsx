import { describe, expect, test } from 'vitest';
import { ActivityPage } from '../../src/client/components/activity-page.tsx';
import { DICT_EN } from '../../src/client/i18n.ts';
import type { TradingApi, TradingState } from '../../src/client/trading-api.ts';
import { flush, mount } from './helpers/kit.ts';

const t = (key: string): string => (DICT_EN as Record<string, string>)[key] ?? key;

function api(options: { fail?: boolean } = {}): TradingApi {
  const state = {
    accounts: { items: [], revision: 0 },
    portfolios: { items: [], revision: 0 },
    runs: [{ id: 'r1', name: 'BTC', status: 'running', riskMode: 'autonomous' }],
  } as unknown as TradingState;
  return {
    async readAudit() {
      if (options.fail === true) throw new Error('offline');
      return [{ type: 'account.removed', accountId: 'a1' }, { type: 'kill_switch', latched: true }];
    },
    async readState() { return state; },
  } as unknown as TradingApi;
}

describe('ActivityPage', () => {
  test('renders audit entries and runs', async () => {
    const view = mount(<ActivityPage t={t} api={api()} />);
    await flush(() => {});
    expect(view.text()).toContain('account.removed');
    expect(view.text()).toContain('kill_switch');
    expect(view.text()).toContain('BTC');
    view.unmount();
  });

  test('shows empty state', async () => {
    const empty = {
      ...api(),
      async readAudit() { return [{}]; },
      async readState() { return { accounts: { items: [], revision: 0 }, portfolios: { items: [], revision: 0 }, runs: [] }; },
    } as unknown as TradingApi;
    const view = mount(<ActivityPage t={t} api={empty} />);
    await flush(() => {});
    expect(view.text()).toContain('No records yet.');
    expect(view.text()).toContain('event');
    view.unmount();
  });

  test('shows a readable error and the unavailable state', async () => {
    const failed = mount(<ActivityPage t={t} api={api({ fail: true })} />);
    await flush(() => {});
    expect(failed.text()).toContain('offline');
    failed.unmount();
    const none = mount(<ActivityPage t={t} />);
    await flush(() => {});
    expect(none.text()).toContain('unavailable');
    none.unmount();
  });
});
