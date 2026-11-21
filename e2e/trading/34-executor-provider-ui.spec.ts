/**
 * US-EXEC-PROVIDERS：每个 provider 的每个 executor 都有可用的下单/持仓/挂单 UI。
 *
 * 这条故事不依赖真实凭据与交易所：先建一条 paper 会话，再把 `/executor-sessions/:id`
 * 的快照替换成目标 executor（executor/account/action/position/order 同一套 id）。
 * 这样每条用例验证的是**真实 DSH 页面里的组件解析**：provider client 半注册的
 * 专属 ticket/卡片是否被画出来；没有专属实现的 provider 是否落到通用组件。
 *
 * 覆盖所有带 execution 的 provider：Binance、Longbridge、CCXT、Eastmoney、
 * Infoway、FMP、SSE、SZSE、Tencent、Polymarket。CCXT / Infoway / Tencent 的
 * 每个 venue 各一条；`paper:*:1d` 也单独覆盖。
 */
import { expect, test, type Page } from '@playwright/test';
import { openTrading, unique } from './helpers.ts';

interface ExecutorCase {
  readonly id: string;
  readonly pluginId: string;
  readonly kind: string;
  readonly instrument: string;
  readonly currency: string;
  readonly marker?: 'binance' | 'longbridge' | 'ccxt' | 'eastmoney' | 'infoway';
}

interface ProviderGroup {
  readonly provider: string;
  readonly cases: readonly ExecutorCase[];
}

