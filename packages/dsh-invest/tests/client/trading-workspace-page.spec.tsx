import { describe, expect, test } from 'vitest';
import { TradingWorkspacePage } from '../../src/client/components/trading-workspace-page.tsx';
import type { TradingApi } from '../../src/client/trading-api.ts';
import { flush, mount } from './helpers/kit.ts';

const t = (key: string, params?: Record<string, string | number>): string => params === undefined ? key : `${key}:${String(params['count'])}:${String(params['runs'])}`;
const portfolio = { id: 'main', slug: 'main', name: 'Main', accountIds: ['a1'], createdAt: 1, updatedAt: 10 };
const run = { id: 'r1', slug: 'r1', name: 'Run 1', portfolioId: 'main', accountId: 'a1', executionMode: 'paper', sessionId: '', status: 'running', riskMode: 'autonomous', riskPolicies: [], createdAt: 2 };
function api(): TradingApi {
  const state = {
    accounts: { revision: 1, items: [{ id: 'a1', label: 'Paper', executorId: 'paper', mode: 'paper', limits: {}, defaultRiskMode: 'autonomous', riskPolicyIds: [], createdAt: 1, updatedAt: 1 }] },
    portfolios: { revision: 1, items: [portfolio] },
    runs: [run],
  };
  return {
    async readState() { return state as never; },
    async listRiskPolicies() { return []; },
    async accountPositions() { return []; },
    async accountSummary() { return { cash: 1, positionsValue: 0, equity: 1, pnl: 0, dayPnl: 0 }; },
    async readRunReport() { return {}; },
    async readRunJournal() { return { records: [], lastSeq: 0, badTail: false }; },
    async listTriggers() { return []; },
    async listTriggerStates() { return []; },
    async openOrders() { return []; },
  } as unknown as TradingApi;
}

describe('TradingWorkspacePage', () => {
  test('starts on the strategy list and opens detail, then run workspace', async () => {
    const view = mount(<TradingWorkspacePage t={t} api={api()} />);
    await flush(() => {});
    expect(view.query('[data-testid="strategy-row-main"]')).not.toBeNull();
    await flush(() => { (view.query('[data-testid="strategy-open-main"]') as HTMLButtonElement).click(); });
    expect(view.query('.dsh-invest-strategy-detail')).not.toBeNull();
    await flush(() => { (view.query('[data-testid="detail-run-r1"]') as HTMLButtonElement).click(); });
    expect(view.query('.dsh-invest-run-page')).not.toBeNull();
    expect(view.query('[data-testid="trading-activity"]')).not.toBeNull();
    expect(view.query('[data-testid="trading-manual-order"]')).not.toBeNull();
    (view.query('[data-testid="trading-activity"]') as HTMLButtonElement).click();
    (view.query('[data-testid="trading-manual-order"]') as HTMLButtonElement).click();
    view.unmount();
  });

  test('surfaces no-client and read failures', async () => {
    const missing = mount(<TradingWorkspacePage t={t} />);
    await flush(() => {});
    expect(missing.text()).toContain('trading.unavailable');
    missing.unmount();

    const broken = api();
    broken.readState = async () => { throw 'offline'; };
    const view = mount(<TradingWorkspacePage t={t} api={broken} />);
    await flush(() => {});
    expect(view.text()).toContain('offline');
    view.unmount();
  });

  test('management keeps the existing flat workspace reachable and returns to the list', async () => {
    const view = mount(<TradingWorkspacePage t={t} api={api()} />);
    await flush(() => {});
    await flush(() => { (view.query('[data-testid="trading-manage-workspace"]') as HTMLButtonElement).click(); });
    expect(view.query('[data-testid="portfolio-create"]')).not.toBeNull();
    await flush(() => { (view.query('.dsh-invest-workspace-legacy-bar button') as HTMLButtonElement).click(); });
    await flush(() => {});
    expect(view.query('[data-testid="strategy-row-main"]')).not.toBeNull();
    view.unmount();
  });

  test('detail run action opens the legacy creator and run back returns to detail', async () => {
    const view = mount(<TradingWorkspacePage t={t} api={api()} />);
    await flush(() => {});
    await flush(() => { (view.query('[data-testid="strategy-open-main"]') as HTMLButtonElement).click(); });
    await flush(() => { (view.query('[data-testid="trading-run-strategy"]') as HTMLButtonElement).click(); });
    // 弹层 portal 到 body:容器里查不到,而这正是它必须做的事(容器成了包含块)。
    expect(document.body.querySelector('[role="dialog"]')).not.toBeNull();
    await flush(() => { (document.body.querySelector('.dsh-invest-backtest-card header button') as HTMLButtonElement).click(); });
    expect(document.body.querySelector('[role="dialog"]')).toBeNull();
    await flush(() => { (view.query('[data-testid="detail-run-r1"]') as HTMLButtonElement).click(); });
    await flush(() => { (view.query('[data-testid="trading-strategy-segment"]') as HTMLButtonElement).click(); });
    await flush(() => { ([...view.queryAll('[role="menuitem"]')].find((item) => item.textContent?.includes('Main')) as HTMLButtonElement).click(); });
    expect(view.query('.dsh-invest-strategy-detail')).not.toBeNull();
    view.unmount();
  });
});
