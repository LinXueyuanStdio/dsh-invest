/**
 * 文档截图：16-testing 测试
 *
 * 轨迹：插件页：插件与组件状态
 */
import { test } from '@playwright/test';
import { docShot, prepareSurface } from './helpers.ts';

test.describe('US-DOCS 16-testing 测试', () => {
  test('插件页：插件与组件状态', async ({ page }, testInfo) => {
    await prepareSurface(page, 'plugin');
    await docShot(page, testInfo, '16-testing');
  });
});
