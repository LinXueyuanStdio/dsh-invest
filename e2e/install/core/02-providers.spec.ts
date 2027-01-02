import { expect, test, type Page } from '@playwright/test';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { resolveDshBin } from '../../../packages/dsh-invest/scripts/dsh-bin.mjs';
import { defaultWorkspace, packPlugin, run, startDsh, stopChild, welcomeNoticePatch, workspacePatch } from '../../../scripts/e2e/dsh-process.mjs';
import { startMockTushare } from '../../fixtures/mock-tushare.mjs';
import { dshHome } from '../../support/env.ts';
import { clickThroughGates, dismissHostGates } from '../../support/gates.ts';
import { suppressOnboarding } from '../../support/onboarding.ts';
import { DOMESTIC } from '../../support/personas.ts';

test.skip(!process.env.DSH_E2E_PATH, '独立运行 e2e/install/core');
test.describe.configure({ retries: 0 });

const tencent = 'dsh-invest-provider-tencent-finance';
const tushare = 'dsh-invest-provider-tushare';
const plugins = ['dsh-invest', tencent, tushare];
const tarballs: string[] = [];

test.beforeAll(async () => {
  const home = dshHome();
  const core = process.env.DSH_E2E_CORE_TARBALL;
  if (!home || !core) throw new Error('请用 DSH_E2E_PATH=e2e/install/core pnpm run e2e:run 启动');
  tarballs.push(core);
  for (const name of [tencent, tushare]) {
    tarballs.push(await packPlugin(resolve('integrations', name), home, process.env));
  }
});

async function invest(page: Page, url: string) {
  // 不点引导里的市场选项，否则会把「无偏好」变成有偏好。
  await suppressOnboarding(page);
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  const button = page.getByRole('button', { name: /^(投资|Invest)$/u }).first();
  await expect(button).toBeVisible();
  await clickThroughGates(page, button);
  await dismissHostGates(page);
}

async function api(page: Page, path: string, body?: object) {
  return page.evaluate(async ({ path, body }) => {
    const response = await fetch('/dsh-invest/' + path, body === undefined ? {} : {
      method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
    });
    if (!response.ok) throw new Error(path + ' HTTP ' + response.status);
    return response.json();
  }, { path, body });
}

const cases = [
  { id: 'none', title: '无市场偏好', markets: [], venue: 'tencent', ticker: '600519', timeframe: '60' },
  { id: 'hk', title: '港股优先于 A 股', markets: ['hk', 'cn'], venue: 'tencent.hk', ticker: 'hk00700', timeframe: 'D' },
];

