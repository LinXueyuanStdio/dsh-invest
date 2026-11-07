/**
 * 用户故事 S3：下载到最新与订阅跟随。
 *
 * @module e2e/download-historical-data/latest-follow
 */

import { expect, test } from '@playwright/test';
import { closeMembers, lakeDir, openDownloads, openFirstMembers, resetDownloads, shot } from './helpers.ts';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

test.describe('US 历史数据下载 · latest/follow', () => {
  test('latest 完成，follow 追平，刷新后仍 live', async ({ page }, testInfo) => {
    test.slow();
    await resetDownloads(page);

    // latest：近 7 天、1h、只下 BTCUSDT。
    await page.locator('button[data-action="template-90d"]').click();
    let dialog = page.getByTestId('downloads-new-dialog');
    await dialog.getByTestId('downloads-new-market').selectOption({ label: 'binance · usdm' });
    await dialog.getByRole('button', { name: /近 7 天|Last 7 days/ }).click();
    await dialog.locator('button[data-action="tf-none"]').click();
    await dialog.getByRole('button', { name: /^1h$/ }).click();
    await dialog.locator('button[data-action="selector-list"]').click();
    await dialog.locator('button[data-action="pick-symbols"]').click();
    let picker = page.getByTestId('downloads-symbol-dialog');
    await picker.getByTestId('downloads-symbol-search').fill('BTCUSDT');
    await picker.locator('[data-action="symbol-row"]').filter({ hasText: 'BTCUSDT' }).first().click();
    await picker.locator('button[data-action="symbol-apply"]').click();
    await dialog.locator('button[data-action="action-latest"]').click();
    await dialog.locator('button[data-action="submit-new"]').click();
    await openFirstMembers(page);
    await expect(page.locator('[data-task-id][data-state="done"]')).toHaveCount(1, { timeout: 120_000 });
    await shot(page, testInfo, 's3-latest');
    await closeMembers(page);

    // follow：同一标的、1h、近 7 天。
    await page.locator('button[data-action="new-download"]').click();
    dialog = page.getByTestId('downloads-new-dialog');
    await dialog.getByTestId('downloads-new-market').selectOption({ label: 'binance · usdm' });
    await dialog.getByRole('button', { name: /近 7 天|Last 7 days/ }).click();
    await dialog.locator('button[data-action="tf-none"]').click();
    await dialog.getByRole('button', { name: /^1h$/ }).click();
    await dialog.locator('button[data-action="selector-list"]').click();
    await dialog.locator('button[data-action="pick-symbols"]').click();
    picker = page.getByTestId('downloads-symbol-dialog');
    await picker.getByTestId('downloads-symbol-search').fill('BTCUSDT');
    await picker.locator('[data-action="symbol-row"]').filter({ hasText: 'BTCUSDT' }).first().click();
    await picker.locator('button[data-action="symbol-apply"]').click();
    await dialog.locator('button[data-action="action-follow"]').click();
    await dialog.locator('button[data-action="submit-new"]').click();
    await openFirstMembers(page);
    await expect(page.locator('[data-task-id]').first()).toContainText('BTCUSDT', { timeout: 30_000 });
    await expect(page.locator('[data-task-id][data-state="live"]')).toHaveCount(1, { timeout: 120_000 });
    await shot(page, testInfo, 's3-follow');

    await page.reload({ waitUntil: 'domcontentloaded' });
    await openDownloads(page);
    await openFirstMembers(page);
    await expect(page.locator('[data-task-id][data-state="live"]')).toHaveCount(1, { timeout: 20_000 });
    await shot(page, testInfo, 's3-reload');

    const intents = JSON.parse(await readFile(join(lakeDir(), '_meta', 'intents.json'), 'utf8')) as { intents: Array<{ target: { kind: string } }> };
    const kinds = intents.intents.map((one) => one.target.kind).sort();
    expect(kinds).toEqual(['follow', 'latest']);
  });
});