const GROUPS: readonly ProviderGroup[] = [
  {
    provider: 'Binance',
    cases: [
      { id: 'paper:binance:perp', pluginId: 'binance', kind: 'perp', instrument: 'BTC/USDT', currency: 'USDT', marker: 'binance' },
      { id: 'paper:binance:spot', pluginId: 'binance', kind: 'spot', instrument: 'BTC/USDT', currency: 'USDT', marker: 'binance' },
    ],
  },
  {
    provider: 'Longbridge',
    cases: [
      { id: 'paper:longbridge:stock', pluginId: 'longbridge', kind: 'hk', instrument: '700.HK', currency: 'HKD', marker: 'longbridge' },
    ],
  },
  {
    provider: 'CCXT',
    cases: [
      { id: 'paper:ccxt.binance:spot', pluginId: 'ccxt.binance', kind: 'spot', instrument: 'BTC/USDT', currency: 'USDT', marker: 'ccxt' },
      { id: 'paper:ccxt.bybit:perp', pluginId: 'ccxt.bybit', kind: 'perp', instrument: 'BTC/USDT', currency: 'USDT', marker: 'ccxt' },
      { id: 'paper:ccxt.polymarket:prediction', pluginId: 'ccxt.polymarket', kind: 'prediction', instrument: 'YES', currency: 'USDC', marker: 'ccxt' },
    ],
  },
  {
    provider: 'Eastmoney',
    cases: [
      { id: 'paper:eastmoney.sh.etf:etf', pluginId: 'eastmoney.sh.etf', kind: 'etf', instrument: '510300.SH', currency: 'CNY', marker: 'eastmoney' },
      { id: 'paper:eastmoney.sh.stock:stock', pluginId: 'eastmoney.sh.stock', kind: 'stock', instrument: '600519.SH', currency: 'CNY', marker: 'eastmoney' },
      { id: 'paper:eastmoney.sz.etf:etf', pluginId: 'eastmoney.sz.etf', kind: 'etf', instrument: '159919.SZ', currency: 'CNY', marker: 'eastmoney' },
      { id: 'paper:eastmoney.sz.stock:stock', pluginId: 'eastmoney.sz.stock', kind: 'stock', instrument: '000001.SZ', currency: 'CNY', marker: 'eastmoney' },
      { id: 'paper:eastmoney.bj.stock:stock', pluginId: 'eastmoney.bj.stock', kind: 'stock', instrument: '430047.BJ', currency: 'CNY', marker: 'eastmoney' },
    ],
  },
  {
    provider: 'Infoway',
    cases: [
      { id: 'paper:infoway.us:stock', pluginId: 'infoway.us', kind: 'stock', instrument: 'AAPL.US', currency: 'USD', marker: 'infoway' },
      { id: 'paper:infoway.hk:stock', pluginId: 'infoway.hk', kind: 'stock', instrument: '00700.HK', currency: 'HKD', marker: 'infoway' },
      { id: 'paper:infoway.cn:stock', pluginId: 'infoway.cn', kind: 'stock', instrument: '600519.SH', currency: 'CNY', marker: 'infoway' },
      { id: 'paper:infoway.jp:stock', pluginId: 'infoway.jp', kind: 'stock', instrument: '7203.JP', currency: 'JPY', marker: 'infoway' },
      { id: 'paper:infoway.in:stock', pluginId: 'infoway.in', kind: 'stock', instrument: 'RELIANCE.IN', currency: 'INR', marker: 'infoway' },
      { id: 'paper:infoway.kr:stock', pluginId: 'infoway.kr', kind: 'stock', instrument: '005930.KR', currency: 'KRW', marker: 'infoway' },
      { id: 'paper:infoway.tw:stock', pluginId: 'infoway.tw', kind: 'stock', instrument: '2330.TW', currency: 'TWD', marker: 'infoway' },
      { id: 'paper:infoway.crypto:spot', pluginId: 'infoway.crypto', kind: 'spot', instrument: 'BTCUSDT', currency: 'USDT', marker: 'infoway' },
      { id: 'paper:infoway.fx:fx', pluginId: 'infoway.fx', kind: 'fx', instrument: 'EURUSD', currency: 'USD', marker: 'infoway' },
    ],
  },
  {
    provider: 'FMP',
    cases: [
      { id: 'paper:fmp:us-stock', pluginId: 'fmp', kind: 'stock', instrument: 'AAPL', currency: 'USD' },
      { id: 'paper:fmp:us-stock:1d', pluginId: 'fmp', kind: 'stock', instrument: 'AAPL', currency: 'USD' },
    ],
  },
  {
    provider: 'SSE / SZSE',
    cases: [
      { id: 'paper:sse:etf', pluginId: 'sse', kind: 'etf', instrument: '510300.SH', currency: 'CNY' },
      { id: 'paper:szse:etf', pluginId: 'szse', kind: 'etf', instrument: '159919.SZ', currency: 'CNY' },
    ],
  },
  {
    provider: 'Tencent',
    cases: [
      { id: 'paper:tencent:stock', pluginId: 'tencent', kind: 'stock', instrument: '600519.SH', currency: 'CNY' },
      { id: 'paper:tencent:etf', pluginId: 'tencent', kind: 'etf', instrument: '510300.SH', currency: 'CNY' },
      { id: 'paper:tencent.sh:stock', pluginId: 'tencent.sh', kind: 'stock', instrument: '600519.SH', currency: 'CNY' },
      { id: 'paper:tencent.sz:stock', pluginId: 'tencent.sz', kind: 'stock', instrument: '000001.SZ', currency: 'CNY' },
      { id: 'paper:tencent.bj:stock', pluginId: 'tencent.bj', kind: 'stock', instrument: '430047.BJ', currency: 'CNY' },
      { id: 'paper:tencent.hk:stock', pluginId: 'tencent.hk', kind: 'stock', instrument: '00700.HK', currency: 'HKD' },
      { id: 'paper:tencent:stock:1d', pluginId: 'tencent', kind: 'stock', instrument: '600519.SH', currency: 'CNY' },
    ],
  },
  {
    provider: 'Polymarket',
    cases: [
      { id: 'paper:polymarket:prediction', pluginId: 'polymarket', kind: 'prediction', instrument: 'YES', currency: 'USDC' },
    ],
  },
];

interface ViewLike {
  readonly executors: readonly Record<string, unknown>[];
  readonly accounts?: readonly Record<string, unknown>[];
  readonly actions?: readonly Record<string, unknown>[];
  readonly [key: string]: unknown;
}

