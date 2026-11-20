/**
 * 临时探针：给 ETF 页与 ETF 详情页拍版式截图，用于设计评审。
 * 不进 CI（完成后删除）。
 *
 * @module e2e/market/91-etf-design
 */

import { expect, test } from '@playwright/test';
import { openMarket, openMarketTab, waitForRows } from './helpers.ts';

test.describe('ETF 版式探针', () => {
  test('ETF 榜单 / 概况 / 详情页', async ({ page }, testInfo) => {
    test.setTimeout(240_000);
    const panel = await openMarket(page);
    const etf = await openMarketTab(page, 'etf');
    const gotRows = await waitForRows(page, etf);
    await page.waitForTimeout(1200);
    await page.screenshot({ path: testInfo.outputPath('etf-full-light.png'), fullPage: true });
    await etf.screenshot({ path: testInfo.outputPath('etf-panel-light.png') });
    testInfo.annotations.push({ type: 'rows', description: String(gotRows) });

    // 窄栏
    await page.setViewportSize({ width: 420, height: 900 });
    await page.waitForTimeout(600);
    await page.screenshot({ path: testInfo.outputPath('etf-narrow-light.png'), fullPage: true });

    // 深色
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.waitForTimeout(600);
    await page.screenshot({ path: testInfo.outputPath('etf-full-dark.png'), fullPage: true });

    await page.emulateMedia({ colorScheme: 'light' });
    const first = etf.locator('.dsh-invest-market-row.is-clickable').first();
    if (await first.count() === 0) {
      test.skip(true, 'ETF 榜单没有可点的行');
    }
    await first.click();
    const detail = page.getByTestId('instrument-detail-page').last();
    await expect(detail).toBeVisible({ timeout: 20_000 });
    await page.waitForTimeout(2500);
    await page.screenshot({ path: testInfo.outputPath('etf-detail-light.png'), fullPage: true });

    const tabIds = [
      'core:depth',
      'market:etf-holdings',
      'market:fund-flow',
      'market:sectors',
      'core:profile',
      'core:news',
    ];
    for (const id of tabIds) {
      const tab = page.getByTestId(`instrument-detail-tab-${id}`).last();
      if (await tab.count() === 0) continue;
      await tab.click();
      await page.waitForTimeout(1800);
      await page.screenshot({ path: testInfo.outputPath(`etf-detail-${id.replaceAll(':', '-')}.png`), fullPage: true });
    }

    await page.emulateMedia({ colorScheme: 'dark' });
    await page.waitForTimeout(500);
    await page.screenshot({ path: testInfo.outputPath('etf-detail-dark.png'), fullPage: true });
  });
});
