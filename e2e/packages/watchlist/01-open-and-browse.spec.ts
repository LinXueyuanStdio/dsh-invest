/**
 * 用户故事 1：第一次打开自选，看到真实行情和迷你走势。
 *
 * 行为轨迹：打开 DSH 首页 → 展开右侧栏 → 打开“自选股” → 输入 BTCUSDT/ETHUSDT
 * → 点添加 → 看最新价、涨跌幅、走势 → 点一行看概览。
 */

import { expect, test } from '@playwright/test';
import { addSymbol, openWatchlist, resetWatchlist, surface } from '../../support/watchlist.ts';

test.describe('US-1 打开自选并浏览行情', () => {
  test.beforeEach(async ({ page }) => {
    await openWatchlist(page);
    await resetWatchlist(page);
  });

  test('从空白到两只行情：价格、涨跌幅、走势、概览都是真的', async ({ page }, testInfo) => {
    const panel = surface(page);
    await expect(panel).toContainText(/自选为空|watchlist is empty/i);

    await addSymbol(page, 'BTCUSDT');
    await addSymbol(page, 'ETHUSDT');

    await expect(page.locator('tbody tr')).toHaveCount(2);
    // 表格必须占满自己的滚动视口,不能在右侧留下未使用的空白。
    const tableWidth = await panel.locator('.dsh-invest-watchlist-table').evaluate((element) => element.clientWidth);
    const gridWidth = await panel.getByTestId('watchlist-grid').evaluate((element) => element.getBoundingClientRect().width);
    expect(gridWidth).toBeGreaterThanOrEqual(tableWidth - 4);
    await expect(page.locator('thead')).toContainText(/走势|Trend/);
    await expect(page.locator('thead')).toContainText(/最新价|Last/);
    await expect(page.locator('thead')).toContainText(/24H/);

    const btc = page.locator('tbody tr').filter({ hasText: 'BTCUSDT' }).first();
    // 真实 Binance 行情：只断言形状/格式，不绑定某一刻的价格。
    await expect(btc).toContainText(/[\d,]+\.[\d]{2}/);
    await expect(btc).toContainText(/[+-]\d+\.\d{2}%/);
    await expect(btc).toContainText('BINANCE');

    // 走势是真正的 SVG 面积图，不是空白单元格。
    const sparkCells = await page.locator('tbody td').evaluateAll((cells) =>
      cells.filter((cell) => getComputedStyle(cell).backgroundImage.includes('svg')).length);
    expect(sparkCells).toBeGreaterThanOrEqual(2);

    await expect(panel).toContainText(/实时|Live/);
    await expect(panel).toContainText('BINANCE');
    await expect(panel).toContainText(/2 行|2 rows/);

    // 点行 → 概览显示前收/开/高/低/量/额，且没有伪造盘口。
    await btc.click();
    // 选中行不能把 spark 的 background-image 清掉(行背景只能用 background-color)。
    const selectedSpark = await btc.evaluate((row) =>
      [...row.querySelectorAll('td')].some((cell) => getComputedStyle(cell).backgroundImage.includes('svg')));
    expect(selectedSpark).toBe(true);
    await expect(panel).toContainText(/概览|Overview/);
    await expect(panel).toContainText(/前收|Prev/);
    await expect(panel).toContainText(/[\d,]+\.[\d]{2}/);
    await expect(panel).toContainText(/成交量|Volume/);
    await expect(panel).not.toContainText(/盘口|Order book/);

    await page.screenshot({ path: testInfo.outputPath('us1-market.png') });
  });
});
