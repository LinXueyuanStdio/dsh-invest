/**
 * US-35：真实 rich 对话流。
 *
 * 用 paper 会话下一笔可成交限价单，等一个 clock tick 让订单/成交事件落库：
 * 验证 venue 卡、成交卡、分页「加载更早」和三种密度在真实页面上的行为。
 */
import { expect, test } from '@playwright/test';
import { openTrading, seedJsonlSession } from '../../support/trading.ts';

test.describe('US-35 真实 rich 对话流', () => {
  test('订单/成交卡、加载更早与三种密度', async ({ page }, testInfo) => {
    test.setTimeout(240_000);
    // 票据只认目录里的结构化标的（venue/ticker）；固定成一只，避免目录此刻的默认标的变来变去。
    await page.route('**/dsh-invest/catalog/search**', (route) => route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ ok: true, rows: [{ ticker: 'BTC/USDT', venue: 'binance', market: 'spot', description: 'BTC / USDT' }] }),
    }));
    await openTrading(page);
    const seeded = await seedJsonlSession(page, 'Rich Chat Strategy', 'e2e-rich');

    await page.reload({ waitUntil: 'domcontentloaded' });
    await openTrading(page);
    const legacyBack = page.getByTestId('manage-back');
    if (await legacyBack.isVisible().catch(() => false)) await legacyBack.click();
    await expect(page.locator('.dsh-invest-strategy-list')).toBeVisible({ timeout: 20_000 });
    await page.locator(`[data-testid="strategy-row-${seeded.strategyId}"] .dsh-invest-strategy-expand`).click();
    await page.getByTestId(`session-open-${seeded.executorSessionId}`).click({ timeout: 20_000 });
    const shell = page.locator('[data-session-shell]');
    await expect(shell).toBeVisible({ timeout: 25_000 });

    // 下一笔可成交的限价买单；paper 执行器在下一个 clock tick 处理。
    const dock = page.locator('[data-dock]');
    if ((await dock.getAttribute('data-collapsed')) === 'true') await page.locator('[data-dock-fold]').click();
    await page.locator('[data-dock-tab="order"]').click();
    const ticket = page.locator('[data-ticket]');
    await expect(ticket).toBeVisible({ timeout: 15_000 });
    // 账户出生名单是空的，票据的默认标的取自目录；显式选 BTC/USDT 才能用 0.001 的下限数量。
    await ticket.locator('[data-ticket-instrument-picker]').click();
    const picker = page.getByRole('dialog', { name: /搜索标的|Search symbol/i });
    await expect(picker).toBeVisible({ timeout: 15_000 });
    // 单选面板按基础标的聚合；命中后右侧直接给出可点的场馆行。
    const btcVenue = picker.locator('.dsh-invest-watchlist-add-venue.is-pick').filter({ hasText: 'BTC/USDT' });
    await expect(btcVenue).toBeVisible({ timeout: 15_000 });
    await btcVenue.click();
    await expect(picker).toBeHidden({ timeout: 10_000 });
    await expect(ticket.locator('[data-ticket-instrument-picker]')).toContainText('BTC/USDT');
    await page.locator('[data-ticket-qty]').fill('0.001');
    await page.locator('[data-ticket-price]').fill('200000');
    const submit = page.locator('[data-ticket-submit]');
    await expect(submit).toBeEnabled({ timeout: 15_000 });
    await submit.click();

    // clock 默认 5min 一次；bar 到达也会 requestTick，等订单/成交事件真实到达。
    await expect(shell.locator('[data-kind="venue"]:visible').first()).toBeVisible({ timeout: 120_000 });
    await expect(shell.locator('[data-chat-fill]:visible').first()).toBeVisible({ timeout: 30_000 });

    // 远端 journal 流的分页入口是 [data-chat-history]（不是旧的 pageSize 折叠按钮）。
    // 窗口上限 500 条：这条短会话通常一次加载完，此时控件根本不渲染。
    // 只有确实存在且有更早一页时才验证点击后行数增长。
    const earlier = shell.locator('[data-chat-history]');
    if (await earlier.count() > 0 && await earlier.getAttribute('data-chat-history') === 'more') {
      const before = await shell.locator('[data-chat-row]').count();
      await earlier.getByRole('button').click();
      await expect.poll(async () => shell.locator('[data-chat-row]').count()).toBeGreaterThan(before);
    }
    await page.screenshot({ path: testInfo.outputPath('rich-balanced.png'), fullPage: true });

    // detailed 展开全部过程；compact 折叠过程，只留 high。
    await shell.locator('[data-chat-mode-trigger]').click();
    await page.locator('[data-chat-mode-option="detailed"]').click();
    await expect(shell.locator('[data-chat-fold]')).toHaveCount(0);
    await page.screenshot({ path: testInfo.outputPath('rich-detailed.png'), fullPage: true });

    await shell.locator('[data-chat-mode-trigger]').click();
    await page.locator('[data-chat-mode-option="compact"]').click();
    await expect(shell.locator('[data-chat]')).toHaveAttribute('data-mode', 'compact');
    await page.screenshot({ path: testInfo.outputPath('rich-compact.png'), fullPage: true });
  });
});
