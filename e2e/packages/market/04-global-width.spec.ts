/**
 * 用户故事：全球页「全球指数」的宽度——侧栏、全屏宽栏、中宽与手机都要铺满，
 * 按指数卡片的可用宽度排版，卡片够宽时三区域并排，否则每块区域每行三格。
 *
 * 只断言几何（谁和谁同一行、右边缘到哪），不绑价格数字。
 */

import { expect, test, type Locator, type Page } from '@playwright/test';
import { expectAllMarketLoadingGone, marketPanel, openMarket } from '../../support/market.ts';

/** 「全球指数」一节。 */
function indicesSection(page: Page): Locator {
  return page.locator('section[data-section="global-indices"]').last();
}

/** 打开/收起右栏全屏（宽度跟着视口走，是宽栏的真实路径）。 */
async function setFullscreen(page: Page, open: boolean): Promise<void> {
  const label = open ? /^(Fullscreen|全屏)$/u : /^(Exit fullscreen|退出全屏)$/u;
  await page.getByRole('button', { name: label }).first().click();
  await page.waitForTimeout(400);
}

/** 全球指数一节与报价板的几何。 */
interface BoardGeometry {
  readonly rootWidth: number;
  readonly boardWidth: number;
  readonly overflowX: boolean;
  readonly boardRight: number;
  readonly gridRight: number;
  readonly regionCount: number;
  readonly regionTops: number[];
  readonly regionLefts: number[];
  readonly regionWidths: number[];
  readonly itemRects: Array<{ left: number; top: number; right: number; width: number }>;
  /** 被省略号截断的价格（手机三格并排时最该盯的一项）。 */
  readonly truncatedPrices: string[];
}

/** 量一次。 */
async function measure(section: Locator): Promise<BoardGeometry> {
  return section.evaluate((element) => {
    const round = (value: number): number => Math.round(value * 10) / 10;
    const root = element.closest('.dsh-invest-market-root') as HTMLElement;
    const board = element.querySelector('.dsh-invest-market-quote-board') as HTMLElement;
    const regions = [...element.querySelectorAll('.dsh-invest-market-quote-region')] as HTMLElement[];
    const grids = [...element.querySelectorAll('.dsh-invest-market-quote-grid')] as HTMLElement[];
    const items = [...element.querySelectorAll('.dsh-invest-market-quote-item')] as HTMLElement[];
    return {
      rootWidth: round(root.getBoundingClientRect().width),
      overflowX: root.scrollWidth > root.clientWidth + 1,
      boardWidth: round(board.getBoundingClientRect().width),
      boardRight: round(board.getBoundingClientRect().right),
      gridRight: round(Math.max(...grids.map((one) => one.getBoundingClientRect().right))),
      regionCount: regions.length,
      regionTops: regions.map((one) => round(one.getBoundingClientRect().top)),
      regionLefts: regions.map((one) => round(one.getBoundingClientRect().left)),
      regionWidths: regions.map((one) => round(one.getBoundingClientRect().width)),
      itemRects: items.map((one) => {
        const box = one.getBoundingClientRect();
        return { left: round(box.left), top: round(box.top), right: round(box.right), width: round(box.width) };
      }),
      truncatedPrices: [...element.querySelectorAll('.dsh-invest-market-quote-price')]
        .filter((one) => one.scrollWidth > one.clientWidth + 1)
        .map((one) => one.textContent ?? ''),
    };
  });
}

/** 三区域、指数格都在，且没有横向溢出。 */
async function expectIndexCells(section: Locator, geometry: BoardGeometry): Promise<void> {
  await expect(section.locator('.dsh-invest-market-quote-region')).toHaveCount(3);
  await expect(section.locator('.dsh-invest-market-quote-item')).toHaveCount(26);
  expect(geometry.regionCount).toBe(3);
  expect(geometry.itemRects).toHaveLength(26);
  // 任何宽度都不该把页面撑出横向滚动条。
  expect(geometry.overflowX).toBe(false);
  // 指数格铺满整行：格子的右边缘就是报价板的右边缘（2px 亚像素容差）。
  expect(Math.abs(geometry.gridRight - geometry.boardRight)).toBeLessThanOrEqual(2);
}

const starts = [0, 11, 19];

/** 三块区域上下叠，各自首行三格。 */
function expectStackedRows(geometry: BoardGeometry): void {
  const [asia, europe, americas] = geometry.regionTops as [number, number, number];
  expect(europe).toBeGreaterThan(asia);
  expect(americas).toBeGreaterThan(europe);
  for (const region of [0, 1, 2]) {
    const row = geometry.itemRects.slice(starts[region]!, starts[region]! + 3);
    // 同一块区域的三格在同一行。
    expect(new Set(row.map((one) => one.top)).size).toBe(1);
    // 三格等宽，且从区域左边缘排到右边缘。
    const widths = row.map((one) => one.width);
    expect(Math.max(...widths) - Math.min(...widths)).toBeLessThanOrEqual(1.5);
    expect(Math.abs(row[2]!.right - (geometry.regionLefts[region]! + geometry.regionWidths[region]!))).toBeLessThanOrEqual(2);
  }
}

