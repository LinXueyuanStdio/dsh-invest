/**
 * 「世界」页的用户轨迹与画布观测。
 */
import { expect, type Locator, type Page } from '@playwright/test';
import { dismissStartupGates } from './gates.ts';
import { openChart } from './trading.ts';

/** 世界页根节点（从页面栈打开时可能有多份，取最后一个）。 */
export function worldRoot(page: Page): Locator {
  return page.getByTestId('world-page').last();
}

/**
 * 打开世界页：先借 openChart 把投资工作台放到前台，再点一级导航的「世界」。
 */
export async function openWorld(page: Page): Promise<Locator> {
  await openChart(page);
  await dismissStartupGates(page);
  const nav = page.locator('.dsh-invest-nav-item[data-nav-id="world"]');
  await expect(nav).toBeVisible({ timeout: 20_000 });
  for (let attempt = 0; attempt < 4; attempt += 1) {
    await dismissStartupGates(page);
    try {
      await nav.click({ timeout: 5_000 });
      break;
    } catch (error) {
      if (attempt === 3) throw error;
      await page.waitForTimeout(600);
    }
  }
  await dismissStartupGates(page);
  const root = worldRoot(page);
  await expect(root).toBeVisible({ timeout: 20_000 });
  return root;
}

/**
 * 等世界页的横截面真正落到界面；上游慢时用页面自己的重试按钮，不靠刷新。
 * @returns 世界页根节点。
 */
export async function waitForWorldData(page: Page, timeoutMs = 150_000): Promise<Locator> {
  const root = worldRoot(page);
  const tourToggle = root.getByTestId('world-tour-head-toggle');
  if ((await tourToggle.getAttribute('aria-pressed').catch(() => null)) === 'true') {
    await tourToggle.click({ timeout: 3_000 }).catch(() => undefined);
  }
  if ((await root.getByTestId('world-tour').count()) > 0) {
    for (let attempt = 0; attempt < 20; attempt += 1) {
      if ((await root.getAttribute('data-indicator')) === 'NY.GDP.PCAP.CD') break;
      await root.getByTestId('world-tour-prev').click({ timeout: 3_000 }).catch(() => undefined);
      await page.waitForTimeout(150);
    }
  }
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if ((await root.getAttribute('data-deck-open')) !== 'true') {
      const tourOpen = root.getByTestId('world-tour-open');
      if ((await tourOpen.count()) > 0) {
        await tourOpen.click({ timeout: 3_000 }).catch(() => undefined);
      } else {
        const legendOpen = root.getByTestId('world-deck-toggle');
        if ((await legendOpen.count()) > 0) {
          await legendOpen.click({ timeout: 3_000 }).catch(() => undefined);
        }
      }
    }
    const stats = await root.getByTestId('world-overview-stats').isVisible().catch(() => false);
    const pulse = await root.getByTestId('world-pulse-NY.GDP.MKTP.CD').isVisible().catch(() => false);
    if (stats && pulse) {
      await page.waitForTimeout(450);
      return root;
    }
    const retry = root.locator('.dsh-invest-world-inline-error .dsh-invest-world-text-button').first();
    if (await retry.isVisible().catch(() => false)) {
      await retry.click({ timeout: 3_000 }).catch(() => undefined);
    }
    await page.waitForTimeout(2_500);
  }
  throw new Error(`世界页在 ${timeoutMs}ms 内没有拿到世界银行横截面`);
}

/**
 * 不暂停自动播放，等第一幕的横截面、国界与游标真正落定。
 * 上游慢时仍走页面自己的重试按钮。
 */
export async function waitForWorldTour(page: Page, timeoutMs = 150_000): Promise<Locator> {
  const root = worldRoot(page);
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const ready = await root.getByTestId('world-tour').getAttribute('data-loading').catch(() => null);
    if (ready === 'false') {
      await page.waitForTimeout(300);
      return root;
    }
    const retry = root.locator('.dsh-invest-world-inline-error .dsh-invest-world-text-button').first();
    if (await retry.isVisible().catch(() => false)) {
      await retry.click({ timeout: 3_000 }).catch(() => undefined);
    }
    await page.waitForTimeout(2_500);
  }
  throw new Error(`世界页在 ${timeoutMs}ms 内没有完成第一幕自动播放`);
}

/** 在国家搜索里输入并选中国家；等根节点的选择属性落下。 */
export async function selectWorldCountry(root: Locator, query: string, id: string): Promise<void> {
  const input = root.getByTestId('world-country-search');
  await input.fill(query);
  const result = root.getByTestId(`world-country-result-${id}`);
  await expect(result).toBeVisible({ timeout: 20_000 });
  await result.click();
  await expect(root).toHaveAttribute('data-selected-country', id, { timeout: 20_000 });
}

/** 画布像素的稳定指纹；地球转动、换色、换指标都会改变它。 */
export async function canvasChecksum(canvas: Locator): Promise<number> {
  return canvas.evaluate((element) => {
    const surface = element as HTMLCanvasElement;
    const context = surface.getContext('2d');
    if (context === null || surface.width < 2 || surface.height < 2) return 0;
    const data = context.getImageData(0, 0, surface.width, surface.height).data;
    let hash = 2166136261;
    const step = Math.max(4, Math.floor(data.length / 4 / 1800) * 4);
    for (let index = 0; index < data.length; index += step) {
      hash ^= data[index] ?? 0;
      hash = Math.imul(hash, 16777619);
      hash ^= data[index + 1] ?? 0;
      hash = Math.imul(hash, 16777619);
      hash ^= data[index + 2] ?? 0;
      hash = Math.imul(hash, 16777619);
    }
    return hash >>> 0;
  });
}
