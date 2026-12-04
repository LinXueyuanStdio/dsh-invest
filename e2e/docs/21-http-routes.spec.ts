/**
 * 文档截图：21-http-routes HTTP 路由
 *
 * 轨迹：设置 → 关于：构建与版本
 */
import { test } from '@playwright/test';
import { docShot, prepareSurface } from './helpers.ts';

test.describe('US-DOCS 21-http-routes HTTP 路由', () => {
  test('设置 → 关于：构建与版本', async ({ page }, testInfo) => {
    await prepareSurface(page, 'settings-about');
    await docShot(page, testInfo, '21-http-routes', { target: 'dialog' });
  });
});
