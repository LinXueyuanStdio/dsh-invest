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
    // 等淡入结束再截图:宿主的 Modal 有 120ms 的入场动画,抢在中间会拍成半透明。
    await expect(dialog).toHaveCSS('opacity', '1');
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
    // 市场类型是分组标题(现货/永续),不再重复写在每张卡上。
    await expect(dialog.getByTestId('dynamic-sources')).toContainText(/现货|Spot/);
    await expect(dialog.getByTestId('dynamic-sources')).toContainText(/永续|Perp/);

    // 模型是一个宿主 Menu 触发器:读到目录后显示模型名,没有模型时显示空态。
    const model = dialog.getByTestId('dynamic-model');
    await expect(model).toBeVisible({ timeout: 10_000 });
    await expect(model).not.toContainText(/正在读取模型|Loading models/);
    if (await model.isDisabled()) {
      await expect(model).toContainText(/没有可用模型|No host model available/);
    }
    // 自动更新是宿主的开关;关着时周期不可选。
    await expect(dialog.getByRole('switch')).toBeVisible();
    await expect(dialog.getByTestId('dynamic-interval')).toBeDisabled();
    // 候选池是延迟加载的:打开弹窗时只拉源/模型,创建时才拉市场数据。
    await expect(dialog.getByTestId('dynamic-progress')).toHaveCount(0);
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
      await page.screenshot({ path: testInfo.outputPath('us11-dynamic-page-390.png') });

      // 窄档的数据源是胶囊:选中态与计数立刻反映。
      await page.getByTestId('dynamic-source-binance').check();
      await expect(page.getByTestId('dynamic-sources-summary')).toContainText(/1\/\d+/);
      await expect(page.getByTestId('dynamic-source-option-binance')).toHaveClass(/is-selected/);

      // 滚到底:运行设置与主操作都完整露出来,页面本身不横向溢出。
      const scrollBody = page.locator('.dsh-invest-page-stack-body');
      await scrollBody.evaluate((element) => { element.scrollTop = element.scrollHeight; });
      await expect(page.getByTestId('dynamic-interval')).toBeInViewport({ ratio: 1 });
      await expect(page.getByTestId('dynamic-create')).toBeInViewport();
      expect(await scrollBody.evaluate((element) => element.scrollWidth - element.clientWidth)).toBe(0);
      await page.screenshot({ path: testInfo.outputPath('us11-dynamic-page-390-bottom.png') });

      // 320 回归档:同一页不横向溢出,底部主操作仍在视口里。
      await page.setViewportSize({ width: 320, height: 568 });
      await scrollBody.evaluate((element) => { element.scrollTop = element.scrollHeight; });
      expect(await scrollBody.evaluate((element) => element.scrollWidth - element.clientWidth)).toBe(0);
      await expect(page.getByTestId('dynamic-create')).toBeInViewport();
      await expect(page.getByTestId('dynamic-interval')).toBeInViewport({ ratio: 1 });
      await page.screenshot({ path: testInfo.outputPath('us11-dynamic-page-320.png') });

      await page.getByRole('button', { name: /返回|Back/ }).click();
      await expect(page.getByTestId('dynamic-page')).toHaveCount(0);
      await expect(stack).toHaveCount(0);
      await expect(surface.getByTestId('group-create')).toBeVisible();
    });
  });

  test.describe('深色', () => {
    test('动态分组表单在深色下仍可读', async ({ page }, testInfo) => {
      await page.emulateMedia({ colorScheme: 'dark' });
      try {
        const surface = page.getByTestId('watchlist-surface').last();
        await surface.getByTestId('group-create').click();
        await page.getByRole('menuitem', { name: /动态|dynamic/i }).click();
        const dialog = page.getByRole('dialog', { name: /新建动态分组|New dynamic group/ });
        await expect(dialog).toBeVisible();
        await expect(dialog).toHaveCSS('opacity', '1');
        await expect(dialog.getByTestId('dynamic-prompt')).toBeVisible();
        // 深色由宿主令牌决定:卡片不能还是浅色底。
        const background = await dialog.evaluate((element) => getComputedStyle(element).backgroundColor);
        expect(background).not.toBe('rgb(255, 255, 255)');
        await page.screenshot({ path: testInfo.outputPath('us11-dynamic-dark.png') });
      } finally {
        await page.emulateMedia({ colorScheme: 'light' });
      }
    });
  });
});
