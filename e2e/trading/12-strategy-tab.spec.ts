/**
 * 用户故事：图表右上角的交易按钮打开**新的** tab（投资策略）。
 *
 * 修的是「进得去、回不来」：交易工作区曾经靠切当前 tab 的路径进入，切过去之后
 * 图表页就没有回去的入口了。现在的轨迹是 —— 图表 → 钱包 → 投资策略 tab；点回
 * 「投资」tab，图表还在原处。
 *
 * 只断言用户看得见的东西（可见/不可见、chip 名字、选中态），不绑定具体账户或行情。
 * 截图落在 Playwright 的 outputPath 下，失败时也在 `artifacts/e2e/html` 的报告里。
 */

import { expect, test } from '@playwright/test';
import { openChart } from './helpers.ts';

/** 右侧栏的 tab 条：chip 由 dockkit 画，role=tab。 */
function stripOf(page: import('@playwright/test').Page) {
  return page.locator('[data-dockkit-strip]').first();
}

test.describe('US-9 交易工作区在投资策略 tab 里', () => {
  test('点钱包开新 tab，点回投资 tab 仍能看到图表', async ({ page }, testInfo) => {
    const chart = await openChart(page);
    await expect(chart).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('us9-chart.png'), fullPage: true });

    const strip = stripOf(page);
    /*
     * chip 的可访问名里带着关闭按钮的文案（`Invest Close`），所以只锚定开头：
     * 「投资」不能顺带匹配到「投资策略」—— 后者后面紧跟的是「策」而不是空白。
     */
    const chip = (label: string) => strip.getByRole('tab', {
      name: new RegExp(`^(${label})(\\s|$)`),
    }).first();
    const strategyChip = chip('投资策略|Strategy');
    const investChip = chip('投资|Invest');

    // 打开之前只有一个 tab（投资）。
    await expect(strategyChip).toHaveCount(0);
    await expect(investChip).toBeVisible();

    await page.locator('.dsh-invest-chart-trade').first().click();

    // 交易工作区出现在**新的** tab 里，并且它是当前选中的那个。
    const trading = page.locator('.dsh-invest-trade-root');
    await expect(trading).toBeVisible({ timeout: 20_000 });
    await expect(strategyChip).toBeVisible({ timeout: 20_000 });
    await expect(strategyChip).toHaveAttribute('aria-selected', 'true');
    // 图表 tab 还在，只是不是当前页 —— 这是「能回去」的前提。
    await expect(investChip).toBeVisible();
    await expect(investChip).toHaveAttribute('aria-selected', 'false');
    await expect(chart).toBeHidden();
    await page.screenshot({ path: testInfo.outputPath('us9-strategy-tab.png'), fullPage: true });

    // 回到图表：点「投资」tab 就回来了（这就是本次修复的行为）。
    await investChip.click();
    await expect(chart).toBeVisible({ timeout: 20_000 });
    await expect(trading).toBeHidden();
    await page.screenshot({ path: testInfo.outputPath('us9-back-to-chart.png'), fullPage: true });

    // 再点钱包：同一个 tab 被激活，不会开出第二个。
    await page.locator('.dsh-invest-chart-trade').first().click();
    await expect(trading).toBeVisible({ timeout: 20_000 });
    await expect(strategyChip).toHaveCount(1);
    await expect(strategyChip).toHaveAttribute('aria-selected', 'true');

    // 收尾回到图表：下一个故事（共用同一份布局）从「图表是当前页」开始。
    await investChip.click();
    await expect(chart).toBeVisible({ timeout: 20_000 });
    await expect(strategyChip).toHaveAttribute('aria-selected', 'false');
  });
});
