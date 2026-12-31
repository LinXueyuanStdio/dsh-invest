import { expect, test } from '@playwright/test';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { appUrl, dshHome, workspaceDir } from '../../support/env.ts';
import { clickThroughGates, dismissHostGates } from '../../support/gates.ts';
import { DOMESTIC } from '../../support/personas.ts';
import { ensureRailNav } from '../../support/trading.ts';
import { onboardingDialog, onboardingPage } from '../../support/onboarding.ts';

// 普通全量运行共用带插件的 profile。CI 单列 install 套件并创建独立宿主。
test.skip(!process.env.DSH_E2E_PATH, '独立运行 e2e/install/core');
test.describe.configure({ retries: 0 });
test.use(DOMESTIC.browser);

test('只安装核心包，能查看安装指引、保存无数据源策略并打开宿主插件页', async ({ page }, testInfo) => {
  expect(process.env.DSH_E2E_INSTALL).toBe('core');
  const home = dshHome();
  if (!home) throw new Error('DSH_E2E_HOME is not set');
  const installed = await readdir(join(home, 'profiles', 'web', 'node_modules'));
  expect(installed.filter((name) => /^dsh-invest(?:-|$)/u.test(name))).toEqual(['dsh-invest']);

  page.setDefaultTimeout(15_000);
  await page.goto(appUrl(), { waitUntil: 'domcontentloaded' });
  const invest = page.getByRole('button', { name: /^(Invest|投资)$/u }).first();
  await expect(invest).toBeVisible();
  await clickThroughGates(page, invest);
  const guide = page.getByTestId('provider-guide');
  await expect(guide).toBeVisible();
  await dismissHostGates(page);
  await expect(page.locator('[data-dsh-onboarding]')).toHaveAttribute('data-status', 'new');
  await expect(onboardingDialog(page)).toBeHidden();
  await expect(onboardingPage(page)).toBeHidden();
  const { health, sources, boot, charts } = await page.evaluate(async () => ({
    boot: await (await fetch('/dsh-invest/bootstrap')).json(),
    charts: await (await fetch('/dsh-invest/charts')).json(),
    health: await (await fetch('/dsh-invest/health')).json(),
    sources: await (await fetch('/dsh-invest/sources')).json(),
  }));
  expect(health).toMatchObject({ ok: true, name: 'dsh-invest', version: process.env.DSH_E2E_EXPECT_CORE_VERSION });
  expect(sources.sources).toEqual([]);
  const empty = { charts: [], open: [], active: null };
  expect(boot.charts).toMatchObject(empty);
  expect(boot.document).toBeUndefined();
  expect(charts).toMatchObject(empty);
  const chartsDir = join(workspaceDir(), '.dsh', 'invest', 'charts');
  await expect(readdir(chartsDir)).rejects.toMatchObject({ code: 'ENOENT' });
  const nav = page.locator('.dsh-invest-nav-item');
  await expect(nav).toHaveText([/Chart|图表/u, /Strategy|策略/u]);
  await expect(guide.getByRole('heading')).toHaveText(/安装数据源插件|Install a data provider/u);
  await expect(guide.locator('code')).toHaveText(/^dsh-invest-provider-\S+$/u);
  await dismissHostGates(page);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.mouse.move(1, 1);
  await page.screenshot({ path: testInfo.outputPath('core.png'), animations: 'disabled' });

  const chart = page.locator('[data-nav-id="chart"]');
  await ensureRailNav(page);
  await chart.press('ArrowRight');
  const quickSwitch = page.locator('.dsh-invest-nav-popover');
  await expect(quickSwitch).toContainText(await guide.getByRole('heading').innerText());
  await page.keyboard.press('Escape');
  await expect(quickSwitch).toBeHidden();

  await ensureRailNav(page);
  await page.locator('[data-nav-id="strategy"]').click();
  await page.getByTestId('trading-new-strategy').click();
  await page.getByTestId('disclaimer-ack').check();
  await page.getByTestId('disclaimer-confirm').click();
  const wizard = page.getByTestId('strategy-wizard');
  await wizard.getByTestId('wizard-choice-prompt').click();
  const prompt = 'Record a research hypothesis without placing orders.';
  await wizard.getByTestId('wizard-prompt').fill(prompt);
  await wizard.getByTestId('wizard-name').fill('Offline draft');
  const next = wizard.getByTestId('wizard-next');
  await next.click();
  await expect(wizard.getByTestId('wizard-no-sources')).toBeVisible();
  await next.click();
  await expect(wizard.getByTestId('wizard-rule-human-approval')).toBeVisible();
  await next.click();
  await wizard.getByTestId('wizard-create').click();
  await expect(wizard).toBeHidden();
  await expect(page.locator('.dsh-invest-strategy-row').filter({ hasText: 'Offline draft' })).toBeVisible();
  const document = join(workspaceDir(), '.dsh', 'invest', 'strategies', 'offline-draft', 'strategy.md');
  expect(await readFile(document, 'utf8')).toContain(prompt);

  await ensureRailNav(page);
  await chart.click();
  const plugins = guide.getByRole('button', { name: /打开插件页|Open Plugins/u });
  await expect(plugins).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: 'dark' });
  await plugins.click({ trial: true });
  expect(await guide.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
  await page.screenshot({ path: testInfo.outputPath('core-narrow.png'), animations: 'disabled' });
  await expect(readdir(chartsDir)).rejects.toMatchObject({ code: 'ENOENT' });
  await plugins.click();
  await expect(page.getByRole('button', { name: /^(添加插件|Add plugin)$/iu })).toBeVisible();
});
