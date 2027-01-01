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
  await routeDataset(page, id => {
    if (id === 'market:yield-curves') return { rows };
    if (id === 'market:convertible-ranking') return {
      rows: Array.from({ length: 10 }, (_, i) => ({
        code: String(111012 + i), name: '转债 ' + (i + 1), price: 121 - i, changePct: 3 - i, amount: (10 - i) * 1e8,
      })),
    };
  }, {
    'market:yield-curves': 'chinabond:yield-curve',
    'market:convertible-ranking': 'sina:convertibles',
  });
  await openMarket(page);
  const panel = await openMarketTab(page, 'convertible');
  const ranking = panel.locator('[data-section="convertibles"]');
  const section = panel.locator('[data-section="yield-curves"]');
  const table = section.locator('.dsh-invest-market-yield-table');
  const slider = section.getByRole('slider');
  await expect(slider).toBeInViewport();
  await expect(ranking.locator('[data-module="cb-amount"]')).toBeInViewport();
  await expect(ranking.locator('[data-module="cb-amount"] .dsh-invest-market-card-head [data-source]'))
    .toHaveText(/新浪财经|Sina Finance/);
  await expect(section.locator('.dsh-invest-market-section-head [data-source]')).toHaveText(/中债|ChinaBond/);
  const insets = await panel.locator('.dsh-invest-market-section-title').evaluateAll(titles =>
    titles.map(title => title.getBoundingClientRect().left - title.closest('section')!.getBoundingClientRect().left));
  expect(insets).toHaveLength(2);
  expect(insets[0]).toBeGreaterThan(0);
  expect(insets[1]).toBeCloseTo(insets[0]!, 0);
  await page.screenshot({ path: testInfo.outputPath('bond-page.png') });
  const toggle = section.locator('.dsh-invest-market-yield-axis > button');
  if (await toggle.isVisible()) {
    await expect(table).toBeHidden();
    await toggle.click();
  }
  await expect(table).toBeVisible();
  await expect(table.locator('button')).toHaveCount(8);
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
  if (await toggle.isVisible()) await toggle.click();
  const rankings = ranking.locator('.dsh-invest-market-segments button');
  if (await rankings.first().isVisible()) await rankings.nth(1).click();
  await expect(ranking.locator('[data-module="cb-gainers"]')).toBeVisible();
  await expect(slider).toHaveAttribute('aria-valuetext', /2026-12-24.*\+15\.00.*\+30\.00/);
});

test('债券同时展示转债榜和中债曲线，选择期限并查看历史', async ({ page }, testInfo) => {
  await openMarket(page);
  const panel = await openMarketTab(page, 'convertible');
  const ranking = panel.locator('[data-section="convertibles"]');
  await expect(ranking).toBeVisible();
  const section = panel.locator('[data-section="yield-curves"]');
  const chart = section.locator('.dsh-invest-market-yield-plot');
  await expect(chart.or(section.locator('[role="alert"]'))).toBeVisible({ timeout: 45_000 });
  if (!await chart.count()) {
    await skipUnavailableBoards(section, 'ChinaBond');
    return;
  }
  const table = section.locator('.dsh-invest-market-yield-table');
  await expect(table.locator('button')).toHaveCount(8);
  await page.screenshot({ path: testInfo.outputPath('bond-curves.png') });
  const longest = chart.locator('.dsh-invest-market-tenors button').last();
  await longest.click();
  await expect(longest).toHaveAttribute('aria-pressed', 'true');
  await expect(section.locator('.dsh-invest-market-depth-readings')).toContainText(/30[Y年]/);
  await section.locator('.dsh-invest-market-depth-tools button').nth(1).click();
  await expect(chart.locator('.dsh-invest-market-yield-range [data-current=true]')).toHaveText(/\d{2}-\d{2}/);
  await expect(chart.locator('circle').first()).toBeVisible();
  await expect(section.locator('.dsh-invest-market-yield-cards > div')).toHaveCount(3);
  await expect(ranking).toBeVisible();
});
