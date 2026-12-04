/**
 * 模板二：先纸面盘跑一周（营销漏斗第 3 段，5–30 分钟）。
 *
 * 需求文档：dsh-invest-marketing/vault/Campaigns/首跑漏斗：引导页与三个模板场景.md
 *
 * 这条故事目前是 `fixme`。缺引导页第三屏与模板卡（`onboarding-template-paper`），
 * 以及按画像市场切骨架的 paper 预设。现有策略向导与 paper 执行会话已经存在，
 * 模板卡落地后本故事直接复用它们，只把入口换成卡片。
 *
 * 验收：crypto 画像 → BTC 永续 1 小时策略 → paper 会话运行中，磁盘上出现
 * `.dsh/invest/strategies/<slug>/sessions/<slug>/`。
 */
import { existsSync } from 'node:fs';
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { workspaceDir } from '../support/env.ts';
import { openOnboardingTemplates } from './helpers.ts';

test.fixme(
  'US-50 模板二：先纸面盘跑一周（paper 会话运行中，会话目录落盘）',
  async ({ page }, testInfo) => {
    const templates = await openOnboardingTemplates(page, 'crypto', 'paper-trade');

    const card = templates.getByTestId('onboarding-template-paper');
    await expect(card).toContainText('先纸面盘跑一周');
    await expect(card).toContainText('不动真钱');
    await card.click();

    // 模板准备 prompt 与预置数据；账户、策略、执行会话由 agent 按画像落地。
    const composer = page.locator('[data-input-scroll] [contenteditable="true"]');
    await expect(composer).toContainText('paper', { timeout: 30_000 });

    // 产出：执行会话运行中，停在「交易动态」。
    const shell = page.locator('[data-session-shell]');
    await expect(shell).toBeVisible({ timeout: 60_000 });
    await expect(page.getByRole('button', { name: /Stop executor session|停止执行会话/ }).first()).toBeVisible();
    await expect(page.locator('[data-view-tab="trade"]')).toHaveAttribute('aria-selected', 'true');

    // 判定：策略目录下真的有会话目录，checkpoint 是 paper。
    const invest = join(workspaceDir(), '.dsh', 'invest');
    const strategies = JSON.parse(await readFile(join(invest, 'strategies.json'), 'utf8')) as {
      strategies?: { slug?: string }[];
    };
    const slugs = (strategies.strategies ?? []).map((one) => one.slug).filter((one): one is string => typeof one === 'string');
    const sessionDirs: string[] = [];
    for (const slug of slugs) {
      const sessions = join(invest, 'strategies', slug, 'sessions');
      if (!existsSync(sessions)) continue;
      for (const id of await readdir(sessions)) sessionDirs.push(join(sessions, id));
    }
    expect(sessionDirs.length, '至少一条执行会话目录').toBeGreaterThan(0);
    const checkpoint = JSON.parse(await readFile(join(sessionDirs.at(-1)!, 'checkpoint.json'), 'utf8')) as {
      execution?: { kind?: string };
    };
    expect(checkpoint.execution?.kind).toBe('paper');

    await page.screenshot({ path: testInfo.outputPath('journey-template-paper.png'), fullPage: true });
  },
);
