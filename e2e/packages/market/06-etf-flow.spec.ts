/** 本地快照在宿主中读入、筛选、导出，不依赖行情源当天是否有数据。 */
import { expect, test } from '@playwright/test';
import { openMarket, openMarketTab } from '../../support/market.ts';

test('ETF 资金流向看板从大类下钻、导出并切回行情', async ({ page }, testInfo) => {
  await openMarket(page);
  const panel = await openMarketTab(page, 'etf');
  const flow = panel.locator('[data-section="etf-flow"]');
  await expect(flow).toBeVisible();
  await expect(flow.locator('.dsh-invest-market-flow')).toHaveAttribute('aria-busy', 'false', { timeout: 55000 });
  await page.screenshot({ path: testInfo.outputPath('etf-market.png') });
  const payload = {
    meta: { date: '2026-12-24' },
    etfs: [
      { code: '510300', name: '沪深300ETF', cat: '宽基市场', aum: 45, f1: { flow: 2, ds: 1 } },
      { code: '588000', name: '科创50ETF', cat: '科技', aum: 23, f1: { flow: -1, ds: -1 } },
    ],
    flowwin: { '1m': { dates: ['2026-12-22', '2026-12-23', '2026-12-24'], total: [2, -3, 1] } },
  };
  await flow.locator('input[type=file]').setInputFiles({
    name: 'etf-flow.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(payload)),
  });
  await expect(flow.locator('.etf-metrics')).toContainText('+1.00');
  await flow.getByRole('button', { name: /科技/ }).first().click();
  await expect(flow.locator('tbody tr')).toHaveCount(1);
  await expect(flow.locator('tbody')).toContainText('588000');
  await flow.getByRole('slider').press('ArrowLeft');
  await expect(flow.locator('output')).toContainText('2026-12-23');
  const download = page.waitForEvent('download');
  await flow.getByRole('button', { name: /CSV/ }).click();
  expect((await download).suggestedFilename()).toContain('2026-12-24');
  await page.screenshot({ path: testInfo.outputPath('etf-flow.png') });
  await flow.getByRole('button', { name: /返回行情|Back to market/ }).click();
  await expect(flow.getByRole('slider')).toHaveCount(0);
});
