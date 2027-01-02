/** 后台回填读真实数据，五年交互用完整的披露样本，不把上游历史覆盖当作前置条件。 */
import { routeDataset } from '../../support/dataset-fixture.ts';
import { calculate, plan, shift, type History } from '../../../packages/dsh-invest-market/src/host/etf-calculate.ts';
import { FLOW_SCENE, FLOW_SOURCE } from '../../../packages/dsh-invest-market/src/shared/etf-flow.ts';
import { existsSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { dshHome, workspaceDir } from '../../support/env.ts';
import { expect, test } from '@playwright/test';
import { openMarket, openMarketTab } from '../../support/market.ts';
import { checkStrip } from '../../support/strip.ts';

test('未打开 ETF 时后台已回填，真实份额缺失时提供重试', async ({ page }, testInfo) => {
  test.setTimeout(300_000);
  await openMarket(page);
  const home = dshHome();
  if (!home) throw new Error('DSH_E2E_HOME is not set');
  const file = join(home, 'invest', 'cache', 'etf-flow.sqlite');
  const workspace = workspaceDir();
  const canonical = (path: string) => process.platform === 'win32' ? path.replaceAll('\\', '/').toLowerCase() : path;
  const paths = [workspace, realpathSync.native(workspace)].map(canonical);
  const records = () => {
    if (!existsSync(file)) return [];
    const db = new DatabaseSync(file, { readOnly: true });
    try {
      return db.prepare('SELECT workspace, id FROM points').all()
        .filter(row => paths.includes(canonical(String(row.workspace)))).map(row => String(row.id));
    } finally { db.close(); }
  };
  // 即使单一源失败，后台任务也应在当前工作区留下其它可用数据。
  const hasShenzhenHistory = () => records().some(id => id.startsWith('z:') || id.startsWith('r:'));
  // 沪市份额/指数一轮没落库时后台任务可能仍在跑或上游暂不可用；由下面 ETF 页的降级/重试入口收口。
  const backfilled = await expect.poll(() => records().some(id => /^(sh$|i:|n:)/.test(id)), { timeout: 60_000 })
    .toBe(true).then(() => true, () => false);
  if (!backfilled) testInfo.annotations.push({ type: 'upstream', description: '后台回填 60s 内没有沪市/指数记录' });
  // 先留出一轮无人订阅时的回填时间。深市优先取交易所日表，未取到时可用季报。
  const ready = backfilled && await expect.poll(hasShenzhenHistory, { timeout: 45_000 }).toBe(true).then(() => true, () => false);
  if (!ready && records().includes('sz')) {
    const result = await page.evaluate(async () => {
      const params = encodeURIComponent(JSON.stringify({ ticker: '159915' }));
      const response = await fetch(`/dsh-invest/datasets/eastmoney%3Afund-units?params=${params}`);
      const body = await response.json();
      return { status: response.status, code: body.error?.code };
    });
    if (result.status === 200) {
      const appeared = await expect.poll(hasShenzhenHistory, { timeout: 20_000 }).toBe(true).then(() => true, () => false);
      // 读通了只说明上游可用；后台任务还在补历史时把降级交给下面 ETF 页自己的状态与重试。
      if (!appeared) testInfo.annotations.push({ type: 'upstream', description: 'eastmoney:fund-units 可读但深市历史仍未落库' });
    } else {
      expect([429, 502]).toContain(result.status);
      expect(result.code).toBe(result.status === 429 ? 'rate-limited' : 'upstream-error');
      testInfo.annotations.push({ type: 'upstream', description: `eastmoney:fund-units HTTP ${result.status}` });
    }
  }
  const panel = await openMarketTab(page, 'etf');
  const flow = panel.locator('[data-section="etf-flow"]');
  const status = flow.locator('.etf-tools[role="status"]');
  const retry = status.getByRole('button', { name: /重试|Retry/ });
  await expect(flow.locator('.dsh-invest-market-flow')).toHaveAttribute('aria-busy', 'false', { timeout: 45_000 });
  if (await retry.isVisible()) {
    await expect(retry).toBeEnabled();
    await retry.click();
    await expect(flow.locator('.dsh-invest-market-flow')).toHaveAttribute('aria-busy', 'false', { timeout: 45_000 });
  }
  if (await retry.isVisible()) {
    await expect(status).toContainText(/份额|share data/i);
    testInfo.annotations.push({ type: 'upstream', description: 'ETF 份额不完整，重试后仍显示降级提示' });
    await expect(retry).toBeEnabled();
  } else {
    await expect(status).toContainText(/(?:Shanghai|沪市) \d{4}-/);
    if (!records().includes('sz')) {
      await expect(status).toContainText(/份额|share data/i);
      await expect(status).toContainText(/(?:Shenzhen|深市) —/);
    } else {
      await expect(status).toContainText(/(?:Shenzhen|深市) \d{4}-/);
    }
    await expect(flow.locator('.etf-metrics')).toBeVisible();
  }
});

/** 同一个交易日历生成份额、净值和指数，由插件的计算函数产出面板数据。 */
function flowSample() {
  const end = '2025-12-31';
  const dates = Array.from({ length: 1850 }, (_, i) => shift(end, i - 1849))
    .filter(day => ![0, 6].includes(new Date(day).getUTCDay()));
  const shares: History = new Map(dates.map((day, i) =>
    [day, new Map([['510300', 100 + i], ['159915', 80 + i / 2]])]));
  const series = (base: number) => new Map(dates.map((day, i) => [day, base * (1 + i / 5000)]));
  const nav = new Map([['510300', series(4)], ['159915', series(2)]]);
  const indices = new Map([['sh000001', series(3200)], ['sz399006', series(2100)]]);
  const sheet = (code: string, name: string) => ({
    date: end, rows: [{ code, name, shares10k: shares.get(end)!.get(code)! * 10000 }],
  });
  // 模拟最早一期缺少深市份额，仍应默认展示原五交易日序列。
  shares.get(plan(dates, end).weekly[0]!)!.delete('159915');
  return calculate(sheet('510300', '沪深300ETF'), { sheet: sheet('159915', '创业板ETF'), source: 'szse' },
    shares, nav, plan(dates, end), false, { indices, reports: new Map(), estimates: new Map() });
}

test('ETF 资金流趋势、下钻和导出共享披露日期', async ({ page }, testInfo) => {
  const sample = flowSample();
  await routeDataset(page, id => id === FLOW_SCENE || id === FLOW_SOURCE ? sample : undefined, {
    [FLOW_SCENE]: FLOW_SOURCE,
  });
  await openMarket(page);
  const panel = await openMarketTab(page, 'etf');
  const flow = panel.locator('[data-section="etf-flow"]');
  await expect(flow).toBeVisible();
  await expect(flow.locator('.etf-metrics b').first()).toHaveText(/[0-9]/, { timeout: 55000 });
  await expect(flow.getByRole('slider')).toBeVisible({ timeout: 40000 });
  await expect(flow.locator('.dsh-invest-market-section-head [data-source]')).toContainText(/行情汇总|Market aggregate/);
  await expect(flow.getByRole('status').first()).toContainText(/(?:Shenzhen|深市) \d{4}-/, { timeout: 30000 });
  const date = (await flow.getByRole('status').first().innerText()).match(/\d{4}-\d{2}-\d{2}/g)?.[1];
  expect(date).toBeTruthy();
  await page.screenshot({ path: testInfo.outputPath('etf-market.png') });
  await flow.getByRole('button', { name: /^(20 日|20D)$/ }).click();
  const output = flow.locator('output');
  const latest = await output.innerText();
  await flow.getByRole('slider').press('ArrowLeft');
  await expect(output).not.toHaveText(latest);
  await flow.locator('.etf-trend').getByRole('button', { name: /^(5 年|5Y)$/ }).click();
  const sessions = flow.getByRole('button', { name: /每 5 个交易日|5-session/ });
  await expect(sessions).toHaveAttribute('aria-pressed', 'true');
  await flow.getByRole('button', { name: /排除推算份额|Exclude inferred units/ }).click();
  await expect(sessions).toHaveAttribute('aria-pressed', 'true');
  await flow.getByRole('slider').press('Escape');
  await flow.getByRole('slider').hover();
  await expect(flow.getByRole('tooltip')).toBeVisible();
  await flow.locator('.etf-heat button').first().click();
  await expect(flow.locator('.etf-heat [aria-pressed=true]')).toHaveCount(1);
  await flow.getByRole('searchbox').fill('510300');
  await expect(flow.locator('tbody tr')).toHaveCount(1);
  await expect(flow.locator('tbody')).toContainText('510300');
  const download = page.waitForEvent('download');
  await flow.getByRole('button', { name: /CSV/ }).click();
  expect((await download).suggestedFilename()).toContain(date + '-f20');
  await flow.getByRole('button', { name: /重置|Reset/ }).click();
  await expect.poll(async () => {
    const first = await flow.locator('.etf-dates span').first().textContent({ timeout: 1500 }).catch(() => null);
    return first ? Date.parse(date!) - Date.parse(first) : 0;
  }, { timeout: 80000 }).toBeGreaterThan(4 * 365 * 86400000);
  await flow.locator('.etf-trend').evaluate((node) => node.scrollIntoView({ block: 'center' }));
  await flow.locator('[data-series="sh"]').click();
  await flow.locator('[data-series="sz"]').click();
  await expect(flow.locator('.etf-line')).toHaveCount(3);
  await expect(flow.locator('.etf-overlay')).toHaveCount(2);
  await flow.locator('.etf-trend strong').hover();
  await page.screenshot({ path: testInfo.outputPath('etf-flow.png') });
  await flow.getByRole('slider').hover();
  await expect(flow.getByRole('tooltip')).toBeVisible();
  await flow.locator('.etf-chart').screenshot({ path: testInfo.outputPath('etf-hover.png'), animations: 'disabled' });
  await page.setViewportSize({ width: 390, height: 850 });
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  await flow.getByRole('slider').evaluate((node) => node.scrollIntoView({ block: 'center' }));
  await flow.getByRole('slider').press('ArrowLeft');
  await page.screenshot({ path: testInfo.outputPath('etf-mobile-chart.png') });
  await flow.getByRole('slider').press('Escape');
  await flow.locator('.etf-metrics').evaluate((node) => node.scrollIntoView({ block: 'center' }));
  await expect.poll(() => flow.evaluate((node) => node.scrollWidth <= node.clientWidth + 1)).toBe(true);
  await page.screenshot({ path: testInfo.outputPath('etf-compact.png') });
});

test.describe('行情窄屏标签', () => {
  test.use({ hasTouch: true });
  test('基金、ETF 周期与资产分类、期货分段各自横滑', async ({ page }) => {
    const sample = flowSample();
    for (const [i, name] of ['黄金ETF', '纳指ETF', '国债ETF', '货币ETF'].entries()) {
      sample.rows.push({ ...sample.rows[0]!, code: String(510900 + i), name });
    }
    await routeDataset(page, id => id === FLOW_SCENE || id === FLOW_SOURCE ? sample : undefined);
    await openMarket(page);
    await page.locator('[data-sidebar-right-mode="fullscreen"]').first().click();
    const panel = await openMarketTab(page, 'etf');
    const flow = panel.locator('.dsh-invest-market-flow');
    await expect(flow.locator('.etf-metrics')).toBeVisible();
    await checkStrip(page, panel.locator('.dsh-invest-market-segments').first(), 'fund');
    await checkStrip(page, flow.locator('.etf-choice').nth(1), 'period');
    await checkStrip(page, flow.locator('.etf-assets .etf-choice'), 'assets');
    await expect(panel).not.toHaveAttribute('aria-hidden', 'true');
    const futures = await openMarketTab(page, 'futures');
    await checkStrip(page, futures.locator('.dsh-invest-market-segments').first(), 'futures');
    const last = futures.locator('[data-segment="positionList"]');
    await last.tap();
    await expect(last).toHaveAttribute('aria-pressed', 'true');
  });
});
