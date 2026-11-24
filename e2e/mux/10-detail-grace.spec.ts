/**
 * 用户故事 MUX-10：详情切标后在宽限内切回，直接命中上一次的值（E7 / W3）。
 *
 * 判据（可读的数）：
 *  1. 详情面板开着时 mux 上有 detail 订阅（`logical ≥ 1`）、帧在进；
 *  2. 用图表顶栏的标的 picker **不刷新**切到另一个标的：旧订阅 refs→0、新订阅接管，
 *     socket 仍是同一条；
 *  3. 宽限（30s）内切回原标的：`framesOut` 在几秒内继续涨（命中 `last` 的 replay），
 *     而不是等一次新的上游读。
 */

import { expect, test } from '@playwright/test';
import { openChart } from '../trading/helpers.ts';
import { appUrl, dismissOnboarding } from './helpers.ts';
import { passStartupGates } from '../watchlist/helpers.ts';

async function health(page: import('@playwright/test').Page): Promise<{ logical?: number; framesOut?: number; sockets?: number } | undefined> {
  return page.evaluate(async () => {
    const response = await fetch('/dsh-invest/health');
    if (!response.ok) return undefined;
    return (await response.json() as { mux?: { logical?: number; framesOut?: number; sockets?: number } }).mux;
  });
}

/** 用图表顶栏的 picker 切标的（不刷新页面）。 */
async function pickSymbol(page: import('@playwright/test').Page, ticker: string): Promise<void> {
  await page.locator('.vela-widget-symbol').first().click();
  const input = page.locator('.vela-sp-input');
  await expect(input).toBeVisible({ timeout: 10_000 });
  await input.fill(ticker);
  const row = page.locator(`.vela-sp-row[data-ticker="${ticker}"]`).first();
  await expect(row).toBeVisible({ timeout: 60_000 });
  await row.click();
  await page.waitForTimeout(2_500);
}

test.describe('US-MUX-10 详情切标宽限命中 last', () => {
  /*
   * **未完成（2026-11-24）**：卡在切标的这一步 —— 图表顶栏 picker 在这个环境里
   * 没有 `ETHUSDT` 行（标的搜索要 provider 目录，与 E6 被 skip 同源）。
   *
   * 下一轮改用**图表分页签**切标的（不依赖搜索）：
   *  API 建第二张图并把 symbol 设成 `binance:ETH/USDT` → reload 一次 → 之后 A/B 两个
   *  分页签来回点，就是两次「不刷新」的切标；`PageStackView` 之外没有别的路径。
   *  判据不变：socket 恒为 1、`logical ≥ 1`、切回后 `framesOut` 几秒内继续涨。
   */
  test.fixme('A→B→A：socket 不变、订阅不归零、切回后帧立刻继续', async ({ page }) => {
    test.setTimeout(240_000);
    await page.goto(appUrl(), { waitUntil: 'domcontentloaded' });
    await passStartupGates(page);
    await openChart(page);
    await dismissOnboarding(page);
    await expect(page.locator('.dsh-invest-chart-root')).toBeVisible({ timeout: 30_000 });

    // 打开详情面板（图表右侧面板的开关）。
    const toggle = page.locator('button.vela-widget-panel-dsh-invest-stock-detail').first();
    await toggle.click();
    await expect(page.locator('[data-testid="stock-detail-panel"]')).toBeVisible({ timeout: 20_000 });
    await expect.poll(async () => (await health(page))?.logical ?? 0, { timeout: 45_000 }).toBeGreaterThanOrEqual(1);

    const before = await health(page);
    expect(before?.sockets).toBe(1);

    // A → B：不刷新。
    await pickSymbol(page, 'ETHUSDT');
    await expect.poll(async () => (await health(page))?.logical ?? 0, { timeout: 45_000 }).toBeGreaterThanOrEqual(1);
    expect((await health(page))?.sockets).toBe(1);

    // B → A（仍在宽限内）：切回后几秒内必须继续有帧 —— 命中 last 的 replay。
    await pickSymbol(page, 'BTCUSDT');
    const frames = (await health(page))?.framesOut ?? 0;
    await expect.poll(async () => (await health(page))?.framesOut ?? 0, { timeout: 20_000 }).toBeGreaterThan(frames);
    expect((await health(page))?.sockets).toBe(1);
  });
});
