/**
 * 文档截图：08-provider-manifest 接入一个 provider
 *
 * 轨迹：插件页：provider 配置与插件详情
 */
import { test } from '@playwright/test';
import { docShot, prepareSurface } from './helpers.ts';

test.describe('US-DOCS 08-provider-manifest 接入一个 provider', () => {
  test('插件页：provider 配置与插件详情', async ({ page }, testInfo) => {
    await prepareSurface(page, 'plugin');
    await docShot(page, testInfo, '08-provider-manifest');
  });
});
