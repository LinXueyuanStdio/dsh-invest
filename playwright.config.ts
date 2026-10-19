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
  retries: process.env.CI === 'true' ? 1 : 0,
  timeout: 90_000,
  expect: { timeout: 15_000 },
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
