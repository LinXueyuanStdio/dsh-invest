/** US-37：空 tick 的 Turn 也必须有自己的 header/group/process mini rows。 */
import { expect, test } from '@playwright/test';
import { appendJsonlSessionEvents, openTrading, seedJsonlSession } from './helpers.ts';

test.describe.configure({ retries: 0 });

test.describe('US-37 空 tick Turn', () => {
  test('空 tick 仍生成 Turn header、控制行和 process group', async ({ page }, testInfo) => {
    test.setTimeout(60_000);
    await openTrading(page);
    const seeded = await seedJsonlSession(page, 'Chat Empty Tick', 'e2e-chat-empty-tick');
    const events = [
      { type: 'clock/tick', data: { barCount: 1, coalescedCount: 0 } },
      { type: 'turn/start', data: { turn: 1, cause: 'schedule' } },
      { type: 'clock/tick', data: { barCount: 1, coalescedCount: 0 } },
      { type: 'turn/end', data: { turn: 1, reason: 'completed' } },
      { type: 'clock/tick', data: { barCount: 1, coalescedCount: 0 } },
      { type: 'turn/start', data: { turn: 2, cause: 'schedule' } },
      { type: 'clock/tick', data: { barCount: 1, coalescedCount: 0 } },
      { type: 'turn/end', data: { turn: 2, reason: 'completed' } },
    ];
    await appendJsonlSessionEvents(seeded.executorSessionId, events);

    await page.reload({ waitUntil: 'domcontentloaded' });
    await openTrading(page);
    const legacyBack = page.locator('.dsh-invest-workspace-legacy-bar button');
    if (await legacyBack.isVisible().catch(() => false)) await legacyBack.click();
    await expect(page.locator('.dsh-invest-strategy-list')).toBeVisible({ timeout: 20_000 });
    await page.locator(`[data-testid="strategy-row-${seeded.strategyId}"] .dsh-invest-strategy-expand`).click();
    await page.getByTestId(`session-open-${seeded.executorSessionId}`).click({ timeout: 20_000 });
    const shell = page.locator('[data-session-shell]');
    await expect(shell).toBeVisible({ timeout: 25_000 });
    await expect(shell.locator('[data-chat-turn-nav]')).toBeVisible();
    await expect(shell.locator('[data-chat-turn-nav-item]')).toHaveCount(2);
    await expect(shell.locator('[data-chat-turn-control]')).toHaveCount(2);
    await expect(shell.locator('[data-chat-turn-header]')).toHaveCount(2);

    const first = shell.locator('[data-chat-turn-control]').first();
    await first.click();
    await expect(first).toHaveAttribute('aria-expanded', 'true');
    await expect(shell.locator('[data-chat-fold-header]').first()).toBeVisible();
    await shell.locator('[data-chat-fold-header]').first().click();
    await expect(shell.locator('[data-chat-mini]')).not.toHaveCount(0);
    await page.screenshot({ path: testInfo.outputPath('chat-empty-tick.png'), fullPage: true });
  });
});
