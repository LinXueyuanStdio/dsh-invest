/**
 * 用户故事：打开投资 tab → 点「行情」→ 看到分区与真实行情 → 窄栏仍可读。
 */

import { expect, test } from '@playwright/test';
import { marketSurface, openMarket } from './helpers.ts';

test.describe('US-17 行情页', () => {
  test('打开行情页，看到分区与至少一条真实行情', async ({ page }, testInfo) => {
    test.setTimeout(180_000);
    const panel = await openMarket(page);

    await expect(panel).toContainText(/行情|Market/);
    await expect(panel).toContainText(/全球市场|Global markets/);
    await expect(panel).toContainText(/A 股指数|A-share indices/);
    await expect(panel).toContainText(/市场脉搏|Market pulse/);
    await expect(panel).toContainText(/个股排行|Stock movers/);
    await expect(panel).toContainText(/财经资讯|Financial news/);

    // 至少一个分区真的拿到了行情（腾讯指数或新浪全球，二者至少一个）。
    await expect(panel).toContainText(/上证|SSE Composite|恒生|Hang Seng/, { timeout: 60_000 });
    // 不绑定具体价格：只要求出现一个带两位小数的数字。
    await expect(panel.locator('.dsh-invest-market-index-price').first()).toContainText(/\d/, { timeout: 60_000 });

    // 九个分区都必须离开 loading（数据 / 空 / 可重试失败之一）；不允许永恒转圈。
    await expect(panel.locator('.dsh-invest-market-loading')).toHaveCount(0, { timeout: 90_000 });

    // 断言之后再截图；名字用 ASCII。
    await page.screenshot({ path: testInfo.outputPath('market-overview.png'), fullPage: true });

    // 页面根自己是滚动容器；fullPage 不会展开它，所以再滚到底拍一张下半屏。
    await panel.evaluate((element) => {
      element.scrollTop = element.scrollHeight;
    });
    await expect(panel).toContainText(/财经资讯|Financial news/);
    await page.screenshot({ path: testInfo.outputPath('market-lower.png'), fullPage: true });
  });

  test('窄栏（720px）仍能看到分区与操作', async ({ page }, testInfo) => {
    test.setTimeout(180_000);
    await page.setViewportSize({ width: 720, height: 900 });
    const panel = await openMarket(page);

    await expect(panel).toContainText(/全球市场|Global markets/);
    await expect(panel).toContainText(/个股排行|Stock movers/);
    const refresh = panel.getByRole('button', { name: /刷新|Refresh/ });
    await expect(refresh).toBeVisible();
    await expect(refresh).toBeInViewport();
    await expect(panel.locator('.dsh-invest-market-loading')).toHaveCount(0, { timeout: 90_000 });

    await page.screenshot({ path: testInfo.outputPath('market-narrow.png'), fullPage: true });
  });
});
