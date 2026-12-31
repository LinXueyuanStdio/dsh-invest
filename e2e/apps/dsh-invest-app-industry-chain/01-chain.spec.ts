import { expect, test } from '@playwright/test';
import { openChart } from '../../support/trading.ts';
import { dismissStartupGates } from '../../support/gates.ts';

test.use({ locale: 'zh-CN', timezoneId: 'Asia/Shanghai' });

test('产业链：工艺图联动公司、原料与展开面板', async ({ page }, info) => {
  test.setTimeout(200_000);
  await openChart(page);
  await dismissStartupGates(page);
  // 目录按需构建。先预热各地区的真实目录，再让产业链读取第一份缓存快照。
  const venues = ['tencent', 'yahoo.us', 'yahoo.hk', 'yahoo.eu', 'yahoo.jp', 'yahoo.tw', 'yahoo.kr'];
  const refresh = await page.request.post(new URL('/dsh-invest/catalog/refresh', page.url()).href, {
    data: { targets: venues.map((venue) => ({ venue })), force: true },
  });
  expect(refresh.ok()).toBe(true);
  await expect.poll(async () => {
    const response = await page.request.get(new URL('/dsh-invest/catalog/status', page.url()).href);
    const { slots } = await response.json();
    return venues.filter((venue) => !slots.some((slot: { venue: string; rows: number }) =>
      slot.venue === venue && slot.rows > 0));
  }, { timeout: 60_000 }).toEqual([]);
  await page.locator('.dsh-invest-nav-item[data-nav-id="chain"]').click();
  const root = page.locator('.dsh-invest-chain').last();
  await expect(root.locator('.ic-anchor')).toHaveCount(19);
  await root.locator('[data-node="foil"]').hover();
  await expect(root.locator('h2')).toHaveText(/锂电铜箔|Copper foil/);
  await root.locator('[data-node="foil"]').click();
  await root.locator('.ic-bar').hover();
  await expect(root.locator('.ic-firms')).toContainText('688388');
  await expect(root.locator('.ic-status .ic-source').first()).not.toHaveAttribute('data-state', 'loading', {
    timeout: 25_000,
  });
  await expect
    .poll(() =>
      root.evaluate((node) => {
        const edge = node.querySelector('.ic-sheet')!.getBoundingClientRect().top;
        return [...node.querySelectorAll('.ic-tag')].every((tag) => tag.getBoundingClientRect().bottom <= edge);
      }),
    )
    .toBe(true);
  await expect(
    root.locator('.ic-spark, .ic-placeholder [data-state=error], .ic-placeholder [data-state=ready]').first(),
  ).toBeAttached({ timeout: 25_000 });
  await page.screenshot({ path: info.outputPath('chain.png') });
  await root.getByRole('tab', { name: /公司|Stocks/ }).click();
  await root.getByRole('searchbox').fill('300750');
  await expect(root.locator('tbody tr')).toHaveCount(1);
  await root.locator('tbody tr button').click();
  await expect(root.locator('h2')).toHaveText(/锂电池|Li-ion cells/);
  await root.getByRole('button', { name: /^(全屏|Fullscreen)$/ }).click();
  await expect(root).toHaveJSProperty('clientWidth', page.viewportSize()!.width);
  await root.locator('.ic-bar button').last().click();
  await expect(root.locator('.ic-sheet')).toHaveAttribute('data-level', '-1');
  await root.locator('.ic-handle').click();
  await expect(root.locator('.ic-sheet')).toHaveAttribute('data-level', '1');
  await root.getByRole('tab', { name: /原料|Inputs/ }).click();
  await expect(root.locator('.ic-contracts')).toHaveCount(2);
  await expect(root.locator('footer [data-state=loading]')).toHaveCount(0, { timeout: 25_000 });
  info.annotations.push({ type: 'scenes', description: await root.locator('footer').innerText() });
  await page.screenshot({ path: info.outputPath('settlements.png') });
  await root
    .locator('.ic-bar')
    .getByRole('button', { name: /收起面板|Collapse/ })
    .last()
    .click();
  await expect(root.locator('.ic-sheet')).toHaveAttribute('data-level', '0');
  await expect(
    root.locator('.ic-spark, .ic-placeholder [data-state=error], .ic-placeholder [data-state=ready]').first(),
  ).toBeAttached({ timeout: 25_000 });
  await expect(root.locator('.ic-sheet')).toHaveCSS('height', '192px');
  await expect(root.locator('.ic-summary [data-state=loading]')).toHaveCount(0, { timeout: 25_000 });
  await page.screenshot({ path: info.outputPath('full.png') });
  await root.getByRole('button', { name: /成交占比|Value share/ }).click();
  await expect(root.locator('.ic-metrics button').last()).toHaveAttribute('aria-pressed', 'true');
  await root.locator('.ic-switch button').nth(1).click();
  await expect(root.locator('[data-node="module"]')).toBeVisible();
  await root.locator('.ic-metrics button').first().click();
  await root.locator('.ic-switch button').nth(3).click();
  await expect(root.locator('.ic-anchor')).toHaveCount(22);
  await root.locator('.ic-handle').click();
  await expect(root.locator('footer [data-state=loading]')).toHaveCount(0, { timeout: 25000 });
  await expect(root.locator('.ic-coverage')).toHaveText('66/66', { timeout: 35000 });
  await expect(root.locator('.ic-listing')).toContainText(/twse|yahoo.tw/);
  const checkTaiwanQuote = async (ticker: string) => {
    const yahoo = root.locator('.ic-status .ic-source').last();
    await expect(yahoo).toHaveAttribute('data-state', /ready|stale|error/, { timeout: 25_000 });
    const state = await yahoo.getAttribute('data-state');
    const row = root.locator('.ic-firms button').filter({ hasText: ticker });
    await expect(row).toBeVisible();
    // 报价由多个海外源合并，状态条只报 Yahoo 最近一次状态，不能据此推断这一行有没有价。
    await expect(row).toHaveAttribute('aria-pressed', 'true');
    // 行价与走势会一起更新。在同一帧核对两者，避免按上一帧的破折号等待已经消失的空态。
    await expect.poll(() => row.evaluate(button => {
      const chain = button.closest('.dsh-invest-chain')!;
      const price = button.querySelector('span')?.innerText.trim();
      const empty = chain.querySelector<HTMLElement>('.ic-placeholder');
      const noQuote = empty?.checkVisibility() && /暂无海外行情|No quote available/.test(empty.innerText);
      const chart = chain.querySelector('.ic-spark')?.checkVisibility();
      if (price === '—' && noQuote) return 'empty';
      if (price && /\d.*TWD/.test(price) && (chart || noQuote)) return 'quoted';
      return JSON.stringify({ price, chart, noQuote });
    }), { timeout: 30_000 }).toMatch(/^(empty|quoted)$/);
    info.annotations.push({ type: ticker, description: state ?? '' });
  };
  await checkTaiwanQuote('2330.TW');
  info.annotations.push({ type: 'catalog', description: await root.locator('footer').innerText() });
  await page.screenshot({ path: info.outputPath('catalog.png') });
  await root.locator('.ic-handle').click();
  await expect(root.locator('.ic-sheet')).toHaveCSS('height', '192px');
  await page.screenshot({ path: info.outputPath('semiconductor.png') });
  await root.locator('[data-node=resist]').click();
  await root.locator('.ic-trace').click();
  await expect(root.locator('[data-node=cloud]')).toHaveAttribute('data-path', 'down');
  await expect(root.locator('[data-node=eda]')).toHaveAttribute('data-path', 'off');
  await root.locator('.ic-switch button').nth(4).click();
  await expect(root.locator('.ic-part')).toHaveCount(16);
  await root.locator('[data-node="screw"]').click();
  await expect(root.locator('.ic-firms')).toContainText('2049.TW');
  await root.locator('.ic-bar').hover();
  await checkTaiwanQuote('2049.TW');
  await page.screenshot({ path: info.outputPath('exploded.png') });
  await root.locator('.ic-assembly-controls button').first().click();
  await expect(root.locator('input[type=range]')).toHaveValue('0');
  await page.screenshot({ path: info.outputPath('humanoid.png') });
  await root.locator('.ic-assembly-controls button').nth(1).click();
  await expect(root.locator('input[type=range]')).toHaveValue('100');
  await root.locator('.ic-mode button').first().click();
  await expect(root.locator('.ic-anchor')).toHaveCount(25);

  await root.locator('.ic-switch button').nth(3).click();
  await root.locator('.ic-bar [role=tab]').last().click();
  await expect(root.locator('.ic-results article').first()).toBeVisible({ timeout: 25_000 });
  await page.screenshot({ path: info.outputPath('discovery.png') });
  await root.locator('[data-map=chip-fab]').click();
  await expect(root.locator('[data-node=chip-cmp]')).toHaveAttribute('aria-pressed', 'true');
  await expect(root.locator('[data-node=chip-pad]')).toHaveAttribute('data-path', 'up');
  await root.locator('[data-map=chip-packaging]').click();
  await root.locator('.ic-mode button').last().click();
  await expect(root.locator('.ic-part')).toHaveCount(6);
  await root.locator('[data-node=chip-hbm]').click();
  await root.locator('.ic-bar').hover();
  await expect(root.locator('.ic-firms')).toContainText('000660.KS');
  await page.screenshot({ path: info.outputPath('package.png') });
  await root.locator('.ic-assembly-controls button').first().click();
  await expect(root.locator('input[type=range]')).toHaveValue('0');
  await expect(root.locator('h2')).toHaveText('CoWoS');
  await page.screenshot({ path: info.outputPath('assembled.png') });
});
