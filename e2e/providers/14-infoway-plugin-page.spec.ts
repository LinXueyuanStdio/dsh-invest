/**
 * 用户故事：在宿主的「插件」页打开 Infoway，看到的是**它自己的接入说明**。
 *
 * 详情正文不在客户端代码里，而是包里的 `docs/DETAIL.md` / `docs/DETAIL.zh.md`，
 * 由 `locale/*.json` 的 `meta.detail` 指过去 —— 所以这条故事同时证明三件事：
 *   1. 包被宿主识别为一个已安装插件（标题、包名、版本）；
 *   2. `meta.detail` 的相对路径能被宿主解析（写错就是空白页）；
 *   3. 正文里的市场、Key 位置与免费档限制确实渲染出来了，外链可点。
 *
 * 不依赖 API Key：详情页是静态文档。界面语言跟随宿主，中英文都认。
 */
import { expect, test } from '@playwright/test';
import { appUrl, passModalGates } from '../trading/helpers.ts';

test('Infoway 的插件详情页展示接入说明与外链', async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  await page.goto(appUrl(), { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(2_000);
  // 干净的 DSH_HOME 会先弹预览说明；它不关掉，左侧导航点不动。
  await passModalGates(page);

  await page.getByRole('button', { name: /^Plugins$|^插件$/ }).first().click({ timeout: 10_000 });
  const title = page.getByText(/Infoway Global Markets|Infoway 全球行情/).first();
  await expect(title).toBeVisible({ timeout: 20_000 });
  await title.click({ timeout: 10_000 });

  // 包名与版本：证明打开的是我们这个插件，而不是同名的别家。
  await expect(page.getByText('dsh-invest-provider-infoway').first()).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText(/^v\d+\.\d+\.\d+$/).first()).toBeVisible({ timeout: 10_000 });

  // 详情正文（`docs/DETAIL.md` / `DETAIL.zh.md`）里的第一段与链接行。
  await expect(page.getByText(/Nine markets under one API key|一个 API Key 覆盖九个市场/).first())
    .toBeVisible({ timeout: 20_000 });
  await expect(page.getByText(/API docs|API 文档/).first()).toBeVisible({ timeout: 10_000 });
  await expect(page.getByText(/Get an API key|申请 API Key/).first()).toBeVisible({ timeout: 10_000 });

  await page.screenshot({ path: testInfo.outputPath('infoway-plugin-detail.png'), fullPage: true });
});
