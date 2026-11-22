/**
 * US-36：对话历史分页、预加载、自动折叠与切页签恢复。
 * 用 JSONL 会话直接补事件，不依赖下单/时钟推进。
 */
import { expect, test } from '@playwright/test';
import { appendJsonlSessionEvents, openTrading, seedJsonlSession } from './helpers.ts';

test.describe.configure({ retries: 0 });

test.describe('US-36 对话历史分页与折叠', () => {
  test('预加载历史、整轮自动折叠、切页签恢复', async ({ page }, testInfo) => {
    test.setTimeout(60_000);
    await openTrading(page);
    const seeded = await seedJsonlSession(page, 'Chat History Strategy', 'e2e-chat-history');
    const events = Array.from({ length: 60 }, (_, i) => {
      const seq = i + 2;
      const turn = seq <= 22 ? 1 : seq <= 42 ? 2 : 3;
      if (seq === 3 || seq === 23 || seq === 43) return { type: 'turn/start', data: { turn, cause: 'schedule' } };
      if (seq === 22 || seq === 42 || seq === 61) return { type: 'turn/end', data: { turn, reason: 'completed' } };
      return { type: 'clock/tick', data: { barCount: 1, coalescedCount: 0 } };
    });
    // The 60th event is seq 61; keep the final turn closed.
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
    const history = shell.locator('[data-chat-history]');
    await expect(history).toBeVisible({ timeout: 20_000 });
    await expect(history).toContainText(/events|条事件/);
    const initial = await history.innerText();
    await page.screenshot({ path: testInfo.outputPath('chat-history-more.png'), fullPage: true });

    // Turn controls are auto-folded after turn/end.
    await expect(shell.locator('[data-chat-turn-control]').first()).toBeVisible({ timeout: 20_000 });
    await expect(shell.locator('[data-chat-turn-control]').first()).toHaveAttribute('aria-expanded', 'false');
    await page.screenshot({ path: testInfo.outputPath('chat-turn-folded.png'), fullPage: true });

    // Expanding the whole turn reveals its category group; expanding the group
    // reveals the process rows that auto-fold hid.
    const firstTurn = shell.locator('[data-chat-turn-control]').first();
    await firstTurn.click();
    await expect(firstTurn).toHaveAttribute('aria-expanded', 'true');
    const firstGroup = shell.locator('[data-chat-fold-header]').first();
    await expect(firstGroup).toBeVisible();
    await firstGroup.click();
    await expect(shell.locator('[data-chat-fold-open="true"]').first()).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('chat-turn-expanded.png'), fullPage: true });
    await firstGroup.click();
    await firstTurn.click();

    // Scroll to top; the 500ms sample should fetch the remaining page.
    await page.waitForTimeout(100);
    await shell.locator('[data-chat]').evaluate((element) => {
      element.scrollTop = 0;
      element.dispatchEvent(new Event('scroll', { bubbles: true }));
    });
    await expect(history).toContainText(/Start of history|已到最早/, { timeout: 10_000 });
    const after = await history.innerText();
    expect(after).not.toBe(initial);
    await page.screenshot({ path: testInfo.outputPath('chat-history-loaded.png'), fullPage: true });

    // Switching tabs must remount ChatView but keep the page-level loaded window
    // and the reader's scroll position.
    await shell.locator('[data-chat]').evaluate((element) => { element.scrollTop = 300; });
    await page.waitForTimeout(100);
    const beforeScroll = await shell.locator('[data-chat]').evaluate((element) => element.scrollTop);
    await shell.locator('[data-view-tab="trajectory"]').click();
    await expect(shell.locator('[data-view-tab="trajectory"]')).toHaveAttribute('aria-selected', 'true');
    await shell.locator('[data-chat-trigger]').click();
    await expect(shell.locator('[data-chat-history]')).toHaveText(after);
    const restoredScroll = await shell.locator('[data-chat]').evaluate((element) => element.scrollTop);
    expect(Math.abs(restoredScroll - beforeScroll)).toBeLessThan(4);
    await page.screenshot({ path: testInfo.outputPath('chat-history-restored.png'), fullPage: true });
  });
});
