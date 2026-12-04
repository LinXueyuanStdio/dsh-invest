/**
 * 用户故事 6：导入 10,000 条自选，仍然只渲染一屏。
 *
 * 行为轨迹：更多 → 导入 JSON… → 选一份 10k 文件 → 看到 10000 只
 * → 滚到底 → 搜 TST9999 → 只剩一行。
 */

import { expect, test } from '@playwright/test';
import { openWatchlist, resetWatchlist, surface } from '../../support/watchlist.ts';

test.describe('US-6 一万行长列表', () => {
  test.beforeEach(async ({ page }) => {
    await openWatchlist(page);
    await resetWatchlist(page);
  });

  test('10k 行只渲染可见窗口，搜索仍能命中最后一只', async ({ page }, testInfo) => {
    test.setTimeout(180_000);
    const now = Date.now();
    const document = {
      schemaVersion: 2,
      revision: 1,
      createdAt: now,
      updatedAt: now,
      groups: [{ id: 'g-default', name: '自选', order: 0, createdAt: now }],
      items: Array.from({ length: 10_000 }, (_, index) => ({
        id: `m-tst-${index}`,
        instrumentId: `binance:TST${String(index).padStart(4, '0')}`,
        groupId: 'g-default',
        order: index,
        addedAt: now,
      })),
    };

    const panel = surface(page);
    await panel.getByRole('button', { name: /更多|More/ }).click();
    const chooserPromise = page.waitForEvent('filechooser');
    await page.getByRole('menuitem', { name: /导入 JSON|Import JSON/ }).click();
    const chooser = await chooserPromise;
    await chooser.setFiles({
      name: 'watchlist-10k.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(document)),
    });

    await expect(panel).toContainText(/10000 行|10000 rows/, { timeout: 60_000 });
    const rendered = await page.locator('tbody tr').count();
    expect(rendered).toBeGreaterThan(0);
    expect(rendered).toBeLessThan(60);

    const table = page.locator('tbody');
    await table.evaluate((element) => { element.scrollTop = element.scrollHeight; });
    await expect(page.locator('tbody tr').last()).toContainText('TST9999', { timeout: 20_000 });

    const search = panel.locator('input[aria-label*="搜索代码"], input[aria-label*="Search"]').first();
    await search.fill('TST9999');
    await expect(page.locator('tbody tr')).toHaveCount(1);
    await expect(page.locator('tbody tr')).toContainText('TST9999');

    await page.screenshot({ path: testInfo.outputPath('us6-10k.png') });

    // 收尾：把多出来的 10k 文档清掉，后续/本地再跑仍从空开始。
    await resetWatchlist(page);
  });
});
