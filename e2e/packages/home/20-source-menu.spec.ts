import { expect, test } from '@playwright/test';
import { routeDataset } from '../../support/dataset-fixture.ts';
import { openDiscover } from '../../support/home.ts';

test.use({ hasTouch: true });

test('发现页选源支持点击、右键和触摸长按，缺凭据时预选提供商', async ({ page }, info) => {
  test.setTimeout(100_000);
  const points = [{ date: '2026-12-31', amount: 13500e8 }];
  let pushTurnover: (source: string) => void;
  await routeDataset(page, (id, _params, push) => {
    if (id !== 'home:turnover') return undefined;
    pushTurnover = source => push({ points }, source);
    return { points };
  }, { 'home:turnover': 'tencent:turnover' });
  // 成交趋势由本用例推帧，隔离前序实网用例触发的临时熔断。候选、固定项和写入仍走宿主。
  await page.route('**/scenes/*turnover/choices', async route => {
    const response = await route.fetch();
    const json = await response.json();
    for (const option of json.data.candidates) {
      if (option.status === 'blocked' && ['eastmoney:turnover', 'tencent:turnover'].includes(option.source)) {
        option.status = 'available';
      }
    }
    await route.fulfill({ response, json });
  });
  const home = await openDiscover(page);
  await page.locator('[data-sidebar-right-mode="fullscreen"]').first().click();
  const card = home.locator('article[data-card-local="turnover"]');
  const title = card.locator('.dsh-invest-home-card-title');
  const source = card.locator('button.dsh-invest-home-card-source');
  const auto = page.getByRole('menuitem', { name: /自动选择|Automatic/ });
  const pin = () => page.waitForResponse(res => res.url().endsWith('turnover/pin') && res.ok());
  await card.evaluate(el => el.scrollIntoView({ block: 'center' }));
  await expect(source).toHaveText(/腾讯财经|Tencent Finance/);
  await expect(card).toHaveAttribute('data-cached', 'false');
  await expect(card.locator('.dsh-invest-home-card-chip, .dsh-invest-home-card-dot')).toHaveCount(0);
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

  await title.click();
  const detail = page.locator('.dsh-invest-home-detail[data-card-id="dsh-invest-home:turnover"]');
  const detailSource = detail.locator('.dsh-invest-page-actions button.dsh-invest-home-card-source');
  await expect(detailSource).toHaveText(/腾讯财经|Tencent Finance/);
  const choices = page.waitForRequest(req => req.url().endsWith('turnover/choices'));
  await detailSource.click();
  expect((await choices).postDataJSON()).toEqual({ queries: [{ limit: 60 }] });
  await expect(auto).toBeVisible();
  await page.screenshot({ path: info.outputPath('detail-menu.png') });
  const [selected] = await Promise.all([pin(), page.getByRole('menuitem', { name: /东方财富|East ?money/i }).click()]);
  expect(selected.request().postDataJSON()).toEqual({ source: 'eastmoney:turnover' });
  await expect(auto).toBeHidden();
  pushTurnover!('eastmoney:turnover');
  await expect(detailSource).toHaveText(/东方财富|East ?money/i);
  await expect(detail.locator('.dsh-invest-home-card-chip')).toHaveCount(0);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(detailSource).toBeInViewport();
  await expect.poll(() => detailSource.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await detail.locator('.dsh-invest-page-title').click({ button: 'right' });
  await expect(auto).toBeVisible();
  await page.screenshot({ path: info.outputPath('detail-mobile.png') });
  const [reset] = await Promise.all([pin(), auto.click()]);
  expect(reset.request().postDataJSON()).toEqual({ source: null });
  pushTurnover!('tencent:turnover');
  await expect(detailSource).toHaveText(/腾讯财经|Tencent Finance/);
  await detail.locator('.dsh-invest-page-back').tap();
  await expect(detail).toBeHidden();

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

test.describe('发现页悬停操作', () => {
  test.use({ hasTouch: false });

  test('发现页选源始终可点，悬停重试覆盖标题，窄屏首行不跳动', async ({ page }, info) => {
    test.setTimeout(65_000);
    const points = [{ date: '2026-12-31', amount: 13500e8 }];
    let markStale: () => void;
    await routeDataset(page, (id, _params, push) => {
      if (id !== 'home:turnover') return id.startsWith('home:') ? null : undefined;
      markStale = () => push({ points }, 'tencent:turnover', true);
      return { points };
    }, { 'home:turnover': 'tencent:turnover' });

    const home = await openDiscover(page);
    await page.locator('[data-sidebar-right-mode="fullscreen"]').first().click();
    const card = home.locator('article[data-card-local="turnover"]');
    const head = card.locator('.dsh-invest-home-card-head');
    const title = head.locator('.dsh-invest-home-card-title');
    const source = head.locator('button.dsh-invest-home-card-source');
    const status = head.locator('.dsh-invest-home-card-status');
    const retry = status.getByRole('button', { name: /重试|Retry/i });
    const layout = () => head.evaluate(el => {
      const box = el.getBoundingClientRect();
      return [box.height, ...['title', 'source', 'handle'].map(part =>
        el.querySelector('.dsh-invest-home-card-' + part)!.getBoundingClientRect().x - box.x)];
    });
    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: 844 });
      await page.mouse.move(2, 3);
      await head.evaluate(el => el.scrollIntoView({ block: 'center' }));
      await expect(source).toHaveText(/腾讯财经|Tencent Finance/);
      await expect(card).toHaveAttribute('data-cached', 'false');
      await expect(status).toBeEmpty();
      const before = await layout();
      markStale!();
      await expect(retry).toHaveCount(1);
      await expect(status).toHaveCSS('opacity', '0');
      await expect(source).toHaveCSS('opacity', '1');
      await title.hover();
      await expect(status).toHaveCSS('opacity', '1');
      await expect(head.locator('.dsh-invest-home-card-label')).toHaveCSS('opacity', '0');
      await expect(source).toHaveCSS('opacity', '1');
      expect(await layout()).toEqual(before);
      const box = (await status.boundingBox())!;
      expect(Math.abs(box.x - (await title.boundingBox())!.x)).toBeLessThan(1);
      expect(box.x + box.width).toBeLessThanOrEqual((await source.boundingBox())!.x);
      await head.screenshot({ path: info.outputPath('home-hover-' + width + '.png') });
      await retry.click();
      await expect(status).toBeEmpty();
      await expect(head.locator('.dsh-invest-home-card-label')).toHaveCSS('opacity', '1');
      await expect(source).toHaveCSS('opacity', '1');
      expect(await layout()).toEqual(before);
      await expect(page.locator('[data-home-card-detail="turnover"]')).toHaveCount(0);
    }

    markStale!();
    await title.hover();
    await expect(status).toHaveCSS('opacity', '1');
    await source.click();
    await expect(page.getByRole('menuitem', { name: /自动选择|Automatic/ })).toBeVisible();
    await expect(source).toHaveCSS('opacity', '1');
    await expect(source).toHaveAttribute('aria-expanded', 'true');
  });
});
