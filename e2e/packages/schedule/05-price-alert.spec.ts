/**
 * 价格预警：空态 → 新建 → 假行情穿线 → 状态/命中 → 暂停。
 *
 * e2e 隔离 DSH 用 `DSH_E2E_PRICE_ALERT=1` 注入 schedule 包内的假行情面：
 * read 播种 99，订阅后 400ms 发一根 101 的收盘 bar 穿过 100。
 *
 * @module e2e/packages/schedule/05-price-alert
 */

import { expect, test } from '@playwright/test';
import {
  openPriceAlert,
  openPriceAlertEditor,
  openPriceAlerts,
  priceAlertDetailSurface,
  priceAlertSurface,
  resetOwnPriceAlerts,
  savePriceAlert,
  unique,
} from './helpers.ts';

test.describe('US-93 价格预警:建一条、等穿线、看命中', () => {
  test('空态 → 新建 → 命中 → 暂停', async ({ page }, testInfo) => {
    test.setTimeout(180_000);
    await openPriceAlerts(page);
    await resetOwnPriceAlerts(page);
    await page.reload();
    await openPriceAlerts(page);

    const empty = page.getByTestId('price-alert-empty');
    await expect(empty).toBeVisible({ timeout: 20_000 });
    await page.waitForTimeout(400);
    await page.screenshot({ path: testInfo.outputPath('price-alert-empty.png'), fullPage: true });

    const title = unique('Price alert');
    const editor = await openPriceAlertEditor(page);
    // symbol picker 用核心 `dsh-invest` 命名空间，不能把 schedule 的 t 传进去。
    await editor.getByRole('button', { name: /^(Pick|选择)$/ }).click();
    await expect(page.getByPlaceholder(/Search by pair or name|按交易对或名称搜索/)).toBeVisible({ timeout: 5_000 });
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
    await page.screenshot({ path: testInfo.outputPath('price-alert-picker.png'), fullPage: true });
    await savePriceAlert(page, {
      title,
      ticker: 'BTCUSDT',
      level: '100',
      timeframe: '1m',
      delivery: 'inbox',
    });

    const surface = priceAlertSurface(page);
    const row = surface.locator('[data-testid="price-alert-row"]', { hasText: title }).first();
    await expect(row).toBeVisible({ timeout: 20_000 });
    await expect(row).toContainText(/Active|运行中/, { timeout: 20_000 });
    /*
     * 命中在 400ms 后由假源发出。列表行能重新渲染成「最近触发 101」必须是 mux
     * alerts 推送（或 10 秒轮询）；5 秒内出现就证明确实走了推送。
     */
    await expect(row).toContainText(/(Last hit|最近触发)\s*101/, { timeout: 5_000 });
    // 全局 outbox：命中后 core 的 toast host 在右下角弹「行情预警」。
    const toast = page.locator('.dsh-invest-toast').filter({ hasText: /BTCUSDT|Cross above|向上突破/ }).first();
    await expect(toast).toBeVisible({ timeout: 5_000 });
    await page.waitForTimeout(450);
    await page.screenshot({ path: testInfo.outputPath('price-alert-list.png'), fullPage: true });
    await page.screenshot({ path: testInfo.outputPath('price-alert-toast.png'), fullPage: true });

    const detail = await openPriceAlert(page, title);
    await expect(detail.getByTestId('price-alert-hit').first()).toContainText('101', { timeout: 5_000 });
    await page.waitForTimeout(450);
    await page.screenshot({ path: testInfo.outputPath('price-alert-detail.png'), fullPage: true });

    await detail.getByTestId('price-alert-toggle').click();
    await expect(priceAlertDetailSurface(page)).toContainText(/Paused|已暂停/, { timeout: 20_000 });
  });
});
