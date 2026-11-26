/**
 * 用户故事：投资核心插件的详情页也有「通用 / 回放 / 代理」。
 *
 * 轨迹：打开 DSH → Plugins → 「投资 / Invest」详情页 → 看到偏好卡片新增的三个
 * 分组与控件。断言分组标题、控件与代理输入框，并留下一张整页截图。
 */
import { expect, test } from '@playwright/test';
import { appUrl, passModalGates } from '../trading/helpers.ts';

test('投资插件详情页里的通用、回放、代理分组', async ({ page }, testInfo) => {
  test.setTimeout(180_000);
  await page.goto(appUrl(), { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(2_000);
  await passModalGates(page);

  const plugins = page.getByRole('button', { name: /^Plugins$|^插件$/ }).first();
  for (let attempt = 0; attempt < 8; attempt += 1) {
    await passModalGates(page);
    if (await plugins.click({ timeout: 3_000 }).then(() => true, () => false)) break;
    await page.waitForTimeout(500);
  }
  const card = page.getByRole('button', { name: /^(View|查看) (投资|Invest)$/ }).first();
  await expect(card).toBeVisible({ timeout: 20_000 });
  await card.click({ timeout: 10_000 });

  await expect(page.getByTestId('settings-board')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole('heading', { name: /^(Appearance|外观)$/ })).toBeVisible();
  await expect(page.getByRole('heading', { name: /^(General|通用)$/ })).toBeVisible();
  await expect(page.getByRole('heading', { name: /^(Replay|回放)$/ })).toBeVisible();
  await expect(page.getByRole('heading', { name: /^(Proxy|代理)$/ })).toBeVisible();

  await expect(page.getByTestId('settings-general-compact')).toBeVisible();
  await expect(page.getByTestId('settings-replay-speed')).toBeVisible();
  await expect(page.getByTestId('settings-proxy-url')).toBeVisible();
  await expect(page.getByTestId('settings-proxy-test')).toBeVisible();

  // 插件页是内部滚动容器：顶部与代理分组各拍一张，fullPage 不会替它滚。
  await page.getByTestId('settings-board').evaluate((element) => { element.scrollIntoView({ block: 'start' }); });
  await page.waitForTimeout(300);
  await page.screenshot({ path: testInfo.outputPath('invest-plugin-settings-top.png'), fullPage: true });

  await page.getByTestId('settings-proxy').scrollIntoViewIfNeeded();
  await page.waitForTimeout(300);
  await page.screenshot({ path: testInfo.outputPath('invest-plugin-settings.png'), fullPage: true });
});
