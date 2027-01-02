import { expect, test, type Locator } from '@playwright/test';
import { readSceneSnapshot, routeDataset } from '../../support/dataset-fixture.ts';
import { openMarket, openMarketTab, skipUnavailableBoards } from '../../support/market.ts';

async function expectCompactTopics(shelf: Locator) {
  await expect(shelf.locator('button').nth(1)).toBeVisible();
  const cards = await shelf.locator('button').evaluateAll(buttons => buttons.map(button => {
    const art = button.querySelector('svg')!.getBoundingClientRect();
    const label = button.querySelector('span')!.getBoundingClientRect();
    return {
      top: button.offsetTop, width: button.offsetWidth, height: button.offsetHeight,
      gap: label.top - art.bottom,
      inset: (button.offsetWidth - Math.max(art.width, label.width)) / 2,
      offset: Math.abs(label.left + label.width / 2 - art.left - art.width / 2),
      overflow: button.scrollWidth - button.clientWidth,
    };
  }));
  expect(cards.length).toBeGreaterThan(1);
  expect(new Set(cards.map(card => card.top)).size).toBe(1);
  for (const card of cards) {
    expect(card.width).toBeGreaterThanOrEqual(44);
    expect(card.inset).toBeLessThanOrEqual(6);
    expect(card.height).toBeGreaterThanOrEqual(44);
    expect(card.height).toBeLessThanOrEqual(60);
    expect(card.gap).toBeGreaterThanOrEqual(0);
    expect(card.gap).toBeLessThanOrEqual(4);
    expect(card.offset).toBeLessThanOrEqual(1);
    expect(card.overflow).toBeLessThanOrEqual(1);
  }
}

test('预测市场通过独立场景展示主动成交并缓存来源', async ({ page }, testInfo) => {
  await openMarket(page);
  const panel = await openMarketTab(page, 'prediction');
  const flow = panel.locator('[data-section="prediction-flow"]');
  const amount = flow.locator('strong');
  await expect(amount.or(flow.locator('[role="alert"]'))).toBeVisible({ timeout: 45_000 });
  await flow.screenshot({ path: testInfo.outputPath('taker-live.png') });
  if (!await amount.count()) {
    await skipUnavailableBoards(flow, 'Polymarket Data API');
    return;
  }
  await expect(amount).toContainText('%');
  await expect.poll(() => readSceneSnapshot(page, 'market:polymarket-flow')).toMatchObject({
    source: 'polymarket:taker-flow', data: { count: 500, buy: expect.any(Number), sell: expect.any(Number) },
  });
});

test('预测市场按平台浏览、切换排序并打开结果详情', async ({ page }, testInfo) => {
  const now = Date.now();
  const sample = [
    ['Will the Fed cut rates in March?', 'finance', .48, .07],
    ['Will Bitcoin reach $120,000 this month?', 'crypto', .31, -.12],
    ['Will New York win the Eastern Conference?', 'sports', .6, .09],
    ['Will annual inflation fall below 2%?', 'finance', .53, .02],
    ['Will the lunar mission launch on schedule?', 'science', .2, -.03],
    ['Will the election go to a second round?', 'politics', .85, 0],
  ] as const;
  const rows = sample.map(([question, topic, price, delta], index) => ({
    id: String(index), question, topics: [topic], volume: 600000 - 90000 * index, endsAt: now + (index + 1) * 43200000,
    outcomes: [{ ticker: String(32000 + index), label: 'Yes', price, delta },
      { ticker: (32000 + index) + '.1', label: 'No', price: 1 - price }],
  }));
  await routeDataset(page, id => {
    if (id === 'market:prediction-polymarket') return { rows };
    if (id === 'market:polymarket-flow') return { count: 500, buy: 40000, sell: 24000, start: now - 72000, end: now };
    if (id === 'market:prediction-kalshi') return { rows: rows.slice(3) };
    if (id === 'market:prediction-fortytwo') return { rows: rows.slice(1, 4) };
    return undefined;
  }, {
    'market:prediction-polymarket': 'polymarket:predictions',
    'market:polymarket-flow': 'polymarket:taker-flow',
    'market:prediction-kalshi': 'kalshi:predictions',
    'market:prediction-fortytwo': 'fortytwo:predictions',
  });
  const root = await openMarket(page);
  const panel = await openMarketTab(page, 'prediction');
  const poly = panel.locator('[data-section="prediction-polymarket"]');
  const first = poly.locator('.dsh-invest-market-outcome').first();
  await expect(poly).toBeVisible();
  await expect(panel.locator('[data-section="prediction-flow"] strong')).toHaveText('62.5%');
  await expect(panel.locator('.dsh-invest-market-pulse-grid .dsh-invest-market-section-head [data-source]'))
    .toHaveText(['Polymarket', 'Polymarket', 'Polymarket']);
  await expect(panel.locator('[data-section="prediction-moves"] .dsh-invest-market-preview button').first()).toContainText('Bitcoin');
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
  // 宽栏首次展开，宿主会短暂展示悬浮导航。
  await expect(page.locator('.dsh-invest-app[data-nav-autohide="true"]:visible').last())
    .toHaveAttribute('data-nav-revealed', 'false', { timeout: 10_000 });
  await expect(page.locator('.dsh-invest-nav:visible').last()).toHaveCSS('opacity', '0');
  await expectCompactTopics(shelf);
  await root.screenshot({ path: testInfo.outputPath('wide.png') });
  const platform = page.locator('[data-prediction-page="polymarket"]');
  await poly.locator('[data-venue="polymarket"]').click();
  await expect(platform.locator('.dsh-invest-page-actions button[data-source]')).toHaveText('Polymarket');
  await expect(platform.locator('.dsh-invest-market-bins')).toBeVisible();
  const sort = platform.locator('.dsh-invest-market-segment').nth(1);
  await sort.click();
  await expect(sort).toHaveAttribute('aria-pressed', 'true');
  await expect(platform.locator('.dsh-invest-market-topic-shelf')).toBeInViewport();
  await platform.screenshot({ animations: 'disabled', path: testInfo.outputPath('polymarket-page.png') });
  const result = platform.locator('.dsh-invest-market-outcome').first();
  await result.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('instrument-detail-back').last()).toBeVisible();
  await expect(platform).toHaveCount(0);
  await page.getByTestId('instrument-detail-back').last().click();
  await expect(sort).toHaveAttribute('aria-pressed', 'true');
  await platform.locator('.dsh-invest-page-back').click();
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
    if (width === 390) {
      await panel.locator('[data-section="prediction-pulse"] [data-venue="polymarket"]').click();
      await expect(platform.locator('article').first()).toBeVisible();
      expect(await platform.evaluate(node => node.scrollWidth <= node.clientWidth + 1)).toBe(true);
      await platform.screenshot({ animations: 'disabled', path: testInfo.outputPath('polymarket-390.png') });
      await platform.locator('.dsh-invest-page-back').click();
    }
    if (width === 390 && await shelf.evaluate(node => node.scrollWidth > node.clientWidth)) {
      await shelf.hover();
      await page.mouse.wheel(1200, 0);
      await expect(shelf.locator('button').last()).toBeInViewport({ ratio: 0.98 });
      await expect(root).toHaveAttribute('data-category', 'prediction');
    }
  }
});

