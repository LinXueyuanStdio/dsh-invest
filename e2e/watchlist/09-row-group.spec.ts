/**
 * 用户故事 9：行模式（Normal / Aggregated）与分组段。
 *
 * 行为轨迹：打开自选 → 加 BTC/ETH/SOL → 点工具栏的行模式按钮 → 看到
 * ROW MODE / GROUP 两段与选中项 → 截图 → 选 Venue / Asset type / Market type，
 * 表格里真的出现分组标题行与数据行 → 清除分组回到平表。
 *
 * 断言看的是**表格 DOM**（`tr.is-section` 与数据行），不是菜单自己的状态：
 * 分组必须真的落到表里才算数。
 */

import { expect, test } from '@playwright/test';
import { addSymbol, openWatchlist, resetWatchlist } from './helpers.ts';

test.describe('US-9 行模式与分组', () => {
  test.beforeEach(async ({ page }) => {
    await openWatchlist(page);
    await resetWatchlist(page);
  });

  test('菜单、聚合与三种分组段,清除后回到平表', async ({ page }, testInfo) => {
    await addSymbol(page, 'BTCUSDT');
    await addSymbol(page, 'ETHUSDT');
    await addSymbol(page, 'SOLUSDT');

    const surface = page.getByTestId('watchlist-surface').last();
    const menu = page.getByTestId('rowmode-menu');
    const sections = surface.locator('tbody tr.is-section');
    const dataRows = surface.locator('tbody tr:not(.is-section)');
    await expect(dataRows).toHaveCount(3, { timeout: 20_000 });

    /*
     * 参照图是深色面板:切到深色再截菜单,才比得出位置/分区/选中态。
     * 主题是全局设置,点完 Esc 关对话框即可;这个用例之后不再依赖主题。
     */
    await page.getByRole('button', { name: /^(设置|Settings)$/ }).first().click();
    await page.getByRole('button', { name: /深色|Dark/ }).click();
    await page.keyboard.press('Escape');
    await page.waitForTimeout(500);

    // 菜单：两段小标题、Normal 与 No grouping 默认选中、七个分组项。
    await surface.getByTestId('rowmode-button').click();
    await expect(menu).toBeVisible();
    await expect(menu.locator('.dsh-invest-watchlist-rowmode-section').first())
      .toHaveText(/row mode|行模式/i);
    await expect(menu.locator('[data-row-mode="normal"]')).toHaveAttribute('aria-checked', 'true');
    await expect(menu.locator('[data-row-mode="aggregated"]')).toHaveAttribute('aria-checked', 'false');
    await expect(menu.locator('[data-group-mode="none"]')).toHaveAttribute('aria-checked', 'true');
    await expect(menu.locator('[data-group-mode]')).toHaveCount(7);
    await page.screenshot({ path: testInfo.outputPath('us9-rowmode-menu.png') });

    // 聚合：三个代码在同一个 venue 上没有重复，行数不变；切回 Normal 也是平的。
    await menu.locator('[data-row-mode="aggregated"]').click();
    await expect(menu.locator('[data-row-mode="aggregated"]')).toHaveAttribute('aria-checked', 'true');
    await expect(dataRows).toHaveCount(3);
    await menu.locator('[data-row-mode="normal"]').click();
    await expect(menu.locator('[data-row-mode="normal"]')).toHaveAttribute('aria-checked', 'true');

    // Venue：一条 BINANCE 段标题 + 三条数据行。
    await menu.locator('[data-group-mode="venue"]').click();
    await expect(menu).toBeHidden();
    await expect(sections).toHaveCount(1);
    await expect(sections.first()).toContainText('BINANCE');
    await expect(dataRows).toHaveCount(3);
    await page.screenshot({ path: testInfo.outputPath('us9-venue-sections.png') });

    // Asset type：crypto 段。
    await surface.getByTestId('rowmode-button').click();
    await expect(menu).toBeVisible();
    await menu.locator('[data-group-mode="asset"]').click();
    await expect(sections).toHaveCount(1);
    await expect(sections.first()).toContainText(/crypto|加密货币/i);

    // Market type：现货段（Hyperliquid 的永续标的是另一段，这里三只都是现货）。
    await surface.getByTestId('rowmode-button').click();
    await menu.locator('[data-group-mode="market"]').click();
    await expect(sections).toHaveCount(1);
    await expect(sections.first()).toContainText(/spot|现货/i);

    // 清除分组：段标题消失，三条数据行还在。
    await surface.getByTestId('rowmode-button').click();
    await menu.getByTestId('rowmode-clear').click();
    await expect(menu).toBeHidden();
    await expect(sections).toHaveCount(0);
    await expect(dataRows).toHaveCount(3);
    await page.screenshot({ path: testInfo.outputPath('us9-cleared.png') });
  });
});
