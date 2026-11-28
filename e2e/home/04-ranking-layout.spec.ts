/**
 * 用户故事:热榜的类目/榜单布局。
 *
 * 只验证排版,不等数据:类目条完整、当前类目水平居中、榜单贴边不额外缩进。
 * 数据故事在 04-ranking.spec.ts,受上游限流影响更大。
 */
import { expect, test, type Locator, type Page } from '@playwright/test';
import { openHome } from './helpers.ts';

const RANKING = '.dsh-invest-home-ranking';

async function openRanking(page: Page): Promise<{ root: Locator; ranking: Locator }> {
  const root = await openHome(page);
  const tab = root.getByRole('tab', { name: /热榜|Hot list/ }).first();
  await expect(tab).toBeVisible({ timeout: 20_000 });
  if (await tab.getAttribute('aria-selected') !== 'true') await tab.click();
  const ranking = root.locator(RANKING);
  await expect(ranking).toBeVisible({ timeout: 20_000 });
  return { root, ranking };
}

test.describe('US-4 热榜布局', () => {
  test('类目完整、当前类目居中、榜单贴边', async ({ page }, testInfo) => {
    const { ranking } = await openRanking(page);

    const categories = ranking.locator('.dsh-invest-home-ranking-cats [role="tab"]');
    expect(await categories.count()).toBe(11);
    const labels = (await categories.allTextContents()).join(' ');
    for (const label of [/A股|A-shares/, /板块|Sectors/, /ETF/, /可转债|Convertibles/,
      /期货|Futures/, /港股|Hong Kong/, /美股|US/, /指数|Indices/, /加密|Crypto/,
      /黄金商品|Commodities/, /全球|Global/]) {
      expect(labels).toMatch(label);
    }

    await ranking.getByRole('tab', { name: /期货|Futures/ }).first().click();
    await page.waitForTimeout(500);
    const centered = await ranking.locator('.dsh-invest-home-ranking-cats').evaluate((cats) => {
      const selected = cats.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]');
      if (selected === null) return false;
      const a = selected.getBoundingClientRect();
      const b = cats.getBoundingClientRect();
      return Math.abs((a.left + a.width / 2) - (b.left + b.width / 2)) < 8;
    });
    expect(centered).toBe(true);

    const geometry = await ranking.evaluate((root) => {
      const panel = root.closest('.dsh-invest-home-panel');
      const table = root.querySelector<HTMLElement>('.dsh-invest-home-ranking-table');
      if (panel === null || table === null) return undefined;
      return {
        root: root.getBoundingClientRect().left,
        panel: panel.getBoundingClientRect().left,
        table: table.getBoundingClientRect().left,
      };
    });
    expect(geometry).toBeDefined();
    expect(Math.abs(geometry!.root - geometry!.panel)).toBeLessThanOrEqual(1);
    expect(geometry!.table - geometry!.root).toBeLessThanOrEqual(6);

    await page.screenshot({ path: testInfo.outputPath('ranking-layout.png') });
  });
});
