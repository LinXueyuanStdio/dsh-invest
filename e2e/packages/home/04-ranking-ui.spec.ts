import { expect, test } from '@playwright/test';
import { routeDataset } from '../../support/dataset-fixture.ts';
import { openRanking } from '../../support/home.ts';
import { expectFits, scrollToPage } from '../../support/viewport.ts';

test('可转债坏帧提示失败，恢复后保留旧行，真实空榜清空', { tag: '@ui' }, async ({ page }, testInfo) => {
  const scene = 'home:ranking:sina.convertible-gainers';
  const bad = { rows: [{ ticker: '113050', name: '缺少代码' }] };
  let publish!: (payload: unknown, source: string) => void;
  await routeDataset(page, (id, _params, push) => {
    if (id === 'home:ranking:dsh-invest-home.ths-hot') return { items: [] };
    if (id !== scene) return;
    publish = push;
    return bad;
  }, { [scene]: 'sina:convertibles' });
  const { ranking } = await openRanking(page);
  await ranking.getByRole('tab', { name: /可转债|Convertibles/ }).click();
  const board = ranking.locator(`[data-ranking-scene="${scene}"]`);
  const alert = board.getByRole('alert');
  await expect(alert).toContainText(/榜单数据格式异常|Invalid ranking data/);
  // 桌面将重试折到榜名上，悬停后显示。
  await alert.hover();
  const status = board.locator('.dsh-invest-home-ranking-sources').getByRole('status');
  await expect(status.getByRole('button', { name: /重试|Retry/i })).toBeVisible();
  await expect(status).toHaveCSS('opacity', '1');
  await page.screenshot({ path: testInfo.outputPath('ranking-invalid.png') });

  const row = board.locator('.dsh-invest-home-ranking-row');
  publish({ rows: [{ code: '113050', name: '南银转债', price: 106, changePct: 1.1 }] }, 'eastmoney:convertible-quotes');
  await expect(row).toContainText('南银转债');
  await expect(alert).toHaveCount(0);
  publish(bad, 'sina:convertibles');
  await row.hover();
  await expect(status).toContainText(/旧数据|Stale/);
  await expect(status).toHaveCSS('opacity', '1');
  await expect(row).toContainText('南银转债');
  await page.screenshot({ path: testInfo.outputPath('ranking-stale.png') });
  publish({ rows: [] }, 'sina:convertibles');
  await expect(board.getByText(/^(暂无数据|No data)$/)).toBeVisible();
  await expect(row).toHaveCount(0);
});

