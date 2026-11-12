/**
 * CCXT 账户走完「建策略 → 建 Run → 启动 → 手工下单」的界面闭环。
 *
 * 交易所用 mock ccxt(本地账户/订单簿),所以这条故事不依赖 API Key 与公网;
 * 它证明 ccxt 执行器真的被 Run 选中并执行 place,而不是只出现在下拉里。
 */

import { expect, test } from '@playwright/test';
import {
  attachStrategy, closeSettings, createRun, createStrategy, enterTrading,
  openExchangeTab, openManualOrder, openTradingAccounts, selectRun,
} from '../trading/helpers.ts';

test.describe('CCXT 账户下单', () => {
  test('gate 账户在 Run 里提交一笔限价单', async ({ page }, testInfo) => {
    test.setTimeout(180_000);

    // 上一条故事(交易所 Key)会把页面停在设置/图表;从干净页面开始,避免 SPA 恢复的
    // 工作区视图把策略列表换成别的页。
    await page.goto(process.env.DSH_E2E_URL ?? '', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1_200);

    const panel = await openExchangeTab(page);
    await panel.getByTestId('exchange-id').selectOption('gate');
    await panel.getByTestId('exchange-label').fill(`E2E Trade ${Date.now().toString(36)}`);
    await panel.getByTestId('exchange-api-key').fill('mock-key');
    await panel.getByTestId('exchange-credential-secret').fill('mock-secret');
    await panel.getByTestId('exchange-probe').click();
    await expect(panel.locator('.dsh-invest-exchange-probe')).toHaveAttribute('data-kind', 'done', { timeout: 30_000 });

    await openTradingAccounts(page);
    // 故事共享工作区:只认**这一次**连接派生出的两张卡,不数历史连接。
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
    expect(derived).toHaveLength(2);
    const accountId = derived.find((one) => one.executorId?.endsWith(':ccxt:gate:spot'))?.id;
    expect(accountId).toBeTruthy();
    if (accountId === undefined) return;

    await closeSettings(page);
    await enterTrading(page);
    const strategy = await createStrategy(page, `e2e-ccxt-${Date.now().toString(36)}`, 'E2E CCXT Strategy');
    await attachStrategy(page, strategy);
    // 真实账户（CCXT gate 的两张派生卡）在 Run 表单里选；paper 才有 run-paper-executor。
    await page.getByTestId('run-account').selectOption(accountId);
    await createRun(page, 'E2E CCXT Run', 'full-access');
    await page.getByRole('button', { name: /^(Open|打开)$/i }).last().click({ timeout: 15_000 });
    await expect(page.getByTestId('run-start')).toBeVisible({ timeout: 15_000 });
    const startResponse = page.waitForResponse(
      (response) => response.url().includes('/start') && response.request().method() === 'POST',
      { timeout: 20_000 },
    );
    page.once('dialog', (dialog) => { void dialog.accept(); });
    await page.getByTestId('run-start').click();
    await startResponse;
    await expect(page.getByTestId('run-stop')).toBeVisible({ timeout: 20_000 });
    await selectRun(page, 'E2E CCXT Run');

    await openManualOrder(page);
    await page.getByTestId('order-qty').fill('0.0001');
    await page.getByTestId('order-price').fill('60000');
    await expect(page.getByTestId('order-place')).toBeEnabled({ timeout: 15_000 });
    await page.getByTestId('order-place').click();
    await expect(page.locator('.dsh-invest-trade-root'))
      .toContainText(/订单已提交|Order submitted|order-accepted|fill/i, { timeout: 20_000 });
    await page.screenshot({ path: testInfo.outputPath('ccxt-order-placed.png'), fullPage: true });

    // 订单号来自 mock 的 createOrder 返回值;它必须真的进了 Run 的事实面。
    await page.getByTestId('run-tab-trades').click();
    await expect(page.locator('.dsh-invest-trade-root')).toContainText(/BTC\/USDT/, { timeout: 15_000 });

    // 未成交的限价单必须出现在挂单页,并且能从界面撤掉。
    await page.getByTestId('run-tab-orders').click();
    const orders = page.getByTestId('run-panel-orders');
    await expect(orders).toContainText(/manual_|Buy|Cancel/i, { timeout: 15_000 });
    const cancel = orders.getByRole('button', { name: /取消|Cancel/i }).first();
    await expect(cancel).toBeVisible({ timeout: 10_000 });
    await cancel.click();
    // 提示 toast 在 portal 里、转瞬即逝;挂单页归零是更稳的证据。
    await expect(orders).toContainText(/No open orders|暂无挂单/i, { timeout: 20_000 });
    await page.screenshot({ path: testInfo.outputPath('ccxt-order-cancelled.png'), fullPage: true });

    // 对账按钮走 executor.reconcile(mock 的 fetchBalance/fetchOpenOrders)。
    const reconcileResponse = page.waitForResponse(
      (response) => response.url().includes('/reconcile') && response.request().method() === 'POST',
      { timeout: 20_000 },
    );
    await page.getByTestId('run-reconcile').click();
    expect((await reconcileResponse).status()).toBe(200);

    // 资金费率:perp 账户才有;直接查 host 路由,验证 executor.funding。
    const perpAccount = state.accounts?.items?.find((one) => one.executorId?.endsWith(':ccxt:gate:linear-usdt'))?.id;
    if (perpAccount !== undefined) {
      const funding = await page.evaluate(async (accountId) => {
        const response = await fetch(`/dsh-invest/trading/funding?instrumentId=${encodeURIComponent('gate:BTC/USDT:USDT')}&accountId=${encodeURIComponent(accountId)}`);
        return { status: response.status, body: await response.json() };
      }, perpAccount);
      expect(funding.status).toBe(200);
      expect(funding.body).toMatchObject({ funding: { rate: 0.0001 } });
    }
  });
});
