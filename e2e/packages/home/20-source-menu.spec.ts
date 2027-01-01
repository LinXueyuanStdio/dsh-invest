import { expect, test } from '@playwright/test';
import { routeDataset } from '../../support/dataset-fixture.ts';
import { openDiscover } from '../../support/home.ts';

test.use({ hasTouch: true });

test('发现页选源支持点击、右键和触摸长按，缺凭据时预选提供商', async ({ page }, info) => {
  test.setTimeout(100_000);
  const points = [{ date: '2026-12-31', amount: 13500e8 }];
  await routeDataset(page, id => id === 'home:turnover' ? { points } : undefined,
    { 'home:turnover': 'tencent:turnover' });
  const home = await openDiscover(page);
  await page.locator('[data-sidebar-right-mode="fullscreen"]').first().click();
  const card = home.locator('article[data-card-local="turnover"]');
  const title = card.locator('.dsh-invest-home-card-title');
  const source = card.locator('button.dsh-invest-home-card-source');
  const auto = page.getByRole('menuitem', { name: /自动选择|Automatic/ });
  const pin = () => page.waitForResponse(res => res.url().endsWith('turnover/pin') && res.ok());
  await card.evaluate(el => el.scrollIntoView({ block: 'center' }));
  await expect(source).toHaveText(/腾讯财经|Tencent Finance/);
  await source.click();
  await expect(auto).toBeVisible();
  await page.screenshot({ path: info.outputPath('discover-menu.png') });
  const [saved] = await Promise.all([pin(), page.getByRole('menuitem', { name: /东方财富|East ?money/i }).click()]);
  expect(saved.request().postDataJSON()).toEqual({ source: 'eastmoney:turnover' });
  await expect(auto).toBeHidden();
  await title.click({ button: 'right' });
  const [cleared] = await Promise.all([pin(), auto.click()]);
  expect(cleared.request().postDataJSON()).toEqual({ source: null });
  await expect(auto).toBeHidden();
  await page.setViewportSize({ width: 390, height: 844 });
  await card.evaluate(el => el.scrollIntoView({ block: 'center' }));
  await title.scrollIntoViewIfNeeded();
  const box = (await title.boundingBox())!;
  const client = await page.context().newCDPSession(page);
  await client.send('Input.dispatchTouchEvent', { type: 'touchStart',
    touchPoints: [{ x: box.x + 8, y: box.y + box.height / 2 }] });
  await page.waitForTimeout(650);
  await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect(auto).toBeVisible();
  await expect(page.locator('[data-home-card-detail="turnover"]')).toHaveCount(0);
  await page.screenshot({ path: info.outputPath('discover-touch.png') });
  await page.getByRole('menuitem', { name: /自定义布局|Customize layout/ }).tap();
  const initial = page.locator('.dsh-invest-home-customize-row[data-initial]');
  await expect(initial).toContainText(/成交趋势|Turnover trend/);
  await page.keyboard.press('Escape');
  await expect(initial).toBeHidden();
  if (process.env.HITHINK_FINANCE_API_KEY) return;
  const auction = home.locator('article[data-card-local="auction"]');
  await auction.evaluate(el => el.scrollIntoView({ block: 'center' }));
  const setup = auction.locator('.dsh-invest-home-source-setup button');
  await expect(setup).toHaveText(/同花顺|THS|iFinD|HiThink/i);
  await page.screenshot({ path: info.outputPath('discover-setup.png') });
  await expect(auction.locator('.dsh-invest-home-card-dot')).toHaveCount(0);
  await setup.tap();
  await expect(page.getByTestId('provider-config-picker-trigger')).toContainText(/同花顺|THS|iFinD|HiThink/i);
  await expect(page.getByTestId('provider-config-form-apiKey')).toBeVisible();
});
