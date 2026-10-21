/**
 * 用户故事 7:策略列表的版式。
 *
 * 行为轨迹:建 paper 账户 → 管理工作区建 Strategy/Run → 返回策略列表 →
 * 截图默认宽度下的卡片头/表格 → 打开「更多」→ Esc 关闭。
 *
 * 这里断言的是**看得见的版式**:标题与工具条同一行、动作按钮贴右、更多菜单
 * 可开可关。列降级与窄面板滚动由 US-6 负责,不在这里重复。
 */

import { expect, test } from '@playwright/test';
import {
  addAccountAndAttach, closeSettings, createPaperAccount, createStrategy, createRun,
  enterTrading, openTrading, unique,
} from './helpers.ts';

test.describe('US-7 策略列表版式', () => {
  test('标题与工具条同一行,动作贴右,工具条每个按钮都真的做事', async ({ page }, testInfo) => {
    await openTrading(page, { accounts: true });
    const account = await createPaperAccount(page);
    await closeSettings(page);
    await enterTrading(page);

    const strategy = await createStrategy(page, unique('e2e-list-ui'), 'List Layout Strategy');
    await addAccountAndAttach(page, strategy, account);
    await createRun(page, 'Layout Run', 'full-access');
    await page.locator('.dsh-invest-workspace-legacy-bar button').click();

    const list = page.locator('.dsh-invest-strategy-list');
    await expect(list).toBeVisible({ timeout: 15_000 });
    await expect(list).toContainText('List Layout Strategy');

    // 卡片头只有一行:标题与工具条的中心线对齐,而不是标题一行、工具条另一行。
    const titleBox = await list.locator('.dsh-invest-strategy-list-title').boundingBox();
    const toolsBox = await list.locator('.dsh-invest-strategy-list-tools').boundingBox();
    expect(titleBox).not.toBeNull();
    expect(toolsBox).not.toBeNull();
    const titleCenter = titleBox!.y + titleBox!.height / 2;
    const toolsCenter = toolsBox!.y + toolsBox!.height / 2;
    expect(Math.abs(titleCenter - toolsCenter)).toBeLessThan(3);

    // 行尾动作贴右:按钮右边缘与**动作单元格**右边缘的差只应剩单元格内边距。
    const actionCell = list.locator('.dsh-invest-strategy-table [data-col="actions"]').first();
    const cellBox = await actionCell.boundingBox();
    const runBox = await page.getByTestId(`strategy-run-${strategy}`).boundingBox();
    expect(cellBox).not.toBeNull();
    expect(runBox).not.toBeNull();
    const gapToEdge = (cellBox!.x + cellBox!.width) - (runBox!.x + runBox!.width);
    expect(gapToEdge).toBeGreaterThan(0);
    expect(gapToEdge).toBeLessThan(24);

    // 每个工具都有自己的图标:Filter / 排序 / 日期 / Columns / Auto / Refresh / Export。
    const toolIcons = list.locator('.dsh-invest-strategy-list-tools svg');
    expect(await toolIcons.count()).toBeGreaterThanOrEqual(8);

    await page.screenshot({ path: testInfo.outputPath('us7-strategy-list-default.png'), fullPage: true });

    // 「更多」= 次要动作的入口;打开后截图,再用 Esc 关掉。
    await page.getByTestId('trading-more').click();
    await expect(page.getByTestId('trading-manage-workspace')).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('us7-strategy-list-more.png'), fullPage: true });
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('trading-manage-workspace')).toBeHidden();

    // Filter: 当前策略是 Created,选 Stopped 应该消失,选回 All 应该回来。
    await page.getByTestId('trading-filter').selectOption('stopped');
    await expect(page.getByTestId(`strategy-row-${strategy}`)).toBeHidden();
    await page.getByTestId('trading-filter').selectOption('all');
    await expect(page.getByTestId(`strategy-row-${strategy}`)).toBeVisible();

    // 空态用一条唯一的搜索词验证:别的故事可能留下同样处于 Stopped 的策略。
    const search = list.locator('.dsh-invest-strategy-search input');
    await search.fill('zzz-no-such-strategy');
    await expect(list).toContainText(/No strategies or runs match|没有匹配/);
    await search.fill('');
    await expect(page.getByTestId(`strategy-row-${strategy}`)).toBeVisible();

    // Columns: 取消勾选账户列,表头必须真的消失;再勾回来。
    await page.getByTestId('trading-columns').click();
    await page.getByTestId('trading-column-accounts').uncheck();
    await expect(list.locator('thead [data-col="accounts"]')).toBeHidden();
    await page.getByTestId('trading-column-accounts').check();
    await expect(list.locator('thead [data-col="accounts"]')).toBeVisible();
    await page.getByTestId('trading-columns').click();

    // Export: 真实浏览器里必须触发 strategies.csv 下载,而不是只改了 state。
    const downloadPromise = page.waitForEvent('download');
    await page.getByTestId('trading-export').click();
    expect((await downloadPromise).suggestedFilename()).toBe('strategies.csv');

    // Auto: 是开关,不是装饰;Refresh: 重读后行仍在。
    const auto = page.getByTestId('trading-auto');
    await auto.click();
    await expect(auto).toHaveAttribute('aria-pressed', 'true');
    await auto.click();
    await expect(auto).toHaveAttribute('aria-pressed', 'false');
    await page.getByTestId('trading-refresh').click();
    await expect(page.getByTestId(`strategy-row-${strategy}`)).toBeVisible();

    // Run 打开运行新实例弹窗;Esc 关闭。
    await page.getByTestId(`strategy-run-${strategy}`).click();
    await expect(page.locator('[role="dialog"]')).toBeVisible({ timeout: 15_000 });
    await page.keyboard.press('Escape');
    await expect(page.locator('[role="dialog"]')).toBeHidden({ timeout: 15_000 });

    // 展开 → 点 Run 名 → Run 页。
    await page.locator(`[data-testid="strategy-row-${strategy}"] .dsh-invest-strategy-expand`).click();
    const runRow = page.locator('[data-testid^="run-row-"]').first();
    await expect(runRow).toBeVisible();
    await runRow.locator('button.dsh-invest-strategy-link').click();
    await expect(page.locator('.dsh-invest-run-page')).toBeVisible({ timeout: 15_000 });
  });
});
