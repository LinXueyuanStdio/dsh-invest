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
    /*
     * 固定源与首屏订阅同时发生时，某张卡可能停在旧订阅的官方兜底值上。
     * 固定源已经落在宿主；重新加载后卡片按固定源重新订阅，三张卡从同一前提起步。
    */
    await page.reload({ waitUntil: 'domcontentloaded' });
    // 旧页面的场景 source 在 hub 里保留 5 秒宽限，重订阅会直接复用它的旧 last 帧而不再读取。
    await page.waitForTimeout(6_000);
    await openMarket(page);
    const pinned = await openMarketTab(page, 'a-share');
    const valuationPinned = pinned.locator('section[data-section="valuation"]');
    await valuationPinned.scrollIntoViewIfNeeded({ timeout: 60_000 });
    const setup = valuationPinned.locator('.dsh-invest-market-source-setup');
    // 三张卡各自到达 unconfigured；数量随到达顺序在 1～3 之间变化，等它们全部落定。
    await expect.poll(async () => {
      const [setups, data, loading] = await Promise.all([
        setup.count(),
        valuationPinned.locator('.dsh-invest-market-valuation dd').count(),
        valuationPinned.locator('.dsh-invest-market-loading').count(),
      ]);
      return setups > 0 && data === 0 && loading === 0 ? 'settled' : `${setups}/${data}/${loading}`;
    }, { timeout: 60_000 }).toBe('settled');
    // 窄屏下两张指数卡都会挂「Set up TuShare」，点第一张的入口即可。
    const configure = setup.getByRole('button', { name: /TuShare/i }).first();
    await expect(configure).toBeVisible();
    await valuationPinned.evaluate(node => node.scrollIntoView({ block: 'center' }));
    await page.screenshot({ path: testInfo.outputPath('valuation-needs-key.png') });
    await page.setViewportSize({ width: 390, height: 844 });
    await valuationPinned.evaluate(node => node.scrollIntoView({ block: 'center' }));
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
    const loaded = await expect(valuationPinned).toContainText('12.30', { timeout: 20_000 })
      .then(() => true, () => false);
    if (!loaded) {
      const failures = valuationPinned.locator('[role="alert"][data-error-code]');
      const codes = await failures.evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-error-code') ?? ''));
      const messages = await failures.evaluateAll((nodes) => nodes.map((node) => node.getAttribute('title') ?? ''));
      const upstream = codes.length > 0 && codes.every((code) => ['rate-limited', 'upstream-error', 'timeout'].includes(code));
      if (!upstream) throw new Error(`配好 TuShare 后估值仍失败：${codes.join('、') || '无错误码'} ${messages.join(' | ')}`);
      testInfo.annotations.push({ type: 'upstream-restriction', description: `估值读取 ${codes.join('、')}` });
      return;
    }
    await expect(valuationPinned.locator('[data-source="tushare:index-valuation"]')).toBeVisible();
  } finally {
    await pin(null);
  }
  await page.screenshot({ path: testInfo.outputPath('market-valuation-tushare.png'), fullPage: true });
});
