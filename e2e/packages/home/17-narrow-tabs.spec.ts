import { expect, test } from '@playwright/test';
import { openRanking } from '../../support/home.ts';
import { routeDataset } from '../../support/dataset-fixture.ts';
import { checkStrip } from '../../support/strip.ts';

test.use({ hasTouch: true });

test('首页窄屏标签在热榜和资讯内横滑，不切换主页面', async ({ page }) => {
  await routeDataset(page, id => id === 'market:flash' ? { items: [{
    id: 'notice', time: '2026-11-30 09:30', title: '交易所公布本周交易安排及节假日休市时间',
    summary: '本周交易日及交易时间安排已公布，具体安排以各交易所发布的公告为准。',
  }] } : undefined);
  const { root, ranking } = await openRanking(page);
  await page.locator('[data-sidebar-right-mode="fullscreen"]').first().click();
  await checkStrip(page, ranking.locator('.dsh-invest-home-ranking-chips:visible').first(), 'ranking');
  await expect(root.getByRole('tab', { name: /热榜|Hot list/ }).first()).toHaveAttribute('aria-selected', 'true');

  const tab = root.getByRole('tab', { name: /^(资讯|News)$/ });
  await tab.click();
  const news = root.getByTestId('home-news');
  await expect(news.locator('[data-news-feed="wire"] li').first()).toBeVisible();
  await checkStrip(page, news.locator('.dsh-invest-home-news-tools [role="group"]'), 'news');
  await news.locator('[data-news-section="headlines"]').click();
  await checkStrip(page, news.locator('.dsh-invest-home-news-channels'), 'channels');
  await expect(tab).toHaveAttribute('aria-selected', 'true');
});
