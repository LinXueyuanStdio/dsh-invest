/**
 * 模板三：一句话出图（营销漏斗第 2 段，1–5 分钟）。
 *
 * 需求文档：dsh-invest-marketing/vault/Campaigns/首跑漏斗：引导页与三个模板场景.md
 *
 * 这条故事目前是 `fixme`。缺引导页第三屏与模板卡（`onboarding-template-chart`），
 * 也缺一条「写指标脚本 → 挂到图上」的脚本化模型回合 —— 现有
 * `e2e/fixtures/scripted-model.mjs` 只覆盖账户/策略/会话/下单与 `chart.screenshot`，
 * 故事跑之前要么接真实模型，要么给脚本化模型补这条工具序列。
 *
 * 验收：预填 prompt「BB + MACD + 我画的线」→ 当前图表 `chart.json` 里出现
 * 两条指标（BB、MACD）与至少一条画线。
 */
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { workspaceDir } from '../support/env.ts';
import { openOnboardingTemplates } from './helpers.ts';

test.fixme(
  'US-51 模板三：一句话出图（BB + MACD + 一条画线）',
  async ({ page }, testInfo) => {
    const templates = await openOnboardingTemplates(page, 'crypto', 'research');

    const card = templates.getByTestId('onboarding-template-chart');
    await expect(card).toContainText('一句话出图');
    await expect(card).toContainText('BB + MACD + 我画的线');
    await card.click();

    // 预填 prompt 里带三样产出物，agent 写脚本并挂到图上。
    const composer = page.locator('[data-input-scroll] [contenteditable="true"]');
    await expect(composer).toContainText('BB + MACD + 我画的线', { timeout: 30_000 });

    // 产出：当前图表文档里两条指标与一条画线。
    const slug = await page
      .locator('.dsh-invest-chart-tabs [role="tab"][aria-selected="true"]')
      .getAttribute('data-slug');
    expect(slug, '当前图表 tab 有 slug').toBeTruthy();
    const path = join(workspaceDir(), '.dsh', 'invest', 'charts', slug!, 'chart.json');
    await expect.poll(async () => {
      const doc = JSON.parse(await readFile(path, 'utf8')) as {
        studies?: { name?: string }[];
        drawings?: unknown[];
      };
      const names = (doc.studies ?? []).map((one) => one.name ?? '').join(' ');
      return {
        studies: doc.studies?.length ?? 0,
        hasBb: /bollinger|BB/iu.test(names),
        hasMacd: /macd/iu.test(names),
        drawings: doc.drawings?.length ?? 0,
      };
    }, { timeout: 60_000 }).toMatchObject({ hasBb: true, hasMacd: true, drawings: 1 });

    await page.screenshot({ path: testInfo.outputPath('journey-template-chart.png'), fullPage: true });
  },
);
