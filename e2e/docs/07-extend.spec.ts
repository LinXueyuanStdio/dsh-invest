/**
 * 文档截图：07-extend 扩展点
 *
 * 轨迹：插件页：投资工作台的组件与配置
 */
import { test } from '@playwright/test';
import { docShot, prepareSurface } from './helpers.ts';

test.describe('US-DOCS 07-extend 扩展点', () => {
  test('插件页：投资工作台的组件与配置', async ({ page }, testInfo) => {
    await prepareSurface(page, 'plugin');
    await docShot(page, testInfo, '07-extend');
  });
});
