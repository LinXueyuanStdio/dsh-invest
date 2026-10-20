/**
 * 用户故事 3：human-approval 下，下单先停下来等人。
 *
 * 行为轨迹：设置 → 交易账户建 paper 账户 → 关设置 → 图表钱包进交易
 * → 建 Portfolio/Run（human-approval）→ 启动 → 下单 → 看到「等待确认」
 * → 点「批准」→ 订单提交 → 面包屑 inbox 的审计里留下审批记录。
 */

import { expect, test } from '@playwright/test';
import {
  acknowledgeManualRisk, addAccountAndAttach, closeSettings, createPaperAccount, createPortfolio, createRun,
  enterTrading, openInbox, openManualOrder, openTrading, selectRun, startRun, unique,
} from './helpers.ts';

test.describe('US-3 人工审批', () => {
  test('下单暂停，批准后继续', async ({ page }, testInfo) => {
    await openTrading(page, { accounts: true });
    const account = await createPaperAccount(page, 'E2E Approval');
    await closeSettings(page);

    await enterTrading(page);
    const portfolio = await createPortfolio(page, unique('e2e-pf'), 'E2E Approval');
    await addAccountAndAttach(page, portfolio, account);
    await createRun(page, 'E2E Approval Run', 'human-approval');
    await startRun(page);
    await selectRun(page, 'E2E Approval Run');

    // 下单表单在 body 的抽屉里:先打开,再填,并过首次下单的风险门。
    await openManualOrder(page);
    await page.getByTestId('order-qty').fill('0.001');
    await page.getByTestId('order-price').fill('10000');
    await acknowledgeManualRisk(page);
    await expect(page.getByTestId('order-place')).toBeEnabled({ timeout: 15_000 });
    await page.getByTestId('order-place').click();
    // 提交后抽屉关闭,待审批卡片出现在 Run 页。断言按卡片定位:风险清单的文案里也
    // 有 "waiting for approval",按整页文本找会在抽屉关掉之前撞上两个元素。
    await expect(page.locator('.dsh-invest-order-drawer')).toBeHidden({ timeout: 15_000 });
    await expect(page.locator('.dsh-invest-trade-pending')).toContainText(/等待确认|Waiting for approval/i, { timeout: 15_000 });

    await page.locator('.dsh-invest-trade-pending button').first().click();
    await expect(page.locator('.dsh-invest-trade-root')).toContainText(/订单已提交|成交数|Order submitted|Trades/i, { timeout: 15_000 });

    // 审批证据在工作区级审计里(approval.opened / approval.decided):
    // 入口是 Run 页面包屑末尾的 inbox 对话框。
    const inbox = await openInbox(page);
    await expect(inbox).toContainText(/approval\./i);
    await page.screenshot({ path: testInfo.outputPath('us3-approval.png'), fullPage: true });
  });
});
