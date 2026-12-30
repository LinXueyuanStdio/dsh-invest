import { expect, test } from '@playwright/test';
import { openMarket, openMarketTab, skipUnavailableBoards } from '../../support/market.ts';

test('债券从转债榜切到中债曲线，选择期限并查看历史', async ({ page }) => {
  await openMarket(page);
  const panel = await openMarketTab(page, 'convertible');
  const ranking = panel.locator('[data-segment="convertibles"]');
  await expect(ranking).toHaveAttribute('aria-pressed', 'true');
  await panel.locator('[data-segment="curve"]').click();
  const section = panel.locator('[data-section="yield-curves"]');
  const chart = section.locator('.dsh-invest-market-yield-plot');
  await expect(chart.or(section.locator('[role="alert"]'))).toBeVisible({ timeout: 45_000 });
    if (!await chart.count()) {
      await skipUnavailableBoards(section, 'ChinaBond');
      return;
    }
  const longest = chart.locator('button').last();
  await longest.click();
  await expect(longest).toHaveAttribute('aria-pressed', 'true');
  await expect(section.locator('.dsh-invest-market-depth-readings')).toContainText(/30[Y年]/);
  await section.locator('.dsh-invest-market-depth-tools button').nth(1).click();
  await expect(chart).toContainText('→');
  await expect(chart.locator('circle').first()).toBeVisible();
  await expect(section.locator('.dsh-invest-market-yield-cards > div')).toHaveCount(3);
  await ranking.click();
  await expect(section).toHaveCount(0);
});
