/**
 * 文档截图：15-page-tabs 页面与 tab
 *
 * 轨迹：投资导航：宽档竖栏与窄档底栏
 */
import { test } from '@playwright/test';
import { docShot, prepareSurface } from './helpers.ts';

test.describe('US-DOCS 15-page-tabs 页面与 tab', () => {
  test('投资导航：宽档竖栏与窄档底栏', async ({ page }, testInfo) => {
    await prepareSurface(page, 'home');
    await docShot(page, testInfo, '15-page-tabs', { widths: ['wide', 'medium', 'narrow'] });
  });
});
