/**
 * 用户故事 3：human-approval 下，下单先停下来等人。
 *
 * 行为轨迹：进交易 → 建 Strategy/Executor Session（human-approval，paper 执行器 + 起始资金）
 * → 启动 → 下单 → 看到「等待确认」→ 点「批准」→ 订单提交 → 面包屑 inbox 的
 * 审计里留下审批记录。
 */

import { expect, test } from '@playwright/test';
import {
  acknowledgeManualRisk, attachStrategy, createStrategy, createExecutorSession,
  openInbox, openManualOrder, openTrading, selectRun, startExecutorSession, unique,
} from './helpers.ts';

test.describe('US-3 人工审批', () => {
  test('下单暂停，批准后继续', async ({ page }, testInfo) => {
    await openTrading(page);
    const strategy = await createStrategy(page, unique('e2e-pf'), 'E2E Approval');
    await attachStrategy(page, strategy);
    await createExecutorSession(page, 'E2E Approval Executor Session', 'human-approval', { executorId: 'paper:binance:spot', cash: '10000' });
    await startExecutorSession(page);
    await selectRun(page, 'E2E Approval Executor Session');

    // 新 surface 的下单在底部 dock;旧页面才用 body 抽屉。
    if (await page.locator('[data-session-shell]').isVisible().catch(() => false)) {
      await openManualOrder(page);
      await page.locator('[data-ticket-qty]').fill('0.001');
      await page.locator('[data-ticket-price]').fill('10000');
      await expect(page.locator('[data-ticket-submit]')).toBeEnabled({ timeout: 15_000 });
      await page.locator('[data-ticket-submit]').click();
      const panel = page.locator('[data-approval-panel]');
      await expect(panel).toContainText(/等待确认|Waiting for approval/i, { timeout: 15_000 });
      await page.locator('[data-approval-action="allow"]').click();
    } else {
      // 旧平铺页:下单表单在 body 的抽屉里,先打开、填单,再过首次下单的风险门。
      await openManualOrder(page);
      await page.getByTestId('order-qty').fill('0.001');
      await page.getByTestId('order-price').fill('10000');
      await acknowledgeManualRisk(page);
      await expect(page.getByTestId('order-place')).toBeEnabled({ timeout: 15_000 });
      await page.getByTestId('order-place').click();
      await expect(page.locator('.dsh-invest-order-drawer')).toBeHidden({ timeout: 15_000 });
      await expect(page.locator('.dsh-invest-trade-pending')).toContainText(/等待确认|Waiting for approval/i, { timeout: 15_000 });
      await page.locator('.dsh-invest-trade-pending button').first().click();
    }
    await expect(page.locator('.dsh-invest-trade-root')).toContainText(/已批准|订单已提交|成交|Approved|Order submitted|fill/i, { timeout: 15_000 });

    // 审批证据在工作区级审计里(approval.opened / approval.decided):
    // 入口是 Executor Session 页面包屑末尾的 inbox 对话框。
    const inbox = await openInbox(page);
    await expect(inbox).toContainText(/approval\./i);
    await page.screenshot({ path: testInfo.outputPath('us3-approval.png'), fullPage: true });
  });
});
