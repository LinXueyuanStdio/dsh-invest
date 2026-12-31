/**
 * 用户故事 J6：纸面盘。
 *
 * 从策略行的「Executor Session」起一个 paper 执行会话：选执行器与起始资金 →
 * 开始 → 执行会话页在跑（停止键在、七个视图都在）。
 */
import { expect, test } from '@playwright/test';
import { openTrading } from '../../support/trading.ts';
import { createStrategyViaWizard, startPaperRun, unique } from './helpers.ts';

test.describe('US-46 纸面盘', () => {
  test('起一个 paper 执行会话并看到它在跑', async ({ page }, testInfo) => {
    await openTrading(page);
    await expect(page.locator('.dsh-invest-strategy-list')).toBeVisible({ timeout: 30_000 });

    const name = `Journey Paper ${unique('j6')}`;
    await createStrategyViaWizard(page, name);
    const shell = await startPaperRun(page, name);

    await expect(page.locator('[data-view-tab="trade"]')).toHaveAttribute('aria-selected', 'true');
    await shell.locator('[data-chat-trigger]').click();
    await expect(shell.locator('[data-chat-session-intro]')).toContainText(/Executor session started|执行会话已启动/);
    // 六个内建页 + executor-context 注入的 Actions 页。
    await expect(page.locator('[data-view-tab]')).toHaveCount(7);
    for (const id of ['trade', 'strategy', 'chat', 'trajectory', 'executor-context:actions', 'history', 'fills']) {
      await expect(page.locator(`[data-view-tab="${id}"]`)).toBeVisible();
    }
    // 还没有第一次 tick 时不能显示 1970：那是坏日期，不是「刚启动」。
    await expect(shell).not.toContainText('1970');

    await page.screenshot({ path: testInfo.outputPath('journey-paper.png'), fullPage: true });
  });
});
