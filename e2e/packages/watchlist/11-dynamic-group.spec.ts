/**
 * 用户故事 11：动态分组入口与弹窗。
 *
 * 不依赖某个具体模型是否有凭据：弹窗必须打开、必须显示宿主模型目录的**真实结果**
 * 或明确的“没有可用模型”，候选池必须来自真实 Binance 目录/行情。
 * 有模型时，创建动作由 `12-dynamic-create`（手动/可选）覆盖；这里先钉住入口、
 * 弹窗、候选池和空模型态，避免 CI 因无 API key 而红。
 */

import { expect, test } from '@playwright/test';
import { openWatchlist } from '../../support/watchlist.ts';

test.describe('US-11 动态分组入口', () => {
  test.beforeEach(async ({ page }) => {
    await openWatchlist(page);
  });

  test('分组 tablist 的 + 菜单有新建入口；弹窗显示宿主模型与真实候选池', async ({ page }, testInfo) => {
    const surface = page.getByTestId('watchlist-surface').last();
    await surface.getByTestId('group-create').click();
    const entry = page.getByRole('menuitem', { name: /动态|dynamic/i });
    await expect(entry).toBeVisible();
    await expect(entry).toContainText(/动态|dynamic/i);
    await entry.click();

    const dialog = page.getByRole('dialog', { name: /新建动态分组|New dynamic group/ });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByTestId('dynamic-prompt')).toBeVisible();
    // 数据源是多选：三个公开源都在，Binance 可被选成唯一来源。
    const binance = dialog.getByTestId('dynamic-source-binance');
    await expect(binance).toHaveCount(1);
    if (!(await binance.isChecked())) await binance.check();
    await expect(binance).toBeChecked();
    // 多选有已选摘要与全选/清空,勾选即时反映在计数与卡片状态上。
    await expect(dialog.getByTestId('dynamic-sources-summary')).toContainText(/1\/\d+/);
    await expect(dialog.getByTestId('dynamic-sources-all')).toBeVisible();
    await expect(dialog.getByTestId('dynamic-sources-clear')).toBeEnabled();
    await expect(dialog.getByTestId('dynamic-source-option-binance'))
      .toHaveClass(/is-selected/);
    // 可见源由宿主注册表决定；只要求 Binance 在、且可以选成唯一来源。
    await expect(dialog.getByTestId('dynamic-sources').locator('input[type="checkbox"]').first())
      .toBeAttached();
    // 数据源带市场类型标签;创建时可选模型/静态覆盖。
    await expect(dialog.getByTestId('dynamic-source-binance').locator('..')).toContainText('SPOT');

    const model = dialog.getByTestId('dynamic-model');
    await expect(model).toBeVisible({ timeout: 10_000 });
    const modelOptions = await model.locator('option').count();
    if (modelOptions === 0) {
      await expect(dialog).toContainText(/没有可用模型|No host model available/);
    }
    // 候选池是延迟加载的:打开弹窗时只拉源/模型,创建时才拉市场数据。
    await expect(dialog.locator('.dsh-invest-watchlist-dynamic-pool'))
      .toContainText(/创建时拉取|loaded when you create/);
    await page.screenshot({ path: testInfo.outputPath('us11-dynamic-dialog.png') });
  });

  test.describe('390 窄屏', () => {
    test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

    test('新建动态分组是页面栈的一页,返回后退回自选', async ({ page }, testInfo) => {
      const surface = page.getByTestId('watchlist-surface').last();
      await surface.getByTestId('group-create').click();
      await page.getByRole('menuitem', { name: /动态|dynamic/i }).click();

      const stack = page.locator('[data-dsh-invest-page-stack]');
      await expect(stack).toBeVisible();
      await expect(stack).toHaveAttribute('aria-label', /新建动态分组|New dynamic group/);
      await expect(page.getByTestId('dynamic-page')).toBeVisible();
      await expect(page.getByTestId('dynamic-prompt')).toBeVisible();
      await expect(page.getByTestId('dynamic-sources-summary')).toContainText(/0\/\d+/);
      await expect(page.getByTestId('dynamic-sources-all')).toBeVisible();
      // 窄屏不再出宿主 Modal。
      await expect(page.getByRole('dialog')).toHaveCount(0);
      // 入场动画结束再截图,否则 120ms 的淡入会把底页内容透出来。
      await expect(stack).toHaveCSS('opacity', '1');
      await page.screenshot({ path: testInfo.outputPath('us11-dynamic-page-390.png'), fullPage: true });

      // 320 回归档:同一页不横向溢出,底部主操作仍在视口里。
      await page.setViewportSize({ width: 320, height: 568 });
      await expect
        .poll(() => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth))
        .toBe(0);
      await expect(page.getByTestId('dynamic-create')).toBeInViewport();
      await page.screenshot({ path: testInfo.outputPath('us11-dynamic-page-320.png'), fullPage: true });

      await page.getByRole('button', { name: /返回|Back/ }).click();
      await expect(page.getByTestId('dynamic-page')).toHaveCount(0);
      await expect(stack).toHaveCount(0);
      await expect(surface.getByTestId('group-create')).toBeVisible();
    });
  });
});
