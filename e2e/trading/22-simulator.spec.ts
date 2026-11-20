/**
 * 用户故事：从策略页右上角「模拟交易」进入本地模拟执行器管理页；管理页按
 * 插件 → 市场 → 品种分层，e2e profile 装的 Binance 现货安装行在「安装中」。
 * 返回策略列表后新建一条策略，它的 Run 弹窗给出「没有可用的本地模拟执行器」
 * 空态，并可一键跳回管理页。
 *
 * 数据台账的类型×频率矩阵需要真实 series，隔离工作区里没有湖数据，因此矩阵由
 * `tests/client/simulator-data-page.spec.tsx` 覆盖；这条故事钉的是入口、管理页与
 * Run 空态在真实页面上的呈现。
 *
 * @module e2e/trading/22-simulator
 */

import { expect, test } from '@playwright/test';
import { createStrategy, enterTrading, openChart, passModalGates, unique } from './helpers.ts';

test.describe('US-22 模拟交易入口、管理页与 Run 空态', () => {
  test('入口打开管理页；全不可用时 Run 空态跳回管理页', async ({ page }, testInfo) => {
    test.setTimeout(180_000);
    await openChart(page);
    await passModalGates(page);
    await enterTrading(page);

    const entry = page.getByTestId('trading-downloads');
    /*
     * 模拟交易入口只在**策略列表**视图渲染：会话可能恢复 Run 视图或策略详情
     * （新 Header 的面包屑根按钮）;`enterTrading` 也可能落进旧管理工作区
     * （那里整块没有 Header，只有一条「返回策略」）。两者各自有回列表的控件，
     * 一直点到入口出现为止 —— 入口本身就是「我在列表上」的判据。
     */
    const legacyBack = page.locator('.dsh-invest-workspace-legacy-bar').getByRole('button');
    const crumbRoot = page.getByTestId('trading-breadcrumb-root');
    for (let attempt = 0; attempt < 10 && !(await entry.isVisible().catch(() => false)); attempt += 1) {
      if (await legacyBack.isVisible().catch(() => false)) {
        await legacyBack.click({ timeout: 8_000 }).catch(() => {});
      } else if (await crumbRoot.isVisible().catch(() => false)) {
        await crumbRoot.click({ timeout: 8_000 }).catch(() => {});
      }
      await page.waitForTimeout(400);
    }
    await expect(entry).toBeVisible({ timeout: 20_000 });
    await expect(entry).toContainText(/模拟交易|Paper trading/);
    await entry.click();

    const manager = page.getByTestId('simulator-page');
    await expect(manager).toBeVisible({ timeout: 15_000 });
    await expect(manager).toContainText(/模拟交易|Paper trading/);
    await expect(manager).toContainText(/插件|Plugins/);

    /*
     * 真实安装行：e2e profile 装了 Binance 插件，隔离工作区里它还没同步完，
     * 所以现货那一行是「安装中」。分层由 `data-level` 表达，行本身带 `data-state`。
     * 插件层显示插件包名的去前缀（`dsh-invest-provider-binance` → `binance`），
     * 市场层显示 venue 的展示名（`Binance`），所以这两层的大小写不同。
     */
    const pluginRow = manager.locator('tr[data-level="plugin"]').filter({ hasText: /binance/i }).first();
    await expect(pluginRow).toBeVisible({ timeout: 20_000 });
    await expect(manager.locator('tr[data-level="market"]').filter({ hasText: /binance/i }).first()).toBeVisible();
    const installing = manager.locator('tr.dsh-invest-simulator-row[data-state="installing"]').filter({ hasText: /binance:spot/i }).first();
    await expect(installing).toBeVisible({ timeout: 20_000 });
    await expect(installing).toContainText(/现货|Spot/);
    await expect(installing).toContainText(/安装中|Installing/);
    await page.screenshot({ path: testInfo.outputPath('us22-simulator-manager.png'), fullPage: true });

    // 返回策略：管理页卸掉，入口重新出现（它只在列表视图渲染）。
    await manager.getByRole('button', { name: /返回策略|Back to strategies/ }).click();
    await expect(manager).toHaveCount(0);
    await expect(entry).toBeVisible({ timeout: 15_000 });

    const name = `E2E Sim ${unique('run')}`;
    const strategyId = unique('e2e-sim');
    // 列表已可见，`enterTrading` 会走「更多 → 管理工作区」落到内联创建表单。
    await enterTrading(page);
    await createStrategy(page, strategyId, name);

    // 建完的策略要在列表里才能从它的行打开 Run 弹窗；旧管理页的返回条回到列表。
    await legacyBack.click({ timeout: 8_000 });
    await expect(entry).toBeVisible({ timeout: 15_000 });
    const runButton = page.getByTestId(`strategy-run-${strategyId}`);
    await expect(runButton).toBeVisible({ timeout: 20_000 });
    await runButton.click();

    const empty = page.getByTestId('run-empty-simulator');
    await expect(empty).toBeVisible({ timeout: 30_000 });
    await expect(empty).toContainText(/没有可用的本地模拟执行器|No local paper executor/);
    const cta = empty.getByRole('button', { name: /打开模拟交易|Open paper trading/ });
    await expect(cta).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('us22-run-empty.png'), fullPage: true });

    await cta.click();
    const reopened = page.getByTestId('simulator-page');
    await expect(reopened).toBeVisible({ timeout: 15_000 });
    await expect(reopened.locator('tr.dsh-invest-simulator-row[data-state="installing"]').first()).toBeVisible({ timeout: 20_000 });
    await page.screenshot({ path: testInfo.outputPath('us22-simulator-after-cta.png'), fullPage: true });
  });
});
