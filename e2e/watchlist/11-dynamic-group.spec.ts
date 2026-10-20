/**
 * 用户故事 11：动态分组入口与弹窗。
 *
 * 不依赖某个具体模型是否有凭据：弹窗必须打开、必须显示宿主模型目录的**真实结果**
 * 或明确的“没有可用模型”，候选池必须来自真实 Binance 目录/行情。
 * 有模型时，创建动作由 `12-dynamic-create`（手动/可选）覆盖；这里先钉住入口、
 * 弹窗、候选池和空模型态，避免 CI 因无 API key 而红。
 */

import { expect, test } from '@playwright/test';
import { openWatchlist } from './helpers.ts';

test.describe('US-11 动态分组入口', () => {
  test.beforeEach(async ({ page }) => {
    await openWatchlist(page);
  });

  test('分组下拉有新建入口；弹窗显示宿主模型与真实候选池', async ({ page }, testInfo) => {
    const surface = page.getByTestId('watchlist-surface').last();
    await surface.getByTestId('group-select').click();
    const entry = page.getByTestId('group-dynamic-new');
    await expect(entry).toBeVisible();
    await expect(entry).toContainText(/动态|dynamic/i);
    await entry.click();

    const dialog = page.getByTestId('dynamic-dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText(/新建动态分组|New dynamic group/);
    await expect(dialog.getByTestId('dynamic-prompt')).toBeVisible();
    // 数据源是多选：三个公开源都在，默认 Binance。
    await expect(dialog.getByTestId('dynamic-source-binance')).toBeChecked();
    await expect(dialog.getByTestId('dynamic-source-coinbase')).not.toBeChecked();
    await expect(dialog.getByTestId('dynamic-source-hyperliquid')).not.toBeChecked();
    // 数据源带市场类型标签;创建时可选模型/静态覆盖。
    await expect(dialog.getByTestId('dynamic-source-binance').locator('..')).toContainText('SPOT');
    await expect(dialog.getByTestId('dynamic-source-hyperliquid').locator('..')).toContainText('PERP');
    await expect(dialog.getByTestId('dynamic-mode')).toBeVisible();

    const model = dialog.getByTestId('dynamic-model');
    await expect(model).toBeVisible({ timeout: 10_000 });
    const modelOptions = await model.locator('option').count();
    if (modelOptions === 0) {
      await expect(dialog).toContainText(/没有可用模型|No host model available/);
    }
    const pool = dialog.locator('.dsh-invest-watchlist-dynamic-pool');
    await expect(pool).toContainText(/候选池|real candidates/, { timeout: 25_000 });
    // 全市场:Binance 现货不止 300 个;直接读按源计数,避免把「截断」当成全量。
    const counts = await dialog.getByTestId('dynamic-source-counts').innerText();
    const binanceCount = Number(/Binance SPOT (\d+)/.exec(counts)?.[1] ?? '0');
    expect(binanceCount).toBeGreaterThan(300);
    await page.screenshot({ path: testInfo.outputPath('us11-dynamic-dialog.png') });
  });
});
