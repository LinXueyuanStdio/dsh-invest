import { defineConfig } from '@playwright/test';

/**
 * 只跑“真实 DSH 页面点击”的 E2E。单元/产物验证在 CI 的另一条 workflow 里，
 * 这里不重复。
 */
export default defineConfig({
  testDir: './e2e',
  // DSH 是单进程、单工作区；故事顺序共享同一份 profile/布局，必须串行。
  fullyParallel: false,
  workers: 1,
  // DSH 是单进程共享工作区：少数故事会受前一故事残留状态影响，重跑一次是既有 CI 约定。
  retries: 1,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  /*
   * CCXT 故事会建交易所连接/账户/策略并留在共享工作区;它们必须**最后**跑,
   * 否则后面依赖「干净工作区」的故事(US-4/US-5)会看到残留卡片。
   */
  projects: [
    /*
     * 流故事需要一份没有被前面故事改过 session/workspace 的宿主：它把工作区代理
     * 换成故事代理并断言只有一条上游。放在最前面，和 ccxt 放最后同理。
     */
    { name: 'stream', testMatch: 'stream/**' },
    { name: 'main', testIgnore: ['ccxt/**', 'stream/**'] },
    { name: 'ccxt', testMatch: 'ccxt/**' },
  ],
  reporter: [
    ['list'],
    ['html', { outputFolder: 'artifacts/e2e/html', open: 'never' }],
  ],
  outputDir: `artifacts/e2e/results${process.env.DSH_E2E_RUN_ID ? `-${process.env.DSH_E2E_RUN_ID}` : ''}`,
  use: {
    // 用 runner 自带 Chrome，不下载 Playwright 浏览器（与 dsh-git 的部署测试一致）。
    channel: 'chrome',
    headless: true,
    viewport: { width: 1440, height: 900 },
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
    video: 'off',
  },
});
