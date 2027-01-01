import { expect, test } from '@playwright/test';
import { routeDataset } from '../../support/dataset-fixture.ts';
import { openMarket, openMarketTab } from '../../support/market.ts';
import { restorePreferences, useChinese } from '../../support/watchlist.ts';

test('行情设置整理长列表，切换窄屏后仍能找到隐藏卡片', async ({ page }, info) => {
  await openMarket(page);
  const global = await openMarketTab(page, 'global');
  await global.getByTestId('market-customize').click();
  const dialog = page.getByTestId('market-settings-dialog');
  await expect(dialog).toBeVisible();
  const rows = dialog.locator('[data-settings-row]');
  const row = (id: string) => dialog.locator(`[data-settings-row="global.${id}"]`);
  const first = row('cross-asset');
  const grip = first.getByRole('button', { name: /Drag|拖动/ });
  await first.getByRole('switch').click();
  await expect(first.getByRole('switch')).not.toBeChecked();
  await page.screenshot({ path: info.outputPath('layout-wide.png'), animations: 'disabled' });
  await grip.dragTo(rows.nth(2));
  await expect(rows.nth(2)).toHaveAttribute('data-settings-row', 'global.cross-asset');
  await expect(first.getByRole('switch')).not.toBeChecked();
  await grip.click();
  const top = page.getByRole('menuitem', { name: /Move to top|移到顶部/ });
  await expect(top).toBeVisible();
  await page.screenshot({ path: info.outputPath('layout-move.png'), animations: 'disabled' });
  await top.click();
  await expect(rows.first()).toHaveAttribute('data-settings-row', 'global.cross-asset');
  const search = dialog.getByRole('searchbox');
  await search.fill('missing_card');
  await expect(dialog.getByRole('status')).toHaveText(/No matching|没有匹配/);
  await dialog.getByRole('button', { name: /Clear filters|清除筛选/ }).click();
  await expect(rows).toHaveCount(31);
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.setViewportSize({ width: 390, height: 740 });
  await expect.poll(() => dialog.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  await page.screenshot({ path: info.outputPath('layout-narrow.png'), animations: 'disabled' });
  await dialog.getByRole('button', { name: /Hidden only|仅看隐藏/ }).click();
  await expect(rows).toHaveCount(1);
  await first.getByRole('switch').click();
  await expect(dialog.getByRole('status')).toHaveText(/No hidden|没有隐藏/);
  await dialog.getByRole('button', { name: /Done|完成/ }).click();
  await expect(dialog).toHaveCount(0);
  await expect(global.locator('[data-module-slot="global.cross-asset"]')).toBeVisible();
});

test('A 股涨跌家数与成交额独立排序和显隐', async ({ page }, info) => {
  await routeDataset(page, id => {
    if (id === 'market:breadth') return { rising: 2671, falling: 2140, flat: 85 };
    if (id === 'market:turnover') return {
      points: [1.12, 1.27, 1.18, 1.32, 1.29].map((amount, i) => ({ date: '2026-11-' + (16 + i), amount: amount * 1e12 })),
    };
    return undefined;
  });
  await openMarket(page);
  await page.getByRole('button', { name: /^(Fullscreen|全屏)$/u }).first().click();
  await page.setViewportSize({ width: 1440, height: 940 });
  const panel = await openMarketTab(page, 'a-share');
  const breadth = panel.locator('[data-module-slot="a-share.breadth"]');
  const turnover = panel.locator('[data-module-slot="a-share.turnover"]');
  await expect(breadth).toContainText(/2,?671/);
  await expect(turnover).toContainText('1.29');
  await page.screenshot({ path: info.outputPath('a-share-wide.png'), animations: 'disabled' });
  await turnover.locator('.dsh-invest-market-module-handle').click();
  const dialog = page.getByTestId('market-settings-dialog');
  const row = (id: string) => dialog.locator(`[data-settings-row="a-share.${id}"]`);
  await row('turnover').getByRole('button').dragTo(row('breadth'));
  await expect(turnover).toHaveCSS('order', '1');
  await expect(breadth).toHaveCSS('order', '2');
  await row('breadth').getByRole('switch').click();
  await expect(breadth).toHaveCount(0);
  await expect(turnover).toBeVisible();
  await row('breadth').getByRole('switch').click();
  await row('turnover').getByRole('switch').click();
  await expect(turnover).toHaveCount(0);
  await expect(breadth).toBeVisible();
  await row('turnover').getByRole('switch').click();
  await page.getByTestId('market-settings-close').click();
  await page.setViewportSize({ width: 390, height: 940 });
  await expect(turnover).toContainText('1.29');
  await expect(breadth).toContainText(/2,?671/);
  await turnover.evaluate(node => node.scrollIntoView({ block: 'center' }));
  await expect(turnover).toBeInViewport({ ratio: 1 });
  await expect(breadth).toBeInViewport({ ratio: 1 });
  await page.screenshot({ path: info.outputPath('a-share-narrow.png'), animations: 'disabled' });
});

test.describe('触屏', () => {
  test.use({ hasTouch: true });
  test('行情设置从卡片直接定位，关闭全部 ETF 榜单后仍能恢复', async ({ page }, info) => {
    await openMarket(page);
    await useChinese(page);
    try {
      const global = await openMarketTab(page, 'global');
      const dialog = page.getByTestId('market-settings-dialog');
      await global.locator('[data-module-slot="global.indices"] .dsh-invest-market-module-handle').tap();
      const selected = dialog.locator('[data-settings-row="global.indices"]');
      await expect(selected).toBeInViewport({ ratio: 1 });
      await expect(selected.getByRole('button')).toBeFocused();
      await page.setViewportSize({ width: 390, height: 740 });
      await expect(dialog.getByRole('heading', { name: '行情设置' })).toBeVisible();
      await page.screenshot({ path: info.outputPath('layout-zh.png'), animations: 'disabled' });
      const name = await selected.getByRole('switch').getAttribute('aria-label');
      await dialog.getByRole('searchbox').fill(name!);
      await expect(dialog.locator('[data-settings-row]')).toHaveCount(1);
      await dialog.getByRole('button', { name: '完成' }).tap();
      const etf = await openMarketTab(page, 'etf');
      await expect(etf.locator('.dsh-invest-market-etf-lane .dsh-invest-market-loading')).toHaveCount(0);
      await etf.locator('.dsh-invest-market-etf-lane-head .dsh-invest-market-module-handle:visible').first().tap();
      for (const id of ['amount', 'gainers', 'losers']) {
        await dialog.locator(`[data-settings-row="etf.${id}"]`).getByRole('switch').tap();
      }
      await expect(etf.locator('[data-module-slot="etf.rankings"]')).toHaveCount(0);
      await page.screenshot({ path: info.outputPath('layout-etf.png'), animations: 'disabled' });
      await dialog.getByRole('button', { name: '恢复默认' }).tap();
      await dialog.getByRole('button', { name: '完成' }).tap();
      await expect(etf.locator('[data-module-slot="etf.rankings"]')).toBeVisible();
    } finally {
      await page.keyboard.press('Escape');
      await restorePreferences(page, { languageOnly: true });
    }
  });
});
