/**
 * 用户故事 3：分析一只票 —— 表头排序、列显隐、详情 tab。
 *
 * 行为轨迹：加三只 → 点“涨跌幅”表头（降序）→ 再点（升序）→ 打开列菜单
 * → 关掉/打开“走势” → 选中一行 → 概览/分时/派生。
 */

import { expect, test } from '@playwright/test';
import {
  addSymbol,
  openWatchlist,
  resetWatchlist,
  rowTexts,
  setColumn,
  surface,
} from '../../support/watchlist.ts';

test.describe('US-3 排序、列与详情', () => {
  test.beforeEach(async ({ page }) => {
    await openWatchlist(page);
    await resetWatchlist(page);
  });

  test('表头是唯一排序入口；列菜单真的改变列；详情不再假装日 K', async ({ page }, testInfo) => {
    await addSymbol(page, 'BTCUSDT');
    await addSymbol(page, 'ETHUSDT');
    await addSymbol(page, 'SOLUSDT');

    const pctHeader = page.locator('thead th[data-column-id="dsh-invest-watchlist:pct"]');
    await pctHeader.click();
    await expect(pctHeader).toHaveAttribute('aria-sort', 'descending');
    const descending = await rowTexts(page);
    await pctHeader.click();
    await expect(pctHeader).toHaveAttribute('aria-sort', 'ascending');
    const ascending = await rowTexts(page);
    expect(ascending.join('\n')).not.toBe(descending.join('\n'));

    await setColumn(page, /走势|Trend/, false);
    await expect(page.locator('thead')).not.toContainText(/走势|Trend/);
    await setColumn(page, /走势|Trend/, true);
    await expect(page.locator('thead')).toContainText(/走势|Trend/);

    await page.locator('tbody tr').first().click();
    const panel = surface(page);
    await expect(panel).toContainText(/概览|Overview/);
    await panel.getByRole('button', { name: /分时|Intraday/ }).last().click();
    await expect(panel.locator('svg')).not.toHaveCount(0);
    await panel.getByRole('button', { name: /派生|Derived/ }).last().click();
    await expect(panel).toContainText(/48 根 1 分钟|48 one-minute/);
    await expect(panel).not.toContainText(/盘口|Order book/);

    await page.screenshot({ path: testInfo.outputPath('us3-detail.png') });
  });
});