test('类目/榜单/自动加载/深色/窄屏', { tag: '@ui' }, async ({ page }, testInfo) => {
  await routeDataset(page, id => {
    if (id === 'home:ranking:dsh-invest-home.ths-hot') {
      return { items: [{ rank: 1, ticker: '600519', market: 'sh', name: '贵州茅台', changePct: 1.25 }] };
    }
    if (id.startsWith('home:ranking:sina.convertible-')) {
      const prefix = id.endsWith('-amount') ? '明川' : '青山';
      return { rows: Array.from({ length: 45 }, (_, i) => ({
        code: String(110001 + i), name: prefix + (i + 1) + '转债', price: 101 + i,
        changePct: 2.5 - i / 10, amount: (50 - i) * 1e6,
      })) };
    }
    if (id.startsWith('home:ranking:eastmoney.etf-')) {
      return { rows: [{ code: '510050', name: '上证50ETF', price: 3.1, changePct: 1.1 }] };
    }
  });
  const { ranking } = await openRanking(page);
  // ── 二级类目：至少 A 股/板块/ETF/期货 ─────────────────────────────
  const categories = ranking.locator('.dsh-invest-home-ranking-cats [role="tab"]');
  await expect(categories.first()).toBeVisible({ timeout: 20_000 });
  const labels = await categories.allTextContents();
  expect(labels.join(' ')).toMatch(/A股|A-shares/);
  expect(labels.join(' ')).toMatch(/板块|Sectors/);
  expect(labels.join(' ')).toMatch(/ETF/);
  expect(labels.join(' ')).toMatch(/可转债|Convertibles/);

  // ── 可转债：行、涨跌形状、chips ──────
  await ranking.getByRole('tab', { name: /可转债|Convertibles/ }).first().click();
  const panel = ranking.locator('.dsh-invest-home-ranking-catpanel:not([hidden])');
  const rows = panel.locator('.dsh-invest-home-ranking-row');
  await expect(rows.first()).toContainText('青山');
  expect(await rows.count()).toBeGreaterThanOrEqual(5);
  const metric = rows.first().locator('.dsh-invest-home-ranking-metric[data-col="changePct"]').first();
  await expect(metric).toHaveText(/^[-+]?\d+(\.\d+)?%$|^—$/);
  const chips = panel.locator('.dsh-invest-home-ranking-chip');
  expect(await chips.count()).toBeGreaterThan(1);
  await page.screenshot({ path: testInfo.outputPath('ranking-convertible.png') });

  // ── 切 chips：成交额是另一条榜 ──────────────────────────────────
  await chips.filter({ hasText: /成交额|Turnover/ }).first().click();
  await expect(rows.first()).toContainText('明川');
  await page.screenshot({ path: testInfo.outputPath('ranking-turnover.png') });

  // ── 滚到底自动加载到全部 ────────────────────────────────────────
  const done = panel.locator('.dsh-invest-home-ranking-foot').filter({ hasText: /已加载全部|All 45 loaded/ });
  await scrollToPage(panel.locator('.dsh-invest-home-ranking-sentinel'), done);
  await expect(rows).toHaveCount(45);
  await page.screenshot({ path: testInfo.outputPath('ranking-loaded.png') });

  // ── 切类目：ETF / A 股 ──
  await ranking.getByRole('tab', { name: /ETF/ }).first().click();
  await expect(rows.first()).toContainText('上证50ETF');
  await page.screenshot({ path: testInfo.outputPath('ranking-etf.png') });

  await ranking.getByRole('tab', { name: /A股|A-shares/ }).first().click();
  await expect(ranking.locator('.dsh-invest-home-ranking-catpanel:not([hidden])')).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('ranking-a-share.png') });

  // ── 人气榜：标的行可点，打开对应 A 股详情 ────────────────────────
  const popular = panel.locator('.dsh-invest-home-ranking-chip').filter({ hasText: /人气|Popular/ }).first();
  await expect(popular).toBeVisible({ timeout: 20_000 });
  await popular.click();
  const stockRow = panel.locator('button.dsh-invest-home-ranking-row').first();
  await expect(stockRow).toContainText('贵州茅台');
  const stockName = (await stockRow.locator('.dsh-invest-home-ranking-name').first().textContent())?.trim() ?? '';
  expect(stockName).toBe('贵州茅台');
  await stockRow.click();
  const instrument = page.locator('[data-testid="instrument-detail-page"][data-variant="page"]').last();
  await expect(instrument).toBeVisible({ timeout: 20_000 });
  await expect(instrument.locator('[data-testid="instrument-detail-identity"]').first())
    .toContainText(stockName, { timeout: 20_000 });
  await page.screenshot({ path: testInfo.outputPath('ranking-row-detail.png') });
  await page.keyboard.press('Escape');
  if (await instrument.isVisible().catch(() => false)) {
    await instrument.getByTestId('instrument-detail-back').click({ timeout: 5_000 }).catch(() => undefined);
  }
  await expect(instrument).toBeHidden({ timeout: 15_000 });

  // ── 深色与窄屏：回到可转债，保证截到的是有数据的行 ────────────────
  await ranking.getByRole('tab', { name: /可转债|Convertibles/ }).first().click();
  await expect(rows.first()).toContainText(/青山|明川/);
  await page.evaluate(() => { document.body.setAttribute('data-ds-dark-theme', ''); });
  await page.screenshot({ path: testInfo.outputPath('ranking-dark.png') });
  await page.evaluate(() => { document.body.removeAttribute('data-ds-dark-theme'); });

  await page.setViewportSize({ width: 1024, height: 900 });
  await expectFits(panel.locator('.dsh-invest-home-ranking-table').first());
  await page.screenshot({ path: testInfo.outputPath('ranking-narrow.png'), animations: 'disabled' });
});
