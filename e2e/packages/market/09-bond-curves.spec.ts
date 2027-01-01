import { expect, test } from '@playwright/test';
import { routeDataset } from '../../support/dataset-fixture.ts';
import { openMarket, openMarketTab, skipUnavailableBoards } from '../../support/market.ts';

test('债券曲线图表联动，悬停预览、点选固定和按日比较', async ({ page }, testInfo) => {
  const rows = ['2026-12-23', '2026-12-24', '2026-12-25'].flatMap((date, day) =>
    ['treasury', 'bank_aaa', 'mtn_aaa'].map((curve, i) => {
      const base = 1.2 + day * .01 + i * .15;
      return { date, curve, m3: base, m6: base + .05, y1: base + .1, y3: base + .22, y5: base + .3,
        y7: base + .37, y10: base + .48, y30: i ? null : base + .85 };
    }));
  await routeDataset(page, id => id === 'market:yield-curves' ? { rows } : undefined);
  await openMarket(page);
  const panel = await openMarketTab(page, 'convertible');
  await panel.locator('[data-segment="curve"]').click();
  const section = panel.locator('[data-section="yield-curves"]');
  const table = section.locator('.dsh-invest-market-yield-table');
  const slider = section.getByRole('slider');
  await expect(table.locator('button')).toHaveCount(8);
  await section.screenshot({ path: testInfo.outputPath('bond-curves-fixture.png') });
  await slider.hover({ position: { x: 8, y: 40 } });
  await expect(table.locator('button').first()).toHaveAttribute('aria-pressed', 'true');
  await page.mouse.move(1, 1);
  await expect(slider).toHaveAttribute('aria-valuenow', '7');
  await slider.click({ position: { x: 8, y: 40 } });
  await page.mouse.move(1, 1);
  await expect(slider).toHaveAttribute('aria-valuenow', '1');
  await slider.press('End');
  await expect(table.locator('button').last()).toHaveAttribute('aria-pressed', 'true');
  await table.locator('button').nth(6).click();
  await expect(slider).toHaveAttribute('aria-valuenow', '7');
  const tools = section.locator('.dsh-invest-market-depth-tools button');
  await tools.nth(1).click();
  await slider.press('Home');
  await expect(section.locator('.dsh-invest-market-yield-dates button').first()).toHaveAttribute('aria-pressed', 'true');
  await slider.press('ArrowRight');
  await tools.nth(3).click();
  await expect(slider).toHaveAttribute('aria-valuetext', /2026-12-24.*\+1\.00/);
  await tools.last().click();
  await expect(slider).toHaveAttribute('aria-valuetext', /\+15\.00.*\+30\.00/);
});

test('债券从转债榜切到中债曲线，选择期限并查看历史', async ({ page }, testInfo) => {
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
  const table = section.locator('.dsh-invest-market-yield-table');
  await expect(table.locator('button')).toHaveCount(8);
  await section.screenshot({ path: testInfo.outputPath('bond-curves.png') });
  const longest = chart.locator('.dsh-invest-market-tenors button').last();
  await longest.click();
  await expect(longest).toHaveAttribute('aria-pressed', 'true');
  await expect(section.locator('.dsh-invest-market-depth-readings')).toContainText(/30[Y年]/);
  await section.locator('.dsh-invest-market-depth-tools button').nth(1).click();
  await expect(chart.locator('.dsh-invest-market-yield-range [data-current=true]')).toHaveText(/\d{2}-\d{2}/);
  await expect(chart.locator('circle').first()).toBeVisible();
  await expect(section.locator('.dsh-invest-market-yield-cards > div')).toHaveCount(3);
  await ranking.click();
  await expect(section).toHaveCount(0);
});
