/**
 * US-EXEC-TABS-DOCK：执行会话的页签顺序、底部 dock 留白/阴影与底部盈亏配色。
 *
 * 行为轨迹：种一条 paper 执行会话 → 打开会话 → 看页签顺序 → 量 dock 的左右
 * 留白与投影 → 把涨跌配色切到绿涨红跌，底部收益数字跟着变绿。
 */
import { expect, test, type Locator, type Page } from '@playwright/test';
import { openSeededExecutorSession, openTrading, seedJsonlSession, unique } from '../../support/trading.ts';

async function expectTabUnderline(shell: Locator): Promise<void> {
  const active = shell.locator('[data-view-tab][aria-selected="true"]');
  const line = await active.evaluate((tab) => {
    const scroll = tab.closest('.dsh-invest-executor-session-tabs-scroll');
    const header = tab.closest('[data-session-header]');
    if (!scroll || !header) throw new Error('session tab strip missing');
    const style = getComputedStyle(tab, '::after');
    const bottom = tab.getBoundingClientRect().bottom - parseFloat(style.bottom);
    const label = document.createRange();
    label.selectNodeContents(tab);
    return {
      // 只读伪元素的 height 会漏掉被横向滚动容器裁掉的那一半。
      visibleHeight: parseFloat(style.height) - Math.max(0, bottom - scroll.getBoundingClientRect().bottom),
      divider: getComputedStyle(header).borderBottomWidth,
      overlap: bottom - header.getBoundingClientRect().bottom + parseFloat(getComputedStyle(header).borderBottomWidth),
      widthDelta: parseFloat(style.width) - label.getBoundingClientRect().width,
      matchesText: style.backgroundColor === getComputedStyle(tab).color,
    };
  });
  expect(line.visibleHeight).toBe(2);
  expect(line.divider).toBe('0.5px');
  expect(line.overlap).toBeCloseTo(1);
  expect(Math.abs(line.widthDelta)).toBeLessThan(1);
  expect(line.matchesText).toBe(true);
}

/**
 * 给只读快照补一个有盈亏的组合，底部统计行才有正收益可量颜色。
 * 其余字段（执行器、事件、历史）仍来自真实会话。
 */
async function mockPositivePnlView(page: Page): Promise<void> {
  await page.route((url) => {
    const parts = url.pathname.split('/').filter((part) => part !== '');
    return parts.length === 3 && parts[0] === 'dsh-invest' && parts[1] === 'executor-sessions';
  }, async (route) => {
    if (route.request().method() !== 'GET') {
      await route.fallback();
      return;
    }
    const response = await route.fetch();
    const view = await response.json() as {
      accounts: Array<{ executorId: string; accountId: string; mode?: string }>;
      portfolio: Record<string, unknown>;
      [key: string]: unknown;
    };
    const account = view.accounts[0];
    if (account === undefined) {
      await route.fulfill({ response });
      return;
    }
    const slice = {
      executorId: account.executorId,
      accountId: account.accountId,
      ...(account.mode === undefined ? {} : { mode: account.mode }),
      currency: 'USDT',
      equity: '12500',
      unrealizedPnl: '2500',
      exposure: '0',
    };
    await route.fulfill({
      response,
      json: {
        ...view,
        // 首帧之后不再拉增量流，免得真实快照把这份确定性组合覆盖回去。
        asOfSeq: 0,
        portfolio: { ...view.portfolio, currency: 'USDT', equity: '12500', unrealizedPnl: '2500', exposure: '0', byAccount: [slice] },
      },
    });
  });
}

// 只模拟页面 DPR 时 Chromium 仍按宿主屏幕取整边框，浏览器也要用 2 倍缩放。
test.use({ deviceScaleFactor: 2, launchOptions: { args: ['--force-device-scale-factor=2'] } });