for (const scenario of cases) {
  test(`${scenario.title}，依次安装核心、腾讯、TuShare`, async ({ browser }, testInfo) => {
    test.setTimeout(360_000);
    const home = await mkdtemp(join(dshHome()!, 'install-'));
    const profile = join(home, 'profiles', 'web');
    const mock = await startMockTushare();
    const env: NodeJS.ProcessEnv = { ...process.env, DSH_HOME: home, TUSHARE_ORIGIN: mock.url, TUSHARE_TOKEN: '' };
    delete env.FORCE_COLOR;
    const { id, markets, venue, ticker, timeframe } = scenario;
    let firstSlug: string | undefined;
    const stages = ['core', 'tencent', 'tushare', 'fresh', 'configured'] as const;
    try {
      for (const [step, stage] of stages.entries()) {
        // 前三步在同一工作区逐个加包。后两步沿用安装和用户画像，换空工作区验证首图。
        const fresh = stage === 'fresh' || stage === 'configured';
        const documents = join(home, fresh ? stage : 'documents');
        const workspace = defaultWorkspace(documents);
        const chartsDir = join(workspace, '.dsh', 'invest', 'charts');
        await mkdir(workspace, { recursive: true });
        if (!fresh) {
          run(resolveDshBin(), ['plugin', '--profile', 'web', 'add', tarballs[step]], { env });
        }
        await writeFile(join(profile, 'cordis.patch.yml'), `${workspacePatch(documents)}\n${welcomeNoticePatch()}\n`);
        const installed = (await readdir(join(profile, 'node_modules'))).filter(name => name.startsWith('dsh-invest'));
        expect(installed.sort()).toEqual(plugins.slice(0, step + 1));
        if (stage !== 'tushare') await expect(readdir(chartsDir)).rejects.toMatchObject({ code: 'ENOENT' });
        const configured = stage === 'configured';
        const page = await browser.newPage(DOMESTIC.browser);
        const server = startDsh({ dshHome: home, workspace, env: { ...env, TUSHARE_TOKEN: configured ? 'e2e' : '' } });
        try {
          await invest(page, await server.url);
          if (stage === 'core' && markets.length) {
            await api(page, 'profile', { profile: { version: 1, updatedAt: new Date().toISOString(), markets } });
          }
          const boot = await api(page, 'bootstrap');
          expect(boot.onboarding.profile?.markets ?? []).toEqual(markets);
          expect(boot.onboarding.answers).toBeUndefined();
          const sources = boot.sources.map((source: { id: string }) => source.id);
          if (stage === 'core') {
            await expect(page.getByTestId('provider-guide')).toBeVisible();
            expect(sources).toEqual([]);
            expect(boot.charts).toMatchObject({ charts: [], open: [], active: null });
            expect(boot.document).toBeUndefined();
            await expect(readdir(chartsDir)).rejects.toMatchObject({ code: 'ENOENT' });
          } else {
            expect(sources).toContain(venue);
            expect(sources.includes('tushare.sh.stock')).toBe(stage !== 'tencent');
            if (stage !== 'tencent') {
              expect((await api(page, 'provider-config/tushare')).provider.configured).toBe(configured);
            }
            const instrument = { venue, ticker, market: 'stock' };
            const slug = boot.charts.active;
            expect(boot.charts).toMatchObject({ charts: [{ slug, instrument, timeframe }], open: [slug] });
            expect(boot.document).toMatchObject({ instrument, timeframe });
            if (markets.length === 0) expect(boot.document.defaultInstrumentPending).toMatchObject(instrument);
            else expect(boot.document.defaultInstrumentPending).toBeUndefined();
            if (stage === 'tencent') firstSlug = slug;
            if (stage === 'tushare') expect(slug).toBe(firstSlug);
            const file = join(chartsDir, slug, 'chart.json');
            expect(JSON.parse(await readFile(file, 'utf8'))).toMatchObject({ instrument, timeframe });
            const chart = page.locator('.dsh-invest-chart-root');
            await expect(chart).toHaveAttribute('data-chart-slug', slug);
            const symbol = chart.locator('.vela-widget-symbol').first();
            await expect(symbol).toBeVisible();
            // 目录补齐中文名后，代码从按钮正文移到 title。
            await expect.poll(() => symbol.evaluate(el => [el.textContent, el.getAttribute('title')].join(' '))).toContain(ticker);
            await expect(chart).toHaveAttribute('data-chart-state', 'ready', { timeout: 25_000 });
          }
          await page.mouse.move(1, 1);
          // ready 先于原生指标首帧。等图例出现数值再截图，避免截到空白副图。
          if (stage !== 'core') {
            const rsi = page.getByText('RSI', { exact: true }).locator('xpath=ancestor::div[1]');
            await expect(rsi).toContainText(/RSI\s*\d/u, { useInnerText: true });
          }
          // 宿主登录框可能在预览说明关闭后才挂载。每次检查都处理新出现的遮挡。
          await expect.poll(async () => {
            await dismissHostGates(page);
            return page.getByRole('dialog').count();
          }).toBe(0);
          await page.mouse.move(1, 1);
          await page.screenshot({ path: testInfo.outputPath(`${id}-0${step + 1}-${stage}.png`), animations: 'disabled' });
        } finally {
          await page.close();
          await stopChild(server.child);
        }
      }
    } finally {
      await mock.close();
      if (process.env.DSH_E2E_KEEP !== '1') await rm(home, { recursive: true, force: true });
    }
  });
}
