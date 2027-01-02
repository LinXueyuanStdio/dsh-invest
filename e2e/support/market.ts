/**
 * 行情页的用户轨迹：先打开投资 tab，再点导航组的「行情」。
 *
 * @module e2e/support/market
 */

import { restriction } from './upstream.ts';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { dismissStartupGates } from './gates.ts';
import { ensureRailNav, openChart } from './trading.ts';

/** 行情页根节点（tab 与工作台窗口可能同时存在，默认取最后一个）。 */
export function marketSurface(page: Page): Locator {
  return page.getByTestId('market-root').last();
}

/** 一个分类 tab 按钮（按 data-category，不按文案：文案随语言变）。 */
export function marketTab(page: Page, id: string): Locator {
  return marketSurface(page).locator(`[role="tab"][data-category="${id}"]`);
}

/** 一个分类面板（含未挂载内容的外壳）。 */
export function marketPanel(page: Page, id: string): Locator {
  return marketSurface(page).locator(`[role="tabpanel"][data-category="${id}"]`);
}

/**
 * 切到某个分类并等它变成选中项。
 * @param page - 页面。
 * @param id - 分类 id（global / a-share / hk / us / crypto / etf / futures / gold / convertible / all）。
 * @returns 该分类的面板。
 */
export async function openMarketTab(page: Page, id: string): Promise<Locator> {
  const tab = marketTab(page, id);
  await expect(tab).toBeVisible({ timeout: 20_000 });
  await tab.click();
  await expect(tab).toHaveAttribute('aria-selected', 'true', { timeout: 20_000 });
  // 翻页有 220ms 的位移动画；截图/量几何前先让它落定。
  await page.waitForTimeout(320);
  return marketPanel(page, id);
}

/**
 * 等整页行情骨架退出。
 *
 * 分类页的卡片只在进入视口后订阅场景，屏外的 loading 会一直保留到被滚入；
 * 这里把当前第一块骨架滚进视口并轮询，直到整页没有 loading。
 * @param panel - 当前分类页的根。
 * @param timeout - 总预算。
 */
export async function expectAllMarketLoadingGone(panel: Locator, timeout = 90_000): Promise<void> {
  await expect.poll(() => panel.locator('.dsh-invest-market-loading').evaluateAll((nodes) => {
    nodes[0]?.scrollIntoView({ block: 'center' });
    return nodes.length;
  }), { timeout }).toBe(0);
}

/**
 * 等一个榜单出数；上游偶发失败时点页面自己的重试（最多 3 次）再等。
 *
 * 东财 `push2` 在部分网络下会间歇性回 200 + 空 body（镜像主机也可能一起不可达），
 * 所以故事不能把「这次上游抽风」当成页面坏了：它用的是产品自己的恢复入口，并在
 * 仍拿不到数据时**跳过**而不是判红（与 Lixinger/FMP 无凭据时跳过的口径一致）。
 * @param page - 页面。
 * @param panel - 该分类的面板。
 * @param timeoutMs - 总预算。
 * @returns 是否拿到至少一行。
 */
export async function waitForRows(
  page: Page,
  panel: Locator,
  timeoutMs = 75_000,
  rowSelector = '.dsh-invest-market-row, .dsh-invest-market-etf-row, .dsh-invest-market-quote-item',
): Promise<boolean> {
  const rows = panel.locator(rowSelector);
  const deadline = Date.now() + timeoutMs;
  let attempts = 0;
  while (Date.now() < deadline) {
    if (await rows.count() > 0) return true;
    const retry = panel.locator('.dsh-invest-market-notice .dsh-invest-market-text-button').first();
    if (await retry.count() > 0) {
      attempts += 1;
      await retry.click({ timeout: 3_000 }).catch(() => {});
    }
    await page.waitForTimeout(attempts === 0 ? 10_000 : 4_000);
  }
  return (await rows.count()) > 0;
}

/**
 * 打开行情页。
 * @param page - 页面。
 * @returns 行情页根节点。
 */
export async function openMarket(page: Page): Promise<Locator> {
  await openChart(page);
  // 干净 profile 的首启模态（登录/预览）与投资引导会盖在导航上；openChart 在图表
  // 已经可见时不会走它自己的 gate 流程，所以这里显式过一次。
  await dismissStartupGates(page);
  const nav = page.locator('.dsh-invest-nav-item[data-nav-id="market"]');
  await expect(nav).toBeVisible({ timeout: 20_000 });
  await ensureRailNav(page);
  await nav.click();
  const panel = marketSurface(page);
  await expect(panel).toBeVisible({ timeout: 20_000 });
  return panel;
}

/**
 * 逐张检查目标榜单：加载超时、空成功、其他卡片报错都不能给缺行兜底。
 *
 * 场景首帧超时自身不带出站证据；只有同屏另一张榜已证实上游失败（同一批出站被
 * 限流/中断）时才算同一条受限路径。宿主读超时仍按失败处理。
 */
export async function skipUnavailableBoards(boards: Locator, label: string): Promise<void> {
  const count = await boards.count();
  expect(count, label).toBeGreaterThan(0);
  const reasons = new Set<string>();
  const sceneTimeouts: string[] = [];
  let visible = false;
  for (let i = 0; i < count; i += 1) {
    const board = boards.nth(i);
    const alert = board.locator('[role="alert"][data-error-code]');
    await expect(alert, label).toHaveCount(1);
    const retry = alert.getByRole('button', { name: /重试|Retry/i, includeHidden: true });
    await expect(retry, label).toBeEnabled();
    if (await board.isVisible()) {
      await expect(retry, label).toBeVisible();
      visible = true;
    }
    const code = await alert.getAttribute('data-error-code') ?? '';
    const message = await alert.getAttribute('title') ?? '';
    if (/dataset hub|已达上限/i.test(message)) throw new Error(label + ' 本地订阅额度耗尽');
    const reason = restriction(code === 'rate-limited' ? 429 : 502, { code, message });
    if (reason) {
      reasons.add(reason);
      continue;
    }
    if (code === 'timeout' && /^场景在 \d+s 内没有发出第一帧$/.test(message)) {
      sceneTimeouts.push(message);
      continue;
    }
    // 宿主读超时无法证明上游不可达，保留失败及诊断用的时限。
    const timeout = message.match(/读取超时\(\d+ms\)/)?.[0];
    throw new Error(label + ' 未证实上游限制，错误码 ' + code + (timeout ? '，' + timeout : ''));
  }
  if (sceneTimeouts.length > 0 && reasons.size === 0) {
    throw new Error(`${label} 场景首帧超时，但没有同屏已证实的上游限制：${sceneTimeouts[0]}`);
  }
  expect(visible, label + ' 至少有一张榜单能看到重试入口').toBe(true);
  test.info().annotations.push({
    type: 'upstream-restriction', description: `${label} ${[...reasons].join('、')}`,
  });
}
