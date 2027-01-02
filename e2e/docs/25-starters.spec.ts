/** 模板包只装进本故事的隔离 profile。先验离线供数，再从工作台导航进入市场情绪。 */
import { expect, test } from '@playwright/test';
import { appUrl } from '../support/env.ts';
import { dismissStartupGates } from '../support/gates.ts';
import { shot } from '../support/shot.ts';
import { ensureRailNav, openChart } from '../support/trading.ts';
import { expectFits, phone } from '../support/viewport.ts';
import { useChinese } from '../support/watchlist.ts';
import { docShot, fullscreenInvest } from './helpers.ts';

test.describe('US-DOCS 25-starters 创建插件', () => {
  test.skip(process.env.DSH_E2E_STARTERS_LOADED !== '1', '先生成并构建三个示例包，再单独运行此文件');

  test('在真实宿主搜索示例标的，查询日线、报价和月度数据集', async ({ page }) => {
    await page.goto(appUrl(), { waitUntil: 'domcontentloaded' });
    const refresh = await page.evaluate(async () =>
      (await fetch('/dsh-invest/catalog/refresh?venue=demo&force=true', { method: 'POST' })).ok);
    expect(refresh).toBe(true);
    await expect.poll(() => page.evaluate(async () => {
      const response = await fetch('/dsh-invest/catalog/search?q=SAMPLE&limit=50');
      return (await response.json()).rows;
    })).toContainEqual(expect.objectContaining({ venue: 'demo', ticker: 'SAMPLE' }));
    const result = await page.evaluate(async () => {
      const read = async (path: string) => {
        const response = await fetch('/dsh-invest/' + path);
        if (!response.ok) throw new Error(`${path} 返回 HTTP ${response.status}`);
        return (await response.json()).data;
      };
      const params = encodeURIComponent(JSON.stringify({ limit: 3 }));
      return {
        quote: await read('router/quote?venue=demo&market=stock&ticker=SAMPLE'),
        history: await read('router/history?venue=demo&market=stock&ticker=SAMPLE&timeframe=1d&limit=10'),
        dataset: await read(`datasets/macro:sample?params=${params}`),
      };
    });
    expect(result.quote.ticker.price).toBeGreaterThan(0);
    expect(result.history.bars.length).toBeGreaterThan(1);
    expect(result.history.bars.at(-1).open).toBe(result.history.bars.at(-2).close);
    expect(result.dataset).toEqual({
      unit: 'points',
      rows: [
        { month: '2025-10', value: 110 },
        { month: '2025-11', value: 111 },
        { month: '2025-12', value: 112 },
      ],
    });
  });

  test('从工作台打开市场情绪并切换时间范围', async ({ page }, testInfo) => {
    await openChart(page);
    await dismissStartupGates(page);
    // 本文件独占一次性 profile，切换语言只影响这张配图。
    await useChinese(page);
    await fullscreenInvest(page);
    const panel = page.getByTestId('sentiment');
    // 冷启动恢复导航可能晚于第一次点击。仅在宿主切回其它页面时重新进入。
    await expect(async () => {
      if (!await panel.isVisible()) {
        await ensureRailNav(page);
        await page.locator('.dsh-invest-nav-item[data-nav-id="sentiment"]').click({ timeout: 4_000 });
      }
      await expect(panel.getByTestId('sentiment-value')).toHaveText(/^(?:100|\d{1,2})$/, { timeout: 5_000 });
    }).toPass({ timeout: 45_000 });
    await expect(panel).toContainText('加密恐慌贪婪指数');
    const chart = panel.getByTestId('sentiment-chart');
    const points = () => chart.locator('polyline').evaluateAll(lines =>
      lines.length === 1 ? (lines[0] as SVGPolylineElement).points.numberOfItems : 0);
    await expect(chart).toBeVisible();
    await expect.poll(points).toBe(30);
    await expect(panel).toContainText('Alternative.me');
    await expectFits(panel);
    await docShot(page, testInfo, '25-starters');
    await page.setViewportSize(phone);
    await panel.getByText(/^(7\s*日|7D)$/i).click();
    await expect.poll(points).toBe(7);
    await expectFits(panel);
    await shot(page, testInfo, 'sentiment-phone');
  });
});
