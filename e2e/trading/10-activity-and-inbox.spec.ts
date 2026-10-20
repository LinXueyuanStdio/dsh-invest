/**
 * 用户故事：活动属于 Run，待审批与审计属于工作区。
 *
 * 行为轨迹：设置里建 paper 账户 → 进交易 → 建 Portfolio/Run → 打开 Run →
 * 右侧 panel 切到「日志」看时间线 → 点面包屑末尾的 inbox 看「待审批与审计」。
 *
 * 这条钉的是**归属**：时间线是 Run 级证据（交易 + 事件 + Run 审计），入口是 Run
 * 右侧 panel 的「日志」页签（右栏只有决策/日志两档，输入 39）；待审批与审计是
 * 工作区级（跨 Run），入口在面包屑末尾，带待处理计数。
 * 「投资」tab 全程只是图表，没有被这两处入口切走。
 */

import { expect, test } from '@playwright/test';
import {
  addAccountAndAttach, closeInbox, closeSettings, createPaperAccount, createPortfolio,
  createRun, enterTrading, openInbox, openRunLogTab, openTrading, unique,
} from './helpers.ts';

/** 右侧栏的 tab 条：chip 由 dockkit 画，role=tab。 */
function stripOf(page: import('@playwright/test').Page) {
  return page.locator('[data-dockkit-strip]').first();
}

test.describe('US-10 活动与待审批各自的归属', () => {
  test('Run 的活动在右侧 panel，工作区的 inbox 在面包屑末尾', async ({ page }, testInfo) => {
    await openTrading(page, { accounts: true });
    const account = await createPaperAccount(page, 'E2E Activity');
    await closeSettings(page);
    await enterTrading(page);

    const portfolio = await createPortfolio(page, unique('e2e-activity'), 'Activity Strategy');
    await addAccountAndAttach(page, portfolio, account);
    await createRun(page, 'Activity Run', 'autonomous');

    // 管理工作区的列表里直接打开刚建的 Run。
    await page.locator('[data-testid^="manage-run-open-"]').last().click();
    await expect(page.locator('.dsh-invest-run-page')).toBeVisible({ timeout: 15_000 });

    const strip = stripOf(page);
    const chip = (label: string) => strip.getByRole('tab', {
      name: new RegExp(`^(${label})(\\s|$)`),
    }).first();
    const strategyChip = chip('投资策略|Strategy');
    const investChip = chip('投资|Invest');
    await expect(strategyChip).toHaveAttribute('aria-selected', 'true');

    // 右侧 panel 只有两档:决策 / 日志;活动是日志的一部分,不是第三个页签。
    for (const id of ['feed-tab-decisions', 'feed-tab-log']) {
      await expect(page.getByTestId(id)).toBeVisible({ timeout: 15_000 });
    }
    await expect(page.getByTestId('feed-tab-activity')).toHaveCount(0);
    const timeline = await openRunLogTab(page);
    await expect(page.getByTestId('feed-tab-log')).toHaveAttribute('aria-selected', 'true');
    await expect(timeline.locator('.dsh-invest-trade-log-row').first()).toBeVisible({ timeout: 15_000 });
    // 新 Run 的第一条活动就是 run.created（Run 审计）—— 日志读的是本 Run 的 journal。
    await expect(timeline).toContainText(/run\.created/i);
    await page.screenshot({ path: testInfo.outputPath('us10-run-activity.png'), fullPage: true });

    // 工作区级 inbox:入口在面包屑末尾,不在右侧动作区。
    const inboxButton = page.locator('.dsh-invest-workspace-breadcrumb [data-testid="trading-inbox"]');
    await expect(inboxButton).toBeVisible();
    const inbox = await openInbox(page);
    await expect(inbox).toContainText(/待审批|Approvals/i);
    await expect(inbox).toContainText(/审计|Audit/i);
    // 空态要说话,而不是一张空白表。
    await expect(inbox).toContainText(/没有待审批订单|No pending approvals/i);
    // 审计读到的是工作区的账:刚才建账户/组合都留了痕。
    await expect(inbox).toContainText(/account\.created/i);
    // Modal 有淡入动画:截图前等它落定,否则截到的是半透明的中间帧。
    await page.waitForTimeout(350);
    await page.screenshot({ path: testInfo.outputPath('us10-inbox.png'), fullPage: true });

    await closeInbox(page);
    // 对话框不该动 tab 归属:活动仍在「投资策略」里。
    await expect(strategyChip).toHaveAttribute('aria-selected', 'true');

    // 「投资」tab 从头到尾都是图表。
    await investChip.click();
    await expect(page.locator('.dsh-invest-chart-root')).toBeVisible({ timeout: 20_000 });
    await page.screenshot({ path: testInfo.outputPath('us10-back-to-chart.png'), fullPage: true });
  });
});
