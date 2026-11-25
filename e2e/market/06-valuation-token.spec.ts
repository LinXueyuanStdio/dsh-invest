/**
 * US-17g：估值卡两个候选都缺 Token 时隐藏；只配 TuShare 后出现并出数。
 */

import { expect, test } from '@playwright/test';
import { openMarket, openMarketTab } from './helpers.ts';
import { appUrl } from '../trading/helpers.ts';

test('两候选都缺 Token 时隐藏；只配 TuShare 后出现并出数', async ({ page }, testInfo) => {
  test.skip(process.env.DSH_E2E_TUSHARE_MOCK !== '1', '没有本地 TuShare 替身，跳过');
  test.skip(
    (process.env.TUSHARE_TOKEN ?? '') !== '' || (process.env.LIXINGER_TOKEN ?? '') !== '',
    '启动环境里已有估值 Token，"全缺"前提不成立',
  );
  test.setTimeout(180_000);
  await page.goto(appUrl(), { waitUntil: 'domcontentloaded' });
  await page.evaluate(async () => {
    await fetch('/dsh-invest/onboarding', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ status: 'dismissed' }),
    });
  });
  await page.evaluate(() => localStorage.removeItem('dsh-invest-market:modules:v1'));
  await page.reload({ waitUntil: 'domcontentloaded' });
  await openMarket(page);
  const aShare = await openMarketTab(page, 'a-share');
  await expect(aShare.locator('section[data-section="indices"]')).toBeVisible({ timeout: 20_000 });
  await expect(aShare.locator('.dsh-invest-market-loading')).toHaveCount(0, { timeout: 90_000 });
  await expect(aShare.locator('section[data-section="valuation"]')).toHaveCount(0);

  const saved = await page.evaluate(async () => {
    const response = await fetch('/dsh-invest/provider-config/tushare', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token: 'e2e' }),
    });
    return { ok: response.ok, status: response.status, body: await response.text() };
  });
  expect(saved.ok, saved.body).toBe(true);

  // 配置写成功会立刻刷新活着的场景 topic；不刷新页面也应该出数。
  const valuation = aShare.locator('section[data-section="valuation"]');
  await expect(valuation).toBeVisible({ timeout: 90_000 });
  await expect(valuation).toContainText('12.30', { timeout: 30_000 });
  await page.screenshot({ path: testInfo.outputPath('market-valuation-tushare.png'), fullPage: true });
});
