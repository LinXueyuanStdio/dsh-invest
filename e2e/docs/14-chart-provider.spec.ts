/**
 * 文档截图：14-chart-provider 图表接缝
 *
 * 轨迹：图表：周期与指标接缝
 */
import { test } from '@playwright/test';
import { docShot, prepareSurface } from './helpers.ts';

test.describe('US-DOCS 14-chart-provider 图表接缝', () => {
  test('图表：周期与指标接缝', async ({ page }, testInfo) => {
    await prepareSurface(page, 'chart');
    await docShot(page, testInfo, '14-chart-provider');
  });
});
