/**
 * 产品首屏：本地模拟盘安装状态，不再等旧下载任务全量解析。
 *
 * @module e2e/download-historical-data/installations
 */

import { expect, test } from '@playwright/test';
import { openDownloads, shot } from './helpers.ts';

test.describe('US 本地模拟盘安装 · 首屏', () => {
  test('进入安装页直接看到市场卡，详情按需展开', async ({ page }, testInfo) => {
    test.slow();
    await openDownloads(page, false);
    await expect(page.getByText(/Local paper|本地模拟盘/).first()).toBeVisible({ timeout: 20_000 });

    // 执行器 id：mode 在最外层，paper 按 marketType 拆；旧粗 id 不再出现。
    const response = await page.request.get(new URL('/dsh-invest/trading/executors', page.url()).toString());
    expect(response.ok()).toBe(true);
    const { executors } = await response.json() as { executors: Array<{ id: string; mode?: string }> };
    const ids = executors.map((executor) => executor.id);
    expect(ids).toContain('live:binance:spot');
    expect(ids).toContain('testnet:binance:usdm');
    expect(ids).toContain('live:binance:coinm');
    expect(ids).toContain('testnet:binance:coinm');
    expect(ids.some((id) => id.startsWith('paper:binance:'))).toBe(true);
    expect(ids).not.toContain('paper');
    expect(ids).not.toContain('binance');
    expect(ids).not.toContain('binancefutures');
    // 隔离环境没有历史 Intent：空态也必须先出现，证明首屏不再等 series。
    await expect(page.getByTestId('downloads-page')).toBeVisible({ timeout: 20_000 });
    // 首屏不画旧的下载任务 tab；那是高级维护。
    await expect(page.getByTestId('downloads-page').getByRole('tab')).toHaveCount(0);
    await shot(page, testInfo, 's1-installations');
    const install = page.getByRole('button', { name: /Install market|安装市场/ }).first();
    if (await install.isVisible().catch(() => false)) {
      await install.click();
      await expect(page.getByTestId('downloads-new-dialog')).toBeVisible({ timeout: 10_000 });
      await page.getByTestId('downloads-new-dialog').getByRole('button', { name: /Cancel|取消/ }).click();
    }

    const manage = page.locator('[data-installation] button').first();
    if (await manage.isVisible().catch(() => false)) {
      await manage.click();
      await expect(page.getByTestId('downloads-installation-detail')).toBeVisible({ timeout: 10_000 });
      await shot(page, testInfo, 's1-installation-detail');
      await page.locator('button[data-action="installation-close"]').click();
    }
  });
});
