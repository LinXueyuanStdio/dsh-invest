/**
 * US-17g：无 Token 时官方文件兜底；配 TuShare 后换成富字段并出数。
 *
 * 场景 `market:index-valuation` 的候选顺序是理杏仁 → TuShare → 中证官方文件；
 * 官方文件不需要凭据，所以「一个 Token 都没有」时仍然显示官方当前值。
 */

import { expect, test } from '@playwright/test';
import { appUrl } from '../../support/env.ts';
import { seedOnboardingDismissed } from '../../support/onboarding.ts';
import { openMarket, openMarketTab } from '../../support/market.ts';

test.beforeEach(() => {
  expect(process.env.DSH_E2E_TUSHARE_MOCK).toBe('1');
  expect(process.env.TUSHARE_TOKEN || process.env.LIXINGER_TOKEN).toBeFalsy();
});

test('无 Token 时显示官方兜底卡片；配 TuShare 后换成富字段', async ({ page }, testInfo) => {
  test.setTimeout(180_000);
  await seedOnboardingDismissed();
  await page.goto(appUrl(), { waitUntil: 'domcontentloaded' });
  await page.evaluate(() => localStorage.removeItem('dsh-invest-market:modules:v1'));
  await page.reload({ waitUntil: 'domcontentloaded' });
  const headers: Record<string, string> = {};
  page.on('request', (request) => {
    for (const key of ['x-dsh-invest-session', 'x-dsh-invest-workspace']) {
      const value = request.headers()[key];
      if (value) headers[key] = value;
    }
  });
  await openMarket(page);
  await expect.poll(() => Object.keys(headers).length).toBeGreaterThan(0);
  const aShare = await openMarketTab(page, 'a-share');
  await expect(aShare.locator('section[data-section="indices"]')).toBeVisible({ timeout: 20_000 });
  const valuation = aShare.locator('section[data-section="valuation"]');
  await valuation.scrollIntoViewIfNeeded({ timeout: 60_000 });
  const official = valuation.locator('.dsh-invest-market-valuation dd').first();
  await expect(official).toContainText(/\d/, { timeout: 90_000 });
  const pin = async (source: string | null) => {
    const response = await page.request.put(new URL('/dsh-invest/scenes/market%3Aindex-valuation/pin', appUrl()).href, {
      headers,
      data: { source },
    });
    expect(response.ok()).toBe(true);
  };
  // 全部排除时仲裁器会保留最后的可用源。显式指定未配置的源才会得到 unconfigured。
  await pin('tushare:index-valuation');
  try {
    const setup = valuation.locator('.dsh-invest-market-source-setup');
    await expect(setup).toHaveCount(1, { timeout: 20_000 });
    await expect(official).toHaveCount(0);
    // 窄屏下两张指数卡都会挂「Set up TuShare」，点第一张的入口即可。
    const configure = setup.getByRole('button', { name: /TuShare/i }).first();
    await expect(configure).toBeVisible();
    await valuation.evaluate(node => node.scrollIntoView({ block: 'center' }));
    await page.screenshot({ path: testInfo.outputPath('valuation-needs-key.png') });
    await page.setViewportSize({ width: 390, height: 844 });
    await valuation.evaluate(node => node.scrollIntoView({ block: 'center' }));
    await configure.scrollIntoViewIfNeeded();
    await configure.click({ trial: true });
    await page.screenshot({ animations: 'disabled', path: testInfo.outputPath('valuation-needs-key-mobile.png') });
    await configure.click();
    await expect(page.getByTestId('provider-config-picker-trigger')).toContainText(/TuShare/i);
    await page.getByTestId('provider-config-form-token').fill('e2e');
    await page.getByTestId('provider-config-form-save').click();
    await expect(page.getByTestId('provider-config-form-token-configured')).toBeVisible();
    await page.keyboard.press('Escape');
    // 保持页面、scene 和固定项不变，保存后正在订阅的卡片自行恢复。
    await expect(setup).toHaveCount(0, { timeout: 20_000 });
    await expect(valuation).toContainText('12.30', { timeout: 20_000 });
    await expect(valuation.locator('[data-source="tushare:index-valuation"]')).toBeVisible();
  } finally {
    await pin(null);
  }
  await page.screenshot({ path: testInfo.outputPath('market-valuation-tushare.png'), fullPage: true });
});
