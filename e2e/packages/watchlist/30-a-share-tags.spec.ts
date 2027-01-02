/**
 * 用户故事 30：自选第一列第二行末尾的 A 股标签。
 *
 * 行为轨迹：打开自选 → 写入主板/创业板/科创板/场内 ETF/加密货币五条
 * → 第二行看到代码与实心标签（交易所 / 板块 / 交收）。
 *
 * 同时打开各标签列，验证数据来源独立，其他标签与名称格一致。
 */

import { expect, test } from '@playwright/test';
import { DOMESTIC } from '../../support/personas.ts';
import { columnIds, gridRows, openWatchlist, resetWatchlist, rowOf, seedWatchlist, setColumn } from '../../support/watchlist.ts';

// Glide 只为视口内的列生成读屏单元格。
test.use({ ...DOMESTIC.browser, viewport: { width: 2400, height: 900 } });

test.describe('US-30 自选第一列的 A 股标签', () => {
  test.beforeEach(async ({ page }) => {
    await openWatchlist(page);
    await resetWatchlist(page);
  });

  test('主板/创业板/科创板带 T+1，场内 ETF 只有 T+1，加密货币不带', async ({ page }, testInfo) => {
    await seedWatchlist(page, {
      groups: [{ id: 'g-default', name: '自选', parentId: null, order: 0 }],
      items: [
        { id: 'i-main', venue: 'tencent', ticker: '600519', market: 'stock', name: '贵州茅台', family: 'stock', groupId: 'g-default', order: 0, addedAt: 1 },
        { id: 'i-chinext', venue: 'tencent', ticker: '300750', market: 'stock', name: '宁德时代', family: 'stock', groupId: 'g-default', order: 1, addedAt: 1 },
        { id: 'i-star', venue: 'tencent', ticker: '688981', market: 'stock', name: '中芯国际', family: 'stock', groupId: 'g-default', order: 2, addedAt: 1 },
        { id: 'i-etf', venue: 'sse', ticker: '510300', name: '沪深300ETF', family: 'etf', groupId: 'g-default', order: 3, addedAt: 1 },
        { id: 'i-crypto', venue: 'binance', ticker: 'BTCUSDT', market: 'spot', name: 'Bitcoin', family: 'spot', groupId: 'g-default', order: 4, addedAt: 1 },
      ],
    });
    await expect(gridRows(page)).toHaveCount(5, { timeout: 20_000 });

    const textOf = async (pattern: RegExp): Promise<string> => {
      const row = rowOf(page, pattern);
      await expect(row).toHaveCount(1);
      return (await row.textContent()) ?? '';
    };

    const cell = async (name: RegExp, kind: string) => {
      const id = `dsh-invest-watchlist:${kind}`;
      await expect.poll(() => columnIds(page)).toContain(id);
      const index = (await columnIds(page)).indexOf(id);
      return rowOf(page, name).locator(`[data-testid^="glide-cell-${index}-"]`);
    };
    const main = await textOf(/贵州茅台/);
    expect(main).toContain('600519');
    await expect(await cell(/贵州茅台/, 'name')).not.toContainText('TENCENT');
    await expect(await cell(/贵州茅台/, 'source')).toHaveText('TENCENT');
    // 浏览器语言与 DSH 已保存的界面语言独立，三个标签须使用同一套词典。
    const zh = main.includes('主板');
    expect(main).toMatch(zh ? /主板/ : /\bMain\b/);
    expect(main).toContain('T+1');

    const chinext = await textOf(/宁德时代/);
    expect(chinext).toContain('300750');
    expect(chinext).toContain(zh ? '创业板' : 'ChiNext');
    expect(chinext).toContain('T+1');

    const star = await textOf(/中芯国际/);
    expect(star).toContain('688981');
    expect(star).toContain(zh ? '科创板' : 'STAR');
    expect(star).toContain('T+1');

    const etf = await textOf(/沪深300ETF/);
    expect(etf).toContain('510300');
    expect(etf).toContain('T+1');
    expect(etf).not.toMatch(/主板|创业板|科创板|\b(?:Main|ChiNext|STAR)\b/);

    const crypto = await textOf(/Bitcoin/);
    expect(crypto).toContain('BINANCE');
    expect(crypto).not.toMatch(/主板|创业板|科创板|\b(?:Main|ChiNext|STAR)\b|T\+0|T\+1/);

    await setColumn(page, /^(交易所|Exchange)$/, true);
    await expect(await cell(/贵州茅台/, 'exchange')).toHaveText('SH');
    await setColumn(page, /^(板块|Board)$/, true);
    await expect(await cell(/宁德时代/, 'board')).toHaveText(zh ? '创业板' : 'ChiNext');
    await setColumn(page, /^(交收周期|Settlement)$/, true);
    await expect(await cell(/中芯国际/, 'settle')).toHaveText('T+1');
    await expect(await cell(/中芯国际/, 'name')).toContainText('T+1');
    await setColumn(page, /^(交易类型|Trade type)$/, true);
    await expect(await cell(/BTCUSDT/, 'tradeType')).toHaveText(zh ? '现货' : 'Spot');
    await page.screenshot({ path: testInfo.outputPath('us30-a-share-tags.png') });
    await setColumn(page, /^(数据来源|Data source)$/, false);
    await expect(rowOf(page, /贵州茅台/)).not.toContainText('TENCENT');
    await page.setViewportSize({ width: 1024, height: 900 });
    await expect(await cell(/贵州茅台/, 'name')).toContainText('T+1');
    await page.screenshot({ path: testInfo.outputPath('us30-narrow.png') });
  });
});