test.describe('US-EXEC-TABS-DOCK 页签顺序、dock 留白阴影与底部收益配色', () => {
  test('交易详情排第一，dock 左右留白与柔和投影对齐宿主 InputBar，收益色跟涨跌配色', async ({ page }, testInfo) => {
    test.setTimeout(180_000);
    await openTrading(page);
    const seeded = await seedJsonlSession(page, unique('e2e-dock-look'), 'e2e-dock-look');
    await mockPositivePnlView(page);
    await openSeededExecutorSession(page, seeded);

    const shell = page.locator('[data-session-shell]');
    await expect(shell).toBeVisible({ timeout: 25_000 });

    // 交易详情第一、策略第二、对话第三；插件注入的动作页仍排在轨迹之后。
    const tabIds = await shell.locator('[data-view-tab]').evaluateAll((nodes) =>
      nodes.map((node) => node.getAttribute('data-view-tab')));
    expect(tabIds).toEqual(['trade', 'strategy', 'chat', 'trajectory', 'executor-context:actions', 'history', 'fills']);
    await expect(shell.locator('[data-view-tab="trade"]')).toHaveAttribute('aria-selected', 'true');
    await expectTabUnderline(shell);

    // dock 的左右留白读同一个 side gap（与宿主 InputBar 的 side clearance 同源），
    // 描边与柔和投影走 elevation，不再叠 1px border。
    const dock = shell.locator('[data-dock]');
    const metrics = await page.evaluate(() => {
      const root = document.querySelector('[data-session-shell]');
      const stage = root?.querySelector('[data-session-stage]');
      const element = root?.querySelector('[data-dock]');
      if (stage === null || stage === undefined || element === null || element === undefined) throw new Error('dock or stage missing');
      const stageRect = stage.getBoundingClientRect();
      const dockRect = element.getBoundingClientRect();
      const dockStyle = getComputedStyle(element);
      return {
        gap: parseFloat(getComputedStyle(stage).getPropertyValue('--ex-composer-side-gap')),
        left: dockRect.left - stageRect.left,
        right: stageRect.right - dockRect.right,
        shadow: dockStyle.boxShadow,
        border: dockStyle.borderTopWidth,
      };
    });
    expect(metrics.gap).toBeGreaterThan(0);
    expect(Math.abs(metrics.left - metrics.right)).toBeLessThan(1);
    expect(metrics.left).toBeGreaterThanOrEqual(metrics.gap - 1);
    expect(metrics.shadow).not.toBe('none');
    expect(metrics.border).toBe('0px');

    // 底部统计行显示的是正收益；涨跌配色由根元素变量决定，收益数字必须跟着变。
    const pnl = shell.locator('[data-foot="pnl"]');
    await expect(pnl).toContainText('+2,500.00', { timeout: 20_000 });
    await page.evaluate(() => {
      document.documentElement.style.setProperty('--dsh-invest-up', '#0ecb81');
      document.documentElement.style.setProperty('--dsh-invest-down', '#f6465d');
    });
    await expect.poll(() => pnl.evaluate((element) => getComputedStyle(element).color)).toBe('rgb(14, 203, 129)');
    await page.evaluate(() => {
      document.documentElement.style.setProperty('--dsh-invest-up', '#f6465d');
      document.documentElement.style.setProperty('--dsh-invest-down', '#0ecb81');
    });
    await expect.poll(() => pnl.evaluate((element) => getComputedStyle(element).color)).toBe('rgb(246, 70, 93)');

    await page.screenshot({ path: testInfo.outputPath('exec-tabs-dock-look.png'), fullPage: true });
    await dock.screenshot({ path: testInfo.outputPath('exec-tabs-dock-look-dock.png') });

    await page.emulateMedia({ colorScheme: 'dark' });
    await page.waitForTimeout(300);
    expect(await dock.evaluate((element) => getComputedStyle(element).boxShadow)).not.toBe('none');
    await page.screenshot({ path: testInfo.outputPath('exec-tabs-dock-look-dark.png'), fullPage: true });

    // 窄容器收成 8px 留白，dock 仍在 stage 内、没有横向溢出。
    await page.emulateMedia({ colorScheme: 'light' });
    await page.setViewportSize({ width: 390, height: 900 });
    await page.waitForTimeout(300);
    const narrow = await page.evaluate(() => {
      const root = document.querySelector('[data-session-shell]');
      const stage = root?.querySelector('[data-session-stage]');
      const element = root?.querySelector('[data-dock]');
      if (stage === null || stage === undefined || element === null || element === undefined) throw new Error('dock or stage missing');
      const stageRect = stage.getBoundingClientRect();
      const dockRect = element.getBoundingClientRect();
      return {
        gap: parseFloat(getComputedStyle(stage).getPropertyValue('--ex-composer-side-gap')),
        left: dockRect.left - stageRect.left,
        right: stageRect.right - dockRect.right,
        viewportOverflow: document.documentElement.scrollWidth - window.innerWidth,
      };
    });
    expect(narrow.gap).toBe(8);
    expect(narrow.left).toBeGreaterThanOrEqual(narrow.gap - 1);
    expect(narrow.right).toBeGreaterThanOrEqual(narrow.gap - 1);
    expect(narrow.viewportOverflow).toBeLessThanOrEqual(1);
    await page.screenshot({ path: testInfo.outputPath('exec-tabs-dock-look-narrow.png'), fullPage: true });
    await shell.locator('[data-view-tab="history"]').click();
    await expect(shell.locator('[data-view-tab="history"]')).toHaveAttribute('aria-selected', 'true');
    await expectTabUnderline(shell);
  });
});
