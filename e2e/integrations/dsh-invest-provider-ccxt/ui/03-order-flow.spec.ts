/**
 * CCXT 账户走完「建策略 → 建 Executor Session → 启动 → 手工下单」的闭环。
 *
 * Executor Session 页的「开始交易」不再由界面发 start（它只复制 Agent 提示词），所以启动走
 * host 路由，和界面原来的请求同一条；后面的下单/撤单仍然是真实点击。
 *
 * 交易所用 mock ccxt(本地账户/订单簿),所以这条故事不依赖 API Key 与公网;
 * 它证明 ccxt 执行器真的被 Executor Session 选中并执行 place,而不是只出现在下拉里。
 */

import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import {
  closeSettings, createExecutorSession, createStrategy, enterTrading,
  openExchangeTab, openManualOrder, startExecutorSession,
} from '../../../support/trading.ts';

/** 直接从会话视图读订单事实，作为「下单真的进了 Executor Session」的证据。 */
async function readOrders(page: Page, sessionId: string): Promise<Array<{
  status?: string; price?: string; instrument?: { ticker?: string };
}>> {
  return await page.evaluate(async (id) => {
    const response = await fetch(`/dsh-invest/executor-sessions/${id}`);
    const view = await response.json() as {
      orders?: Array<{ status?: string; price?: string; instrument?: { ticker?: string } }>;
    };
    return view.orders ?? [];
  }, sessionId);
}

test.describe('CCXT 账户下单', () => {
  test('gate 账户在 Executor Session 里提交一笔限价单', async ({ page }, testInfo) => {
    test.setTimeout(180_000);

    // 上一条故事(交易所 Key)会把页面停在设置/图表;从干净页面开始,避免 SPA 恢复的
    // 工作区视图把策略列表换成别的页。
    await page.goto(process.env.DSH_E2E_URL ?? '', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1_200);

    const panel = await openExchangeTab(page);
    await panel.getByTestId('exchange-id').selectOption('gate');
    // live 账户只进实盘会话(策略会话不能选 live 账户)；策略会话用 gate 的 testnet。
    // 先选交易所再选模式：chooseExchange 会把模式重置到该所的可用档。
    await panel.getByTestId('exchange-mode').selectOption('testnet');
    await panel.getByTestId('exchange-label').fill(`E2E Trade ${Date.now().toString(36)}`);
    await panel.getByTestId('exchange-api-key').fill('mock-key');
    await panel.getByTestId('exchange-credential-secret').fill('mock-secret');
    await panel.getByTestId('exchange-probe').click();
    await expect(panel.locator('.dsh-invest-exchange-probe')).toHaveAttribute('data-kind', 'done', { timeout: 30_000 });

    await openExchangeTab(page);
    // 故事共享工作区:只认**这一次**连接派生出的卡,不数历史连接。gate 的静态元数据
    // 没给 settle,本 provider 只注册 spot,所以只有一张。
    const connections = await page.evaluate(async () => (await fetch('/dsh-invest/trading/exchanges')).json()) as {
      connections?: Array<{ id?: string; exchangeId?: string; createdAt?: number }>;
    };
    const latest = [...(connections.connections ?? [])]
      .filter((one) => one.exchangeId === 'gate')
      .sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0))[0];
    expect(latest?.id).toBeTruthy();
    const state = await page.evaluate(async () => (await fetch('/dsh-invest/trading/state')).json()) as {
      accounts?: { items?: Array<{ id?: string; executorId?: string; connectionId?: string }> };
    };
    const derived = (state.accounts?.items ?? []).filter((one) => one.connectionId === latest?.id);
    expect(derived).toHaveLength(1);
    const accountId = derived.find((one) => one.executorId?.endsWith(':ccxt.gate:spot'))?.id;
    expect(accountId).toBeTruthy();
    if (accountId === undefined) return;

    await closeSettings(page);
    await enterTrading(page);
    // 白名单里的标的要属于 ccxt.gate；票据按它预选标的。
    await createStrategy(page, `e2e-ccxt-${Date.now().toString(36)}`, 'E2E CCXT Strategy', 'BTC/USDT', '100000', 'ccxt.gate');
    // 真实账户（CCXT gate 的派生卡）在 Executor Session 表单里选；paper 才有 session-paper-executor。
    await page.getByTestId('session-account').selectOption(accountId);
    const { executorSessionId } = await createExecutorSession(page, 'E2E CCXT Executor Session', 'full-access');
    // 执行会话页按 session id 定域，创建时 loop 已 attach，不再有平铺页的选择器。
    await startExecutorSession(page);

    await openManualOrder(page);
    await expect(page.locator('[data-ticket-qty]')).toBeVisible({ timeout: 20_000 });
    // mock 的 BTC/USDT 最小名义金额是 10 USDT：0.001 * 60,000 = 60。
    await page.locator('[data-ticket-qty]').fill('0.001');
    await page.locator('[data-ticket-price]').fill('60000');
    const submit = page.locator('[data-ticket-submit]');
    await expect(submit).toBeEnabled({ timeout: 15_000 });
    await submit.click();

    // 未成交的限价单出现在挂单页，且 host 的会话事实里有同一张单。
    await page.locator('[data-dock-tab="orders"]').click();
    const rows = page.locator('[data-dock-order-row]');
    await expect(rows.first()).toBeVisible({ timeout: 20_000 });
    await expect(rows.first()).toContainText('BTC/USDT');
    await expect(rows.first()).toContainText(/60,?000/);
    await page.screenshot({ path: testInfo.outputPath('ccxt-order-placed.png'), fullPage: true });
    await expect.poll(async () => (await readOrders(page, executorSessionId))[0]?.status, { timeout: 20_000 })
      .toBe('ack');

    // 从界面撤单：挂单页归零，会话事实里的状态也变成 canceled。
    await rows.first().locator('[data-order-action="cancel"]').click();
    await expect.poll(async () => (await readOrders(page, executorSessionId))[0]?.status, { timeout: 20_000 })
      .toBe('canceled');
    await expect(rows).toHaveCount(0, { timeout: 20_000 });
    await page.screenshot({ path: testInfo.outputPath('ccxt-order-cancelled.png'), fullPage: true });

    // 资金费没有独立的 host 路由；executor.funding 由单元测试覆盖。
    // 对账也不再常驻在 Executor Session 页 —— 它只在出现 state=unknown 的订单时由告警条给出入口，
    // 造那个状态比这条故事能证明的多，executor.reconcile 留给 host 侧单测。
  });
});
