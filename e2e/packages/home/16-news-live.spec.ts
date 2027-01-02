import { expect, test } from '@playwright/test';
import { openNews } from '../../support/home.ts';
import { fullscreen } from '../../support/viewport.ts';

test('真实资讯订阅返回快讯、摘要和要闻', { tag: '@live' }, async ({ page }, info) => {
  const news = await openNews(page);
  const wire = news.locator('[data-news-feed="wire"]');
  const lead = news.locator('[data-news-feed="lead"]');
  await expect(wire.locator('li').first()).toBeVisible({ timeout: 40_000 });
  await fullscreen(page);
  await expect(lead.locator('li').first()).toBeVisible({ timeout: 40_000 });
  await expect(wire.locator('.dsh-invest-home-news-summary').first()).toHaveText(/\S/);
  await page.screenshot({ path: info.outputPath('news-live.png') });
});

test('真实加密频道同时收到两家公开 RSS', { tag: '@live' }, async ({ page }, info) => {
  test.skip(process.env.DSH_E2E_REAL_DETAIL !== '1', '需要访问两家公开 RSS');
  const news = await openNews(page);
  await news.locator('[data-news-section="headlines"]').click();
  await news.locator('[data-news-channel="crypto"]').click();
  const feed = news.locator('[data-news-feed="headlines"]');
  for (const publisher of ['CoinDesk', 'The Block']) {
    await news.getByRole('searchbox').fill(publisher);
    const row = feed.locator('li').filter({ has: page.getByText(publisher, { exact: true }) }).first();
    await expect(row).toBeVisible();
    await expect(row.locator('a')).toHaveAttribute('href', /^https:\/\//);
  }
  await page.screenshot({ path: info.outputPath('news-crypto-live.png') });
});
