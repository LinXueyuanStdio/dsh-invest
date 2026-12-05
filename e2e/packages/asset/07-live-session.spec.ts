/**
 * 用户故事：资产页右上角的「实盘」按钮。
 *
 * 隔离工作区没有已连接的 live 交易所；点击后宿主回 `no-live-accounts`，
 * 页面用宿主弹窗给出可读说明，按钮回到可点状态。
 */

import { expect, test } from '@playwright/test';
import { assetsSurface, openAssets } from './helpers.ts';

test.describe('US-7 资产页实盘入口', () => {
  test('没有已连接的 live 交易所时，点「实盘」给可读说明且不炸页', async ({ page }, testInfo) => {
    test.setTimeout(120_000);
    const errors: string[] = [];
    page.on('pageerror', (error) => { errors.push(error.message); });

    await openAssets(page);
    const surface = assetsSurface(page);
    const button = surface.getByTestId('asset-live-button');
    await expect(button).toBeVisible({ timeout: 20_000 });
    await expect(button).toContainText(/实盘|Live/);
    await expect(button).toHaveAttribute('data-state', 'idle');

    const post = page.waitForResponse((response) =>
      response.url().includes('/trading/live-session') && response.request().method() === 'POST');
    await button.click();
    const response = await post;
    expect(response.status()).toBe(409);
    expect(await response.json()).toMatchObject({ code: 'no-live-accounts' });

    // 打开失败落在宿主弹窗里（portal 到 body），不是页内批注。
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible({ timeout: 20_000 });
    await expect(dialog).toContainText(/打开实盘失败|Failed to open the live session/);
    await expect(dialog).toContainText(/没有已连接的 live 交易所|No live exchange is connected/);
    await expect(surface.getByTestId('asset-live-error')).toHaveCount(0);
    await expect(dialog.getByRole('button', { name: /重试|Retry/ })).toBeVisible();

    // 截图要在状态稳定之后、关闭之前：要证明的是这只弹窗。
    await page.screenshot({ path: testInfo.outputPath('us7-live-dialog.png') });

    // 「关闭」收起说明后按钮仍可点。
    await dialog.getByRole('button', { name: /关闭|Close/ }).last().click();
    await expect(dialog).toHaveCount(0);
    await expect(button).toBeEnabled();
    await expect(errors, errors.join('\n')).toEqual([]);
  });
});
