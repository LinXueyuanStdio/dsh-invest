import { expect, test } from '@playwright/test';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { resolveDshBin } from '../../../packages/dsh-invest/scripts/dsh-bin.mjs';
import { defaultWorkspace, run, startDsh, stopChild, welcomeNoticePatch, workspacePatch } from '../../../scripts/e2e/dsh-process.mjs';
import { dshHome } from '../../support/env.ts';
import { clickThroughGates, dismissHostGates, passModalGates } from '../../support/gates.ts';
import { suppressOnboarding } from '../../support/onboarding.ts';
import { DOMESTIC } from '../../support/personas.ts';
import { ensureRailNav } from '../../support/trading.ts';

test.skip(!process.env.DSH_E2E_PATH, '独立运行 e2e/install/core');
test.describe.configure({ retries: 0 });
test.use(DOMESTIC.browser);

test('安装 dsh-invest-app-industry-chain 后能打开产业链并保留世界', async ({ page }, testInfo) => {
  test.setTimeout(360_000);
  const home = await mkdtemp(join(dshHome()!, 'chain-'));
  const profile = join(home, 'profiles', 'web');
  const documents = join(home, 'documents');
  const workspace = defaultWorkspace(documents);
  const env = { ...process.env, DSH_HOME: home };
  const world = 'dsh-invest-app-world';
  const chain = 'dsh-invest-app-industry-chain';
  const version = async (name: string) =>
    JSON.parse(await readFile(join(profile, 'node_modules', name, 'package.json'), 'utf8')).version;
  const add = (spec: string) => run(resolveDshBin(), ['plugin', '--profile', 'web', 'add', spec], { env });

  try {
    await mkdir(workspace, { recursive: true });
    // 与仓库一致，明确拒绝可选脚本，避免 pnpm 11 在安装工作台时因未审批而退出。
    await mkdir(profile, { recursive: true });
    await writeFile(join(profile, 'pnpm-workspace.yaml'), 'allowBuilds:\n  bufferutil: false\n  ccxt: false\n');
    add('dsh-invest-workbench@1.0.10');
    add(world + '@0.1.5');
    expect(await version(world)).toBe('0.1.5');
    add(chain + '@0.1.1');
    expect(await version(chain)).toBe('0.1.1');
    expect.soft(await version(world).catch(() => undefined), '安装产业链后世界仍在').toBe('0.1.5');
    await writeFile(join(profile, 'cordis.patch.yml'), `${workspacePatch(documents)}\n${welcomeNoticePatch()}\n`);
    const server = startDsh({ dshHome: home, workspace, env });
    try {
      await suppressOnboarding(page);
      await page.goto(await server.url, { waitUntil: 'domcontentloaded' });
      const invest = page.getByRole('button', { name: /^(投资|Invest)$/u }).first();
      await expect(invest).toBeVisible();
      await clickThroughGates(page, invest);
      await dismissHostGates(page);
      /*
       * 宽档竖栏会自动收起；收起时 nav 按钮滑到宿主左栏下面，点击会被左栏拦下。
       * 过门框会挪走指针让竖栏重新收起，所以每轮都先过门、再把指针放进热区、马上点。
       */
      const chainNav = page.locator('.dsh-invest-nav-item[data-nav-id="chain"]');
      await expect(async () => {
        await passModalGates(page);
        await ensureRailNav(page);
        await chainNav.click({ timeout: 3_000 });
      }).toPass({ timeout: 60_000, intervals: [400, 800] });
      await expect(page.locator('.dsh-invest-chain .ic-switch')).toBeVisible();
      await expect(page.locator('.dsh-invest-nav-item[data-nav-id="world"]')).toBeVisible();
      await page.screenshot({ path: testInfo.outputPath('industry-chain.png'), animations: 'disabled' });
    } finally {
      await stopChild(server.child);
    }
  } finally {
    if (process.env.DSH_E2E_KEEP !== '1') await rm(home, { recursive: true, force: true });
  }
});
