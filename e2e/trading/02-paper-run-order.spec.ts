/**
 * 用户故事 2：paper 账户走完整个交易闭环。
 *
 * 行为轨迹：设置 → 交易账户建 paper 账户 → 关设置 → 图表钱包进交易
 * → 建 Portfolio → 加账户 → 挂当前会话 → 建 Run → 启动 → 下一笔 paper 多单
 * → 看 Run 事实/持仓 → 切右栏「日志」页签看时间线。
 */

import { expect, test } from '@playwright/test';
import {
  addAccountAndAttach, closeSettings, createPaperAccount, createPortfolio, createRun,
  enterTrading, openRunLogTab, openTrading, placePaperOrder, selectRun, startRun, unique,
} from './helpers.ts';

test.describe('US-2 paper Run 下单闭环', () => {
  test('创建、启动、成交，并在日志时间线留下证据', async ({ page }, testInfo) => {
    await openTrading(page, { accounts: true });
    const account = await createPaperAccount(page);
    const accountRow = page.locator('.dsh-invest-account-row').filter({ hasText: account }).first();
    await accountRow.getByRole('button', { name: /编辑账户|Edit account/i }).click();
    await expect(page.locator('.dsh-invest-account-dialog')).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('us2-edit-account.png'), fullPage: true });
    await page.locator('.dsh-invest-account-dialog').locator('.dsh-invest-account-cancel').click();
    await closeSettings(page);

    await enterTrading(page);
    const portfolio = await createPortfolio(page, unique('e2e-pf'), 'E2E Portfolio');
    await addAccountAndAttach(page, portfolio, account);
    await createRun(page, 'E2E Paper Run', 'autonomous');
    await startRun(page);
    await selectRun(page, 'E2E Paper Run');
    await placePaperOrder(page);

    const root = page.locator('.dsh-invest-trade-root');
    // 成交数指标在 Task 6 的六宫格 KPI 里已经不存在;这里钉的是「订单真的落到了 Run
    // 的事实里」:提交提示或 journal 里的 fill 记录。
    await expect(root).toContainText(/订单已提交|Order submitted|fill/i);
    // 决策流只显示 host 给的 digest(`fill <clientOrderId>`),不含标的与数量;
    // 真正的 fill 明细在 Trades 页签的 transactions journal 里。
    await page.getByTestId('run-tab-trades').click();
    await expect(root).toContainText(/BTC\/USDT/);
    await expect(root).toContainText('0.001');

    // 时间线在 Run 右侧 panel 的「日志」页签里(交易 + 事件 + Run 审计,按时间倒序)。
    const timeline = await openRunLogTab(page);
    await expect(timeline.locator('.dsh-invest-trade-log-row').first()).toBeVisible({ timeout: 15_000 });
    await expect(timeline).toContainText(/run\.created|order|fill|risk/i);
    // 右栏只有决策/日志两档,没有第三个「活动」页签。
    await expect(page.getByTestId('feed-tab-activity')).toHaveCount(0);

    await page.screenshot({ path: testInfo.outputPath('us2-paper-order.png'), fullPage: true });
    expect(account).toContain('e2e-paper');
  });
});
