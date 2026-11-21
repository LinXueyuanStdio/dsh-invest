/**
 * 用户故事 27：迁移后的 Executor Session 详情页就是新的五 tab surface。
 *
 * 行为轨迹：进交易 → 建 Strategy/Executor Session（paper）→ 启动 → 打开旧详情入口
 * → 看到新的对话/轨迹/交易/订单/成交五个页签 → 展开 composer dock → 三个宽度截图。
 *
 * 新的详情页与旧 sessions/ 数据通过一次性迁移衔接；本故事验证的是**入口已切换**
 * 与窄屏没有横向溢出，不重复 US-13 的旧页面版式断言。
 */

import { expect, test } from '@playwright/test';
import {
  attachStrategy, createStrategy, createExecutorSession, openTrading, startExecutorSession, unique,
} from './helpers.ts';

test.describe('US-EXEC-UI 执行会话五 tab / 折叠 / 审批', () => {
  test('五 tab、dock 与三个宽度', async ({ page }, testInfo) => {
    test.setTimeout(180_000);
    await openTrading(page);
    const strategy = await createStrategy(page, unique('e2e-executor-ui'), 'Executor Session UI');
    await attachStrategy(page, strategy);
    await createExecutorSession(page, 'Executor Session UI', 'full-access', { executorId: 'paper:binance:spot', cash: '10000' });
    await startExecutorSession(page);

    const shell = page.locator('[data-session-shell]');
    await expect(shell).toBeVisible({ timeout: 20_000 });
    for (const label of ['对话', '轨迹', '交易详情', '订单历史', '成交历史']) {
      await expect(shell.getByText(label, { exact: true }).first()).toBeVisible();
    }

    await shell.locator('[data-dock-fold]').click();
    await expect(shell.locator('[data-dock]')).toHaveAttribute('data-collapsed', 'false');
    await expect(shell.locator('[data-ticket-submit], [data-dock-prompt]').first()).toBeVisible({ timeout: 10_000 });

    for (const width of [1440, 1024, 390] as const) {
      await page.setViewportSize({ width, height: 1000 });
      await page.waitForTimeout(250);
      await shell.screenshot({ path: testInfo.outputPath(`us-executor-ui-${String(width)}.png`) });
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow, `no horizontal overflow at ${String(width)}`).toBeLessThanOrEqual(1);
    }
  });
});
