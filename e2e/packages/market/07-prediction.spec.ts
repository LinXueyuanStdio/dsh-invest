import { expect, test } from '@playwright/test';
import { openMarket, openMarketTab, skipUnavailableBoards } from '../../support/market.ts';

test('预测市场按平台浏览、切换排序并打开结果详情', async ({ page }, testInfo) => {
  const root = await openMarket(page);
  const panel = await openMarketTab(page, 'prediction');
  const poly = panel.locator('[data-section="prediction-polymarket"]');
  const first = poly.locator('.dsh-invest-market-outcome').first();
  await expect(poly).toBeVisible();
  await expect(first.or(poly.locator('[role="alert"]')).first()).toBeVisible({ timeout: 45_000 });
  if (!await first.count()) await skipUnavailableBoards(poly, 'Polymarket');
  await expect(first).toContainText('%');
  await expect(panel.locator('.dsh-invest-market-loading')).toHaveCount(0);
  await root.screenshot({ path: testInfo.outputPath('sidebar.png') });
  await page.getByRole('button', { name: /^(Fullscreen|全屏)$/u }).first().click();
  await expect(root).toHaveAttribute('data-category', 'prediction');
  await poly.locator('.dsh-invest-market-segment').nth(1).click();
  await expect(poly.locator('.dsh-invest-market-segment').nth(1)).toHaveAttribute('aria-pressed', 'true');
  // 宽栏首次展开，宿主会短暂展示悬浮导航。
  await expect(page.locator('.dsh-invest-app[data-nav-autohide="true"]:visible').last())
    .toHaveAttribute('data-nav-revealed', 'false', { timeout: 10_000 });
  await expect(page.locator('.dsh-invest-nav:visible').last()).toHaveCSS('opacity', '0');
  await root.screenshot({ path: testInfo.outputPath('wide.png') });
  const tokenBoard = panel.locator('[data-section="prediction-fortytwo"]');
  const expand = tokenBoard.locator('button[aria-expanded]').first();
  if (await expand.count()) {
    await expand.click();
    await expect(expand).toHaveAttribute('aria-expanded', 'true');
    await expect(tokenBoard.locator('.dsh-invest-market-outcome').first()).toContainText('USDT');
    await tokenBoard.screenshot({ path: testInfo.outputPath('tokens.png') });
    await expand.click();
  }
  await first.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('instrument-detail-back').last()).toBeVisible();
  await page.getByTestId('instrument-detail-back').last().click();
  await expect(first).toBeVisible();
  await root.evaluate((element) => { element.scrollTop = 0; });
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  for (const width of [780, 390]) {
    await page.setViewportSize({ width, height: 920 });
    await expect(root.locator('[role="tab"][aria-selected="true"]')).toBeInViewport({ ratio: 0.99 });
    await expect(first).toBeVisible();
    expect(await panel.evaluate((node) => node.scrollWidth <= node.clientWidth + 1)).toBe(true);
    await root.screenshot({ path: testInfo.outputPath(`prediction-${width}.png`) });
  }
});