/** 三块区域并成三栏，每栏纵向排列。 */
function expectColumns(geometry: BoardGeometry): void {
  const tops = geometry.regionTops;
  expect(Math.max(...tops) - Math.min(...tops)).toBeLessThanOrEqual(1);
  const [left0, left1, left2] = geometry.regionLefts as [number, number, number];
  expect(left1).toBeGreaterThan(left0);
  expect(left2).toBeGreaterThan(left1);
  // 三栏宽度相等，合起来就是整行。
  const widths = geometry.regionWidths;
  expect(Math.max(...widths) - Math.min(...widths)).toBeLessThanOrEqual(1.5);
  for (const region of [0, 1, 2]) {
    const column = geometry.itemRects.slice(starts[region]!, starts[region]! + 3);
    // 栏内三格从上到下排；名字都在左边缘（横排一行）。
    expect(new Set(column.map((one) => one.left)).size).toBe(1);
    expect(column[1]!.top).toBeGreaterThan(column[0]!.top);
    expect(column[2]!.top).toBeGreaterThan(column[1]!.top);
    const columnRight = geometry.regionLefts[region]! + geometry.regionWidths[region]!;
    expect(Math.abs(column[0]!.right - columnRight)).toBeLessThanOrEqual(2);
  }
}

test.describe('US-17h 全球指数的宽度', () => {
  test('侧栏与手机三格一行铺满，指数卡片足够宽时三区域并排', async ({ page }, testInfo) => {
    test.setTimeout(240_000);
    await openMarket(page);
    await expect(indicesSection(page).locator('.dsh-invest-market-quote-item')).toHaveCount(26, { timeout: 60_000 });
    // 相邻分类页挂着但不订阅；当前页的卡片只在进入视口后订阅，逐块滚入直到退出骨架。
    await expectAllMarketLoadingGone(marketPanel(page, 'global'));

    // ── 侧栏（约 650px）：每块区域每行三格，三格吃满整行 ──
    const global = marketPanel(page, 'global');
    for (const id of ['clock', 'fx', 'cny', 'bonds', 'curve', 'commodities', 'coins', 'cryptoStats', 'events']) {
      await expect(global.locator('[data-module-slot="global.' + id + '"] .dsh-invest-market-world-panel')).toHaveCount(1);
      await global.locator('[data-module-slot="global.' + id + '"]').screenshot({ path: testInfo.outputPath('world-' + id + '.png') });
    }
    const sidebar = await measure(indicesSection(page));
    expect(sidebar.rootWidth).toBeLessThan(900);
    await expectIndexCells(indicesSection(page), sidebar);
    expectStackedRows(sidebar);
    await indicesSection(page).screenshot({ path: testInfo.outputPath('global-indices-sidebar.png') });

    // 全屏时指数卡片只占两列，根容器宽度不能代表卡片宽度。
    await setFullscreen(page, true);
    const wide = await measure(indicesSection(page));
    expect(wide.rootWidth).toBeGreaterThan(900);
    await expectIndexCells(indicesSection(page), wide);
    expect(wide.boardWidth).toBeLessThan(900);
    expectStackedRows(wide);
    await indicesSection(page).screenshot({ path: testInfo.outputPath('global-indices-wide.png') });
    await page.screenshot({ path: testInfo.outputPath('global-wide.png') });

    // 超宽屏下五列中的两列超过 900px，切到三栏。
    await page.setViewportSize({ width: 2560, height: 900 });
    await page.waitForTimeout(400);
    const ultra = await measure(indicesSection(page));
    expect(ultra.boardWidth).toBeGreaterThan(900);
    await expectIndexCells(indicesSection(page), ultra);
    expectColumns(ultra);
    await page.screenshot({ path: testInfo.outputPath('global-ultra-wide.png') });

    // ── 中宽（880px，低于宽栏 900px 阈值）：回到上下叠、每块每行三格 ──
    await page.setViewportSize({ width: 880, height: 900 });
    await page.waitForTimeout(400);
    const medium = await measure(indicesSection(page));
    expect(medium.rootWidth).toBeGreaterThan(680);
    expect(medium.rootWidth).toBeLessThan(900);
    await expectIndexCells(indicesSection(page), medium);
    expectStackedRows(medium);
    await page.screenshot({ path: testInfo.outputPath('global-medium.png') });
    await setFullscreen(page, false);

    // ── 手机（390px）：仍是一行三格 ──
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(400);
    const overflowing = await global.locator('.dsh-invest-market-world-panel').evaluateAll((nodes) =>
      nodes.flatMap((node) => {
        if (node.scrollWidth <= node.clientWidth + 1) return [];
        const slot = node.closest('[data-module-slot]')?.getAttribute('data-module-slot') ?? '?';
        const text = (node.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 60);
        return [{ slot, text, scrollWidth: node.scrollWidth, clientWidth: node.clientWidth }];
      }));
    expect(overflowing).toEqual([]);
    const phone = await measure(indicesSection(page));
    await expectIndexCells(indicesSection(page), phone);
    expect(phone.regionTops[1]!).toBeGreaterThan(phone.regionTops[0]!);
    for (const region of [0, 1, 2]) {
      const row = phone.itemRects.slice(starts[region]!, starts[region]! + 3);
      expect(new Set(row.map((one) => one.top)).size).toBe(1);
      expect(row[1]!.left).toBeGreaterThan(row[0]!.left);
      expect(row[2]!.left).toBeGreaterThan(row[1]!.left);
    }
    // 三格并排时价格不能被省略号截断。
    expect(phone.truncatedPrices).toEqual([]);
    await page.screenshot({ path: testInfo.outputPath('global-phone.png') });
  });
});