/** 把真实会话快照改造成目标 executor 的一份完整投影。 */
function viewFor(base: ViewLike, entry: ExecutorCase): ViewLike {
  const action = (base.actions ?? []).find((row) => row['name'] === 'order.place') ?? {
    actionId: 'e2e-order-place', name: 'order.place', actor: 'human', admission: 'next-step', args: {},
  };
  const accountId = `e2e-account-${entry.pluginId}`;
  const instruments = [{ symbol: entry.instrument, label: entry.instrument }];
  return {
    ...base,
    executors: [{
      executorId: entry.id, pluginId: entry.pluginId, kind: entry.kind, mode: 'paper',
      accountId, venue: entry.pluginId, health: 'ok',
    }],
    accounts: [{
      accountId, executorId: entry.id, label: `${entry.pluginId} paper`, mode: 'paper',
      venue: entry.pluginId, equity: '10000', currency: entry.currency,
    }],
    actions: [{
      ...action,
      actionId: `e2e-${entry.id}`, pluginId: entry.pluginId, kind: entry.kind, mode: 'paper', available: true,
      target: { kind: 'executor', executorId: entry.id, accountId },
      capabilities: { ...(action['capabilities'] as Record<string, unknown> | undefined), instruments },
    }],
    positions: [{
      executorId: entry.id, accountId, instrument: entry.instrument, mode: 'paper',
      qty: '1', avg: '100', mark: '101', unrealizedPnl: '1', notional: '101',
    }],
    orders: [{
      executorId: entry.id, accountId, instrument: entry.instrument, mode: 'paper',
      clientOrderId: `e2e-${entry.id}`, status: 'new', side: 'buy', type: 'limit', qty: '1', price: '100',
    }],
    fills: [],
    approvals: [],
  };
}

/** 建一条 paper 会话并把它设为当前工作区视图。 */
async function seedSession(page: Page, name: string): Promise<string> {
  return page.evaluate(async (label) => {
    const keys = Object.keys(localStorage);
    const prefix = 'dsh-invest:session-workspace:';
    const key = keys.find((entry) => entry.startsWith(prefix));
    const agentSessionId = key === undefined ? '' : key.slice(prefix.length);
    const headers = { 'content-type': 'application/json', ...(agentSessionId === '' ? {} : { 'x-dsh-invest-session': agentSessionId }) };
    const state = await (await fetch('/dsh-invest/trading/state', { headers })).json() as { strategies: { revision: number } };
    const suffix = Math.random().toString(36).slice(2, 8);
    const strategyId = `e2e-provider-${suffix}`;
    const created = await fetch('/dsh-invest/trading/strategies', {
      method: 'POST', headers,
      body: JSON.stringify({ id: strategyId, slug: strategyId, name: label, createdAt: Date.now(), updatedAt: Date.now(), riskRuleId: 'full-access', baseRevision: state.strategies.revision }),
    });
    if (!created.ok) throw new Error(`strategy ${created.status}: ${await created.text()}`);
    const sessionResponse = await fetch('/dsh-invest/trading/sessions', {
      method: 'POST', headers,
      body: JSON.stringify({
        strategyId, name: label, slug: `e2e-provider-${suffix}`,
        execution: { kind: 'paper', accounts: [{ executorId: 'paper:binance:spot', initialCash: 10000 }] },
        riskRuleId: 'full-access',
      }),
    });
    if (!sessionResponse.ok) throw new Error(`session ${sessionResponse.status}: ${await sessionResponse.text()}`);
    const executorSessionId = (await sessionResponse.json() as { executorSession: { id: string } }).executorSession.id;
    const started = await fetch(`/dsh-invest/trading/sessions/${encodeURIComponent(executorSessionId)}/start`, {
      method: 'POST', headers, body: '{}',
    });
    if (!started.ok) throw new Error(`start ${started.status}: ${await started.text()}`);
    localStorage.setItem(`dsh-invest:workspace-view:${agentSessionId}`, JSON.stringify({ kind: 'session', strategyId, executorSessionId }));
    return executorSessionId;
  }, unique(name));
}

