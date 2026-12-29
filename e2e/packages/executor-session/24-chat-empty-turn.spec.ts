/** US-37：空 tick 的 Turn 也必须有自己的 header/group/process mini rows。 */
import { expect, test } from '@playwright/test';
import { appendJsonlSessionEvents, openTrading, persistWorkspaceView, seedJsonlSession } from '../../support/trading.ts';

test.describe.configure({ retries: 0 });

test.describe('US-37 空 tick Turn', () => {
  test('空 tick 仍生成 Turn header、控制行和 process group', async ({ page }, testInfo) => {
    test.setTimeout(60_000);
    await openTrading(page);
    const seeded = await seedJsonlSession(page, 'Chat Empty Tick', 'e2e-chat-empty-tick', { synthetic: true });
    const base = Date.now();
    const tick = (index: number) => ({
      type: 'scheduler/tick',
      at: base + index * 1_000,
      data: { at: base + index * 1_000, scheduledAt: base + index * 1_000, cause: 'schedule', evaluated: index + 1, fired: 0 },
    });
    const events = [
      tick(0),
      { type: 'cycle/start', at: base + 1_000, data: { cycleId: 'cy_1', stimulus: { cause: 'schedule' } } },
      tick(2),
      { type: 'cycle/end', at: base + 3_000, data: { cycleId: 'cy_1', reason: 'completed' } },
      tick(4),
      { type: 'cycle/start', at: base + 5_000, data: { cycleId: 'cy_2', stimulus: { cause: 'schedule' } } },
      tick(6),
      { type: 'cycle/end', at: base + 7_000, data: { cycleId: 'cy_2', reason: 'completed' } },
    ];
    await appendJsonlSessionEvents(seeded.executorSessionId, events);

    // 这条故事验证轮次展示，直接恢复已写入的会话，避免目录同步期间再从策略列表逐层进入。
    await persistWorkspaceView(page, seeded);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await openTrading(page);
    await expect(page.locator('[data-executor-session-page]')).toHaveAttribute(
      'data-executor-session-id', seeded.executorSessionId, { timeout: 25_000 },
    );
    const shell = page.locator('[data-session-shell]');
    await expect(shell).toBeVisible({ timeout: 25_000 });
    await shell.locator('[data-chat-trigger]').click();
    await expect(shell.locator('[data-chat-turn-nav]')).toBeVisible();
    await expect(shell.locator('[data-chat-turn-nav-item]')).toHaveCount(2);
    await expect(shell.locator('[data-chat-turn-control]')).toHaveCount(2);

    const first = shell.locator('[data-chat-turn-control]').first();
    await first.click();
    await expect(first).toHaveAttribute('aria-expanded', 'true');
    await expect(shell.locator('[data-chat-fold-header]').first()).toBeVisible();
    await shell.locator('[data-chat-fold-header]').first().click();
    // 折叠行展开后，系统过程的 mini 行才出现在 [data-chat-fold-open=true] 里。
    await expect(shell.locator('[data-chat-fold-open="true"] [data-chat-row]').first()).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('chat-empty-tick.png'), fullPage: true });
  });
});
