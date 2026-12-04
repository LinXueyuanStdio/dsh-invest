/**
 * 模板一：盯住一只票（营销漏斗第 2 段，1–5 分钟）。
 *
 * 需求文档：dsh-invest-marketing/vault/Campaigns/首跑漏斗：引导页与三个模板场景.md
 *
 * 这条故事目前是 `fixme`。缺三块实现：
 *   1. 引导页第三屏三张模板卡（合同：`onboarding-templates` /
 *      `onboarding-template-watch`，`OnboardingState.templates` 记录已跑过的卡）；
 *   2. 卡片经 `uiWorkspace.startSession` 预填模板 prompt；
 *   3. 按「标的 + 跌穿现价 3%」建价格触发器 —— 现有 `market.alert` 只是工作日
 *      每 15 分钟扫一次自选，没有单标的阈值。
 *
 * 落地后去掉 `fixme`，这条就是验收：cn 画像 → 600519 日线 + 一条 MA，
 * 「我的 → 自动化任务」多一条等待中的触发器。
 */
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { dshHome, workspaceDir } from '../support/env.ts';
import { openOnboardingTemplates } from './helpers.ts';

test.fixme(
  'US-49 模板一：盯住一只票（600519 日线 + MA，自动化任务多一条等待中）',
  async ({ page }, testInfo) => {
    const templates = await openOnboardingTemplates(page, 'cn', 'watch');

    // 卡面只写标题、一句话、耗时与产出物名称。
    const card = templates.getByTestId('onboarding-template-watch');
    await expect(card).toContainText('盯住一只票');
    await expect(card).toContainText('跌破价就叫我');
    await card.click();

    // 卡片只准备 prompt；执行仍走宿主的 uiWorkspace.startSession。
    const composer = page.locator('[data-input-scroll] [contenteditable="true"]');
    await expect(composer).toContainText('600519', { timeout: 30_000 });
    await expect(composer).toContainText('3%');

    // 产出 1：图表是 600519 日线 + 一条 MA。
    await page.locator('.dsh-invest-nav-item[data-nav-id="chart"]').click();
    const slug = await page
      .locator('.dsh-invest-chart-tabs [role="tab"][aria-selected="true"]')
      .getAttribute('data-slug');
    expect(slug, '当前图表 tab 有 slug').toBeTruthy();
    const doc = JSON.parse(await readFile(
      join(workspaceDir(), '.dsh', 'invest', 'charts', slug!, 'chart.json'),
      'utf8',
    )) as { symbol?: string; timeframe?: string; studies?: unknown[] };
    expect(doc.symbol).toContain('600519');
    expect(doc.timeframe).toBe('1D');
    expect(doc.studies?.length ?? 0).toBeGreaterThanOrEqual(1);

    // 产出 2：「我的 → 自动化任务」里多一条等待中的触发器。
    await page.locator('.dsh-invest-nav-item[data-nav-id="me"]').click();
    await page.locator('.dsh-invest-me-row[data-entry-id="schedule"]').click();
    const board = page.getByTestId('schedule-page');
    await expect(board).toBeVisible({ timeout: 20_000 });
    const row = board.locator('.dsh-invest-schedule-row').filter({ hasText: '600519' }).first();
    await expect(row).toBeVisible();
    await expect(row).toHaveAttribute('data-state', /active|next/);

    // 状态落盘：templates 记住已跑过的卡，重开不再出现模板屏。
    const home = dshHome();
    expect(home, '需要 DSH_E2E_HOME 读 onboarding.json').toBeTruthy();
    const state = JSON.parse(await readFile(join(home!, 'invest', 'onboarding.json'), 'utf8')) as {
      templates?: string[];
    };
    expect(state.templates).toContain('watch');

    await page.screenshot({ path: testInfo.outputPath('journey-template-watch.png'), fullPage: true });
  },
);
