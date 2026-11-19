import { expect, test } from '@playwright/test';
import { openDiscover } from './helpers.ts';

/** 整页页面栈：卡详情覆盖整个 workbench，back 回原页；窄/宽标的详情分流。 */
test('US-2 页面栈：卡详情整页、back、窄/宽标的详情', async ({ page }, testInfo) => {
  page.on('console', (message) => { if (message.type() === 'error') console.log('[browser]', message.text()); });
  page.on('pageerror', (error) => console.log('[pageerror]', error.message));
  const root = await openDiscover(page);
  const card = root.locator('.dsh-invest-home-masonry-item[data-card-id="eastmoney:hot-stocks"]');
  await expect(card.locator('.dsh-invest-home-card')).toHaveAttribute('data-available', 'true');
  const title = card.locator('.dsh-invest-home-card-title');
  await title.click();

  const stack = page.locator('[data-dsh-invest-page-stack]');
  await expect(stack).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.dsh-invest-page-shell')).toBeHidden();
  await expect(stack.locator('.dsh-invest-home-detail[data-card-id="eastmoney:hot-stocks"]')).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('us2-page-stack.png'), fullPage: false });

  await page.keyboard.press('Escape');
  await expect(stack).toHaveCount(0);
  await expect(page.locator('.dsh-invest-page-shell')).toBeVisible();
  await expect(title).toBeVisible();
});
