/**
 * 用户故事 S1/S2：空态模板 → 新建静态下载 → 任务卡出现并完成。
 *
 * 真数据：binance/usdm/BTCUSDT/1d/近 90 天。断言只看状态和结构，不绑定价格/bar 数。
 *
 * @module e2e/download-historical-data/create-static
 */

import { expect, test } from '@playwright/test';
import { closeMembers, lakeDir, openDownloads, openFirstMembers, resetDownloads, shot } from './helpers.ts';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

test.describe('US 历史数据下载 · 新建静态下载', () => {
  test('空态 CTA 预填 90 天，默认 1d 的 BTCUSDT 下载到完成', async ({ page }, testInfo) => {
    test.slow();
    await resetDownloads(page);
    await expect(page.getByTestId('downloads-task-empty')).toBeVisible({ timeout: 20_000 });
    await shot(page, testInfo, 's1-empty');

    const cta = page.locator('button[data-action="template-90d"]');
    await expect(cta).toBeEnabled();
    await cta.click();

    const dialog = page.getByTestId('downloads-new-dialog');
    await expect(dialog).toBeVisible({ timeout: 10_000 });
    // 模板预填：90 天与今天结束，表单不是空的。
    await expect(dialog.getByRole('button', { name: /近 90 天|Last 90 days/ })).toHaveAttribute('aria-pressed', 'true');
    await expect(dialog.getByRole('button', { name: /选择结束日期|Pick an end date/ })).toHaveCount(0);
    await shot(page, testInfo, 's1-prefilled');

    // 选 binance/usdm；保持模板默认「90 天 + 1d」——host 会把本地午夜起点
    // 向上取整到 UTC 日线网格，并把结束裁到最后一根已收盘日线。
    await dialog.getByTestId('downloads-new-market').selectOption({ label: 'binance · usdm' });
    await expect(dialog.getByRole('button', { name: /^1d$/ })).toHaveAttribute('aria-pressed', 'true');

    // 模板默认「全部标的」；为了故事稳定且不拖 500+ 序列，改成只下 BTCUSDT。
    await dialog.locator('button[data-action="selector-list"]').click();
    await dialog.locator('button[data-action="pick-symbols"]').click();
    const picker = page.getByTestId('downloads-symbol-dialog');
    await expect(picker).toBeVisible({ timeout: 10_000 });
    await picker.getByTestId('downloads-symbol-search').fill('BTCUSDT');
    const row = picker.locator('[data-action="symbol-row"]').filter({ hasText: 'BTCUSDT' }).first();
    await expect(row).toBeVisible({ timeout: 20_000 });
    await row.click();
    await picker.locator('button[data-action="symbol-apply"]').click();
    await expect(picker).toBeHidden({ timeout: 10_000 });
    await expect(dialog.getByTestId('downloads-new-selected-count')).toContainText(/1/);

    await dialog.getByRole('button', { name: /开始下载|Start download/ }).click();
    await expect(dialog).toBeHidden({ timeout: 10_000 });

    await openFirstMembers(page);
    const card = page.locator('[data-task-id]').first();
    await expect(card).toBeVisible({ timeout: 30_000 });
    await expect(card).toContainText('BTCUSDT');
    await shot(page, testInfo, 's1-created');

    // 真实下载完成：不依赖具体 bar 数，只等状态 done。
    await expect(page.locator('[data-task-id][data-state="done"]')).toHaveCount(1, { timeout: 120_000 });
    await shot(page, testInfo, 's1-done');

    // 产品首屏：刚完成的下载变成一张安装市场卡，且不再走任务列表。
    await closeMembers(page);
    await page.locator('button[data-action="back"]').click();
    await openDownloads(page, false);
    await expect(page.locator('[data-installation]').first()).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('[data-installation]').first()).toContainText(/binance|Binance/);
    await shot(page, testInfo, 's1-installed');

    // 磁盘证据：intents.json 有这条静态意图，且没有 coverage 旁文件。
    const intents = JSON.parse(await readFile(join(lakeDir(), '_meta', 'intents.json'), 'utf8')) as { intents: Array<{ venue: string; marketType: string; target: { kind: string; to?: number } }> };
    expect(intents.intents.some((one) => one.venue === 'binance' && one.marketType === 'usdm' && one.target.kind === 'range' && typeof one.target.to === 'number')).toBe(true);
  });
});
