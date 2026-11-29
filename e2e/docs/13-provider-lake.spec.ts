/**
 * 文档截图：13-provider-lake 湖与落盘缓存
 *
 * 轨迹：数据下载：执行器数据台账
 */
import { test } from '@playwright/test';
import { docShot, prepareSurface } from './helpers.ts';

test.describe('US-DOCS 13-provider-lake 湖与落盘缓存', () => {
  test('数据下载：执行器数据台账', async ({ page }, testInfo) => {
    await prepareSurface(page, 'downloads');
    await docShot(page, testInfo, '13-provider-lake');
  });
});
