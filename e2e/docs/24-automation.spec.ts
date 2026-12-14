/**
 * 文档截图：24-automation 自动化
 *
 * 轨迹：我的：事件提醒、价格预警与自动化任务的入口。
 */
import { test } from '@playwright/test';
import { openMe } from '../support/me.ts';
import { docShot, fullscreenInvest } from './helpers.ts';

test.describe('US-DOCS 24-automation 自动化', () => {
  test('我的：自动化入口', async ({ page }, testInfo) => {
    await openMe(page);
    await fullscreenInvest(page);
    await page.waitForTimeout(1200);
    await docShot(page, testInfo, '24-automation');
  });
});
