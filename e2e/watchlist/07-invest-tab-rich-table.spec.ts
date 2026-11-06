/**
 * 用户故事 7：在「投资」tab 里直接用富自选表。
 *
 * 行为轨迹：先在自选 tab 建两只 → 切到投资 tab → 打开图表侧栏「自选」
 * → 看到分组 / 表格 / 走势 / 添加栏 → 在侧栏里再加一只 → 点 ETH 行
 * → 关掉侧栏，图表已切到 ETHUSDT。
 *
 * 这条故事验证的是**插件把富表挂进核心图表页**，不是核心旧版的标的字符串列表。
 */

import { expect, test } from '@playwright/test';
import { addSymbol, appUrl, openWatchlist, resetWatchlist, rowOf, surface } from './helpers.ts';

test.describe('US-7 投资 tab 里的富自选表', () => {
  test.beforeEach(async ({ page }) => {
    await openWatchlist(page);
    await resetWatchlist(page);
  });

  test('分组/表格/走势/增删改查与点击联动都挂在投资 tab', async ({ page }, testInfo) => {
    await addSymbol(page, 'BTCUSDT');
    await addSymbol(page, 'ETHUSDT');

    // 首页没有活动会话时,投资 tab 只会显示占位;先建一个会话。
    const newSession = page.getByRole('button', { name: /New Session|新会话/ }).first();
    if (await newSession.count()) {
      await newSession.click();
      await page.waitForTimeout(1_200);
    }

    // 切到核心图表页:建立会话后新开一个投资 tab(不复用上一故事留下的空 tab)。
    const addTab = page.getByRole('button', { name: /新标签页|New tab/ }).first();
    await expect(addTab).toBeVisible({ timeout: 10_000 });
    await addTab.click();
    await page.waitForTimeout(500);
    await page.getByText(/^投资$|^Invest$/).first().click();
    await expect(page.locator('body')).toContainText(/数据源|Data source|Source BINANCE|Data window/, { timeout: 20_000 });

    // 图表工具栏上的「自选」侧栏按钮（不是自选 tab 里的分组按钮）。
    const toggle = page.locator('#vela-tool-vela-widget-panel-dsh-invest--watchlist');
    await expect(toggle).toBeVisible();
    if ((await toggle.getAttribute('aria-pressed')) !== 'true') await toggle.click();

    const rich = page.locator('.dsh-invest-ext-rich [data-testid="watchlist-surface"]');
    await expect(rich).toBeVisible({ timeout: 20_000 });
    // 新表会按当前选中行恢复滚动;先回到顶部,再数两行。
    await rich.locator('tbody').evaluate((element) => { element.scrollTop = 0; });
    await expect(rich.locator('tbody tr')).toHaveCount(2, { timeout: 20_000 });
    await expect(rich.locator('thead')).toContainText(/走势|Trend/);
    await expect(page.locator('body')).toContainText(/Watchlist|自选/);
    await expect(rich).toContainText('BTCUSDT');

    // Vela 面板用宿主 header.slot 放工具栏,body 只留表格;不再叠一条自己的 chrome。
    await expect(rich.locator('[data-testid="watchlist-toolbar"]')).toHaveCount(0);
    await expect(page.locator('[data-testid="watchlist-toolbar"]')).not.toHaveCount(0);
    const tableWidth = await rich.locator('.dsh-invest-watchlist-table').evaluate((element) => element.clientWidth);
    const gridWidth = await rich.getByTestId('watchlist-grid').evaluate((element) => element.getBoundingClientRect().width);
    expect(gridWidth).toBeGreaterThanOrEqual(tableWidth - 4);

    // 专门留一张「投资 tab 侧栏里的自选面板」截图,并在截图前确认面板没有被裁成一条。
    const panelBox = await rich.boundingBox();
    expect(panelBox?.width ?? 0).toBeGreaterThan(320);
    expect(panelBox?.height ?? 0).toBeGreaterThan(260);
    // 等图表首屏行情到位,让截图同时包含「投资 tab + 自选侧栏 + 图表」而不是空白加载态。
    await page.waitForTimeout(2_000);
    await page.screenshot({ path: testInfo.outputPath('us7-invest-watchlist-panel.png'), fullPage: true });

    // 底部手动输入行在投资侧栏里已移除；添加走工具栏 + 的多选弹窗。
    await expect(rich.locator('input[aria-label*="输入代码"], input[aria-label*="Enter a symbol"]')).toHaveCount(0);
    await expect(rich.locator('[data-testid="detail-hint"]')).toHaveCount(0);
    await page.locator('[data-testid="batch-add-button"]:visible').last().click();
    const dialog = page.getByTestId('batch-dialog');
    await expect(dialog).toBeVisible();
    await dialog.getByTestId('batch-input').fill('SOLUSDT');
    const solRow = dialog.locator('.dsh-invest-watchlist-add-row').filter({ hasText: 'SOL' }).first();
    await expect(solRow).toBeVisible({ timeout: 15_000 });
    await solRow.locator('input[type="checkbox"]').check();
    await dialog.getByTestId('batch-submit').click();
    await expect(rich.locator('tbody tr')).toHaveCount(3, { timeout: 20_000 });
    await expect(rowOf(page, 'SOLUSDT')).toBeVisible({ timeout: 20_000 });

    // 点击联动：选 ETH，然后关闭侧栏，图表应切到 ETH。
    await rich.locator('tbody tr').filter({ hasText: 'ETHUSDT' }).first().click();
    await page.waitForTimeout(1_500);
    await expect(page.locator('body')).toContainText(/ETHUSDT\s*1h/, { timeout: 20_000 });
    await expect(page.locator('body')).toContainText(/BINANCE\.HOST/);
    // 详情属于 Vela 的 dockStrip:侧栏 body 里没有,但图表下方有一条 symbol 详情。
    await expect(rich.locator('.dsh-invest-watchlist-detail')).toHaveCount(0);
    const detailStrip = page.locator('.dsh-invest-watchlist-detail-host');
    await expect(detailStrip).toBeVisible();
    await expect(detailStrip.locator('.dsh-invest-watchlist-detail')).toBeVisible();
    await expect(detailStrip).toContainText('ETHUSDT');

    await page.screenshot({ path: testInfo.outputPath('us7-invest-rich-table.png') });
  });
});
