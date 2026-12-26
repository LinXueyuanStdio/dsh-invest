import { expect, test, type Locator } from '@playwright/test';
import { openChartTabs } from '../../../support/chart.ts';
import { openDiscover } from '../../../support/home.ts';
import { openMarket, openMarketTab } from '../../../support/market.ts';

const configured = Boolean(process.env.HITHINK_FINANCE_API_KEY?.trim());
const timeout = 30_000;

async function select(panel: Locator, id: string) {
  const button = panel.locator(`[data-segment="${id}"]`);
  await button.click();
  await expect(button).toHaveAttribute('aria-pressed', 'true');
}

function result(panel: Locator, view: string) {
  return panel.locator(`[data-research="${view}"]`);
}

test.setTimeout(150_000);

test('同花顺配置提供官方申请入口，密钥不回填', async ({ page }, info) => {
  await openChartTabs(page);
  await page.locator('.dsh-invest-chart-settings').click();
  const dialog = page.locator('.dsh-invest-dialog');
  await dialog.getByRole('tab', { name: /提供商配置|Provider settings/i }).first().click();
  await dialog.getByTestId('provider-config-picker-trigger').click({ timeout });
  await page.getByTestId('provider-config-search').fill('ths');
  await page.getByTestId('provider-config-picker-option-ths').click();
  const link = dialog.locator('.dsh-invest-credential-guide a');
  await expect(link).toHaveAttribute('href', 'https://fuyao.aicubes.cn/admin/');
  await expect(link).toHaveAttribute('rel', /noopener/);
  const field = dialog.getByTestId('provider-config-form-apiKey');
  await expect(field).toHaveAttribute('type', 'password');
  expect(await field.evaluate(el => (el as HTMLInputElement).value.length)).toBe(0);
  if (configured) await expect(dialog.getByTestId('provider-config-form-apiKey-configured')).toBeVisible();
  else await expect(dialog.locator('.dsh-invest-credential-guide p')).toBeVisible();
  await dialog.screenshot({ path: info.outputPath('ths-settings.png'), mask: [field, dialog.getByTestId('provider-config-configured')] });
});

test.describe('同花顺官方数据', () => {
  test.skip(!configured, '需要 HITHINK_FINANCE_API_KEY');

  test('首页竞价与热点、个股详情的竞价与事件', async ({ page }) => {
    const home = await openDiscover(page);
    for (const card of ['topics', 'ipo', 'auction']) {
      const tile = home.locator(`[data-card-id="dsh-invest-home:${card}"]`).first();
      // Earlier cards grow as quotes arrive, moving the lazy-loaded tiles.
      let retried = false;
      await expect.poll(async () => {
        await tile.evaluate(el => el.scrollIntoView({ block: 'center' }));
        const status = await tile.getAttribute('data-card-state');
        const retry = tile.locator('.dsh-invest-home-card-state-action');
        if (status === 'error' && !retried && await retry.isVisible()) {
          retried = true;
          await retry.click();
        }
        return status;
      }, { timeout, message: card }).toMatch(/^(ready|empty)$/);
      if (card !== 'ipo') await expect(tile.locator('.dsh-invest-home-brief-line').first()).toBeVisible({ timeout });
    }
    await home.locator('[data-home-card="auction"] button').first().click();
    await page.getByTestId('instrument-detail-tab-market:events').last().click({ timeout });
    const events = page.getByTestId('market-stock-events').last();
    await expect(result(events, 'opening')).toBeVisible({ timeout });
    await expect(result(events, 'events')).toBeVisible({ timeout });
  });

  test('A 股短线复盘、板块研究、龙虎榜与新股日历', async ({ page }, info) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openMarket(page);
    const panel = await openMarketTab(page, 'a-share');
    await select(panel, 'review');
    await expect(result(panel, 'strength').locator('strong').first()).toHaveText(/\d+/, { timeout });
    await expect(result(panel, 'auction').locator('button').first()).toBeVisible({ timeout });
    expect(await panel.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    await page.screenshot({ path: info.outputPath('ths-review.png') });
    await select(panel, 'breaks');
    await expect(result(panel, 'breaks')).toBeVisible({ timeout });
    await select(panel, 'sectors');
    await expect(result(panel, 'sectors').locator('strong').first()).toBeVisible({ timeout });
    await select(panel, 'lhb');
    await expect(panel.locator('[data-section="lhb"]')).toBeVisible();
    await select(panel, 'ipo');
    await expect(result(panel, 'ipo')).toBeVisible({ timeout });
  });

  test('基金查询与经理持仓、期货基差、期权合约和专题', async ({ page }, info) => {
    await openMarket(page);
    const fund = await openMarketTab(page, 'etf');
    await select(fund, 'otc');
    await expect(result(fund, 'profile')).toContainText('000001', { timeout });
    const code = fund.locator('form input');
    await code.fill('abc');
    await expect(fund.locator('form button')).toBeDisabled();
    await code.fill('110011');
    await code.press('Enter');
    await expect(result(fund, 'profile')).toContainText('110011', { timeout });
    await select(fund, 'managers');
    await expect(result(fund, 'portfolio').locator('strong').first()).toBeVisible({ timeout });
    await page.screenshot({ path: info.outputPath('ths-holdings.png') });
    const futures = await openMarketTab(page, 'futures');
    await select(futures, 'basis');
    await expect(result(futures, 'basis').locator('strong').first()).toBeVisible({ timeout });
    const options = await openMarketTab(page, 'options');
    await expect(result(options, 'varieties').locator('strong').first()).toBeVisible({ timeout });
    await select(options, 'contracts');
    const contracts = result(options, 'contracts');
    await expect(contracts.locator('strong').first()).toBeVisible({ timeout });
    const before = await contracts.locator('.dsh-invest-market-research-code').first().innerText();
    await contracts.locator('.dsh-invest-market-research-search button').last().click();
    await expect(contracts.locator('.dsh-invest-market-research-code').first()).toBeVisible({ timeout });
    expect(await contracts.locator('.dsh-invest-market-research-code').first().innerText()).not.toBe(before);
    const news = await openMarketTab(page, 'news');
    await select(news, 'topics');
    await expect(result(news, 'topics').locator('a').first()).toBeVisible({ timeout });
  });
});