test('预测市场滚动预取续页、跨页去重并从合约返回原位', async ({ page }, testInfo) => {
  const requests: string[] = [];
  const rows = Array.from({ length: 53 }, (_, index) => ({
    id: String(index), question: 'Market ' + (index + 1), volume: 10000 - index,
    outcomes: [{ ticker: String(87100 + index), label: 'Yes', price: .45 }],
  }));
  await routeDataset(page, (id, params) => {
    if (id === 'market:prediction-polymarket') {
      if (!params.cursor) return { rows: rows.slice(0, 24), nextCursor: 'second' };
      requests.push(String(params.cursor));
      if (params.cursor === 'second') return { rows: rows.slice(23, 48), nextCursor: 'third' };
      return { rows: rows.slice(47) };
    }
    if (id === 'market:polymarket-flow') return { count: 0 };
    if (id.startsWith('market:prediction-')) return { rows: [] };
    return undefined;
  });
  await openMarket(page);
  const panel = await openMarketTab(page, 'prediction');
  await panel.locator('[data-section="prediction-pulse"] [data-venue="polymarket"]').click();
  const platform = page.locator('[data-prediction-page="polymarket"]');
  const titles = platform.locator('article h4');
  await expect(titles.first()).toBeVisible();
  const nearEnd = async () => {
    await platform.evaluate(el => { el.scrollTop = el.scrollHeight - el.clientHeight - 300; });
  };
  // 两列以上首屏可能已进入预取范围，单列才需要先滚一段。
  if (await titles.count() < 24) await nearEnd();
  await expect.poll(() => titles.count(), { timeout: 20_000 }).toBeGreaterThanOrEqual(24);
  // 不滚动时首屏不应把三页全部加载完（预取可以在首屏范围内自动补页）。
  expect(await titles.count()).toBeLessThan(53);
  // 12 条一批可能仍不够一屏，滚到底后会自动再补一批；一直滚到 53 条。
  for (let step = 0; step < 8 && await titles.count() < 53; step += 1) await nearEnd();
  await expect(titles).toHaveCount(53);
  await expect.poll(() => requests.slice()).toEqual(['second', 'third']);
  expect(await titles.allTextContents()).toEqual(rows.map(row => row.question));
  const outcome = platform.locator('article').last().locator('.dsh-invest-market-outcome');
  await outcome.scrollIntoViewIfNeeded();
  await expect(outcome).toBeInViewport();
  await platform.screenshot({ animations: 'disabled', path: testInfo.outputPath('prediction-scroll.png') });
  await outcome.click();
  await expect(platform).toHaveCount(0);
  await page.getByTestId('instrument-detail-back').last().click();
  await expect(titles).toHaveCount(53);
  await expect(outcome).toBeInViewport();
  expect(requests).toEqual(['second', 'third']);
  await platform.locator('input[type=search]').fill('Market 53');
  await expect(titles).toHaveText(['Market 53']);
});