/** 安装快照替身；返回一个 setter。 */
async function mockView(page: Page): Promise<{ set(view: ViewLike): void }> {
  let current: ViewLike | undefined;
  await page.route((url) => {
    const parts = url.pathname.split('/').filter((part) => part !== '');
    return parts.length === 3 && parts[0] === 'dsh-invest' && parts[1] === 'executor-sessions';
  }, async (route) => {
    if (route.request().method() !== 'GET') { await route.fallback(); return; }
    if (current === undefined) {
      const response = await route.fetch();
      current = await response.json() as ViewLike;
    }
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(current) });
  });
  return { set(view) { current = view; } };
}

async function showCase(page: Page, entry: ExecutorCase): Promise<void> {
  await page.reload();
  await openTrading(page);
  const shell = page.locator('[data-session-shell]');
  await expect(shell).toBeVisible({ timeout: 25_000 });
  await expect(shell.locator('[data-session-status="running"]')).toBeVisible({ timeout: 20_000 });

  await shell.locator('[data-dock-tab="order"]').click();
  const ticket = shell.locator('[data-ticket]').first();
  await expect(ticket, `${entry.id} 应该有下单表单`).toBeVisible({ timeout: 20_000 });
  if (entry.marker !== undefined) {
    await expect(shell.locator(`[data-executor-ui="${entry.marker}"]`), `${entry.id} 应该用 ${entry.marker} 专属 UI`).toBeVisible();
  } else {
    await expect(ticket.locator('[data-executor-ui]'), `${entry.id} 应该回退通用 UI`).toHaveCount(0);
  }
  await expect(ticket).toContainText(entry.instrument);

  await shell.locator('[data-dock-tab="positions"]').click();
  const position = shell.locator('[data-pos-row]').first();
  await expect(position, `${entry.id} 应该有持仓卡`).toBeVisible({ timeout: 20_000 });
  if (entry.marker !== undefined) {
    await expect(position.locator(`[data-executor-ui="${entry.marker}"]`)).toBeVisible();
  }

  await shell.locator('[data-dock-tab="orders"]').click();
  const order = shell.locator('[data-dock-order-row]').first();
  await expect(order, `${entry.id} 应该有挂单卡`).toBeVisible({ timeout: 20_000 });
  if (entry.marker !== undefined) {
    await expect(order.locator(`[data-executor-ui="${entry.marker}"]`)).toBeVisible();
  }
}

for (const group of GROUPS) {
  test(`US-EXEC-PROVIDERS · ${group.provider} 的 ${group.cases.length} 个 executor`, async ({ page }, testInfo) => {
    test.setTimeout(300_000);
    await openTrading(page);
    await seedSession(page, `e2e-provider-${group.provider.replaceAll(/[^a-z0-9]+/gi, '-')}`);
    const mock = await mockView(page);

    let base: ViewLike | undefined;
    for (const entry of group.cases) {
      await test.step(entry.id, async () => {
        if (base === undefined) {
          await page.reload();
          await openTrading(page);
          const shell = page.locator('[data-session-shell]');
          await expect(shell).toBeVisible({ timeout: 25_000 });
          const response = await page.evaluate(async () => {
            const keys = Object.keys(localStorage);
            const prefix = 'dsh-invest:session-workspace:';
            const key = keys.find((value) => value.startsWith(prefix));
            const session = key === undefined ? '' : key.slice(prefix.length);
            const headers = session === '' ? {} : { 'x-dsh-invest-session': session };
            const workspaceKey = Object.keys(localStorage).find((value) => value.startsWith('dsh-invest:workspace-view:'));
            const view = workspaceKey === undefined ? undefined : JSON.parse(localStorage.getItem(workspaceKey) ?? '{}') as { executorSessionId?: string };
            const id = view?.executorSessionId ?? '';
            const url = id === '' ? '/dsh-invest/executor-sessions' : `/dsh-invest/executor-sessions/${encodeURIComponent(id)}`;
            const result = await fetch(url, { headers });
            return result.json();
          }) as ViewLike;
          base = response;
          mock.set(viewFor(base, entry));
        } else {
          mock.set(viewFor(base, entry));
        }
        await showCase(page, entry);
      });
    }
    await page.screenshot({ path: testInfo.outputPath(`us-exec-provider-${group.provider.replaceAll(/[^a-z0-9]+/gi, '-').toLowerCase()}.png`), fullPage: true });
  });
}
