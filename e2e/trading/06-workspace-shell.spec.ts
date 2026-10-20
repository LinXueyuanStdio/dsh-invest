/**
 * 用户故事 6:策略工作区壳。
 *
 * 行为轨迹:建 paper 账户 → 管理工作区建 Portfolio/Run → 返回策略列表
 * → 打开策略详情 → 打开 Run → 用面包屑菜单回到策略详情。
 *
 * 这一条只钉**导航与布局**,不替代 US-2 的下单闭环。
 */

import { expect, test } from '@playwright/test';
import {
  addAccountAndAttach, closeSettings, createPaperAccount, createPortfolio, createRun,
  enterTrading, openTrading, unique,
} from './helpers.ts';

test.describe('US-6 策略工作区壳', () => {
  test('列表、详情、Run 与面包屑菜单可用', async ({ page }, testInfo) => {
    await openTrading(page, { accounts: true });
    const account = await createPaperAccount(page);
    await closeSettings(page);
    await enterTrading(page);

    const portfolio = await createPortfolio(page, unique('e2e-workspace'), 'Workspace Strategy');
    await addAccountAndAttach(page, portfolio, account);
    await createRun(page, 'Workspace Run', 'autonomous');

    await page.locator('.dsh-invest-workspace-legacy-bar button').click();
    const list = page.locator('.dsh-invest-strategy-list');
    await expect(list).toBeVisible({ timeout: 15_000 });
    await expect(list).toContainText('Workspace Strategy');
    // 行内动作与 Last 列必须在真实宽度下都还在视口里:表格不是靠横向滚动才能用。
    await expect(page.getByTestId(`strategy-run-${portfolio}`)).toBeInViewport();
    await expect(page.locator('.dsh-invest-strategy-table')).toContainText('Last');
    await page.screenshot({ path: testInfo.outputPath('us6-strategy-list.png'), fullPage: true });

    await list.locator(`[data-testid="strategy-open-${portfolio}"]`).click();
    const detail = page.locator('.dsh-invest-strategy-detail');
    await expect(detail).toBeVisible();
    await expect(detail).toContainText('Workspace Run');
    await page.screenshot({ path: testInfo.outputPath('us6-strategy-detail.png'), fullPage: true });

    await detail.locator('tbody button.dsh-invest-strategy-link').first().click();
    const runRoot = page.locator('.dsh-invest-trade-root');
    await expect(runRoot).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('trading-manual-order')).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('us6-run-status.png'), fullPage: true });

    // Header 的「手动下单」必须真的打开表单(表单在 body 的抽屉里,不在 Run 页内联)。
    await page.getByTestId('trading-manual-order').click();
    await expect(page.getByTestId('order-instrument')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('order-place')).toBeDisabled();
    await page.screenshot({ path: testInfo.outputPath('us6-manual-order.png'), fullPage: true });
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('order-instrument')).toBeHidden({ timeout: 15_000 });

    await page.getByTestId('trading-strategy-segment').click();
    await expect(page.getByRole('menu')).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('us6-strategy-menu.png'), fullPage: true });
    await page.getByRole('menuitem').filter({ hasText: 'Workspace Strategy' }).first().click();
    await expect(detail).toBeVisible();
  });
});
