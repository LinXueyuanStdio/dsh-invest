import { expect, test, type Locator } from '@playwright/test';
import { openMarket, openMarketTab, skipUnavailableBoards } from '../../support/market.ts';

async function expectCompactTopics(shelf: Locator) {
  const cards = await shelf.locator('button').evaluateAll(buttons => buttons.map(button => {
    const art = button.querySelector('svg')!.getBoundingClientRect();
    const label = button.querySelector('span')!.getBoundingClientRect();
    const count = button.querySelector('strong')!.getBoundingClientRect();
    return {
      top: button.offsetTop, width: button.offsetWidth, height: button.offsetHeight,
      gap: Math.min(label.top, count.top) - art.bottom,
      textGap: count.left - label.right,
      aligned: Math.abs(label.top - count.top) < 2,
      overflow: button.scrollWidth - button.clientWidth,
    };
  }));
  expect(cards.length).toBeGreaterThan(1);
  expect(new Set(cards.map(card => card.top)).size).toBe(1);
  for (const card of cards) {
    expect(card.width).toBeLessThanOrEqual(116);
    expect(card.height).toBeGreaterThanOrEqual(44);
    expect(card.height).toBeLessThanOrEqual(60);
    expect(card.gap).toBeGreaterThanOrEqual(0);
    expect(card.gap).toBeLessThanOrEqual(4);
    expect(card.aligned).toBe(true);
    expect(card.textGap).toBeGreaterThanOrEqual(0);
    expect(card.textGap).toBeLessThanOrEqual(8);
    expect(card.overflow).toBeLessThanOrEqual(1);
  }
}

test('预测市场按平台浏览、切换排序并打开结果详情', async ({ page }, testInfo) => {
  const root = await openMarket(page);
  const panel = await openMarketTab(page, 'prediction');
  const poly = panel.locator('[data-section="prediction-polymarket"]');
  const first = poly.locator('.dsh-invest-market-outcome').first();
  await expect(poly).toBeVisible();
  await expect(first.or(poly.locator('[role="alert"]')).first()).toBeVisible({ timeout: 45_000 });
  if (!await first.count()) await skipUnavailableBoards(poly, 'Polymarket');
  await expect(first).toContainText('%');
  await expect(panel.locator('.dsh-invest-market-loading')).toHaveCount(0);
  await root.screenshot({ path: testInfo.outputPath('sidebar.png') });
  const shelf = panel.locator('.dsh-invest-market-topic-grid');
  await expect(shelf).toBeVisible();
  await expectCompactTopics(shelf);
  const topic = shelf.locator('button').nth(1);
  await topic.focus();
  await page.keyboard.press('Enter');
  await expect(topic).toHaveAttribute('aria-pressed', 'true');
  const selected = await topic.getAttribute('data-topic');
  const tags = panel.locator('.dsh-invest-market-topic-tag:visible');
  await expect(tags.first()).toBeVisible();
  expect(await tags.evaluateAll(nodes => [...new Set(nodes.map(node => node.getAttribute('data-topic')))]))
    .toEqual([selected]);
  await shelf.locator('[data-topic="all"]').click();
  await expect(first).toBeVisible();
  await page.getByRole('button', { name: /^(Fullscreen|全屏)$/u }).first().click();
  await expect(root).toHaveAttribute('data-category', 'prediction');
  await poly.locator('.dsh-invest-market-segment').nth(1).click();
  await expect(poly.locator('.dsh-invest-market-segment').nth(1)).toHaveAttribute('aria-pressed', 'true');
  // 宽栏首次展开，宿主会短暂展示悬浮导航。
  await expect(page.locator('.dsh-invest-app[data-nav-autohide="true"]:visible').last())
    .toHaveAttribute('data-nav-revealed', 'false', { timeout: 10_000 });
  await expect(page.locator('.dsh-invest-nav:visible').last()).toHaveCSS('opacity', '0');
  await expectCompactTopics(shelf);
  await root.screenshot({ path: testInfo.outputPath('wide.png') });
  const tokenBoard = panel.locator('[data-section="prediction-fortytwo"]');
  const expand = tokenBoard.locator('button[aria-expanded]').first();
  if (await expand.count()) {
    await expand.click();
    await expect(expand).toHaveAttribute('aria-expanded', 'true');
    await expect(tokenBoard.locator('.dsh-invest-market-outcome').first()).toContainText('USDT');
    await tokenBoard.screenshot({ path: testInfo.outputPath('tokens.png') });
    await expand.click();
  }
  await first.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('instrument-detail-back').last()).toBeVisible();
  await page.getByTestId('instrument-detail-back').last().click();
  await expect(first).toBeVisible();
  await root.evaluate((element) => { element.scrollTop = 0; });
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  for (const width of [780, 390]) {
    await page.setViewportSize({ width, height: 920 });
    await expect(root.locator('[role="tab"][aria-selected="true"]')).toBeInViewport({ ratio: 0.99 });
    await expect(first).toBeVisible();
    await expectCompactTopics(shelf);
    expect(await panel.evaluate((node) => node.scrollWidth <= node.clientWidth + 1)).toBe(true);
    await root.screenshot({ path: testInfo.outputPath(`prediction-${width}.png`) });
    if (width === 390 && await shelf.evaluate(node => node.scrollWidth > node.clientWidth)) {
      await shelf.hover();
      await page.mouse.wheel(1200, 0);
      await expect(shelf.locator('button').last()).toBeInViewport({ ratio: 0.98 });
      await expect(root).toHaveAttribute('data-category', 'prediction');
    }
  }
});
