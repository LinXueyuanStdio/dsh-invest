/**
 * 用户故事 S5/S6/S7/S8/S10：下载完成后看任务详情、覆盖、市场、存储，并刷新。
 *
 * 真数据：binance/usdm/BTCUSDT/1h/近 7 天（与 S1 同一窗口，下载很快）。
 *
 * @module e2e/download_historical_data/inspect
 */

import { expect, test } from '@playwright/test';
import { lakeDir, openDownloads, resetDownloads, shot } from './helpers.ts';

test.describe('US 历史数据下载 · 任务完成后的事实面板', () => {
  test('详情/覆盖/市场/存储/刷新', async ({ page }, testInfo) => {
    test.slow();
    await resetDownloads(page);

    // 建一条 7d/1h/BTCUSDT，等 done。
    await page.locator('button[data-action="template-90d"]').click();
    const dialog = page.getByTestId('downloads-new-dialog');
    await dialog.getByTestId('downloads-new-market').selectOption({ label: 'binance · usdm' });
    await dialog.getByRole('button', { name: /近 7 天|Last 7 days/ }).click();
    await dialog.locator('button[data-action="tf-none"]').click();
    await dialog.getByRole('checkbox', { name: /^1h$/ }).check();
    await dialog.locator('button[data-action="selector-list"]').click();
    await dialog.locator('button[data-action="pick-symbols"]').click();
    const picker = page.getByTestId('downloads-symbol-dialog');
    await picker.getByTestId('downloads-symbol-search').fill('BTCUSDT');
    await picker.locator('[data-action="symbol-row"]').filter({ hasText: 'BTCUSDT' }).first().click();
    await picker.locator('button[data-action="symbol-apply"]').click();
    await dialog.getByRole('button', { name: /开始下载|Start download/ }).click();
    const card = page.locator('[data-task-id]').first();
    await expect(card).toContainText('BTCUSDT', { timeout: 30_000 });
    await expect(page.locator('[data-task-id][data-state="done"]')).toHaveCount(1, { timeout: 120_000 });

    // 详情：每序列一行、覆盖段、part/tail、wantedBy。
    await card.locator('button[data-action="detail"]').click();
    const detail = page.getByTestId('downloads-task-detail');
    await expect(detail).toBeVisible();
    await expect(detail.locator('[data-testid="downloads-detail-row"]').first()).toBeVisible();
    await shot(page, testInfo, 's6-detail');
    await detail.locator('button[data-action="detail-close"]').click();
    await expect(detail).toBeHidden();

    // 覆盖：legend 五态、行、居中弹窗、关闭。
    await page.getByTestId('downloads-page').getByRole('tab', { name: /覆盖|Coverage/ }).click();
    await expect(page.getByTestId('downloads-coverage')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId('downloads-coverage-legend')).toContainText(/Downloaded|已下载/);
    const row = page.getByTestId('downloads-coverage-row').first();
    await expect(row).toBeVisible();
    await shot(page, testInfo, 's7-coverage');
    await row.click();
    const modal = page.getByTestId('downloads-coverage-dialog');
    await expect(modal).toBeVisible();
    await expect(modal).toContainText(/parts|分区/i);
    await shot(page, testInfo, 's7-coverage-dialog');
    await modal.locator('button[data-action="coverage-close"]').click();
    await expect(modal).toBeHidden();

    // 市场：至少一行，且有标的数。
    await page.getByTestId('downloads-page').getByRole('tab', { name: /市场|Markets/ }).click();
    await expect(page.getByTestId('downloads-market-row').first()).toBeVisible({ timeout: 20_000 });
    await shot(page, testInfo, 's8-market');

    // 存储：懒加载后六块合计出现。
    await page.getByTestId('downloads-page').getByRole('tab', { name: /存储|Storage/ }).click();
    await expect(page.getByTestId('downloads-storage')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId('downloads-storage-totals')).toBeVisible({ timeout: 20_000 });
    await shot(page, testInfo, 's8-storage');

    // 刷新后仍然有这张卡和覆盖。
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(2_000);
    // 下载页是局部视图，刷新会回到策略页；重新点入口后事实应从同一份意图重建。
    await openDownloads(page);
    await expect(page.locator('[data-task-id]').first()).toContainText('BTCUSDT', { timeout: 20_000 });
    await shot(page, testInfo, 's10-reload');

    // 详情里的暂停/继续/删除：作用在所有成员意图上，删除后数据文件保留。
    await page.locator('[data-task-id]').first().locator('button[data-action="detail"]').click();
    const detail2 = page.getByTestId('downloads-task-detail');
    await expect(detail2).toBeVisible();
    await detail2.locator('button[data-action="delete"]').click();
    await expect(page.locator('[data-task-id]')).toHaveCount(0, { timeout: 20_000 });
    await shot(page, testInfo, 's6-delete');

    // 磁盘：part/tail 存在，没有覆盖旁文件；意图删了，数据还在。
    const fs = await import('node:fs/promises');
    const seriesDir = `${lakeDir()}/binance/usdm/BTCUSDT/trade/1h`;
    const files = await fs.readdir(seriesDir);
    expect(files.some((name) => name.endsWith('.parquet') || name === 'tail.jsonl')).toBe(true);
    expect(files.some((name) => name.endsWith('.meta.json'))).toBe(false);
  });
});
