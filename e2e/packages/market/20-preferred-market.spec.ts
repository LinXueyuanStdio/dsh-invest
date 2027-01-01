import { expect, test } from '@playwright/test';
import { dismissHostGates } from '../../support/gates.ts';
import { marketPanel, marketTab, openMarket, openMarketTab } from '../../support/market.ts';
import { forgetOnboarding, onboardingPage, seedOnboardingDismissed } from '../../support/onboarding.ts';
import { openChart } from '../../support/trading.ts';

test('引导先选 A 股再选美股，首次打开行情落在 A 股', async ({ page }, testInfo) => {
  await forgetOnboarding();
  try {
    await openChart(page, { suppressOnboarding: false });
    await dismissHostGates(page);
    const guide = onboardingPage(page);
    await expect(guide).toBeVisible({ timeout: 20_000 });
    await guide.locator('[data-market="cn"]').click();
    await guide.locator('[data-market="us"]').click();
    const saved = page.waitForResponse(response =>
      response.url().endsWith('/dsh-invest/onboarding') && response.request().method() === 'PUT');
    await guide.locator('.dsh-invest-page-back').click();
    expect((await saved).ok()).toBe(true);

    const root = await openMarket(page);
    const tab = marketTab(page, 'a-share');
    await expect(tab).toHaveAttribute('aria-selected', 'true');
    await expect(tab).toHaveText(/A 股|A-shares/);
    await expect(marketPanel(page, 'a-share')).toBeInViewport();
    await expect(marketPanel(page, 'global')).toHaveAttribute('aria-hidden', 'true');
    await root.screenshot({ path: testInfo.outputPath('preferred-a-share.png'), animations: 'disabled' });
    await openMarketTab(page, 'us');
    await expect(marketPanel(page, 'us')).toBeInViewport();
  } finally {
    await seedOnboardingDismissed();
  }
});
