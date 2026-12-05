/**
 * US-41：真实执行会话上验证两行轮次头：触发行、状态/时间行，且不出现轮次编号。
 */
import { expect, test } from '@playwright/test';
import { openTrading, seedJsonlSession, unique } from '../../support/trading.ts';

test.describe.configure({ retries: 0 });

test.describe('US-41 Chat 列表两行轮次头', () => {
  test('真实会话显示触发行与状态/时间行，不显示第几轮', async ({ page }, testInfo) => {
    test.setTimeout(90_000);
    await openTrading(page);
    const seeded = await seedJsonlSession(page, unique('e2e-chat-list'), 'e2e-chat-list');
    await page.reload({ waitUntil: 'domcontentloaded' });
    await openTrading(page);
    const legacyBack = page.locator('.dsh-invest-workspace-legacy-bar button');
    if (await legacyBack.isVisible().catch(() => false)) await legacyBack.click();
    await expect(page.locator('.dsh-invest-strategy-list')).toBeVisible({ timeout: 20_000 });
    await page.locator(`[data-testid="strategy-row-${seeded.strategyId}"] .dsh-invest-strategy-expand`).click();
    await page.getByTestId(`session-open-${seeded.executorSessionId}`).click({ timeout: 20_000 });
    const shell = page.locator('[data-session-shell]');
    await expect(shell).toBeVisible({ timeout: 25_000 });

    const dock = page.locator('[data-dock]');
    if ((await dock.getAttribute('data-collapsed')) === 'true') await page.locator('[data-dock-fold]').click();
    await page.locator('[data-dock-tab="order"]').click();
    await expect(page.locator('[data-ticket]')).toBeVisible({ timeout: 15_000 });
    await page.locator('[data-ticket-qty]').fill('0.001');
    await page.locator('[data-ticket-price]').fill('200000');
    const submit = page.locator('[data-ticket-submit]');
    await expect(submit).toBeEnabled({ timeout: 15_000 });
    await submit.click();

    const header = shell.locator('[data-chat-turn]').first();
    await expect(header).toBeVisible({ timeout: 90_000 });
    await expect(header).toContainText(/Trigger|触发/);
    await expect(header).toContainText(/Completed|已完成/);
    const all = await shell.locator('[data-chat-turn]').allInnerTexts();
    expect(all.join('\n')).not.toMatch(/第\s*1\s*轮|Turn\s*1/i);

    await page.screenshot({ path: testInfo.outputPath('chat-list-header.png'), fullPage: true });
  });
});
