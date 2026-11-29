/**
 * 文档截图：19-provider-manifest-fields VenueManifest 字段
 *
 * 轨迹：插件页：provider 配置字段
 */
import { test } from '@playwright/test';
import { docShot, prepareSurface } from './helpers.ts';

test.describe('US-DOCS 19-provider-manifest-fields VenueManifest 字段', () => {
  test('插件页：provider 配置字段', async ({ page }, testInfo) => {
    await prepareSurface(page, 'plugin');
    await docShot(page, testInfo, '19-provider-manifest-fields');
  });
});
