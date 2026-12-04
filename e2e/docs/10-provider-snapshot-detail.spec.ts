/**
 * 文档截图：10-provider-snapshot-detail 快照与详情
 *
 * 轨迹：标的详情：资讯与简况
 */
import { test } from '@playwright/test';
import { docShot, prepareSurface } from './helpers.ts';

test.describe('US-DOCS 10-provider-snapshot-detail 快照与详情', () => {
  test('标的详情：资讯与简况', async ({ page }, testInfo) => {
    await prepareSurface(page, 'detail');
    await docShot(page, testInfo, '10-provider-snapshot-detail', { target: '[data-testid="stock-detail-panel"]' });
  });
});
